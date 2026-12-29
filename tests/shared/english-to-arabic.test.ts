import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankEnglishToArabic } from '../../src/shared/english-to-arabic';

const rows = [
  { word: 'بغشة', text: 'بغشة bagša light rain shower' },
  { word: 'نور', text: 'نور nūr pl. انوار anwār light; ray of light, light beam; brightness' },
  { word: 'برق', text: 'برق baraqa u to shine\nبرقت السماء there was lightning' },
  { word: 'صبر', text: 'صبر ṣabr patience, forbearance' },
];

test('SEA-08: words that mean it come first, then those in whose explanation it stands', () => {
  const found = rankEnglishToArabic(rows, 'Light');
  assert.deepEqual(found.map(item => [item.word, item.means]), [['نور', true], ['بغشة', false]]);
  assert.equal(found[0].meaning.startsWith('light, ray of light'), true);
});

test('SEA-08: the page numbers of the printed book are not shown', () => {
  assert.equal(rankEnglishToArabic([{ word: 'لهب', text: 'لهب lahab to excite, light, stir 879 up' }], 'light')[0].meaning, 'light, stir up');
});

test('SEA-08: only whole words count, and Arabic or a single letter gives no list', () => {
  assert.equal(rankEnglishToArabic(rows, 'light').some(item => item.word === 'برق'), false);
  assert.deepEqual(rankEnglishToArabic(rows, 'نور'), []);
  assert.deepEqual(rankEnglishToArabic(rows, 'a'), []);
  assert.deepEqual(rankEnglishToArabic(rows, 'c++ (x'), []);
});
