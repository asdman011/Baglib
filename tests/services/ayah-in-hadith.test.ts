/** KEY-900: the hadiths listed under an ayah have its words, one after another. */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { SunnahResearchCorpus } from '../../src/main/services/sunnah/research-corpus';
import { ayahOpening, standsInRow } from '../../src/shared/ayah-in-hadith';

const corpus = new SunnahResearchCorpus(resolve(__dirname, '../../tools/hadith-alignment/data/output/sunnah_merged_quranlab_v1.sqlite'));
after(() => corpus.close());

const letters = (text: string) => text.normalize('NFKC').replace(/[\p{M}ـ]/gu, '').replace(/[أإآٱ]/gu, 'ا').replace(/ى/gu, 'ي').replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/gu, ' ');
const under = (ayah: string, limit = 20) => { const opening = ayahOpening(ayah)!; return corpus.search({ inRow: opening.spellings, limit }).map(hit => hit.hadith.text.ar.matn || hit.hadith.text.ar.full); };

test('the ayah of the report: no hadith quotes it, and none is listed', () => {
  const words = 'إن الذين كفروا سواء عليهم';
  // What the tab asked before: every word somewhere in the hadith, in any order.
  const before = corpus.search({ text: words, limit: 20 });
  assert.ok(before.length > 0);
  assert.ok(before.every(hit => !letters(hit.hadith.text.ar.full).includes(letters(words))), 'the old search finds hadiths that do not have the words');
  assert.deepEqual(under('إِنَّ الَّذِينَ كَفَرُوا سَوَاءٌ عَلَيْهِمْ أَأَنْذَرْتَهُمْ أَمْ لَمْ تُنْذِرْهُمْ لَا يُؤْمِنُونَ'), []);
});

test('every hadith listed has the words in a row', () => {
  for (const [ayah, words] of [
    ['اللَّهُ لَا إِلَهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ', 'الله لا اله الا هو'],
    ['قُلْ هُوَ اللَّهُ أَحَدٌ', 'قل هو الله احد'],
    ['بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ', 'بسم الله الرحمن الرحيم'],
    ['يَا أَيُّهَا الَّذِينَ آمَنُوا اتَّقُوا اللَّهَ حَقَّ تُقَاتِهِ', 'يا ايها الذين امنوا اتقوا'],
  ]) {
    const found = under(ayah);
    assert.ok(found.length > 3, words);
    for (const text of found) assert.ok(letters(text).includes(letters(words)), `${words}: ${text.slice(0, 80)}`);
  }
});

test('the plain text of the Quran as BagLib has it: «يا» stands with the next word, «و» by itself', () => {
  for (const [ayah, words] of [
    ['ياأيها الذين آمنوا اتقوا الله حق تقاته و لا تموتن', 'يا ايها الذين امنوا اتقوا'],
    ['إن الله و ملائكته يصلون على النبي ۚ ياأيها', 'ان الله وملائكته يصلون على'],
    ['ياأيها الناس اتقوا ربكم الذي خلقكم', 'يا ايها الناس اتقوا ربكم'],
  ]) {
    const found = under(ayah);
    assert.ok(found.length > 0, words);
    for (const text of found) assert.ok(letters(text).includes(letters(words)), `${words}: ${text.slice(0, 80)}`);
  }
  assert.deepEqual([ayahOpening('و العصر')!.words, ayahOpening('و العصر')!.whole], [1, true]);
});

test('an ayah of one word finds that word, not one that looks like it', () => {
  assert.equal(ayahOpening('يس')!.words, 1);
  for (const text of under('الم')) assert.match(text.replace(/[\p{M}ـ]/gu, ''), /(^|[^\p{L}])الم($|[^\p{L}])/u);
  assert.ok(standsInRow('قال: يس قلب القرآن', ['يس']));
  assert.equal(standsInRow('ألم تر', ['الم']), null);
});

test('the words of Warsh are looked for as books of hadith write them', () => {
  for (const [ayah, words] of [
    ['اِ۬لْحَمْدُ لِلهِ رَبِّ اِ۬لْعَٰلَمِينَ', 'الحمد لله رب العالمين'],
    ['اَ۬للَّهُ لَآ إِلَٰهَ إِلَّا هُوَۖ اَ۬لْحَيُّ اُ۬لْقَيُّومُۖ', 'الله لا اله الا هو'],
    ['يَٰٓأَيُّهَا اَ۬لذِينَ ءَامَنُواْ اُ۪تَّقُواْ اُ۬للَّهَ حَقَّ تُق۪اتِهِۦ', 'يا ايها الذين امنوا اتقوا'],
    ['قُلْ هُوَ اَ۬للَّهُ أَحَدٌۖ', 'قل هو الله احد'],
  ]) {
    const found = under(ayah);
    assert.ok(found.length > 3, `${words} ← ${JSON.stringify(ayahOpening(ayah)!.spellings)}`);
    for (const text of found) assert.ok(letters(text).includes(words), words);
  }
  assert.deepEqual(under('إِنَّ اَ۬لذِينَ كَفَرُواْ سَوَآءٌ عَلَيْهِمُۥٓ ءَآنذَرْتَهُمُۥٓ أَمْ لَمْ تُنذِرْهُمْ'), []);
});

test('the words are marked where they stand', () => {
  const text = 'فَقَالَ: «قُلْ هُوَ اللَّهُ أَحَدٌ» ثُلُثُ الْقُرْآنِ';
  const at = standsInRow(text, ayahOpening('قُلْ هُوَ اللَّهُ أَحَدٌ')!.spellings)!;
  assert.equal(text.slice(at.from, at.to), 'قُلْ هُوَ اللَّهُ أَحَدٌ');
});

test('a wrong question is refused', () => {
  assert.throws(() => corpus.search({ inRow: [] }), /Invalid/);
  assert.throws(() => corpus.search({ inRow: ['x'.repeat(400)] }), /Invalid/);
  assert.equal(ayahOpening(' ۖ '), null);
});
