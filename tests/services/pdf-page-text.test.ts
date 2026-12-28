import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isArabicBackwards, isReadableText, normalizeDocxPdfTextContent, pageContentText, pdfPageText, plainLetters } from '../../src/shared/utils/pdf-page-text';

const at = (str: string, x: number, y: number, width: number, size = 12) => ({ str, transform: [size, 0, 0, size, x, y], width, height: size });

test('KEY-504: words drawn twice are read once, also word by word', () => {
  assert.equal(pdfPageText([at('المعيار', 60, 100, 30), at('المعيار', 60, 100, 30), at(' ', 58, 100, 2), at(' ', 58, 100, 2), at('رقم', 40, 100, 18), at('رقم', 40.3, 100, 18)]), 'المعيار رقم');
  // The same word twice in a line, in two places, stays.
  assert.equal(pdfPageText([at('بيت', 60, 100, 20), at(' ', 58, 100, 2), at('بيت', 36, 100, 20)]), 'بيت بيت');
  assert.equal(pdfPageText([at('very ', 10, 100, 22), at('very', 32, 100, 20)]), 'very very');
});

test('KEY-504: vowel marks drawn off the line stay in their word', () => {
  const text = pdfPageText([at('ت الحقيقة', 20, 100, 60), at('َ', 80, 98.9, 0), at('وبد', 80, 100, 20), at('سطر آخر', 40, 80, 40)]);
  assert.equal(text.split('\n').length, 2);
  assert.equal(text.split('\n')[0].replace(/\p{M}/gu, ''), 'وبدت الحقيقة');
});

test('KEY-504: letters drawn one by one get the spaces their gaps show', () => {
  const letters = [at('ﻗ', 50, 100, 5), at('ﺎ', 45, 100, 5), at('ل', 40, 100, 5), at('ﻟ', 31, 100, 5), at('ه', 26, 100, 5)];
  assert.equal(plainLetters(pdfPageText(letters)), 'قال له');
  assert.equal(pdfPageText([at('two', 10, 50, 20), at('words', 36, 50, 30)]), 'two words');
  assert.equal(pdfPageText([at('kern', 10, 50, 20), at('ed', 30.6, 50, 10)]), 'kerned');
});

test('KEY-504: text with its letters backwards, and text that means nothing, are noticed', () => {
  const right = 'قال المصنف في الكتاب والسنة إن الإسلام هو الدين الحق بالدليل'.repeat(10);
  const wrong = [...right].reverse().join('');
  assert.equal(plainLetters('لد\uffef \uffef'), 'لدى \uffef');
  assert.equal(isArabicBackwards([right]), false);
  assert.equal(isArabicBackwards([wrong]), true);
  assert.equal(isArabicBackwards(['Only English text. '.repeat(50)]), false);
  assert.equal(isReadableText('قال'), true);
  assert.equal(isReadableText('\u0000\u0002\u0007a\u0003'), false);
  assert.equal(isReadableText(''), false);
});

test('KEY-885: the sign of the name alone is «لله» where the page draws «ا» before it, and «الله» elsewhere', () => {
  assert.equal(plainLetters('الحمد ﷲ رب العالمين، وﷲ الأمر، بسم اﷲ وباﷲ'), 'الحمد لله رب العالمين، ولله الأمر، بسم الله وبالله');
  assert.equal(plainLetters('الحمد ﷲ', 'بسم ﺍﷲ'), 'الحمد لله');
  assert.equal(plainLetters('قال رسول ﷲ'), 'قال رسول الله');
  const docx = normalizeDocxPdfTextContent({ items: [at('ﷲ', 40, 100, 10), at(' ', 50, 100, 3), at('الحمد', 53, 100, 25), at('ﷲ', 40, 80, 10), at('ﺍ', 50, 80, 3), at(' ', 53, 80, 3), at('بسم', 56, 80, 20)] }).items as unknown as { str: string }[];
  assert.equal(docx.map(item => item.str).join(''), 'الحمد للهبسم الله', 'two lines');
});

test('KEY-884: a last letter drawn a little lower stays in its word', () => {
  // 20 px (15 pt) text as Chromium saves it: «ئ» 0.83 pt and «ر» 0.42 pt lower than the rest of the line.
  const line = [
    at('ر', 20, 99.58, 5, 15), at('السطو', 25, 100, 30, 15), at(' ', 55, 100, 4, 15), at('يقرأ', 59, 100, 18, 15), at(' ', 77, 100, 4, 15), at('ئ', 81, 99.17, 9, 15), at('القار', 90, 100, 26, 15),
  ];
  assert.equal(pdfPageText(line), 'القارئ يقرأ السطور');
  // Also when the line begins with it, and what comes next does not touch it.
  assert.equal(pdfPageText([...line, at('أول', 125, 100, 14, 15)]), 'أول القارئ يقرأ السطور');
  assert.equal(pageContentText({ items: [...line, { type: 'beginMarkedContent' }] }), 'القارئ يقرأ السطور');
  const docx = normalizeDocxPdfTextContent({ items: line.map(item => ({ ...item, fontName: 'f' })) }).items as unknown as { str: string }[];
  assert.equal(docx.map(item => item.str).join(''), 'القارئ يقرأ السطور');
});

test('KEY-884: a raised number of a footnote, a lowered one and a line that leans still stand as before', () => {
  assert.equal(pdfPageText([at('كما ورد', 30, 100, 40, 15), at('(1)', 20, 105, 10, 8)]).split('\n').length, 2);
  assert.equal(pdfPageText([at('as he said', 20, 100, 50, 15), at('1', 70, 105.2, 4, 8), at(' and went', 74, 100, 40, 15)]), 'as he said and went\n1');
  assert.equal(pdfPageText([at('H', 20, 100, 8), at('2', 28, 98, 4, 7), at('O', 32, 100, 8)]), 'H O\n2');
  // Close in height but apart on the line: two columns that are set a little differently.
  assert.equal(pdfPageText([at('left column', 20, 100, 60), at('right column', 200, 99.4, 60)]), 'left column\nright column');
});
