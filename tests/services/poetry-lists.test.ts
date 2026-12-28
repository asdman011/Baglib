// KEY-910, KEY-911: the first poems come without sorting the library, a list is part of the question, and a slow question is not a missing library.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openPoetryPartition, rebuildPoetrySearch } from '../../src/main/services/poetry/partition';
import { searchPoetry, type PoetryQuery } from '../../src/main/services/poetry/queries';
import { PoetryQueryProcess } from '../../src/main/services/poetry/process';
import { keptVariants } from '../../src/main/services/poetry/kept-values';
import { poetryFault } from '../../src/renderer/components/poetry/BayanView';

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-poetry-lists-'));
const meters = ['الطويل', 'الكامل', 'الوافر'], eras = ['العصر الجاهلي', 'العصر العباسي'];

function library(directory: string): Database.Database {
  const db = openPoetryPartition(directory);
  const poet = db.prepare('INSERT INTO poets(id,name,name_normalized,era,location) VALUES(?,?,?,?,?)');
  for (let id = 1; id <= 6; id++) poet.run(id, `شاعر ${id}`, `شاعر ${id}`, eras[id % 2], id === 6 ? 'قطر' : null);
  const poem = db.prepare('INSERT INTO poems(id,poet_id,title,title_normalized,meter,theme,language_variant,verses_json,search_text_normalized) VALUES(?,?,?,?,?,?,?,?,?)');
  db.transaction(() => { for (let id = 1; id <= 3000; id++) poem.run(id, id === 2999 ? 6 : id % 5 + 1, `قصيدة ${id}`, `قصيده ${id}`, meters[id % 3], id % 7 ? null : 'رثاء', id % 2 ? 'فصحى' : 'عامي', JSON.stringify([`بيت ${id}`]), id % 100 ? 'بيت' : 'بيت نادر'); })();
  rebuildPoetrySearch(db);
  return db;
}
const all = (db: Database.Database, input: PoetryQuery) => {
  const found: number[] = [];
  for (let after = 0, page = 0; page < 200; page++) {
    const result = searchPoetry(db, { ...input, after });
    found.push(...result.items.map(item => item.id));
    if (result.next === null) return found;
    after = result.next;
  }
  throw new Error('endless');
};

