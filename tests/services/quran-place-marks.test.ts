import test from 'node:test';
import assert from 'node:assert/strict';
import { freeColor, khatmahColors, khatmahPage, parsePlaces, PLACE_COLORS } from '../../src/shared/quran-place-marks';
import { gharibMeanings, isGharibBook } from '../../src/shared/quran-gharib';

test('KEY-817: bookmarks keep their names and colours, and nothing broken is read', () => {
  const marks = parsePlaces({ own: [{ id: 'a', name: '  الحفظ\n ', color: 'green', profile: 'hafs', surah: 18, ayah: 10 }, { id: 'a', surah: 1, ayah: 1 }, { id: 'b', surah: 200, ayah: 1 }, { id: 'c', name: 'x', color: 'pink', surah: 2, ayah: 5 }], khatmah: { p: 'blue', q: 'none' } });
  assert.deepEqual(marks.own.map(item => [item.id, item.name, item.color]), [['a', 'الحفظ', 'green'], ['c', 'x', 'red']]);
  assert.deepEqual(marks.khatmah, { p: 'blue' });
  assert.deepEqual(parsePlaces(null), { own: [], khatmah: {} });
});

test('KEY-817: every khatmah has a colour of its own, and its bookmark follows what was read', () => {
  const colors = khatmahColors([{ id: 'p' }, { id: 'q' }, { id: 'r' }], { own: [], khatmah: { q: PLACE_COLORS[0] } });
  assert.equal(new Set(colors.values()).size, 3);
  assert.equal(colors.get('q'), PLACE_COLORS[0]);
  assert.equal(freeColor([PLACE_COLORS[0], PLACE_COLORS[2]]), PLACE_COLORS[1]);
  const plan = (pages: number[], startPage?: number) => ({ reads: pages.map(page => ({ page, date: '2026-12-24' })), startPage, binding: { totalPages: 604 } });
  assert.equal(khatmahPage(plan([])), 1);
  assert.equal(khatmahPage(plan([1, 2, 3, 5])), 4);
  assert.equal(khatmahPage(plan([603, 604], 603)), 1);
  assert.equal(khatmahPage(plan(Array.from({ length: 604 }, (_, index) => index + 1))), null);
});

test('KEY-817: a gharib book explains only its own words, on the right word', () => {
  const words = (text: string) => text.split(' ').map((word, index) => ({ position: index + 1, text: word }));
  const on = (book: string, ayah: string) => [...gharibMeanings(book, words(ayah))].map(([position, word]) => [position, word.meaning]);
  // The user's example: al-Fatihah 2 has two entries, and each stands on its own word.
  assert.deepEqual(on('﴿ٱلۡحَمۡدُ﴾: الثَّناءُ على اللهِ.\n﴿ٱلۡعَـٰلَمِينَ﴾: جميعِ الخلْقِ.', 'ٱلۡحَمۡدُ لِلَّهِ رَبِّ ٱلۡعَٰلَمِينَ'), [[1, 'الثَّناءُ على اللهِ.'], [4, 'جميعِ الخلْقِ.']]);
  const phrase = gharibMeanings('﴿ٱلصَّوَ ٰ⁠عِقِ﴾: جَمْعُ صاعِقَةٍ.\n﴿مُحِيطُۢ بِٱلۡكَـٰفِرِينَ﴾: لا يَفُوتونه.', words('مِّنَ ٱلصَّوَٰعِقِ حَذَرَ ٱلۡمَوۡتِۚ وَٱللَّهُ مُحِيطُۢ بِٱلۡكَٰفِرِينَ'));
  assert.deepEqual([phrase.get(2), phrase.get(7), phrase.get(1), phrase.size], [{ meaning: 'جَمْعُ صاعِقَةٍ.' }, { meaning: 'لا يَفُوتونه.', phrase: 'مُحِيطُۢ بِٱلۡكَٰفِرِينَ' }, undefined, 3]);
  assert.deepEqual(on('﴿وَمَكَرُواْ﴾: أرادوا.\n﴿وَمَكَرَ ٱللَّهُ﴾: بحَقٍّ.', 'وَمَكَرُواْ وَمَكَرَ ٱللَّهُۖ وَٱللَّهُ خَيۡرُ'), [[1, 'أرادوا.'], [2, 'بحَقٍّ.'], [3, 'بحَقٍّ.']]);
  // As-Siraj writes ordinary spelling, without the marks.
  const fatiha = 'صِرَٰطَ ٱلَّذِينَ أَنۡعَمۡتَ عَلَيۡهِمۡ غَيۡرِ ٱلۡمَغۡضُوبِ عَلَيۡهِمۡ وَلَا ٱلضَّآلِّينَ';
  assert.deepEqual(on('غَيرِ المَغضُوبِ عَلَيهِمْ: الْيَهُودِ.\nالضَّالِّينَ: النَّصَارَى.', fatiha), [[5, 'الْيَهُودِ.'], [6, 'الْيَهُودِ.'], [7, 'الْيَهُودِ.'], [9, 'النَّصَارَى.']]);
  assert.deepEqual(on('كَصَيِّبٍ: كَمَطَرٍ شَدِيدٍ.', 'أَوۡ كَصَيِّبٖ مِّنَ ٱلسَّمَآءِ'), [[2, 'كَمَطَرٍ شَدِيدٍ.']]);
  assert.deepEqual(on('الرَّقِيمِ: اللَّوْحِ.', 'أَصۡحَٰبَ ٱلۡكَهۡفِ وَٱلرَّقِيمِ كَانُواْ'), [[3, 'اللَّوْحِ.']]);
  assert.deepEqual(on('﴿كَلِمَةٞ﴾: غير موجودة', fatiha), []);
  assert.ok(isGharibBook('tafsir/519') && isGharibBook('tafsir/250') && !isGharibBook('tafsir/22'));
});
