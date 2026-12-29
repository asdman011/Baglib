import assert from 'node:assert/strict';
import { it } from 'node:test';
import Database from 'better-sqlite3';
import { personDetail } from '../../src/main/services/person-search';

it('KEY-868: a link to a person knows its author, narrator or card, and says when it is gone', () => {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE author (id TEXT PRIMARY KEY, name TEXT, birth_year TEXT, death_year TEXT, bio TEXT);
    CREATE TABLE work_author (work_id TEXT, author_id TEXT, role TEXT);
    CREATE TABLE card_note (id TEXT PRIMARY KEY, note_type_id TEXT, fields_json TEXT, copied_from_note_id TEXT, source_ref TEXT);
    CREATE TABLE card_detail (id TEXT PRIMARY KEY, note_id TEXT, knowledge_id TEXT);
    CREATE TABLE knowledge (id TEXT PRIMARY KEY, deleted_at TEXT);
    INSERT INTO author VALUES ('a1', 'الإمام الشافعي', '150', '204', 'فقيه');
    INSERT INTO work_author VALUES ('w1', 'a1', 'author'), ('w1', 'a1', 'editor'), ('w2', 'a1', 'author');
    INSERT INTO knowledge VALUES ('k1', NULL), ('k2', '2026-01-01');
    INSERT INTO card_note VALUES ('c1', 'stock-narrator', '{"Name":"أبو هريرة","Grade":"<b>صحابي</b>","Source":"x"}', NULL, 'narrator:9'), ('c2', 'stock-person', '{"Name":"زيد"}', NULL, NULL);
    INSERT INTO card_detail VALUES ('d1', 'c1', 'k1'), ('d2', 'c2', 'k2');
  `);
  assert.deepEqual(personDetail(db, 'person:scholar:a1'), { name: 'الإمام الشافعي', role: 'scholar', lines: [{ text: '150 – 204' }, { text: 'فقيه' }], works: ['w1', 'w2'] });
  const narrator = { name: 'أبو هريرة', role: 'narrator', lines: [{ label: 'Grade', text: 'صحابي' }], works: [] };
  assert.deepEqual(personDetail(db, 'person:narrator:9'), narrator);
  assert.deepEqual(personDetail(db, 'person:card:c1'), narrator);
  for (const gone of ['person:card:c2', 'person:scholar:none', 'person:narrator:1', 'book:w1', 5]) assert.equal(personDetail(db, gone), null);
  db.close();
});
