import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { deckDisplayName } from '../../src/shared/deck-display-name';
import { translations } from '../../src/renderer/translations';

// KEY-707 walk-through fixes.
test('the default deck shows in the interface language until the user renames it', () => {
  for (const lang of ['ar', 'en'] as const) {
    const label = translations[lang].highlightCardDefaultDeck;
    assert.equal(deckDisplayName({ id: 'memorization', name: 'Memorization' }, label), label);
    assert.equal(deckDisplayName({ id: 'memorization', name: 'حفظي' }, label), 'حفظي', 'a renamed default deck keeps its name');
    assert.equal(deckDisplayName({ id: 'other', name: 'Memorization' }, label), 'Memorization');
  }
  assert.equal(translations.ar.highlightCardDefaultDeck, 'الحفظ والمراجعة');
});

test('empty fields follow the page direction, so Arabic placeholders start on the right', () => {
  const css = fs.readFileSync('src/renderer/app/globals.css', 'utf8');
  assert.match(css, /input\[dir="auto"\]:placeholder-shown,\s*textarea\[dir="auto"\]:placeholder-shown\s*\{\s*direction: inherit;/u);
});

test('new texts exist in both languages', () => {
  for (const key of ['bayanNotSetUp', 'notesNoneYetTitle', 'notesNoneYetDesc'] as const) {
    assert.ok(translations.ar[key] && /[\u0600-\u06FF]/u.test(translations.ar[key]), key);
    assert.ok(translations.en[key] && !/[\u0600-\u06FF]/u.test(translations.en[key]), key);
  }
});
