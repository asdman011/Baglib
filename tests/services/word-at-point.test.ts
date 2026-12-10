import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { layerLooksVisual, lookupForms, readableWord, wordAround, wordFromPieces, type TextPiece } from '../../src/shared/word-at-point';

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
    ['ﻤﺪﻩ', 720, 740], ['حن', 732, 739], [' ', 738, 742], ['ﷲ', 742, 757], [' ', 748, 752],
    ['ﻤﺪ', 752, 766], ['حل', 761, 769], ['ﺍ', 768, 771], [' ', 770, 773], ['ﺇﻥ', 773, 783],
  ]);
  const at = (text: string) => pieces.findIndex(p => p.text === text);
  it('joins boxes of one word in right-to-left order', () => {
    assert.deepEqual(wordFromPieces(pieces, at('ﺷ'), 0)?.words, ['شرور']);
    assert.deepEqual(wordFromPieces(pieces, at('ﺮﻭﺭ'), 1)?.words, ['شرور']);
  });
  it('offers the reversed two-letter ligature reading first', () => {
    assert.deepEqual(wordFromPieces(pieces, at('حل'), 0)?.words, ['الحمد', 'احلمد']);
    assert.deepEqual(wordFromPieces(pieces, at('ﻤﺪ'), 1)?.words, ['الحمد', 'احلمد']);
    assert.deepEqual(wordFromPieces(pieces, at('ﻤﺪﻩ'), 0)?.words[0], 'نحمده');
  });
  it('reverses every run of plain letters stored right to left', () => {
    const row = line([['ﻭﺍحمل', 743, 759], [' ', 756, 759], ['ﺀ', 759, 764], ['ﺍﻟﻔﻘﻬﺎ', 762, 790], ['يف', 718, 727], [' ', 725, 729], ['ﺪﺛني', 728, 749]]);
    assert.equal(wordFromPieces(row, 0, 3)?.words[0], 'والمحدثين');
    assert.equal(wordFromPieces(row, 6, 0)?.words[0], 'والمحدثين');
    assert.equal(wordFromPieces(row, 3, 0)?.words[0], 'الفقهاء');
    // A word of plain letters only: the layer decides which reading comes first; both are offered.
    assert.deepEqual(wordFromPieces(row, 4, 0, true)?.words, ['في', 'يف']);
    assert.deepEqual(wordFromPieces(row, 4, 0, false)?.words, ['يف', 'في']);
    assert.equal(layerLooksVisual('ﺃﻋﻤﺎﻟﻨﺎ ﻭﺳﻴﺌﺎ ﺃﻧﻔﺴﻨﺎ ﻭﻧﻌﻮﺫ ﺑﺎﷲ ﻣﻦ يف'), true);
    assert.equal(layerLooksVisual('في البدء كانت الكلمة وكان النص سليما'), false);
  });
  it('stops at spaces and keeps a word inside one box as it is', () => {
    assert.deepEqual(wordFromPieces(pieces, at('ﻣﻦ'), 0)?.words, ['من']);
    assert.deepEqual(wordFromPieces(line([['Why lyrics last', 10, 120]]), 0, 5)?.words, ['lyrics']);
  });
});
