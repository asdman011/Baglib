import test from 'node:test';
import assert from 'node:assert/strict';
import { alignWords } from '../../src/shared/quran-word-align';

const drawn = (text: string) => text.split(' ').map((word, index) => ({ index: index + 1, text: word }));
const spoken = (text: string) => text.split(' ').map((word, index) => ({ position: index + 1, text: word }));

test('KEY-817: a drawn word belongs to the word of the text that holds its letters', () => {
  // 3:46: the drawing has three "wa" by themselves.
  assert.deepEqual([...alignWords(drawn('وَ يُكَلِّمُ ٱلنَّاسَ فِي ٱلۡمَهۡدِ وَ كَهۡلٗا وَ مِنَ ٱلصَّٰلِحِينَ'), spoken('وَيُكَلِّمُ ٱلنَّاسَ فِي ٱلۡمَهۡدِ وَكَهۡلٗا وَمِنَ ٱلصَّٰلِحِينَ')).values()], [1, 1, 2, 3, 4, 5, 5, 6, 6, 7]);
  // A pause sign goes with the word it stands over.
  assert.deepEqual([...alignWords(drawn('بَشَرٞ ۖ قَالَ كَذَٰلِكِ ٱللَّهُ'), spoken('بَشَرٞۖ قَالَ كَذَٰلِكِ ٱللَّهُ')).values()], [1, 1, 2, 3, 4]);
  // Spellings that differ by a letter do not push the rest of the ayah on.
  assert.deepEqual([...alignWords(drawn('ٱلصِّرَٰطَ ٱلۡمُسۡتَقِيمَ وَ ٱلۡعَالَمِينَ'), spoken('ٱلصِّرَٰطَ ٱلۡمُسۡتَقِيمَ وَٱلۡعَٰلَمِينَ')).values()], [1, 2, 3, 3]);
  assert.equal(alignWords(drawn('قُلۡ'), []).size, 0);
});
