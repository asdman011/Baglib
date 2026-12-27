/**
 * Baglib — Migration 046: a paper book stands on a shelf, at a number (KEY-861).
 *
 * Room, bookcase, shelf and section became one shelf name and a number, with a room for those who need one. A bookcase and
 * a section that were filled in are joined to the shelf's name. The old values are kept first, in `shelf_place_before`, so
 * that nothing is lost and the change can be taken back.
 */

import type { Migration } from '../migrator';
import { joinedShelf } from '../../../shared/shelf-place';

type Row = Record<string, unknown>;
const words = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim() : null;

const migration: Migration = {
  id: 46,
  name: 'shelf_number',

  up(db) {
    if (!(db.pragma('table_info(physical_source_detail)') as { name: string }[]).some(column => column.name === 'shelf_number')) db.exec('ALTER TABLE physical_source_detail ADD COLUMN shelf_number INTEGER;');
    db.exec(`
      CREATE TABLE IF NOT EXISTS shelf_place_before (
        source_id TEXT PRIMARY KEY REFERENCES source(id) ON DELETE CASCADE,
        bookcase TEXT,
        shelf TEXT,
        shelf_section TEXT
      ) WITHOUT ROWID;
    `);

    // Older books also hold their place in the work's own details: it moves to where the others are.
    const place = db.prepare('SELECT p.source_id AS id, p.room, p.bookcase, p.shelf, p.shelf_section FROM physical_source_detail p JOIN source s ON s.id = p.source_id JOIN edition e ON e.id = s.edition_id WHERE e.work_id = ? ORDER BY s.added_at, s.rowid LIMIT 1');
    const source = db.prepare('SELECT s.id FROM source s JOIN edition e ON e.id = s.edition_id WHERE e.work_id = ? ORDER BY s.added_at, s.rowid LIMIT 1');
    const add = db.prepare('INSERT INTO physical_source_detail (source_id) VALUES (?)');
    const fill = db.prepare('UPDATE physical_source_detail SET room = ?, bookcase = ?, shelf = ?, shelf_section = ? WHERE source_id = ?');
    const write = db.prepare('UPDATE work SET metadata_json = ? WHERE id = ?');
    const works = db.prepare(`SELECT id, metadata_json AS json FROM work WHERE metadata_json LIKE '%"physicalLocation"%' OR metadata_json LIKE '%"bookcase"%' OR metadata_json LIKE '%"shelfSection"%' OR metadata_json LIKE '%"shelf"%' OR metadata_json LIKE '%"room"%'`).all() as { id: string; json: string }[];
    for (const work of works) {
      let details: Row;
      try { details = JSON.parse(work.json) as Row; } catch { continue; }
      if (!details || typeof details !== 'object' || Array.isArray(details)) continue;
      const nested = (details.physicalLocation && typeof details.physicalLocation === 'object' ? details.physicalLocation : {}) as Row;
      const old = (key: string) => words(details[key]) ?? words(nested[key]);
      const kept = { room: old('room'), bookcase: old('bookcase'), shelf: old('shelf'), section: old('shelfSection') };
      if (kept.room || kept.bookcase || kept.shelf || kept.section) {
        let row = place.get(work.id) as Row | undefined;
        if (!row) { const first = source.get(work.id) as { id: string } | undefined; if (!first) continue; add.run(first.id); row = { id: first.id }; }
        fill.run(words(row.room) ?? kept.room, words(row.bookcase) ?? kept.bookcase, words(row.shelf) ?? kept.shelf, words(row.shelf_section) ?? kept.section, row.id);
      }
      for (const key of ['room', 'bookcase', 'shelf', 'shelfSection', 'physicalLocation']) delete details[key];
      write.run(JSON.stringify(details), work.id);
    }

    const rows = db.prepare("SELECT source_id AS id, bookcase, shelf, shelf_section FROM physical_source_detail WHERE TRIM(COALESCE(bookcase, '')) != '' OR TRIM(COALESCE(shelf_section, '')) != ''").all() as { id: string; bookcase: string | null; shelf: string | null; shelf_section: string | null }[];
    const keep = db.prepare('INSERT OR IGNORE INTO shelf_place_before (source_id, bookcase, shelf, shelf_section) VALUES (?, ?, ?, ?)');
    const join = db.prepare('UPDATE physical_source_detail SET shelf = ?, bookcase = NULL, shelf_section = NULL WHERE source_id = ?');
    for (const row of rows) { keep.run(row.id, row.bookcase, row.shelf, row.shelf_section); join.run(joinedShelf(row.bookcase, row.shelf, row.shelf_section) ?? null, row.id); }
  },

  down(db) {
    db.exec(`
      UPDATE physical_source_detail SET (bookcase, shelf, shelf_section) = (SELECT b.bookcase, b.shelf, b.shelf_section FROM shelf_place_before b WHERE b.source_id = physical_source_detail.source_id)
        WHERE source_id IN (SELECT source_id FROM shelf_place_before);
      DROP TABLE IF EXISTS shelf_place_before;
      ALTER TABLE physical_source_detail DROP COLUMN shelf_number;
    `);
  },
};

export default migration;
