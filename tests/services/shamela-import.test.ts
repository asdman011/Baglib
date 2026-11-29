import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { lz4, luceneDocuments } from '../../src/main/services/dictionary/lucene-stored-fields';
import { bookEntries, cleanHeading, findShamela, personNames, readShamelaBook, shamelaLibrary, writeStarDict } from '../../src/main/services/dictionary/shamela-import';
import { StarDictReader } from '../../src/main/services/dictionary/stardict-reader';

const vint = (value: number): Buffer => { const out: number[] = []; let left = value; while (left > 127) { out.push((left & 127) | 128); left = Math.floor(left / 128); } out.push(left); return Buffer.from(out); };
const string = (text: string) => { const data = Buffer.from(text, 'utf8'); return Buffer.concat([vint(data.length), data]); };
const be = (value: number) => { const out = Buffer.alloc(4); out.writeUInt32BE(value >>> 0); return out; };
const header = (codec: string) => Buffer.concat([be(0x3fd76c17), string(codec), be(1), Buffer.alloc(16, 7), Buffer.from([0])]);
const footer = Buffer.concat([be(~0x3fd76c17), Buffer.alloc(12)]);
const literals = (data: Buffer) => { const out: number[] = [Math.min(15, data.length) << 4]; if (data.length >= 15) { let left = data.length - 15; while (left >= 255) { out.push(255); left -= 255; } out.push(left); } return Buffer.concat([Buffer.from(out), data]); };

/** A one-segment index with stored fields, in the fast (LZ4) or compact (deflate) mode. */
function index(directory: string, documents: { id: string; body: string }[], high: boolean, deleted: number[] = []) {
  const docs = documents.map(document => Buffer.concat([vint(0 << 3), string(document.id), vint(1 << 3), string(document.body), vint((2 << 3) | 2), vint(6)]));
  const text = Buffer.concat(docs);
  const dictionary = text.subarray(0, 10);
  const rest = text.subarray(10);
  const pieces = high
    ? Buffer.concat([vint(10), vint(rest.length), ...[[dictionary, undefined], [rest, dictionary]].map(([piece, dict]) => { const data = zlib.deflateRawSync(piece as Buffer, { dictionary: dict as Buffer | undefined }); return Buffer.concat([vint(data.length), data]); })])
    : Buffer.concat([vint(10), vint(rest.length), vint(literals(dictionary).length), vint(literals(rest).length), literals(dictionary), literals(rest)]);
  const lengths = Buffer.concat([Buffer.from([16]), ...docs.map(doc => { const out = Buffer.alloc(2); out.writeUInt16LE(doc.length); return out; })]);
  writeFileSync(path.join(directory, '_1.fdt'), Buffer.concat([header(high ? 'Lucene90StoredFieldsHighData' : 'Lucene90StoredFieldsFastData'), vint(0), vint(documents.length << 2), Buffer.from([0]), vint(3), lengths, pieces, footer]));
  const field = (name: string, number: number) => Buffer.concat([string(name), vint(number), Buffer.from([0, 0, 0, 0]), Buffer.alloc(8, 255), vint(0), vint(0), vint(0), Buffer.from([0, 0])]);
  writeFileSync(path.join(directory, '_1.fnm'), Buffer.concat([header('Lucene94FieldInfos'), vint(3), field('id', 0), field('body', 1), field('number', 2), footer]));
  writeFileSync(path.join(directory, '_1.si'), header('Lucene99SegmentInfo'));
  writeFileSync(path.join(directory, 'segments_2'), Buffer.concat([header('segments'), string('_1')]));
  if (deleted.length) { const bits = Buffer.alloc(8, 255); for (const id of deleted) bits[id >> 3] &= ~(1 << (id & 7)); writeFileSync(path.join(directory, '_1_1.liv'), Buffer.concat([header('Lucene90LiveDocs'), bits, footer])); }
}

test('KEY-233: stored documents are read in both compression modes, without the deleted ones', () => {
  for (const high of [false, true]) {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'baglib-lucene-'));
    try {
      index(directory, [{ id: '1-1', body: 'سير أعلام النبلاء' }, { id: '1-2', body: 'deleted' }, { id: '1-3', body: 'x'.repeat(700) }], high, [1]);
      assert.deepEqual([...luceneDocuments(directory)], [{ id: '1-1', body: 'سير أعلام النبلاء', number: 3 }, { id: '1-3', body: 'x'.repeat(700), number: 3 }]);
      assert.deepEqual([...luceneDocuments(directory, new Set(['id']))], [{ id: '1-1' }, { id: '1-3' }]);
      writeFileSync(path.join(directory, '_1.fdt'), header('Lucene80StoredFieldsFastData'));
      assert.throws(() => [...luceneDocuments(directory)], /lucene-unsupported/);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
  // A match that overlaps itself, and a broken block.
  const out = Buffer.alloc(9);
  lz4(Buffer.from([0x13, 0x61, 1, 0, 0x10, 0x62]), out, 0, 9);
  assert.equal(out.toString(), 'aaaaaaaab');
  assert.throws(() => lz4(Buffer.from([0x10, 0x61, 9, 0]), Buffer.alloc(8), 0, 8), /lucene-invalid/);
});

