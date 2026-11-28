// KEY-487: reading views, word quick actions and verse window helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { adjacentVerse, floatingPosition, parseQuranReadingMode } from '../../src/renderer/components/quran/quran-reading-mode';
import { QuranReadingModes } from '../../src/renderer/components/quran/QuranReadingModes';
import { verseQuickItems } from '../../src/renderer/components/quran/QuranWordActions';
import { translations, type TranslationKey } from '../../src/renderer/translations';

const surahs = [{ number: 1, count: 7 }, { number: 2, count: 286 }];

test('an unknown saved reading view falls back to the Arabic page', () => {
  assert.equal(parseQuranReadingMode('verse'), 'verse');
  assert.equal(parseQuranReadingMode('translation'), 'translation');
  for (const value of ['arabic', 'x', null, undefined, {}]) assert.equal(parseQuranReadingMode(value), 'arabic');
});

test('previous and next verse cross surah boundaries and stop at the ends', () => {
  assert.deepEqual(adjacentVerse({ surah: 1, ayah: 3 }, 1, surahs), { surah: 1, ayah: 4 });
  assert.deepEqual(adjacentVerse({ surah: 1, ayah: 7 }, 1, surahs), { surah: 2, ayah: 1 });
  assert.deepEqual(adjacentVerse({ surah: 2, ayah: 1 }, -1, surahs), { surah: 1, ayah: 7 });
  assert.equal(adjacentVerse({ surah: 1, ayah: 1 }, -1, surahs), null);
  assert.equal(adjacentVerse({ surah: 2, ayah: 286 }, 1, surahs), null);
  assert.equal(adjacentVerse({ surah: 9, ayah: 1 }, 1, surahs), null);
});

test('the word button stays inside the window: above, below near the top, and clamped at both sides', () => {
  const size = { width: 120, height: 30 };
  const viewport = { width: 480, height: 600 };
  const middle = floatingPosition({ left: 200, right: 240, top: 300, bottom: 340 }, size, viewport);
  assert.deepEqual(middle, { left: 160, top: 266, below: false });
  assert.equal(floatingPosition({ left: 200, right: 240, top: 10, bottom: 50 }, size, viewport).below, true);
  assert.equal(floatingPosition({ left: 0, right: 20, top: 300, bottom: 340 }, size, viewport).left, 8);
  assert.equal(floatingPosition({ left: 460, right: 480, top: 300, bottom: 340 }, size, viewport).left, 352);
  const tiny = floatingPosition({ left: 0, right: 20, top: 5, bottom: 595 }, size, viewport);
  assert.ok(tiny.top >= 8 && tiny.top + size.height <= viewport.height);
});

for (const lang of ['ar', 'en'] as const) {
  const t = (key: TranslationKey) => translations[lang][key];
  test(`the view switch and quick actions are complete in ${lang}`, () => {
    const html = renderToStaticMarkup(createElement(QuranReadingModes, { mode: 'verse', onChange() {}, t }));
    for (const key of ['quranModeVerse', 'quranModeArabic', 'quranModeTranslation'] as const) assert.ok(html.includes(t(key)));
    assert.equal(html.match(/aria-checked="true"/g)?.length, 1);
    const calls: string[] = [];
    const reference = { surah: 1, ayah: 2, word: 3 };
    const actions = { bookmark: () => calls.push('save'), note: () => calls.push('note'), more: () => calls.push('more'), play: () => calls.push('play'), repeat: () => calls.push('repeat'), isBookmarked: () => false };
    const items = verseQuickItems(reference, actions, t);
    assert.deepEqual(items.map(item => item.id), ['verse-more', 'verse-play', 'verse-save', 'verse-note', 'verse-repeat']);
    for (const item of items) item.onClick?.();
    assert.deepEqual(calls, ['more', 'play', 'save', 'note', 'repeat']);
    assert.equal(items[1].label, t('quranPlayFromWord'));
    const silent = verseQuickItems({ ...reference, word: 1 }, { ...actions, play: undefined, repeat: undefined, isBookmarked: () => true }, t);
    assert.equal(silent[1].label, t('quranPlayVerse'));
    assert.deepEqual(silent.filter(item => item.disabled).map(item => item.id), ['verse-play', 'verse-save', 'verse-repeat']);
    assert.equal(silent[1].disabledReason, t('quranAudioRecitationRequired'));
  });
}
