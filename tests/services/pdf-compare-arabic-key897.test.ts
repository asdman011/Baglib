import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inspectPdfFile } from '../../src/main/services/pdf-editor/inspection';
import { editionPageText } from '../../src/shared/utils/pdf-page-text';
import { editionPages } from '../../src/main/services/pdf-editor/edition-text';
import { compareEditions } from '../../src/shared/text-compare';

// KEY-897: Compare two editions joined the pieces of an Arabic line in the order they are drawn, left to right, so the words
// of every line came out backwards. Everything here is made up: small PDFs written by hand, and made-up text pieces.

const LETTERS: Record<string, string> = { A: 'ق', B: 'ا', C: 'ل', D: 'ه', E: 'ت', F: 'ع', G: 'ى', H: 'ب', I: 'م' };
const toUnicode = () => {
  const hex = (text: string) => [...text].map(letter => letter.codePointAt(0)!.toString(16).padStart(4, '0')).join('');
  const lines = Object.entries(LETTERS).map(([code, letter]) => `<${code.charCodeAt(0).toString(16)}> <${hex(letter)}>`);
  return `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Made-Up def 1 begincodespacerange <00> <FF> endcodespacerange ${lines.length} beginbfchar\n${lines.join('\n')}\nendbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
};

/** A one-page PDF; each piece is drawn on its own at its place, in the order given. */
function madeUpPdf(pieces: { text: string; x: number; y: number }[], arabic: boolean): Buffer {
  const content = pieces.map(({ text, x, y }) => `BT /F1 12 Tf ${x} ${y} Td (${text}) Tj ET`).join('\n');
  const font = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding${arabic ? ' /ToUnicode 5 0 R' : ''} >>`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>',
    font,
    `<< /Length ${toUnicode().length} >>\nstream\n${toUnicode()}\nendstream`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, at) => { offsets.push(body.length); body += `${at + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

/** Words of one Arabic line, given in reading order, drawn from the left as a PDF draws them: each word in the order of its drawn letters. */
const arabicLine = (words: string[], y: number) => words.slice().reverse().map((text, at) => ({ text: [...text].reverse().join(''), x: 100 + at * 60, y }));
const read = (codes: string) => [...codes].map(code => LETTERS[code] ?? code).join('');

test('KEY-897: an Arabic line of an edition is read right to left, in both editions alike', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'baglib-key897-'));
  try {
    // «قال الله تعالى» / «قال الله تعالى بما»: the second edition adds a word at the end of the line.
    const one = path.join(folder, 'one.pdf'), two = path.join(folder, 'two.pdf');
    writeFileSync(one, madeUpPdf(arabicLine(['ABC', 'BCCD', 'EFBCG'], 300), true));
    writeFileSync(two, madeUpPdf(arabicLine(['ABC', 'BCCD', 'EFBCG', 'HI'], 300), true));
    const [left, right] = [await inspectPdfFile(one, undefined, () => {}, undefined, editionPageText), await inspectPdfFile(two, undefined, () => {}, undefined, editionPageText)];
    assert.equal(left.pages[0].text, read('ABC BCCD EFBCG'));
    assert.equal(right.pages[0].text, read('ABC BCCD EFBCG HI'));
    const result = compareEditions(left.pages, right.pages);
    assert.deepEqual(result.hunks.map(hunk => [hunk.removed, hunk.added, hunk.before]), [['', read('HI'), read('ABC BCCD EFBCG')]]);
    // Without the reading, the same file gives its words backwards: what the dialog showed before.
    const raw = await inspectPdfFile(one, undefined, () => {});
    assert.equal(raw.pages[0].text, read('EFBCG BCCD ABC'));
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('KEY-897: an English page keeps exactly the text it had', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'baglib-key897-'));
  try {
    const file = path.join(folder, 'english.pdf');
    writeFileSync(file, madeUpPdf([{ text: 'Knowledge before', x: 100, y: 300 }, { text: 'speech and deed', x: 220, y: 300 }, { text: 'Second line', x: 100, y: 280 }], false));
    const before = await inspectPdfFile(file, undefined, () => {}), after = await inspectPdfFile(file, undefined, () => {}, undefined, editionPageText);
    assert.deepEqual(after, before);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('KEY-897: made-up pieces of an Arabic page are read in order, with the letters of their shapes', () => {
  const piece = (str: string, x: number, y = 700) => ({ str, transform: [12, 0, 0, 12, x, y], width: 30, height: 12 });
  // «ﻗﺎﻝ ﺍﷲ» drawn from the left, in the shapes of a font: «ﺍﷲ» first, then «ﻗﺎﻝ».
  const content = { items: [piece('ﺍﷲ', 100), piece('ﻗﺎﻝ', 140)] };
  const raw = 'ﺍﷲ ﻗﺎﻝ';
  assert.equal(editionPageText(raw, content), 'قال الله');
  assert.equal(editionPageText('Knowledge', { items: [piece('Knowledge', 100)] }), 'Knowledge');
});

test('an Arabic edition saved from a browser is read by the library\'s own text reader, any other is not', async () => {
  const MARK = '\n---PAGE_SPLIT_MARKER---\n';
  const asked: string[] = [];
  const edition = (producer: string, texts: string[], extracted: { text: string; numpages: number } | null) => editionPages('made-up.pdf', undefined,
    async (_file, _password, _progress, _pages, readText) => ({ pages: texts.map((text, at) => ({ page: at + 1, width: 1, height: 1, rotation: 0, blocks: [], text: readText(text, { items: [] }, { Producer: producer }) || text })) }),
    async () => { asked.push(producer); return extracted; });
  const right = [{ page: 1, text: 'تعرض الصفحات' }, { page: 2, text: 'باب القياس' }];
  const text = MARK + right.map(page => page.text).join(MARK);
  assert.deepEqual(await edition('Skia/PDF m152', ['\u0000عرض الصفحات', 'باب القياس'], { text, numpages: 2 }), right);
  assert.deepEqual(await edition('Skia/PDF m152', ['\u0000عرض الصفحات', 'باب القياس'], { text: text.slice(MARK.length), numpages: 2 }), right);
  // Nothing came back, or another number of pages: the first reading stays.
  assert.equal((await edition('Skia/PDF m152', ['عرض الصفحات'], null))[0].text, 'عرض الصفحات');
  assert.equal((await edition('Skia/PDF m152', ['عرض الصفحات'], { text, numpages: 9 }))[0].text, 'عرض الصفحات');
  asked.length = 0;
  await edition('Adobe PDF Library', ['باب القياس'], { text, numpages: 2 });
  await edition('Skia/PDF m152', ['Only English words'], { text, numpages: 2 });
  assert.deepEqual(asked, []);
});
