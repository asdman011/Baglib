import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ScanStore } from '../../src/main/services/book-scanner/scan-store';
import { ScanPipeline, sameBook, type ScanDeps } from '../../src/main/services/book-scanner/scan-pipeline';
import { fileScan, scanToBook, type FilingRepo } from '../../src/main/services/book-scanner/scan-filing';
import { archiveFileUrl, findDigitalCopies, surestCopy } from '../../src/main/services/book-scanner/scan-digital';
import type { ScanItem } from '../../src/shared/book-scanner';
import { rowPlaces } from '../../src/shared/paper-books';
import type { BookItem, BookItemInput } from '../../src/shared/types/work';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-scan-'));
const lines = (...rows: [string, number][]) => { let y = 0; return rows.map(([text, height]) => { const line = { text, height, y }; y += height + 10; return line; }); };

function deps(overrides: Partial<ScanDeps> = {}): ScanDeps {
  return {
    ocr: async () => ({ lines: lines(['رياض الصالحين', 90], ['للإمام النووي', 30], ['دار السلام', 18]), engine: 'test' }),
    isbnFromText: () => undefined,
    editionFromText: () => undefined,
    lookup: async () => null,
    fetchCover: async () => undefined,
    imageSize: () => undefined,
    shamela: () => [{ id: 7, title: 'رياض الصالحين', author: 'النووي', volumes: 1, pages: 500 }],
    findDuplicate: async () => undefined,
    ...overrides,
  };
}

function addScan(store: ScanStore, sessionId: string, folder: string, id = 'scan-0001'): ScanItem {
  const photo = path.join(folder, `${id}.jpg`);
  fs.writeFileSync(photo, 'jpeg');
  const item: ScanItem = { id, name: `${id}.jpg`, addedAt: new Date().toISOString(), status: 'queued', reasons: [], fields: {}, confidence: 0, photo: { path: photo, size: { width: 1200, height: 1800 } } };
  store.update(sessionId, session => { session.items.push(item); });
  return item;
}

test('an Arabic cover with no ISBN matches the Shamela catalogue and is ready', async () => {
  const root = temp();
  const store = new ScanStore(root);
  const session = store.create('رف الحديث', { room: 'المكتبة', shelf: '٣' });
  addScan(store, session.id, root);
  const pipeline = new ScanPipeline(store, deps());
  pipeline.enqueue(session.id, 'scan-0001');
  await pipeline.idle();
  const item = store.get(session.id).items[0];
  assert.equal(item.status, 'ready', item.reasons.join());
  assert.equal(item.matchedBy, 'shamela');
  assert.equal(item.fields.title, 'رياض الصالحين');
  assert.deepEqual(item.fields.authors, ['النووي']);
  assert.equal(item.fields.publisher, 'دار السلام');
  fs.rmSync(root, { recursive: true, force: true });
});

test('an ISBN match fills catalogue fields, keeps the online cover and the reader edits survive a re-search', async () => {
  const root = temp();
  const store = new ScanStore(root);
  const session = store.create('English');
  addScan(store, session.id, root);
  const online = path.join(root, 'online.jpg');
  fs.writeFileSync(online, 'jpeg');
  const pipeline = new ScanPipeline(store, deps({
    ocr: async () => ({ lines: lines(['THE PRINCE', 80], ['Niccolò Machiavelli', 30], ['ISBN 978-0-14-044915-0', 10]), engine: 'test' }),
    isbnFromText: () => '9780140449150',
    lookup: async query => query.isbn ? { title: 'The Prince', authors: ['Niccolò Machiavelli'], publisher: 'Penguin Classics', publicationYear: 2003, isbn: query.isbn, coverUrl: 'https://covers.example/x.jpg', provider: 'Open Library', byIsbn: true } : null,
    fetchCover: async () => online,
    imageSize: file => file === online ? { width: 400, height: 640 } : undefined,
  }));
  pipeline.enqueue(session.id, 'scan-0001');
  await pipeline.idle();
  let item = store.get(session.id).items[0];
  assert.equal(item.status, 'ready');
  assert.equal(item.fields.publisher, 'Penguin Classics');
  assert.equal(item.fields.publicationYear, 2003);
  assert.equal(item.onlineCover?.path, online);

  store.updateItem(session.id, item.id, current => { current.fields.publisher = 'My edition'; current.edited = ['publisher']; current.status = 'queued'; });
  pipeline.enqueue(session.id, item.id, false);
  await pipeline.idle();
  item = store.get(session.id).items[0];
  assert.equal(item.fields.publisher, 'My edition');
  fs.rmSync(root, { recursive: true, force: true });
});

