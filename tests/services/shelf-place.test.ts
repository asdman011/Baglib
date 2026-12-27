import assert from 'node:assert/strict';
import { test } from 'node:test';
import type Database from 'better-sqlite3';
import migration from '../../src/main/database/migrations/046_shelf_number';
import { joinedShelf, numberInRow, shelfNumber } from '../../src/shared/shelf-place';
import { createTestDatabase } from '../helpers/test-db';

const book = (db: Database.Database, id: string, details: object | null, place?: { room?: string; bookcase?: string; shelf?: string; section?: string }) => {
  db.prepare("INSERT INTO work (id, work_type_id, title, original_language, reading_status, created_at, metadata_json) VALUES (?, 'wt-book', ?, 'ar', 'unread', datetime('now'), ?)").run(id, id, details && JSON.stringify(details));
  db.prepare("INSERT INTO edition (id, work_id, label) VALUES (?, ?, '1')").run(`e-${id}`, id);
  db.prepare("INSERT INTO source (id, edition_id, source_type, status, added_at) VALUES (?, ?, 'physical', 'available', datetime('now'))").run(`s-${id}`, `e-${id}`);
  if (place) db.prepare('INSERT INTO physical_source_detail (source_id, room, bookcase, shelf, shelf_section) VALUES (?, ?, ?, ?, ?)').run(`s-${id}`, place.room ?? null, place.bookcase ?? null, place.shelf ?? null, place.section ?? null);
};
const at = (db: Database.Database, id: string) => db.prepare('SELECT room, bookcase, shelf, shelf_section AS section FROM physical_source_detail WHERE source_id = ?').get(`s-${id}`);

test('KEY-861: a bookcase and a section are joined to the shelf, and can be taken apart again', () => {
  const db = createTestDatabase();
  migration.down!(db);
  book(db, 'full', null, { room: 'المكتب', bookcase: 'خزانة أ', shelf: 'رف 2', section: 'يمين' });
  book(db, 'plain', null, { shelf: 'رف 1' });
  book(db, 'inside', { note: 'kept', physicalLocation: { room: 'Hall', bookcase: 'B', shelf: '3' }, shelf: '3' });
  book(db, 'both', { shelf: 'old', bookcase: 'C' }, { shelf: 'new' });
  migration.up(db); migration.up(db);
  assert.deepEqual(at(db, 'full'), { room: 'المكتب', bookcase: null, shelf: 'خزانة أ - رف 2 - يمين', section: null });
  assert.deepEqual(at(db, 'plain'), { room: null, bookcase: null, shelf: 'رف 1', section: null });
  assert.deepEqual(at(db, 'inside'), { room: 'Hall', bookcase: null, shelf: 'B - 3', section: null });
  assert.deepEqual(at(db, 'both'), { room: null, bookcase: null, shelf: 'C - new', section: null });
  assert.equal(db.prepare("SELECT metadata_json FROM work WHERE id = 'inside'").pluck().get(), '{"note":"kept"}');
  migration.down!(db);
  assert.deepEqual(at(db, 'full'), { room: 'المكتب', bookcase: 'خزانة أ', shelf: 'رف 2', section: 'يمين' });
  assert.deepEqual(at(db, 'plain'), { room: null, bookcase: null, shelf: 'رف 1', section: null });
  db.close();
});

test('KEY-861: numbers are read in either script, and nothing else is a number', () => {
  assert.deepEqual(['12', ' ١٢ ', '۱۲', 12].map(shelfNumber), [12, 12, 12, 12]);
  assert.deepEqual(['', 'a', '0', '1.5', -1, 1e6, null].map(shelfNumber), Array(7).fill(undefined));
  assert.equal(joinedShelf(' A ', null, 'A', '2'), 'A - 2');
  assert.equal(joinedShelf('', undefined), undefined);
});

test('KEY-861: a row of books counts on from the first, and from a number set by hand', () => {
  assert.deepEqual(numberInRow([null, null, 20, undefined], 12), [12, 13, 20, 21]);
  assert.deepEqual(numberInRow([null, 5, null], undefined), [undefined, 5, 6]);
});
