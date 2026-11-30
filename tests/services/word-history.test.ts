import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { eraRank, groupRhymes, knownEra, rhymePattern, wordShape } from '../../src/shared/word-history';
import { poetryWord } from '../../src/main/services/poetry/queries';
import { normalizeArabicForSearch } from '../../src/shared/poetry';

test('KEY-534: rhymes of one measure first', () => {
  assert.equal(rhymePattern('جَمِيل'), '??يل');
  assert.equal(rhymePattern('الجميل'), '??يل');
  for (const none of ['يد', 'word', 'كلمتان اثنتان هنا', '']) assert.equal(rhymePattern(none), null, none);
  assert.equal(wordShape('قَتِيل'), wordShape('جميل'));
  assert.notEqual(wordShape('كتاب'), wordShape('جميل'));
  assert.deepEqual(groupRhymes('الجميل', ['جَمِيل', 'قتيل', 'قَتيل', 'وميل', 'ابن السبيل']), { same: ['قتيل'], other: ['وميل'] });
});

test('KEY-534: the eras, oldest first; an unknown one is not a date', () => {
  assert.ok(eraRank('العصر الجاهلي') < eraRank('العصر الأموي') && eraRank('العصر الأموي') < eraRank('العصر العباسي') && eraRank('العصر العباسي') < eraRank('العصر الحديث'));
  assert.equal(eraRank('قبل الإسلام'), eraRank('العصر الجاهلي'));
  assert.ok(!knownEra('عصر ما') && !knownEra(null) && knownEra('المخضرمين'));
});

test('KEY-534: a word in the poems by era, with verses of the earliest', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE poets(id INTEGER PRIMARY KEY,name,era); CREATE TABLE poems(id INTEGER PRIMARY KEY,poet_id,title,language,layout_type,meter,verses_json); CREATE VIRTUAL TABLE poems_fts USING fts5(title_normalized,poet_name_normalized,search_text_normalized)');
  db.exec("INSERT INTO poets VALUES(1,'حديث','العصر الحديث'),(2,'قديم','العصر الجاهلي'),(3,'مجهول',NULL)");
  const add = (id: number, poet: number, lines: string[], language = 'ar') => {
    db.prepare('INSERT INTO poems VALUES(?,?,?,?,?,?,?)').run(id, poet, 'ق' + id, language, 'bayt', 'بحر الكامل', JSON.stringify(lines));
    db.prepare('INSERT INTO poems_fts(rowid,title_normalized,poet_name_normalized,search_text_normalized) VALUES(?,?,?,?)').run(id, '', '', normalizeArabicForSearch(lines.join(' ')));
  };
  add(1, 1, ['الصبر أول', 'شطر']); add(2, 1, ['بالصَّبْرِ', 'شطر']); add(3, 2, ['شطر أول', 'وَالصَّبْرُ ثانٍ', 'غيره', 'غيره']); add(4, 3, ['صبر', 'شطر']); add(5, 2, ['صبره', 'شطر']); add(6, 2, ['رحمه', 'x']);
  const result = poetryWord(db, 'الصبر');
  assert.deepEqual(result.eras, [{ era: 'العصر الجاهلي', poems: 1 }, { era: 'العصر الحديث', poems: 2 }]);
  assert.equal(result.undated, 1);
  assert.equal(result.earliest!.era, 'العصر الجاهلي');
  assert.deepEqual(result.earliest!.verses.map(verse => [verse.target, verse.text.slice(verse.from, verse.to), verse.poet]), [['poetry:ashaar:3:0:1', 'وَالصَّبْرُ', 'قديم']]);
  assert.deepEqual(poetryWord(db, 'رحمة').earliest!.verses, [], 'the index folds ة, the verse does not');
  assert.throws(() => poetryWord(db, 'two words'));
  db.close();
});