test('KEY-233: headings become names a person is looked up by', () => {
  assert.equal(cleanHeading('١٢٣ - سعيد بن المسيب بن حزن القرشي * (ع)'.replace(' *', '')), 'سعيد بن المسيب بن حزن القرشي');
  assert.equal(cleanHeading('<span>45- مالك بن أنس:</span>'), 'مالك بن أنس');
  assert.deepEqual(personNames('سعيد بن المسيب بن حزن القرشي'), ['سعيد بن المسيب بن حزن القرشي', 'سعيد بن المسيب', 'سعيد بن المسيب بن حزن']);
  assert.ok(personNames('الشافعي محمد بن إدريس').includes('الشافعي'));
  assert.ok(personNames('أبو عبد الله البخاري محمد بن إسماعيل بن إبراهيم').includes('البخاري'));
  assert.ok(personNames('ابن حزم علي بن أحمد').includes('ابن حزم'));
  // A title of honour alone never stands for a person.
  assert.ok(!personNames('الإمام الشافعي').includes('الإمام'));
});

test('KEY-233: each heading keeps its own text, across pages and when two share a page', () => {
  const names = new Map([[1, '١ - مالك بن أنس (ع)'], [2, '٢ - نافع مولى ابن عمر'], [3, '٣ - أيوب']]);
  const pages = new Map([
    [10, 'قبل\r<span data-type="title" id=toc-1>مالك بن أنس</span>\r(ع)\rإمام دار الهجرة، ولد سنة ثلاث وتسعين بالمدينة'],
    [11, 'وتوفي سنة تسع وسبعين ومائة\r<span data-type=\'title\' id="toc-2">نافع</span>\rمن كبار التابعين، روى عن ابن عمر وعائشة'],
    [12, '<span id=toc-3>أيوب</span> قصير'],
  ]);
  const cites = new Map([[10, 'سير، ج 8، ص 48'], [11, 'سير، ج 8، ص 49']]);
  const entries = bookEntries([{ id: 2, page: 11 }, { id: 1, page: 10 }, { id: 3, page: 12 }], names, pages, cites, true);
  assert.deepEqual(entries.map(entry => [entry.heading, entry.cite]), [['مالك بن أنس', 'سير، ج 8، ص 48'], ['نافع مولى ابن عمر', 'سير، ج 8، ص 49']]);
  assert.equal(entries[0].text, 'إمام دار الهجرة، ولد سنة ثلاث وتسعين بالمدينة\nوتوفي سنة تسع وسبعين ومائة');
  assert.ok(!entries[1].text.includes('<'));
});

test('KEY-233: the dictionary files read back, and a shared name lists its people', async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'baglib-shamela-dict-'));
  try {
    const entries = [
      { heading: 'مالك بن أنس', names: ['مالك بن أنس', 'مالك'], text: 'إمام دار الهجرة', cite: 'سير، ج 8' },
      { heading: 'مالك بن دينار', names: ['مالك بن دينار', 'مالك'], text: 'الزاهد', cite: 'سير، ج 5' },
    ];
    const { ifo, words } = writeStarDict(directory, 'book', 'سير', entries);
    assert.equal(words, 3);
    const reader = new StarDictReader();
    await reader.loadFromFiles(ifo);
    const read = async (word: string) => reader.readDefinition(reader.lookup(word)!);
    assert.equal(await read('مالك بن أنس'), 'مالك بن أنس\n\nإمام دار الهجرة\n\n— سير، ج 8');
    assert.match(await read('مالك'), /مالك بن أنس — سير، ج 8\n• مالك بن دينار/u);
    // So many people share this name that the list would not help.
    const many = writeStarDict(directory, 'many', 'm', Array.from({ length: 40 }, (_, i) => ({ heading: `محمد ${i}`, names: [`محمد ${i}`, 'محمد'], text: 'ن', cite: '' })));
    assert.equal(many.words, 40);
    assert.match(readFileSync(ifo, 'utf8'), /wordcount=3/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

const real = process.platform === 'win32' ? findShamela() : null;
const siyar = real ? shamelaLibrary(real).books.find(book => /سير أعلام النبلاء/u.test(book.title)) : undefined;
test('KEY-233: the user\'s own Shamela library gives whole biographies', { skip: !real || !siyar, timeout: 60000 }, async () => {
  const before = existsSync(path.join(real!, 'master.db'));
  const entries = await readShamelaBook(real!, siyar!.id, siyar!.title, true);
  assert.ok(entries.length > 5000, String(entries.length));
  const saeed = entries.find(entry => entry.names.includes('سعيد بن المسيب'));
  assert.ok(saeed && saeed.text.length > 3000);
  assert.match(saeed.cite, /^سير أعلام النبلاء.*، ج \d+، ص \d+$/u);
  assert.ok(entries.every(entry => !/<span|data-type/u.test(entry.text)));
  assert.equal(before, true);
});
