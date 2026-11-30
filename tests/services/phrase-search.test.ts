import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { PhraseCounter, asksFor, matchPhrase, parsePhrase, phraseIndexQuery, textWords, validPhraseQuery } from '../../src/shared/phrase-search';
import { poetryPhrase } from '../../src/main/services/poetry/queries';
import { normalizeArabicForSearch } from '../../src/shared/poetry';
import { ayahWords, joinVocative } from '../../src/main/services/quran/qul-catalog';

const find = (text: string, query: string) => matchPhrase(textWords(text), parsePhrase(query)!).map(match => textWords(text).slice(match.from, match.to + 1).map(word => word.text).join(' '));

test('KEY-531: the signs of a phrase', () => {
  assert.deepEqual(parsePhrase('إنّ الله ؟'), [{ kind: 'word', words: ['ان'] }, { kind: 'word', words: ['الله'] }, { kind: 'one' }]);
  assert.deepEqual(parsePhrase('… a ... .. [b C b] …'), [{ kind: 'word', words: ['a'] }, { kind: 'gap' }, { kind: 'word', words: ['b', 'c'] }]);
  for (const bad of ['', '?', '... ?', '[]', 'x '.repeat(13), 'x'.repeat(161)]) assert.equal(parsePhrase(bad), null, bad);
  assert.ok(asksFor(parsePhrase('a ?')!) && asksFor(parsePhrase('[a b]')!) && !asksFor(parsePhrase('a b')!));
  assert.ok(validPhraseQuery({ text: 'a ?', language: 'en' }) && !validPhraseQuery({ text: 'a', language: 'fr' }) && !validPhraseQuery(null) && !validPhraseQuery({ text: 5, language: 'ar' }));
});

test('KEY-531: matches ignore marks and alef forms, keep taa marbuta and alef maqsura apart', () => {
  assert.deepEqual(find('إِنَّ اللَّهَ غَفُورٌ رَحِيمٌ، وإن الله عليم.', 'ان الله ?'), ['إِنَّ اللَّهَ غَفُورٌ']);
  assert.deepEqual(find('رحمة ورحمه', 'رحمة'), ['رحمة']);
  assert.deepEqual(find('على علي', 'على'), ['على']);
  assert.deepEqual(find('a b c d a d', 'a ... d'), ['a b c d', 'a d']);
  assert.deepEqual(find('a 1 2 3 4 5 6 d', 'a ... d'), ['a 1 2 3 4 5 6 d']);
  assert.deepEqual(find('a 1 2 3 4 5 6 7 d', 'a ... d'), []);
  assert.deepEqual(find('? a b', '? a'), [], 'punctuation is no word');
  assert.deepEqual(find('x a x b', 'x [a b]'), ['x a', 'x b']);
  assert.deepEqual(find('a a a', 'a a'), ['a a', 'a a']);
});

test('KEY-531: counted by what stands in the open place, with the phrase marked in its text', () => {
  const counter = new PhraseCounter(parsePhrase('الصبر ?')!);
  const texts = ['الصَّبرُ ضياءٌ', 'الصبر مفتاح', 'قيل: ' + 'كلام '.repeat(40) + 'الصبر ضياء ' + 'كلام '.repeat(40)];
  texts.forEach((text, i) => counter.add(text, textWords(text), { target: () => 't' + i, place: i < 2 ? 'A' : 'B' }));
  const result = counter.result(false);
  assert.equal(result.total, 3); assert.deepEqual(result.places, [{ name: 'A', count: 2 }, { name: 'B', count: 1 }]);
  assert.deepEqual(result.groups.map(group => [group.label, group.count]), [['ضياء', 2], ['مفتاح', 1]]);
  assert.deepEqual(result.groups[0].examples.map(example => [example.target, example.text.slice(example.from, example.to)]), [['t0', 'الصَّبرُ ضياءٌ'], ['t2', 'الصبر ضياء']]);
  const long = result.groups[0].examples[1].text;
  assert.ok(long.length < 220 && long.startsWith('… ') && long.endsWith(' …'));
});

test('KEY-531: what the index is asked', () => {
  const same = (word: string) => word;
  assert.equal(phraseIndexQuery(parsePhrase('a b ? c')!, same, true), '"a b" AND "c"');
  assert.equal(phraseIndexQuery(parsePhrase('a b [c d]')!, same, false), '"a" AND "b" AND ("c" OR "d")');
});

test('KEY-531: poetry, within a verse', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE poets(id INTEGER PRIMARY KEY,name,era); CREATE TABLE poems(id INTEGER PRIMARY KEY,poet_id,title,language,layout_type,meter,verses_json); CREATE VIRTUAL TABLE poems_fts USING fts5(title_normalized,poet_name_normalized,search_text_normalized)');
  db.exec("INSERT INTO poets VALUES(1,'شاعر','العباسي')");
  const add = (id: number, language: string, lines: string[]) => {
    db.prepare('INSERT INTO poems VALUES(?,1,?,?,?,?,?)').run(id, 'قصيدة ' + id, language, 'bayt', 'بحر الكامل', JSON.stringify(lines));
    db.prepare('INSERT INTO poems_fts(rowid,title_normalized,poet_name_normalized,search_text_normalized) VALUES(?,?,?,?)').run(id, '', '', normalizeArabicForSearch(lines.join(' ')));
  };
  add(1, 'ar', ['يَا لَيْلُ الصَّبُّ مَتَى غَدُهُ', 'أَقِيامُ السَّاعَةِ مَوْعِدُهُ', 'رَقَدَ السُّمَّارُ', 'يا ليل طل']);
  add(2, 'en', ['O night of love', 'stay']);
  const result = poetryPhrase(db, { text: 'يا ليل ?', language: 'ar' });
  assert.deepEqual(result.groups.map(group => [group.key, group.count]), [['الصب', 1], ['طل', 1]]);
  assert.deepEqual(result.groups.map(group => group.examples[0].target), ['poetry:ashaar:1:0:1', 'poetry:ashaar:1:2:3']);
  assert.deepEqual(result.places, [{ name: 'العباسي', count: 2 }]);
  assert.equal(poetryPhrase(db, { text: 'غده ... السمار', language: 'ar' }).total, 0, 'not across verses');
  assert.equal(poetryPhrase(db, { text: 'night of ?', language: 'en' }).groups[0].key, 'love');
  assert.equal(poetryPhrase(db, { text: "it's ?", language: 'en' }).total, 0);
  assert.throws(() => poetryPhrase(db, { text: '?', language: 'ar' }));
  db.close();
});

test('KEY-531: the calling ya is a word of its own in an ayah', () => {
  const words = ayahWords('يَٰٓأَيُّهَا ٱلَّذِينَ ءَامَنُواْ ۞ يَٰٓـَٔادَمُ ٱسۡكُنۡ');
  assert.deepEqual(matchPhrase(words, parsePhrase('يا أيها الذين ?')!).length, 1);
  assert.deepEqual(matchPhrase(words, parsePhrase('يا ?')!).map(match => words[match.free[0]].text), ['أَيُّهَا', 'ـَٔادَمُ']);
  assert.equal(phraseIndexQuery(joinVocative(parsePhrase('يا أيها الذين ?')!), word => word, false), '"ياايها" AND "الذين"');
  assert.equal(phraseIndexQuery(joinVocative(parsePhrase('يا ?')!), word => word, false), '');
});
