import assert from 'node:assert/strict';
import test from 'node:test';
import { commentaryStart } from '../../src/shared/commentary-lead';
import { onePoet, poetsNamed } from '../../src/renderer/components/poetry/PoetHits';

const matn = 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى فَمَنْ كَانَتْ هِجْرَتُهُ إِلَى دُنْيَا يُصِيبُهَا';

test('SUN-06: only the printed hadith is folded, and no letter is lost', () => {
  const lead = `1 - حَدَّثَنَا الْحُمَيْدِيُّ قَالَ سَمِعْتُ رَسُولَ اللهِ يَقُولُ ${matn}\n[الحديث 1 - أطرافه في: 54]\n`;
  const text = `${lead}قَوْلُهُ: (حَدَّثَنَا الْحُمَيْدِيُّ) هُوَ أَبُو بَكْرٍ. قوله (سفيان)`;
  const start = commentaryStart(text, matn);
  assert.equal(text.slice(start, start + 6), 'قَوْلُ');
  assert.equal(text.slice(0, start) + text.slice(start), text);
});

test('SUN-06: an explanation without the hadith before it stays whole', () => {
  assert.equal(commentaryStart('هذا الباب في النية وفضلها.\nقوله: (إنما الأعمال) أي صحتها.', matn), 0);
  assert.equal(commentaryStart(`${matn} ثم شرح طويل بلا علامة`, matn), 0);
  assert.equal(commentaryStart('قوله: كذا', undefined), 0);
});

const poet = (id: number, name: string, poemCount: number) => ({ id, name, poemCount, era: null, location: null }) as never;
test('BYN-05: the poet of this name alone, otherwise the best known first', () => {
  const all = [poet(1, 'المتنبي', 322), poet(2, 'ابن المتنبي', 3)];
  assert.deepEqual(poetsNamed(all, 'المتنبي').map(p => p.id), [1]);
  assert.deepEqual(poetsNamed([poet(3, 'أحمد شوقي', 400), poet(4, 'شوقي بغدادي', 20)], 'شوقي').map(p => p.id), [3, 4]);
  assert.deepEqual(poetsNamed([poet(5, 'عمرو بن كلثوم', 9)], 'مرو').map(p => p.id), []);
  const thrice = poetsNamed([poet(6, 'أبو الطيب المتنبي', 500), poet(1, 'المتنبي', 322), poet(7, 'المُتَنَبّي', 198)], 'المتنبي');
  assert.deepEqual(thrice.map(p => p.id), [1, 7, 6]);
  assert.equal(onePoet(thrice, 'المتنبي'), true);
  assert.equal(onePoet([poet(8, 'محمد إقبال', 9), poet(9, 'محمد مهدي الجواهري', 8)], 'محمد'), false);
  assert.deepEqual(poetsNamed(all, 'ال').map(p => p.id), []);
});
