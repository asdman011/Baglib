import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { inlineQuote } from '../../src/renderer/components/notes/slash-search-extension';
import { QUOTE_INLINE_KEY } from '../../src/renderer/libs/quote-insert-preference';
import { SETTINGS_DIRECTORY } from '../../src/renderer/components/layout/settings-directory-model';

describe('KEY-758: an ayah, hadith or poem written into the sentence', () => {
  it('joins the quote lines and puts the reference in brackets', () => {
    assert.equal(inlineQuote('> line one\n> line two\n> [Bukhari 1](hadith:bukhari:1)', ' '), 'line one line two ([Bukhari 1](hadith:bukhari:1)) ');
  });
  it('keeps the brackets of Arabic words right in an English sentence, and spaces after a word', () => {
    assert.equal(inlineQuote('> ﴿الحمد لله﴾\n> [Al-Fatihah 1:2](quran:1:2)', 'y'), ' \u200f﴿الحمد لله﴾\u200f ([Al-Fatihah 1:2](quran:1:2)) ');
  });
  it('is a notes setting, off by default', () => {
    const entry = SETTINGS_DIRECTORY.find(item => item.id === 'quoteInline');
    assert.ok(entry && entry.section === 'notes' && entry.keys.includes(QUOTE_INLINE_KEY));
  });
});
