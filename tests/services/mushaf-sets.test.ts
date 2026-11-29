import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { pageFontIndex, setProblem } from '../../src/main/services/quran/mushaf-set-check';
import { isMushafSetPart, mushafSetCompanions, mushafSetOfLayout, QURAN_MUSHAF_SETS, QURAN_UNMATCHED_LAYOUTS, type QuranMushafSet } from '../../src/shared/quran-mushaf-sets';
import { quranResourceDependencies, quranResourceGuidance } from '../../src/shared/quran-resource-guidance';
import type { QuranPack } from '../../src/shared/types/quran';

const font = (...names: string[]) => ({ files: names.map(name => ({ name, bytes: 1, type: 'font' as const })) }) as QuranPack;
const words = (change?: (row: [number, number, number, number]) => [number, number, number, number]) => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE words (id INTEGER, surah INTEGER, ayah INTEGER, word INTEGER, text TEXT)');
  const insert = db.prepare('INSERT INTO words VALUES (?,?,?,?,?)');
  let id = 0;
  for (let surah = 1; surah <= 114; surah++) for (let word = 1; word <= 4; word++) { const row: [number, number, number, number] = [++id, surah, 1, word]; const [a, b, c, d] = change ? change(row) : row; insert.run(a, b, c, d, 'ك'); }
  return db;
};
/** One surah on each page: heading, basmala, one line of four words. */
const layout = (edit?: (rows: [number, number, string, number | string, number | string, number | string][]) => void) => {
  const rows: [number, number, string, number | string, number | string, number | string][] = [];
  for (let surah = 1; surah <= 114; surah++) {
    rows.push([surah, 1, 'surah_name', '', '', surah]);
    if (surah !== 1 && surah !== 9) rows.push([surah, 2, 'basmallah', '', '', '']);
    rows.push([surah, 3, 'ayah', surah * 4 - 3, surah * 4, '']);
  }
  edit?.(rows);
  const db = new Database(':memory:');
  db.exec('CREATE TABLE pages (page_number INTEGER, line_number INTEGER, line_type TEXT, is_centered INTEGER, first_word_id INTEGER, last_word_id INTEGER, surah_number INTEGER)');
  const insert = db.prepare('INSERT INTO pages VALUES (?,?,?,0,?,?,?)');
  for (const [page, line, type, first, last, surah] of rows) insert.run(page, line, type, first, last, surah);
  return db;
};
const set: QuranMushafSet = { id: 't', layout: 'l', script: 's', font: 'f', pages: 114, lines: 15, kind: 'text' };

test('KEY-488: a set is accepted only when words, layout, headings and font all fit', () => {
  const check = (files: Partial<{ script: Database.Database; layout: Database.Database; font: QuranPack }> = {}, over: Partial<QuranMushafSet> = {}) =>
    setProblem({ ...set, ...over }, { canonical: words(), script: files.script ?? words(), layout: files.layout ?? layout(), font: files.font ?? font('a.otf') });
  assert.equal(check(), null);
  // Another word order, a missing word, or other numbering.
  assert.equal(check({ script: words(row => row[0] === 10 ? [10, row[1], row[2], 9] : row) }), 'words');
  // Words repeated (as in KFGQPC Nastaleeq, page 304), skipped, or a page missing.
  assert.equal(check({ layout: layout(rows => { rows.find(row => row[2] === 'ayah' && row[0] === 50)![3] = 195; }) }), 'layout');
  assert.equal(check({ layout: layout(rows => { rows.splice(rows.findIndex(row => row[0] === 60 && row[2] === 'ayah'), 1); }) }), 'layout');
  assert.equal(check({}, { pages: 115 }), 'layout');
  assert.equal(check({}, { lines: 2 }), 'layout');
  // Headings or basmalas left out (as in Indopak 9 lines).
  assert.equal(check({ layout: layout(rows => { rows.splice(rows.findIndex(row => row[2] === 'basmallah'), 1); }) }), 'headings');
  assert.equal(check({ layout: layout(rows => { rows.find(row => row[2] === 'surah_name')![5] = 2; }) }), 'headings');
  assert.equal(check({ font: font('a.otf', 'b.otf') }), 'font');
  assert.equal(check({ font: font('p1.woff2') }, { kind: 'page-glyphs' }), 'font');
  assert.equal(check({ font: font(...Array.from({ length: 114 }, (_, index) => `p${index + 1}.woff2`)) }, { kind: 'page-glyphs' }), null);
});

test('KEY-488: page fonts are found by their number, never by a longer one', () => {
  const pack = font('p1.woff2', 'fonts/p12.ttf', 'QCF2_P003.woff', 'p120.woff2');
  assert.deepEqual([1, 12, 3, 120, 2, 20].map(page => pageFontIndex(pack, page)), [0, 1, 2, 3, -1, -1]);
});

test('KEY-488: layouts bring their own script and font, and unmatched ones stay out', () => {
  assert.deepEqual(mushafSetCompanions('mushaf-layout/12'), ['quran-script/59', 'font/242']);
  assert.deepEqual(mushafSetCompanions('font/242'), ['quran-script/59']);
  assert.deepEqual(quranResourceDependencies(['mushaf-layout/21']).sort(), ['font/247', 'mushaf-layout/21', 'quran-script/312', 'quran-script/48']);
  assert.equal(quranResourceGuidance({ id: 'mushaf-layout/12', formats: [] }).supported, true);
  for (const id of Object.keys(QURAN_UNMATCHED_LAYOUTS)) { assert.equal(mushafSetOfLayout(id), undefined); assert.equal(isMushafSetPart(id), false); assert.ok(quranResourceGuidance({ id, formats: [] }).unmatched); }
  // Each layout appears once, and no script or font of one family is paired with another family's.
  assert.equal(new Set(QURAN_MUSHAF_SETS.map(item => item.layout)).size, QURAN_MUSHAF_SETS.length);
  const pairs = new Map<string, string>();
  for (const item of QURAN_MUSHAF_SETS) { assert.equal(pairs.get(item.script) ?? item.font, item.font); pairs.set(item.script, item.font); }
});
