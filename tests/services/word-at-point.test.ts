import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { lookupForms, readableWord, wordAround, wordFromPieces, type TextPiece } from '../../src/shared/word-at-point';

describe('wordAround (KEY-595)', () => {
  it('finds an Arabic word with its diacritics', () => {
    const text = 'إِلَى ٱلْإِيمَٰنِ فَتَكْفُرُونَ';
    const at = text.indexOf('يم');
    assert.equal(wordAround(text, at)?.word, 'ٱلْإِيمَٰنِ');
    assert.deepEqual(lookupForms('ٱلْإِيمَٰنِ'), ['الإيمان', 'الإيمن']);
    assert.deepEqual(lookupForms('هَٰذَا'), ['هاذا', 'هذا']);
    assert.deepEqual(lookupForms('كِتَابٌ'), ['كتاب']);
    assert.equal(readableWord('ﻭﺍحمل'), 'واحمل');
    assert.deepEqual(lookupForms('ﻭﺍحمل'), ['واحمل']);
  });
  it('takes the word when the click lands just after it', () => {
    assert.equal(wordAround('food is life', 4)?.word, 'food');
  });
  it('keeps apostrophes and hyphens inside Latin words only', () => {
    assert.equal(wordAround("they don't know", 7)?.word, "don't");
    assert.equal(wordAround('a well-known fact', 4)?.word, 'well-known');
    assert.equal(wordAround("'quoted'", 3)?.word, 'quoted');
  });
  it('returns nothing on spaces and punctuation', () => {
    assert.equal(wordAround('a , b', 2), null);
    assert.equal(wordAround('', 0), null);
  });
});

describe('wordFromPieces (KEY-595, real PDF text-layer layout)', () => {
  // Boxes as the Arabic PDF in tests/real-files lays out «إن الحمد لله نحمده ... من شرور».
  const line = (items: [string, number, number][]): TextPiece[] => items.map(([text, left, right]) => ({ text, left, right, top: 287, bottom: 300 }));
  const pieces = line([
    ['ﺮﻭﺭ', 583, 594], ['ﺷ', 595, 606], [' ', 601, 605], ['ﻣﻦ', 605, 618],
    ['ﻤﺪﻩ', 720, 740], ['نح', 732, 739], [' ', 738, 742], ['ﷲ', 742, 757], [' ', 748, 752],
    ['ﻤﺪ', 752, 766], ['لح', 761, 769], ['ﺍ', 768, 771], [' ', 770, 773], ['ﺇﻥ', 773, 783],
  ]);
  const at = (text: string) => pieces.findIndex(p => p.text === text);
  it('joins boxes of one word in right-to-left order', () => {
    assert.deepEqual(wordFromPieces(pieces, at('ﺷ'), 0)?.words, ['شرور']);
    assert.deepEqual(wordFromPieces(pieces, at('ﺮﻭﺭ'), 1)?.words, ['شرور']);
  });
  it('KEY-915: a word of joined signs is taken as it stands, with no backwards guess', () => {
    assert.deepEqual(wordFromPieces(pieces, at('لح'), 0)?.words, ['الحمد']);
    assert.deepEqual(wordFromPieces(pieces, at('ﻤﺪ'), 1)?.words, ['الحمد']);
    assert.deepEqual(wordFromPieces(pieces, at('ﻤﺪﻩ'), 0)?.words, ['نحمده']);
    const row = line([['ﻭﺍلمح', 743, 759], [' ', 756, 759], ['ﺀ', 759, 764], ['ﺍﻟﻔﻘﻬﺎ', 762, 790], ['في', 718, 727], [' ', 725, 729], ['ﺪﺛين', 728, 749]]);
    assert.deepEqual(wordFromPieces(row, 0, 3)?.words, ['والمحدثين']);
    assert.deepEqual(wordFromPieces(row, 6, 0)?.words, ['والمحدثين']);
    assert.deepEqual(wordFromPieces(row, 3, 0)?.words, ['الفقهاء']);
  });
  it('KEY-915: plain letters come as they stand; backwards only after that, for PDFs stored so', () => {
    assert.deepEqual(wordFromPieces(line([['في', 718, 727]]), 0, 0)?.words, ['في', 'يف']);
  });
  it('KEY-915: the name «الله» drawn as «ا» and its sign has one «ا»', () => {
    assert.deepEqual(wordFromPieces(line([['ﷲ', 742, 757], ['ﺍ', 757, 760]]), 0, 0)?.words, ['الله']);
  });
  it('KEY-915: the letters of a sloping font are one word, and a space or the next line ends it', () => {
    const box = (text: string, left: number, right: number, top: number): TextPiece => ({ text, left, right, top, bottom: top + 15 });
    const page = [box('ي', 120, 124, 104), box('ف', 124, 130, 100), box(' ', 118, 120, 95), box('الص', 108, 118, 97), box('ف', 104, 108, 100), box('ح', 100, 104, 104), box('ة', 96, 100, 109), box('باب', 96, 130, 122)];
    assert.equal(wordFromPieces(page, 6, 0)?.words[0], 'الصفحة');
    assert.equal(wordFromPieces(page, 3, 0)?.words[0], 'الصفحة');
    assert.equal(wordFromPieces(page, 1, 0)?.words[0], 'في');
    assert.equal(wordFromPieces(page, 7, 0)?.words[0], 'باب');
  });
  it('stops at spaces and keeps a word inside one box as it is', () => {
    assert.deepEqual(wordFromPieces(pieces, at('ﻣﻦ'), 0)?.words, ['من']);
    assert.deepEqual(wordFromPieces(line([['Why lyrics last', 10, 120]]), 0, 5)?.words, ['lyrics']);
  });
});
