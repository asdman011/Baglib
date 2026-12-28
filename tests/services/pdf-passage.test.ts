import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { pdfPageText, plainLetters, readLine } from '../../src/shared/utils/pdf-page-text';
import { pdfPassage } from '../../src/renderer/utils/pdf-passage';

/** A page of placed pieces; a range that measures them the way a browser does. */
function page(pieces: [text: string, x: number, y: number, width: number][]) {
  const { document } = parseHTML('<html><body><div class="textLayer"></div></body></html>') as unknown as { document: Document };
  const layer = document.querySelector('.textLayer')!;
  const nodes = pieces.map(([text]) => { const span = document.createElement('span'); span.append(text); layer.append(span); return span.firstChild as Text; });
  const box = (node: Node, from: number, to: number) => {
    const [text, x, y, width] = pieces[nodes.indexOf(node as Text)], letter = width / text.length;
    return { left: x + width - to * letter, width: (to - from) * letter, top: y, height: 12 };
  };
  const ruler = () => { let at: [Node, number, number]; return { setStart: (node: Node, from: number) => { at = [node, from, from]; }, setEnd: (_: Node, to: number) => { at[2] = to; }, getBoundingClientRect: () => box(...at) }; };
  Object.assign(globalThis, { document: Object.assign(document, { createRange: ruler }), NodeFilter: { SHOW_TEXT: 4 } });
  const range = (start: number, startOffset: number, end: number, endOffset: number) => ({
    startContainer: nodes[start], startOffset, endContainer: nodes[end], endOffset,
    comparePoint: (node: Node, offset: number) => { const at = nodes.indexOf(node as Text); if (at < start || (at === start && offset < startOffset)) return -1; return at > end || (at === end && offset > endOffset) ? 1 : 0; },
    toString: () => nodes.slice(start, end + 1).map((node, at) => node.data.slice(at === 0 ? startOffset : 0, at === end - start ? endOffset : undefined)).join(''),
  }) as unknown as Range;
  return { layer, range };
}

test('KEY-838: chosen words of an Arabic page drawn left to right are read in their order', () => {
  const { layer, range } = page([['ﻓﻴﻬﺎ', 10, 100, 20], [' ', 30, 100, 4], ['ﻭﺭﺩ', 34, 100, 15], [' ', 49, 100, 4], ['ﻣﺎ', 53, 100, 10], [' ', 63, 100, 4], ['ﺃﻗﺮ', 67, 100, 15], ['٤', 40, 160, 6]]);
  assert.deepEqual(pdfPassage(range(2, 0, 4, 2), layer), { text: 'ما ورد', before: 'أقر ', after: ' فيها' });
  // The choice ends inside «ما»: no letter is left out in the middle.
  assert.equal(pdfPassage(range(2, 0, 4, 1), layer)?.text, 'ما ورد');
  assert.equal(pdfPassage(range(2, 0, 2, 3), layer)?.text, 'ورد');
});

test('KEY-838: a well-made Arabic page and a Latin one keep their order', () => {
  const good = page([['قال المصنف رحمه الله', 10, 100, 120], ['في أول الكتاب', 10, 80, 100]]);
  assert.deepEqual(pdfPassage(good.range(0, 4, 0, 10), good.layer), { text: 'المصنف', before: 'قال ', after: ' رحمه الله في أول الكتاب' });
  assert.equal(pdfPassage(good.range(0, 11, 1, 6), good.layer)?.text, 'رحمه الله\nفي أول');
  const latin = page([['two words', 10, 100, 60]]);
  assert.equal(pdfPassage(latin.range(0, 0, 0, 3), latin.layer), null);
});

test('KEY-885: letters that stand together are taken as they are, between letters named by their shape too', () => {
  // «رب العالمين» as the reader's pdf.js gives it, from left to right.
  const { layer, range } = page([['ين', 10, 100, 10], ['لم', 20, 100, 8], ['ﺎ', 28, 100, 4], ['ﻌ', 32, 100, 6], ['ﻟ', 38, 100, 4], ['رب ا', 42, 100, 20]]);
  assert.equal(pdfPassage(range(0, 0, 5, 4), layer)?.text, 'رب العالمين');
});

test('KEY-885: «لله» stays «لله» in a book whose sign of the name has no first letter of its own', () => {
  const rows: Parameters<typeof page>[0] = [['ﷲ', 40, 100, 10], [' ', 50, 100, 3], ['الحمد', 53, 100, 25], ['قال', 53, 80, 15], [' ', 50, 80, 3], ['ﷲ', 40, 80, 10]];
  const alone = page(rows);
  assert.equal(pdfPassage(alone.range(0, 0, 2, 5), alone.layer)?.text, 'الحمد الله', 'nothing on the page tells how the sign is meant');
  // The rest of the page writes «الله» with its first letter before the sign.
  const book = page([...rows, ['ﺍ', 50, 60, 3], ['ﷲ', 40, 60, 10], ['رسول ', 53, 60, 25]]);
  assert.equal(pdfPassage(book.range(0, 0, 2, 5), book.layer)?.text, 'الحمد لله');
  assert.equal(pdfPassage(book.range(6, 0, 8, 5), book.layer)?.text, 'رسول الله');
});

test('KEY-838: the first letter of the name «الله» is not written twice', () => {
  assert.equal(plainLetters('ﻋﺒﺪ ﺍﷲ'), 'عبد الله');
  assert.equal(plainLetters('ﷲ'), 'الله');
  assert.equal(plainLetters('نعوذ باالله ثم قال واالله، يا الله وياالله'), 'نعوذ بالله ثم قال والله، يا الله وياالله');
});

test('KEY-838: a line says which pieces stand apart by a gap only', () => {
  const at = (str: string, x: number, width: number) => ({ str, x, width, size: 12 });
  assert.deepEqual(readLine([at('ه', 26, 5), at('ﻟ', 31, 5), at('ل', 40, 5)], true).map(({ piece, apart }) => (apart ? ' ' : '') + piece.str), ['ل', ' ﻟ', 'ه']);
  assert.equal(pdfPageText([{ str: 'two', transform: [12, 0, 0, 12, 10, 50], width: 20 }, { str: 'words', transform: [12, 0, 0, 12, 36, 50], width: 30 }]), 'two words');
});