test('no list of poems, with or without filters, is sorted, and the order stays that of the library', () => {
  const directory = folder(), db = library(directory);
  try {
    const plans: string[] = [], prepare = db.prepare.bind(db);
    db.prepare = ((sql: string) => { if (sql.includes('ORDER BY p.id')) plans.push(sql); return prepare(sql); }) as typeof db.prepare;
    const expected = (keep: (id: number) => boolean) => Array.from({ length: 3000 }, (_, at) => at + 1).filter(keep);
    const poetOf = (id: number) => id === 2999 ? 6 : id % 5 + 1;
    const cases: [PoetryQuery, (id: number) => boolean][] = [
      [{}, () => true],
      [{ meter: meters[1] }, id => id % 3 === 1],
      [{ theme: 'رثاء' }, id => id % 7 === 0],
      [{ era: eras[0] }, id => poetOf(id) % 2 === 0],
      [{ location: 'قطر' }, id => id === 2999],
      [{ variant: 'عامي' }, id => id % 2 === 0],
      [{ poetId: 3 }, id => poetOf(id) === 3],
      [{ era: eras[1], meter: meters[0], variant: 'فصحى' }, id => poetOf(id) % 2 === 1 && id % 3 === 0 && id % 2 === 1],
      [{ query: 'نادر' }, id => id % 100 === 0],
    ];
    for (const [input, keep] of cases) {
      plans.length = 0;
      assert.deepEqual(all(db, { limit: 40, ...input }), expected(keep), JSON.stringify(input));
      const marks = (plans[0].match(/\?/gu) ?? []).length;
      const plan = (prepare(`EXPLAIN QUERY PLAN ${plans[0]}`).all(...Array(marks).fill(1)) as { detail: string }[]).map(row => row.detail).join(' | ');
      assert.doesNotMatch(plan, /TEMP B-TREE FOR ORDER BY/u, `${JSON.stringify(input)}: ${plan}`);
    }
  } finally { db.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});

test('the poems of a list are found wherever they stand, page by page, with the other filters and the search', () => {
  const directory = folder(), db = library(directory);
  try {
    const list = Array.from({ length: 70 }, (_, at) => 3000 - at * 40);
    const sorted = [...list].sort((a, b) => a - b);
    assert.equal(searchPoetry(db, { ids: list, limit: 40 }).items.length, 40);
    assert.deepEqual(all(db, { ids: list, limit: 40 }), sorted);
    assert.deepEqual(all(db, { ids: list, meter: meters[0] }), sorted.filter(id => id % 3 === 0));
    assert.deepEqual(all(db, { ids: list, query: 'نادر' }), sorted.filter(id => id % 100 === 0));
    assert.deepEqual(searchPoetry(db, { ids: [2999, 2998] }).items.map(item => item.id), [2998, 2999]);
    assert.deepEqual(searchPoetry(db, { ids: [] }), { items: [], next: null }, 'an empty list has no poems');
    for (const ids of ['1', [0], [1.5], ['1']]) assert.throws(() => searchPoetry(db, { ids } as never), /invalid-poetry-query/);
  } finally { db.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});

test('the screen gives the list to the question instead of hiding poems of a page', () => {
  const source = fs.readFileSync('src/renderer/components/poetry/BayanView.tsx', 'utf8');
  assert.match(source, /ids: listChosen/u);
  assert.doesNotMatch(source, /items\.filter\(item => !listFilter/u);
});

/** A worker that waits as long as it is told, one question after another, as the real one does. */
const slowWorker = (directory: string) => {
  const file = path.join(directory, 'worker.cjs');
  fs.writeFileSync(file, `const { parentPort } = require('node:worker_threads');
    parentPort.on('message', ({ id, operation, input }) => {
      if (operation === 'phrase') process.exit(1);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, input.wait);
      parentPort.postMessage(operation === 'word' ? { id, ok: false } : { id, ok: true, data: input.name });
    });`);
  return file;
};

test('the limit counts the work, not the waiting; a slow question ends alone and says that it was slow', async () => {
  const directory = folder(), process = new PoetryQueryProcess(slowWorker(directory), '', 1500);
  try {
    const queued = await Promise.all(['a', 'b', 'c', 'd'].map(name => process.query('search', { name, wait: 600 })));
    assert.deepEqual(queued, ['a', 'b', 'c', 'd'], 'together longer than the limit');
    const [slow, behind, failed] = await Promise.allSettled([process.query('search', { name: 'slow', wait: 20_000 }), process.query('detail', { name: 'behind', wait: 0 }), process.query('word', { wait: 0 })]);
    assert.equal(slow.status === 'rejected' && slow.reason.message, 'poetry-slow');
    assert.equal(behind.status === 'fulfilled' && behind.value, 'behind');
    assert.equal(failed.status === 'rejected' && failed.reason.message, 'poetry-query-failed');
    await assert.rejects(process.query('phrase', {}), /poetry-unavailable/);
    assert.equal(await process.query('search', { name: 'again', wait: 0 }), 'again', 'a new worker after one that ended');
    assert.equal(process.idle, true);
    const many = Array.from({ length: 32 }, () => process.query('search', { name: 'x', wait: 50 }).catch(error => error.message));
    await assert.rejects(process.query('search', {}), /poetry-busy/);
    process.close();
    assert.ok((await Promise.all(many)).every(answer => answer === 'poetry-unavailable'));
  } finally { process.close(); fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5 }); }
});

test('only a missing library speaks of the installation', () => {
  assert.deepEqual(['poetry-slow', 'poetry-failed', 'poetry-unavailable', undefined].map(poetryFault), ['slow', 'failed', 'missing', 'failed']);
});

test('the kinds of language are read once for each library', async () => {
  const directory = folder(), file = path.join(directory, 'bayan_poetry.sqlite');
  try {
    let read = 0;
    const ask = () => keptVariants(file, async () => { read++; return ['عامي', 'فصيح']; });
    await ask(); assert.equal(read, 1);
    fs.writeFileSync(file, 'one'); await ask(); assert.equal(read, 2);
    assert.deepEqual(await ask(), ['عامي', 'فصيح']); assert.equal(read, 2);
    fs.writeFileSync(file, 'another library'); await ask(); assert.equal(read, 3);
    await assert.rejects(keptVariants(path.join(directory, 'none.sqlite'), async () => { throw new Error('poetry-slow'); }), /poetry-slow/);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
