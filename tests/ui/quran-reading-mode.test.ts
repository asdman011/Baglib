// KEY-487: reading views, word quick actions and verse window helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { adjacentVerse, floatingPosition, parseQuranReadingMode } from '../../src/renderer/components/quran/quran-reading-mode';
import { QuranReadingModes } from '../../src/renderer/components/quran/QuranReadingModes';
import { quranAyahMenu, type AyahActions, type AyahPick } from '../../src/renderer/components/quran/quran-ayah-menu';
import { translations, type TranslationKey } from '../../src/renderer/translations';

const surahs = [{ number: 1, count: 7 }, { number: 2, count: 286 }];

test('a saved reading view is read back; "Books" is now Verse by verse, and an unknown one is the Mushaf', () => {
  assert.equal(parseQuranReadingMode('verse'), 'verse');
  assert.equal(parseQuranReadingMode('translation'), 'verse');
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
    for (const key of ['quranModeVerse', 'quranModeArabic'] as const) assert.ok(html.includes(t(key)));
    assert.equal(html.match(/role="radio"/g)?.length, 2);
    assert.equal(html.match(/aria-checked="true"/g)?.length, 1);
    const calls: string[] = [];
    const say = (name: string) => (pick: AyahPick, ...more: unknown[]) => { calls.push([name, `${pick.surah}:${pick.ayah}`, ...more.filter(item => typeof item === 'string' || typeof item === 'boolean')].join(' ')); };
    const actions: AyahActions = { recite: say('recite'), more: say('more'), lists: say('lists'), place: say('place'), highlight: say('highlight'), note: say('note'), comment: say('comment'), copy: say('copy'), extra: say('extra'), extras: ['word', 'plain', 'share'], isSaved: () => false, marked: () => false };
    const pick = { surah: 1, ayah: 2, word: 3, wordText: 'رَبِّ' };
    const items = quranAyahMenu(pick, actions, t);
    // The order is the same wherever the menu is opened; only a word adds its own note.
    assert.deepEqual(items.map(item => item.id), ['recite', 'verse-more', 'lists', 'place', 'highlight', 'note', 'note-word', 'comment', 'copy', 'more-actions']);
    assert.deepEqual(quranAyahMenu({ surah: 1, ayah: 2 }, actions, t).map(item => item.id), ['recite', 'verse-more', 'lists', 'place', 'highlight', 'note', 'comment', 'copy', 'more-actions']);
    assert.ok(items.length <= 10 && items.every(item => typeof item.label === 'string' && item.label));
    // QRN-17: five highlight colours stand inline on the row with no second submenu.
    assert.equal(items[4].children, undefined);
    assert.equal(items[4].swatches?.length, 5);
    for (const item of items) item.onClick?.();
    items[4].swatches![0].onPick();
    for (const item of [...items[0].children!, ...items.at(-1)!.children!]) item.onClick?.();
    assert.deepEqual(calls, ['more 1:2', 'lists 1:2', 'place 1:2', 'note 1:2', 'note 1:2 true', 'comment 1:2', 'copy 1:2', 'highlight 1:2 amber', 'recite 1:2 ayah false', 'recite 1:2 ayah true', 'recite 1:2 surah false', 'recite 1:2 juz false', 'recite 1:2 range false', 'extra 1:2 word', 'extra 1:2 plain', 'extra 1:2 share']);
    const silent = quranAyahMenu(pick, { ...actions, recite: undefined, isSaved: () => true, marked: () => true }, t);
    assert.deepEqual([silent[0].disabled, silent[0].disabledReason, silent[0].children], [true, t('quranAudioRecitationRequired'), undefined]);
    assert.equal(silent[2].label, t('quranMenuSaved'));
    assert.equal(silent[4].children, undefined);
    assert.equal(silent[5].id, 'highlight-remove');
  });
}
