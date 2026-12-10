import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { lookupForms, readableWord, wordAround } from '../../src/shared/word-at-point';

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
