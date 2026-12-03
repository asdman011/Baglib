import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isnadNodeFor, isnadTokens } from '../../src/renderer/libs/sunnah/text';

const node = (pos: number, surface: string, resolved = surface, rijal: string | null = `r${pos}`) => ({ pos, surface, resolved_name: resolved, rijal_id: rijal });
const chain = [node(1, 'الْحُمَيْدِيُّ عَبْدُ اللَّهِ بْنُ الزُّبَيْرِ', 'عبد الله بن الزبير الحميدي'), node(2, 'سُفْيَانُ'), node(3, 'يَحْيَى بْنُ سَعِيدٍ الْأَنْصَارِيُّ'), node(4, 'شُعْبَةَ', 'شعبة بن الحجاج'), node(5, 'وَكِيعٌ')];

describe('Narrator hover (2026-12-03)', () => {
  it('finds the hovered name in the hadith\'s own chain, with or without diacritics', () => {
    assert.equal(isnadNodeFor('سُفْيَانُ', chain)?.pos, 2);
    assert.equal(isnadNodeFor('سفيان', chain)?.pos, 2);
    assert.equal(isnadNodeFor('شعبة', chain)?.pos, 4);
    assert.equal(isnadNodeFor('يَحْيَى بْنُ سَعِيدٍ', chain)?.pos, 3);
  });
  it('drops a leading "and" but keeps names that start with waw', () => {
    assert.equal(isnadNodeFor('وَشُعْبَةُ', chain)?.pos, 4);
    assert.equal(isnadNodeFor('وَكِيعٌ', chain)?.pos, 5);
  });
  it('does not match one name inside an entry that wrongly holds several', () => {
    const joined = [node(4, 'مُحَمَّدُ بْنُ إِبْرَاهِيمَ التَّيْمِيُّ، أَنَّهُ سَمِعَ عَلْقَمَةَ بْنَ وَقَّاصٍ اللَّيْثِيَّ، يَقُولُ', undefined, null)];
    assert.equal(isnadNodeFor('عَلْقَمَةَ بْنَ وَقَّاصٍ', joined), null);
  });
  it('returns nothing rather than a guess', () => {
    assert.equal(isnadNodeFor('مالك', chain), null);
    assert.equal(isnadNodeFor('سفيان', []), null);
  });
  it('isnad names are narrator targets, not dictionary words', () => {
    const view = fs.readFileSync('src/renderer/components/sunnah/SunnahChapterView.tsx', 'utf8');
    assert.match(view, /data-narrator-name=\{token\.narrator/);
    assert.doesNotMatch(view, /data-card-hover=\{token\.narrator/);
    assert.equal(isnadTokens('عُمَرَ بْنَ الْخَطَّابِ ـ رضى الله عنه ـ قَالَ').filter(token => token.narrator && /رضى/u.test(token.text)).length, 0);
    assert.ok(isnadTokens('حَدَّثَنَا شُعْبَةُ عَنْ قَتَادَةَ').some(token => token.narrator && token.text.includes('شُعْبَةُ')));
  });
  const names = (text: string) => isnadTokens(text).filter(token => token.narrator).map(token => token.text.trim());
  it('words after an honorific are not a name (Bukhari 1: «على المنبر»)', () => {
    const bukhari1 = 'حَدَّثَنَا الْحُمَيْدِيُّ عَبْدُ اللَّهِ بْنُ الزُّبَيْرِ، قَالَ حَدَّثَنَا سُفْيَانُ، قَالَ حَدَّثَنَا يَحْيَى بْنُ سَعِيدٍ الأَنْصَارِيُّ، قَالَ أَخْبَرَنِي مُحَمَّدُ بْنُ إِبْرَاهِيمَ التَّيْمِيُّ، أَنَّهُ سَمِعَ عَلْقَمَةَ بْنَ وَقَّاصٍ اللَّيْثِيَّ، يَقُولُ سَمِعْتُ عُمَرَ بْنَ الْخَطَّابِ ـ رضى الله عنه ـ عَلَى الْمِنْبَرِ قَالَ';
    assert.deepEqual(names(bukhari1), ['الْحُمَيْدِيُّ عَبْدُ اللَّهِ بْنُ الزُّبَيْرِ', 'سُفْيَانُ', 'يَحْيَى بْنُ سَعِيدٍ الأَنْصَارِيُّ', 'مُحَمَّدُ بْنُ إِبْرَاهِيمَ التَّيْمِيُّ', 'عَلْقَمَةَ بْنَ وَقَّاصٍ اللَّيْثِيَّ', 'عُمَرَ بْنَ الْخَطَّابِ']);
  });
  it('a clarifier or a second name right after a name stays a name', () => {
    assert.deepEqual(names('حَدَّثَنَا حَمَّادٌ، يَعْنِي ابْنَ زَيْدٍ، عَنْ أَيُّوبَ'), ['حَمَّادٌ', 'يَعْنِي ابْنَ زَيْدٍ', 'أَيُّوبَ']);
    assert.deepEqual(names('حَدَّثَنَا أَبُو كُرَيْبٍ، مُحَمَّدُ بْنُ الْعَلاَءِ'), ['أَبُو كُرَيْبٍ', 'مُحَمَّدُ بْنُ الْعَلاَءِ']);
    assert.deepEqual(names('عَنْ كُرَيْبٍ، مَوْلَى ابْنِ عَبَّاسٍ'), ['كُرَيْبٍ', 'مَوْلَى ابْنِ عَبَّاسٍ']);
  });
  it('story and chain words are not names, and "وحدثناه" is not glued to the next name', () => {
    assert.deepEqual(names('وَحَدَّثَنَاهُ أَبُو بَكْرِ بْنُ أَبِي شَيْبَةَ، وَأَبُو كُرَيْبٍ، جَمِيعًا عَنْ وَكِيعٍ'), ['أَبُو بَكْرِ بْنُ أَبِي شَيْبَةَ', 'وَأَبُو كُرَيْبٍ', 'وَكِيعٍ']);
    assert.deepEqual(names('سَمِعْتُ أَبِي يُحَدِّثُ عَنْ أَنَسٍ'), ['أَبِي', 'أَنَسٍ']);
    assert.deepEqual(names('عَنْ عُمَرَ، فَقَالَ لَهُ رَجُلٌ'), ['عُمَرَ']);
  });
});
