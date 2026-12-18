import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { readChapterSummaries, SunnahResearchCorpus } from '../../src/main/services/sunnah/research-corpus';
import { chapterSummariesOffThread } from '../../src/main/services/sunnah/chapter-summaries';

const dbPath = resolve(__dirname, '../../tools/hadith-alignment/data/output/sunnah_merged_quranlab_v1.sqlite');

describe('KEY-602: Sunnah chapter counts can be read off the main process', () => {
  it('opens the same catalog from counts read elsewhere', { skip: !existsSync(dbPath) }, () => {
    const db = new Database(dbPath, { readonly: true });
    const summaries = readChapterSummaries(db);
    db.close();
    const inPlace = new SunnahResearchCorpus(dbPath);
    const handed = new SunnahResearchCorpus(dbPath, summaries);
    try {
      assert.ok(summaries.length > 0);
      assert.deepEqual(handed.catalog, inPlace.catalog);
    } finally {
      inPlace.close();
      handed.close();
    }
  });

  it('gives up quietly when the worker cannot run, so the caller counts in place', async () => {
    // Under the test runner the built worker file is not next to this module.
    assert.equal(await chapterSummariesOffThread(dbPath, 5000), undefined);
  });
});

describe('KEY-740: chapter counts are kept in the profile', () => {
  it('counts once per corpus file and counts again when the file changes', async () => {
    const { mkdtempSync, writeFileSync, rmSync, utimesSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { cachedChapterSummaries } = await import('../../src/main/services/sunnah/chapter-summaries');
    const dir = mkdtempSync(join(tmpdir(), 'baglib-chapters-'));
    try {
      const corpus = join(dir, 'corpus.sqlite');
      writeFileSync(corpus, 'one');
      let counted = 0;
      const count = async () => { counted++; return [{ book_key: 'Bukhari', chapter: 1, count: 7, first_id: 1, last_id: 7 }]; };
      const first = await cachedChapterSummaries(corpus, join(dir, 'profile'), count);
      const second = await cachedChapterSummaries(corpus, join(dir, 'profile'), count);
      assert.equal(counted, 1);
      assert.deepEqual(second, first);
      writeFileSync(corpus, 'changed');
      utimesSync(corpus, new Date(), new Date(Date.now() + 5000));
      await cachedChapterSummaries(corpus, join(dir, 'profile'), count);
      assert.equal(counted, 2);
      writeFileSync(join(dir, 'profile', 'chapter-summaries.v2.json'), '{broken');
      await cachedChapterSummaries(corpus, join(dir, 'profile'), count);
      assert.equal(counted, 3);
      // Nothing is kept when counting fails, so the next start tries again.
      const none = await cachedChapterSummaries(join(dir, 'missing.sqlite'), join(dir, 'other'), async () => undefined);
      assert.equal(none, undefined);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('KEY-740: chapter counts shipped with the installer', () => {
  it('are used only for the exact corpus file they were counted from', async () => {
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { cachedChapterSummaries, corpusStamp, shippedChaptersFile } = await import('../../src/main/services/sunnah/chapter-summaries');
    const dir = mkdtempSync(join(tmpdir(), 'baglib-shipped-'));
    try {
      const corpus = join(dir, 'corpus.sqlite');
      writeFileSync(corpus, 'SQLite format 3\0 the shipped corpus');
      assert.equal(shippedChaptersFile(corpus), join(dir, 'corpus.chapters.json'));
      const rows = [{ book_key: 'Muslim', chapter: 2, count: 3, first_id: 10, last_id: 12 }];
      writeFileSync(shippedChaptersFile(corpus), JSON.stringify({ version: 2, stamp: await corpusStamp(corpus), rows }));
      let counted = 0;
      const count = async () => { counted++; return [{ book_key: 'Muslim', chapter: 2, count: 99, first_id: 10, last_id: 12 }]; };
      assert.deepEqual(await cachedChapterSummaries(corpus, join(dir, 'p1'), count), rows);
      assert.equal(counted, 0);
      // A different file of any kind (same size or not) is counted, not given the shipped numbers.
      writeFileSync(corpus, 'SQLite format 3\0 the shipped corpuX');
      assert.equal((await cachedChapterSummaries(corpus, join(dir, 'p2'), count))?.[0]?.count, 99);
      assert.equal(counted, 1);
      writeFileSync(shippedChaptersFile(corpus), '{damaged');
      await cachedChapterSummaries(corpus, join(dir, 'p3'), count);
      assert.equal(counted, 2);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('KEY-740: a chapter is read from its own id range', () => {
  it('returns the same hadiths as reading the whole book', { skip: !existsSync(dbPath) }, () => {
    const db = new Database(dbPath, { readonly: true });
    const summaries = readChapterSummaries(db);
    db.close();
    assert.ok(summaries.every(row => Number.isSafeInteger(Number(row.first_id)) && Number(row.first_id) <= Number(row.last_id)));
    const withoutRanges = summaries.map(row => Object.fromEntries(Object.entries(row).filter(([name]) => name !== 'first_id' && name !== 'last_id')));
    const ranged = new SunnahResearchCorpus(dbPath, summaries);
    const whole = new SunnahResearchCorpus(dbPath, withoutRanges);
    try {
      const all = ranged.catalog.collections.flatMap(c => c.chapters.map(ch => ({ id: c.id, number: ch.number })));
      // Every 10th chapter, plus each chapter whose id range also holds other chapters' rows.
      const spread = summaries.filter(r => Number(r.last_id) - Number(r.first_id) + 1 !== Number(r.count)).map(r => String(r.chapter));
      const sample = all.filter((c, i) => i % 10 === 0 || spread.includes(String(c.number)));
      assert.ok(sample.length > 50);
      for (const { id, number } of sample) assert.deepEqual(ranged.chapter(id, number), whole.chapter(id, number), `${id} ${number}`);
    } finally { ranged.close(); whole.close(); }
  });
});

describe('KEY-740: related hadiths are found by id, not by walking the table', () => {
  it('gives the same related hadiths as the position lookup', { skip: !existsSync(dbPath) }, () => {
    const db = new Database(dbPath, { readonly: true });
    const summaries = readChapterSummaries(db);
    const ids = (db.prepare("SELECT id FROM hadiths WHERE Itqan_Corroborating_Hadiths_JSON LIKE '%output_row_index%' ORDER BY id LIMIT 40").all() as { id: number }[]).map(r => r.id);
    db.close();
    const direct = new SunnahResearchCorpus(dbPath, summaries);
    const walked = new SunnahResearchCorpus(dbPath, summaries);
    // The real corpus has gapless ids; the second copy is made to use the old position lookup.
    assert.equal((direct as unknown as { denseIds: boolean }).denseIds, true);
    (walked as unknown as { denseIds: boolean }).denseIds = false;
    try {
      assert.equal(ids.length, 40);
      let related = 0;
      for (const id of ids) {
        const a = direct.research(id);
        related += a.related.length;
        assert.deepEqual(a.related, walked.research(id).related, String(id));
      }
      assert.ok(related > 0);
    } finally { direct.close(); walked.close(); }
  });
});
