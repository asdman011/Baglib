import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import migration from '../../src/main/database/migrations/045_watched_folders';
import { LectureSeriesRepository } from '../../src/main/database/repositories/lecture-series.repository';
import { SqliteWorkRepository } from '../../src/main/database/repositories/work.repository';
import { JustAdded, listInPathway } from '../../src/main/services/add-material/just-added';
import { WatchedFolders } from '../../src/main/services/add-material/watched-folders';
import { fileNameFor, isPdf, pdfOfPage, WebMaterial } from '../../src/main/services/add-material/web-material';
import { discoverImportFiles } from '../../src/main/services/digital/import-files';
import { DigitalImportPipelineService } from '../../src/main/services/digital/digital-import-pipeline.service';
import type { DigitalImportOptions } from '../../src/shared/types/digital-file';
import { createTestDatabase } from '../helpers/test-db';

const room = (t: { after: (done: () => void) => void }) => { const folder = mkdtempSync(path.join(tmpdir(), 'baglib-add-')); t.after(() => rmSync(folder, { recursive: true, force: true })); return folder; };
function library() { const db = createTestDatabase(); db.pragma('foreign_keys=ON'); return { db, pipeline: new DigitalImportPipelineService(new SqliteWorkRepository(db)) }; }
const count = (db: ReturnType<typeof createTestDatabase>, table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const pathway = (db: ReturnType<typeof createTestDatabase>, id: string, name: string, type = 'curriculum') => db.prepare("INSERT INTO collection(id,name,collection_type) VALUES (?,?,?)").run(id, name, type);

test('KEY-843: migration 45 can be taken back and leaves the library as it was', () => {
  const { db } = library(), before = count(db, 'collection');
  migration.down!(db); assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'watched_folder%'").pluck().get(), 0);
  migration.up(db); migration.up(db); assert.equal(count(db, 'watched_folder'), 0); assert.equal(count(db, 'collection'), before);
});

test('KEY-843: a followed folder brings each file once, and a book that was removed does not come back', async t => {
  const { db, pipeline } = library(), folder = room(t), told: string[][] = [];
  writeFileSync(path.join(folder, 'one.txt'), 'the first book '.repeat(20));
  const folders = new WatchedFolders(() => db, {
    quietMs: 1, discover: discoverImportFiles, brought: (_folder, added) => told.push(added),
    bring: async (files, _row, seen) => { const added: string[] = []; for (const file of files) { const result = await pipeline.importFile({ filePath: file.path, duplicateAction: 'skip' }); if (result.workId && !result.skipped) added.push(result.workId); seen(file.path); } return added; },
  });
  t.after(() => folders.close());
  const kept = folders.keep(folder); assert.equal(kept.fresh, true); assert.equal(folders.keep(folder + path.sep).fresh, false, 'the same folder is not followed twice');
  const settle = () => new Promise(resolve => setTimeout(resolve, 20)); await settle();
  const [first] = await folders.look(kept.id); assert.ok(first); assert.deepEqual(await folders.look(kept.id), []);
  writeFileSync(path.join(folder, 'two.txt'), 'the second book '.repeat(20)); await settle();
  assert.equal((await folders.look(kept.id)).length, 1); assert.equal(told.length, 2);
  db.prepare('UPDATE work SET deleted_at=? WHERE id=?').run('2026-12-27', first);
  assert.deepEqual(await folders.look(kept.id), [], 'what the user removed stays removed');
  assert.ok(existsSync(path.join(folder, 'one.txt')), 'the folder is never changed');
  folders.letGo(kept.id); assert.equal(count(db, 'watched_folder_file'), 0); assert.deepEqual(folders.list(), []);
  writeFileSync(path.join(folder, 'three.txt'), 'x'.repeat(300)); await settle(); assert.deepEqual(await folders.look(kept.id), []);
});

test('KEY-843: a folder whose disk is away is quietly left for later', async () => {
  const { db } = library(), folders = new WatchedFolders(() => db, { discover: async () => { throw new Error('asked'); }, bring: async () => [], brought: () => {} });
  const kept = folders.keep(path.join(tmpdir(), 'not-there-' + process.pid)); assert.deepEqual(await folders.look(kept.id), []); assert.equal(folders.list().length, 1); folders.close();
});

test('KEY-843: Undo takes back only what was just added, and only copies BagLib made', async t => {
  const { db, pipeline } = library(), own = room(t), theirs = room(t), undo = new JustAdded(() => [own]);
  const make = async (folder: string, name: string) => { const file = path.join(folder, name); writeFileSync(file, `${name} `.repeat(60)); return { file, id: (await pipeline.importFile({ filePath: file, duplicateAction: 'skip' })).workId! }; };
  const mine = await make(own, 'article.txt'), user = await make(theirs, 'book.txt'), old = await make(own, 'old.txt');
  pathway(db, 'p', 'أصول الفقه'); undo.note({ workIds: [mine.id, user.id] });
  listInPathway(db, { workIds: [mine.id, user.id], pathwayId: 'p' }); assert.equal(count(db, 'pathway_item'), 2);
  assert.equal(undo.undo(db, { workIds: [mine.id, user.id, old.id, 'nothing'] }), 2);
  assert.equal(count(db, 'work'), 1); assert.equal(count(db, 'pathway_item'), 0);
  assert.equal(existsSync(mine.file), false); assert.equal(existsSync(user.file), true, 'a file of the user is never deleted'); assert.equal(existsSync(old.file), true);
  assert.equal(undo.undo(db, { workIds: [mine.id] }), 0, 'and not twice');
});

test('KEY-853: material goes into a pathway once, tagged with its name; a playlist is one source', async t => {
  const { db, pipeline } = library(), folder = room(t); pathway(db, 'p', 'أصول الفقه'); pathway(db, 'shelf', 'My shelf', 'manual');
  const ids: string[] = []; for (const name of ['a', 'b']) { const file = path.join(folder, name + '.txt'); writeFileSync(file, name.repeat(300)); ids.push((await pipeline.importFile({ filePath: file, duplicateAction: 'skip' })).workId!); }
  for (let twice = 0; twice < 2; twice++) listInPathway(db, { workIds: ids, pathwayId: 'p', section: 'Stage 1' });
  assert.deepEqual(db.prepare('SELECT reference, section FROM pathway_item ORDER BY sort_order').all(), ids.map(id => ({ reference: `book:${id}`, section: 'Stage 1' })));
  assert.equal(db.prepare("SELECT COUNT(*) FROM work_tag JOIN tag ON tag.id=work_tag.tag_id WHERE tag.name='أصول الفقه'").pluck().get(), 2);
  const series = new LectureSeriesRepository(db).create('شرح الورقات');
  listInPathway(db, { workIds: ids, seriesId: series.id, pathwayId: 'p' });
  assert.equal(db.prepare('SELECT COUNT(*) FROM pathway_item WHERE reference=?').pluck().get(`book:series-${series.id}`), 1); assert.equal(count(db, 'pathway_item'), 3);
  assert.throws(() => listInPathway(db, { workIds: ids, pathwayId: 'shelf' }), /invalid-request/u);
});

const PAGE = '<html><head><meta property="og:title" content="Keeping  notes"></head><body><p>Text</p><a href="/files/paper.pdf">PDF</a></body></html>';
function site(t: Parameters<typeof room>[0]) {
  const folder = room(t), brought: DigitalImportOptions[] = [], asked: string[] = [], sent: Record<string, string>[] = [], pages = new Map<string, () => Response>();
  const web = new WebMaterial({
    folder: () => folder, readFile: file => readFileSync(file),
    fetch: async (url, init) => { asked.push(url); sent.push(init.headers); const page = pages.get(url); if (!page) throw new Error('offline'); return page(); },
    clip: async options => { const filePath = path.join(folder, 'clip.epub'); writeFileSync(filePath, 'PK' + options.html); return { success: true, title: options.customTitle ?? 'Keeping notes', author: '', filePath } as never; },
    bring: async options => { brought.push(options); return { success: true, workId: 'w' + brought.length } as never; },
  });
  return { web, pages, asked, brought, sent, folder };
}
const html = (body: string) => () => new Response(body, { headers: { 'content-type': 'text/html' } });

test('KEY-843: a page says what it is, is asked for once and kept as an article', async t => {
  const { web, pages, asked, brought, sent } = site(t); pages.set('https://www.example.org/one', html(PAGE));
  assert.deepEqual(await web.look('https://www.example.org/one'), { kind: 'article', url: 'https://www.example.org/one', title: 'Keeping notes', site: 'example.org', pdfUrl: 'https://www.example.org/files/paper.pdf' });
  const saved = await web.saveText('https://www.example.org/one'); assert.deepEqual(saved, { workId: 'w1', title: 'Keeping notes', fresh: true }); assert.equal(asked.length, 1);
  assert.equal(brought[0].workType, 'article'); assert.equal(brought[0].sourceUrl, 'https://www.example.org/one'); assert.equal(brought[0].onlineSource, 'example.org');
  assert.ok(sent.every(headers => !Object.keys(headers).some(name => /user-agent|cookie|from/iu.test(name))), 'nothing about the user is sent');
  await assert.rejects(web.look('https://nowhere.example/'), /web-unreachable/u);
  pages.set('https://example.org/no', () => new Response('', { status: 403 })); await assert.rejects(web.look('https://example.org/no'), /web-refused/u);
  pages.set('https://example.org/zip', () => new Response('x', { headers: { 'content-type': 'application/zip' } })); await assert.rejects(web.look('https://example.org/zip'), /web-empty/u);
});

test('KEY-843: a sign-in page that calls itself a PDF is not saved as one', async t => {
  const { web, pages, brought } = site(t);
  pages.set('https://example.org/a.pdf', () => new Response('%PDF-1.7 text', { headers: { 'content-type': 'application/pdf' } })); pages.set('https://example.org/login.pdf', html('<h1>Sign in</h1>'));
  assert.equal((await web.look('https://example.org/a.pdf')).kind, 'pdf');
  await web.savePdf('https://example.org/a.pdf', 'https://example.org/one', 'A paper'); assert.equal(brought[0].customTitle, 'A paper'); assert.equal(brought[0].sourceUrl, 'https://example.org/one'); assert.ok(brought[0].filePath.endsWith('.pdf'));
  await assert.rejects(web.savePdf('https://example.org/login.pdf'), /web-not-a-file/u); assert.equal(brought.length, 1);
});

test('KEY-843: the PDF of a page is the one it names, or its only one', () => {
  const at = 'https://journal.example/a/1';
  assert.equal(pdfOfPage('<meta name="citation_pdf_url" content="/x.pdf"><a href="/y.pdf">y</a>', at), 'https://journal.example/x.pdf');
  assert.equal(pdfOfPage('<a href="/y.pdf">y</a><a href="/z.pdf">z</a>', at), null); assert.equal(pdfOfPage('<a href="javascript:alert(1).pdf">y</a>', at), null);
  assert.equal(isPdf(Buffer.from('\ufeff%PDF-1.4')), true); assert.equal(isPdf(Buffer.from('<html>')), false);
  assert.equal(fileNameFor('a/b: "c"?  d.'), 'a b c d'); assert.equal(fileNameFor('...'), 'article');
});
