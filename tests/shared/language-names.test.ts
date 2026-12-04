import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { knownLanguage, languageName } from '../../src/shared/language-names';
import { groupBooks } from '../../src/shared/library-groups';
import migration041 from '../../src/main/database/migrations/041_language_names';
import type { BookItem } from '../../src/shared/types/work';

describe('One name per language, in its own language (2026-12-04)', () => {
  it('codes and other spellings become the language\'s own name', () => {
    for (const raw of ['AR', 'ar', 'ara', 'Arabic', 'عربي', 'العربية', 'ar-EG', 'Al Arabiya', 'العَرَبِيَّة']) assert.equal(languageName(raw), 'العربية', raw);
    for (const raw of ['EN', 'ENG', 'eng', 'English', 'english', 'en-US', 'en_GB', 'الإنجليزية', 'انجليزي']) assert.equal(languageName(raw), 'English', raw);
    assert.equal(languageName('fre'), 'Français');
    assert.equal(languageName('الفرنسية'), 'Français');
    assert.equal(languageName('per'), 'فارسی');
    assert.equal(languageName('tur'), 'Türkçe');
    assert.equal(languageName('ger'), 'Deutsch');
    assert.equal(languageName('ur'), 'اردو');
    assert.deepEqual(knownLanguage('ENG'), { name: 'English', code: 'en' });
  });
  it('other ISO codes use the platform\'s own name; unknown values stay as given', () => {
    assert.equal(languageName('ja'), '日本語');
    assert.equal(languageName('  Latin  '), 'Latin');
    assert.equal(languageName(''), '');
    assert.equal(languageName(undefined), '');
    assert.equal(knownLanguage('not a language'), undefined);
  });
  it('the library shows one group per language', () => {
    const book = (id: string, language: string) => ({ id, title: id, language } as BookItem);
    const books = [book('a', 'AR'), book('b', 'العربية'), book('c', 'EN'), book('d', 'ENG'), book('e', 'English'), book('f', 'ara')];
    for (const lang of ['ar', 'en'] as const) {
      const groups = groupBooks(books, 'language', 'asc', lang);
      assert.deepEqual(groups.map(group => [group.label, group.books.length]).sort(), [['English', 3], ['العربية', 3]].sort(), lang);
    }
  });
  it('the data update rewrites stored spellings and leaves unknown values', () => {
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE work (id TEXT PRIMARY KEY, original_language TEXT); CREATE TABLE edition (id TEXT PRIMARY KEY, work_id TEXT, language TEXT);`);
    const rows: [string, string | null][] = [['1', 'AR'], ['2', 'ENG'], ['3', 'en'], ['4', 'Latin'], ['5', null], ['6', 'العربية']];
    for (const [id, language] of rows) { db.prepare('INSERT INTO edition VALUES (?, ?, ?)').run(id, id, language); db.prepare('INSERT INTO work VALUES (?, ?)').run(id, language); }
    migration041.up(db);
    const expected = ['العربية', 'English', 'English', 'Latin', null, 'العربية'];
    assert.deepEqual((db.prepare('SELECT language FROM edition ORDER BY id').all() as { language: string | null }[]).map(row => row.language), expected);
    assert.deepEqual((db.prepare('SELECT original_language AS language FROM work ORDER BY id').all() as { language: string | null }[]).map(row => row.language), expected);
    db.close();
  });
});
