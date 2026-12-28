// KEY-885: an Arabic font that draws two letters as one sign is read with the letters in their order.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { pageContentText } from '../../src/shared/utils/pdf-page-text';

const require = createRequire(path.resolve('package.json'));
const { withLetterOrder, MARK } = require('./scripts/pdfjs-letter-order.js') as { withLetterOrder: (source: string) => string; MARK: string };
const folder = mkdtempSync(path.join(os.tmpdir(), 'baglib-letter-order-'));
after(() => rmSync(folder, { recursive: true, force: true }));

/** A page as Chromium and Word save it: the signs of each line from left to right, and what each sign stands for. */
function pdf(lines: string[][], drawing?: (code: (sign: string) => string) => string): Uint8Array {
  const signs = [...new Set(lines.flat())], code = (sign: string) => (33 + signs.indexOf(sign)).toString(16).padStart(2, '0');
  const hex = (text: string) => [...text].map(letter => letter.codePointAt(0)!.toString(16).padStart(4, '0')).join('');
  const drawn = drawing?.(code) ?? `BT /F1 20 Tf ${lines.map((line, at) => `1 0 0 1 40 ${700 - at * 40} Tm <${line.map(code).join('')}> Tj`).join(' ')} ET`;
  const map = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def /CMapType 2 def 1 begincodespacerange <00> <ff> endcodespacerange ${signs.length} beginbfchar ${signs.map(sign => `<${code(sign)}> <${hex(sign)}>`).join(' ')} endbfchar endcmap end end`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${drawn.length} >>\nstream\n${drawn}\nendstream`,
    `<< /Type /Font /Subtype /TrueType /BaseFont /ABCDEF+Arabic /FirstChar 33 /LastChar ${32 + signs.length} /Widths [${signs.map(() => 500).join(' ')}] /Encoding /WinAnsiEncoding /ToUnicode 6 0 R >>`,
    `<< /Length ${map.length} >>\nstream\n${map}\nendstream`,
  ];
  let file = '%PDF-1.4\n';
  const places = objects.map((object, at) => { const place = file.length; file += `${at + 1} 0 obj\n${object}\nendobj\n`; return place; });
  const table = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map(place => `${String(place).padStart(10, '0')} 00000 n \n`).join('')}trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`;
  return new Uint8Array(Buffer.from(file, 'latin1'));
}

/** The text of the page as the reader takes it. */
async function read(file: Uint8Array): Promise<string[]> {
  const worker = path.join(folder, 'worker.mjs');
  writeFileSync(worker, withLetterOrder(readFileSync('node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', 'utf8')));
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const before = pdfjs.GlobalWorkerOptions.workerSrc;
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(worker).href;
  try {
    const loading = pdfjs.getDocument({ data: file, verbosity: 0 });
    const content = await (await (await loading.promise).getPage(1)).getTextContent();
    await loading.destroy();
    return pageContentText(content).split('\n');
  } finally { pdfjs.GlobalWorkerOptions.workerSrc = before; }
}

test('the words of the page keep their letters: «العالمين», «وغيرهما», «كما هي في»', async () => {
  assert.deepEqual(await read(pdf([
    ['ين', 'لم', 'ﺎ', 'ﻌ', 'ﻟ', 'ا', ' ', 'ب', 'ر'],
    ['ﺎ', 'هم', 'ير', 'ﻏ', 'و'],
    ['في', ' ', 'هي', ' ', 'ﺎ', 'ﻤ', 'ﻛ'],
    ['س', 'ﺎ', 'ﻴ', 'ﻘ', 'ﻟ', 'ا', ' ', 'ب', 'با'],
    ['fi', 'n', 'e', ' ', '1', '2'],
  ])), ['رب العالمين', 'وغيرهما', 'كما هي في', 'باب القياس', 'fine 12']);
});

test('KEY-908: what a browser writes beside the signs of a letter is read, not the signs', async () => {
  const said = (text: string) => `/Span <</ActualText <FEFF${[...text].map(letter => letter.codePointAt(0)!.toString(16).padStart(4, '0')).join('')}>>> BDC`;
  // «قَالَ» and «بِهِ»: each mark is drawn first and at its own height, by a sign without a name (here «x»), then the letter.
  const letter = (code: (sign: string) => string, at: number, mark: number, text: string) => `${said(text)} 1 0 0 1 ${at + 2} ${700 + mark} Tm <${code('x')}> Tj 1 0 0 1 ${at} 700 Tm <${code('y')}> Tj EMC`;
  const page = pdf([['x', 'y', ' ', 'ﺎ', 'z']], code => `BT /F1 20 Tf ${letter(code, 40, -4, 'هِ')} ${letter(code, 50, -5, 'بِ')} <${code(' ')}> Tj ${letter(code, 70, 6, 'لَ')} 1 0 0 1 80 700 Tm <${code('ﺎ')}> Tj ${letter(code, 90, 7, 'قَ')} /Span <</ActualText <FEFF0041>>> BDC 1 0 0 1 40 600 Tm <${code('z')}> Tj EMC ET`);
  // Only Arabic letters are taken so: «z», said to be «A», stays as it was.
  assert.deepEqual(await read(page), ['قَالَ بِهِ', 'z']);
});

test('the reader\'s own copy of pdf.js is made this way, and a pdf.js that has changed stops the build', () => {
  const source = readFileSync('node_modules/pdfjs-dist/build/pdf.worker.mjs', 'utf8');
  assert.match(withLetterOrder(source), /const glyphUnicode = baglibDrawnOrder\(glyph\.unicode\);/);
  assert.throws(() => withLetterOrder('export {}'), /pdf\.js has changed/);
  const script = readFileSync('scripts/copy-pdfjs-assets.js', 'utf8');
  assert.match(script, /withLetterOrder\(fs\.readFileSync\(srcWorker/);
  assert.match(script, /startsWith\(MARK\)/, 'a copy made earlier is made again');
  assert.ok(MARK.startsWith('/*'));
});

test('KEY-908: the reader for the search is made by every main build, that of npm run dev too', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync('scripts/build-modesty-engine.mjs', 'utf8'), /import\('\.\/build-pdf-text-reader\.js'\)/);
  assert.match(readFileSync('tsup.config.ts', 'utf8'), /onSuccess: '[^']*build-modesty-engine\.mjs/);
  assert.match(JSON.parse(readFileSync('package.json', 'utf8')).scripts['dev:electron'], /build-modesty-engine\.mjs/);
});