test('without an ISBN the web is asked for the cover, only for readers who want online covers', async () => {
  for (const wanted of ['online', 'photo'] as const) {
    const root = temp(), store = new ScanStore(root), session = store.create('x', {}, wanted);
    addScan(store, session.id, root);
    const asked: string[] = [];
    const pipeline = new ScanPipeline(store, deps({ coverLike: async (item, fields) => { asked.push(`${item.id} ${fields.title}`); return { path: 'web.jpg', size: { width: 500, height: 750 }, source: 'Goodreads' }; } }));
    pipeline.enqueue(session.id, 'scan-0001');
    await pipeline.idle();
    const item = store.get(session.id).items[0];
    assert.deepEqual(asked, wanted === 'online' ? ['scan-0001 رياض الصالحين'] : []);
    assert.equal(item.onlineCover?.source, wanted === 'online' ? 'Goodreads' : undefined);
    // Searching again does not take away what is there.
    pipeline.enqueue(session.id, 'scan-0001', false);
    await pipeline.idle();
    assert.equal(asked.length, wanted === 'online' ? 1 : 0);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a catalogue answer that does not match the cover is not used and the scan asks for a look', async () => {
  const root = temp();
  const store = new ScanStore(root);
  const session = store.create('x');
  addScan(store, session.id, root);
  const pipeline = new ScanPipeline(store, deps({
    shamela: () => [],
    lookup: async () => ({ title: 'Something Else Entirely', authors: ['Other'], byIsbn: false, provider: 'Open Library' }),
  }));
  pipeline.enqueue(session.id, 'scan-0001');
  await pipeline.idle();
  const item = store.get(session.id).items[0];
  assert.equal(item.status, 'review');
  assert.ok(item.reasons.includes('weak-match'));
  assert.equal(item.fields.title, 'رياض الصالحين');
  fs.rmSync(root, { recursive: true, force: true });
});

test('a read failure marks the scan failed; an interrupted scan goes back to the queue on reopen', async () => {
  const root = temp();
  const store = new ScanStore(root);
  const session = store.create('x');
  addScan(store, session.id, root);
  const pipeline = new ScanPipeline(store, deps({ ocr: async () => { throw new Error('ocr-missing'); } }));
  pipeline.enqueue(session.id, 'scan-0001');
  await pipeline.idle();
  assert.equal(store.get(session.id).items[0].status, 'failed');

  store.updateItem(session.id, 'scan-0001', item => { item.status = 'reading'; });
  const reopened = new ScanStore(root).get(session.id);
  assert.equal(reopened.items[0].status, 'queued');
  fs.rmSync(root, { recursive: true, force: true });
});

test('different volumes of one set are not the same book', () => {
  assert.equal(sameBook({ title: 'فتح الباري', volumeNumber: '1' }, { title: 'فتح الباري', volumeNumber: '2' }), false);
  assert.equal(sameBook({ title: 'فتح الباري', volumeNumber: '2' }, { title: 'فَتْحُ البَارِي', volumeNumber: 'الثاني' }), true);
});

function fakeRepo(existing: BookItem[] = []): FilingRepo & { added: BookItemInput[]; updated: BookItemInput[] } {
  const added: BookItemInput[] = [];
  const updated: BookItemInput[] = [];
  return {
    added, updated,
    addBook: data => { added.push(data); return { ...data, id: `work-${added.length}` } as unknown as BookItem; },
    getById: id => existing.find(book => book.id === id) ?? null,
    updateBook: data => { updated.push(data); return data; },
  };
}

test('filing makes a physical book with roles, shelf, volume grouping and the chosen cover', async () => {
  const root = temp();
  const store = new ScanStore(root);
  const session = store.create('x', { room: 'غرفة', shelf: '2' });
  const item = addScan(store, session.id, root);
  const online = path.join(root, 'online.jpg');
  fs.writeFileSync(online, 'online');
  item.onlineCover = { path: online, size: { width: 500, height: 750 } };
  item.fields = { title: 'فتح الباري', authors: ['ابن حجر'], muhaqqiq: 'محب الدين الخطيب', translators: [], volumeNumber: '3', totalVolumes: 13, edition: 'الطبعة الأولى', yearLabel: '1379هـ', publisher: 'دار المعرفة' };
  item.status = 'ready';
  item.fields.others = [{ name: 'فلان', role: 'commentator' }];
  item.fields.condition = 'fair';
  item.fields.tags = ['حديث'];
  session.first = 12;
  const book = scanToBook(item, rowPlaces(session).get(item.id)!, 'cover.jpg');
  assert.equal(book.bookType, 'physical');
  assert.equal(book.seriesTitle, 'فتح الباري');
  assert.equal(book.edition, 'الطبعة الأولى - 1379هـ');
  assert.deepEqual(book.contributors, [{ name: 'محب الدين الخطيب', role: 'editor' }, { name: 'فلان', role: 'commentator' }]);
  assert.deepEqual([book.shelfNumber, book.condition, book.tags], [12, 'fair', ['حديث']]);
  assert.equal(book.room, 'غرفة');
  assert.equal(book.shelf, '2');

  const covers = path.join(root, 'covers');
  const repo = fakeRepo();
  const outcome = await fileScan(repo, item, session, covers);
  assert.equal(outcome.workId, 'work-1');
  assert.equal(fs.readFileSync(repo.added[0].coverImage!, 'utf8'), 'online');

  item.coverChoice = 'photo';
  await fileScan(repo, item, session, covers);
  assert.equal(fs.readFileSync(repo.added[1].coverImage!, 'utf8'), 'jpeg');
  fs.rmSync(root, { recursive: true, force: true });
});

test('a scan of a digital-only book adds the paper copy to it; a physical duplicate is held back', async () => {
  const root = temp();
  const store = new ScanStore(root);
  const session = store.create('x', { shelf: '5' });
  const item = addScan(store, session.id, root);
  item.fields = { title: 'The Prince' };
  item.duplicate = { workId: 'work-9', title: 'The Prince', physical: false, how: 'isbn' };
  const repo = fakeRepo([{ id: 'work-9', title: 'The Prince', bookType: 'digital', filePath: 'p.epub' } as BookItem]);
  const outcome = await fileScan(repo, item, session, path.join(root, 'covers'));
  assert.equal(outcome.workId, 'work-9');
  assert.equal(repo.added.length, 0);
  assert.equal(repo.updated[0].bookType, 'hybrid');
  assert.equal(repo.updated[0].shelf, '5');

  item.duplicate = { workId: 'work-9', title: 'The Prince', physical: true, how: 'isbn' };
  assert.equal((await fileScan(repo, item, session, path.join(root, 'covers'))).error, 'duplicate');
  item.keepDuplicate = true;
  assert.equal((await fileScan(repo, item, session, path.join(root, 'covers'))).added, true);
  fs.rmSync(root, { recursive: true, force: true });
});

test('digital copies: Shamela for Arabic, open Internet Archive items and Gutenberg for English', async () => {
  const asked: string[] = [];
  const getJson = async <T,>(url: string): Promise<T | null> => {
    asked.push(url);
    if (url.includes('advancedsearch')) return { response: { docs: [{ identifier: 'prince00mach', title: 'The Prince', creator: 'Machiavelli', year: '1910', format: ['Text PDF', 'EPUB'] }, { identifier: 'zzz', title: 'Unrelated Cookbook', format: ['EPUB'] }] } } as T;
    if (url.includes('gutendex')) return { results: [{ id: 1232, title: 'The Prince', authors: [{ name: 'Machiavelli, Niccolò' }], formats: { 'application/epub+zip': 'https://www.gutenberg.org/ebooks/1232.epub3.images' } }] } as T;
    if (url.includes('/metadata/')) return { files: [{ name: 'prince.pdf', format: 'Text PDF' }, { name: 'prince.epub', format: 'EPUB' }] } as T;
    return null;
  };
  const english = await findDigitalCopies({ title: 'The Prince', authors: ['Niccolò Machiavelli'] }, { shamela: () => [], getJson });
  assert.deepEqual(english.map(candidate => candidate.provider).sort(), ['gutenberg', 'internetarchive']);
  assert.ok(asked[0].includes('-collection%3Ainlibrary'), 'lending-only items are excluded');
  assert.deepEqual(await archiveFileUrl('prince00mach', getJson), { url: 'https://archive.org/download/prince00mach/prince.epub', format: 'EPUB' });
  assert.equal(await archiveFileUrl('../etc', getJson), null);

  const arabic = await findDigitalCopies({ title: 'رياض الصالحين', authors: ['النووي'] }, { shamela: () => [{ id: 7, title: 'رياض الصالحين', author: 'النووي', volumes: 1, pages: 500 }], getJson: async () => null });
  assert.equal(arabic[0].provider, 'shamela');
  assert.equal(arabic[0].shamelaId, 7);
});

test('KEY-629: with Gemini on, its reading replaces OCR; when it fails, OCR reads and the reason is kept', async () => {
  const root = temp();
  const store = new ScanStore(root);
  const session = store.create('Gemini');
  store.update(session.id, current => { current.vision = true; });
  addScan(store, session.id, root, 'scan-0001');
  addScan(store, session.id, root, 'scan-0002');
  let ocrCalls = 0;
  const pipeline = new ScanPipeline(store, deps({
    ocr: async () => { ocrCalls++; return { lines: lines(['رياض الصالحين', 90], ['للإمام النووي', 30]), engine: 'test' }; },
    vision: async photo => {
      if (photo.endsWith('scan-0002.jpg')) throw new Error('HTTP 429: quota');
      return { title: 'رياض الصالحين', authors: ['النووي'], muhaqqiq: 'شعيب الأرنؤوط', yearLabel: '١٤١٩هـ' };
    },
    visionErrorCode: () => 'provider-quota',
  }), undefined, 1);
  pipeline.enqueue(session.id, 'scan-0001');
  pipeline.enqueue(session.id, 'scan-0002');
  await pipeline.idle();
  const [byGemini, byOcr] = store.get(session.id).items;
  assert.equal(byGemini.readBy, 'gemini');
  assert.equal(byGemini.fields.muhaqqiq, 'شعيب الأرنؤوط');
  assert.equal(byGemini.status, 'ready', byGemini.reasons.join());
  assert.equal(byGemini.visionError, undefined);
  assert.equal(byOcr.readBy, 'ocr');
  assert.equal(byOcr.visionError, 'provider-quota');
  assert.equal(byOcr.fields.title, 'رياض الصالحين');
  assert.equal(ocrCalls, 1, 'OCR ran only for the cover Gemini could not read');

  // With Gemini off for the batch, it is never called.
  store.update(session.id, current => { current.vision = false; });
  let called = false;
  const off = new ScanPipeline(store, deps({ vision: async () => { called = true; return {}; } }));
  store.updateItem(session.id, 'scan-0001', item => { item.status = 'queued'; });
  off.enqueue(session.id, 'scan-0001');
  await off.idle();
  assert.equal(called, false);
  assert.equal(store.get(session.id).items[0].readBy, 'ocr');
  fs.rmSync(root, { recursive: true, force: true });
});

test('KEY-854: the list to go on with, a removed book that is not read any more, and lists that are let go after a month', async () => {
  const root = temp(), store = new ScanStore(root);
  const done = store.create('done'), now = store.create('now');
  store.update(done.id, session => { session.row = 0; });
  addScan(store, done.id, root, 'scan-0001').status = 'filed';
  assert.equal(store.current()?.id, now.id, 'an empty list is used again');
  addScan(store, done.id, root, 'scan-0002');
  assert.equal(store.current()?.id, done.id, 'a book that waits comes first');
  store.updateItem(done.id, 'scan-0002', item => { item.fresh = true; });
  const pipeline = new ScanPipeline(store, deps());
  pipeline.resume(done.id);
  await pipeline.idle();
  assert.equal(store.get(done.id).items[1].status, 'queued', 'a photo that is not cut out yet waits');
  store.updateItem(done.id, 'scan-0002', item => { item.fresh = undefined; });
  pipeline.enqueue(done.id, 'scan-0002');
  store.updateItem(done.id, 'scan-0002', item => { item.status = 'skipped'; });
  await pipeline.idle();
  assert.equal(store.get(done.id).items[1].status, 'skipped');
  store.tidy();
  assert.equal(store.list().length, 2);
  store.tidy(Date.now() + 31 * 86_400_000);
  assert.deepEqual(store.list().map(session => session.id), [now.id]);
  fs.rmSync(root, { recursive: true, force: true });
});

test('KEY-854: only a digital copy that is surely the same book comes by itself', () => {
  const copy = (title: string, author?: string, provider: 'shamela' | 'gutenberg' = 'gutenberg') => ({ id: title, provider, providerName: provider, title, author, score: 1 });
  assert.equal(surestCopy([copy('The Prince of Tides', 'Pat Conroy'), copy('The Prince', 'Machiavelli, Niccolò')], { title: 'The Prince', authors: ['Niccolò Machiavelli'] })?.title, 'The Prince');
  assert.equal(surestCopy([copy('The Prince', 'Someone Else')], { title: 'The Prince', authors: ['Niccolò Machiavelli'] }), undefined);
  assert.equal(surestCopy([copy('رياض الصالحين', 'An-Nawawi')], { title: 'رياض الصالحين', authors: ['النووي'] })?.title, 'رياض الصالحين', 'names in two scripts cannot be compared');
  assert.equal(surestCopy([copy('فتح الباري')], { title: 'فتح الباري', volumeNumber: '3' }), undefined, 'a file from elsewhere may be another volume');
  assert.ok(surestCopy([copy('فتح الباري', undefined, 'shamela')], { title: 'فتح الباري', volumeNumber: '3' }));
});
