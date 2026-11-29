import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isArabicBackwards, isReadableText, pdfPageText, plainLetters } from '../../src/shared/utils/pdf-page-text';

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
