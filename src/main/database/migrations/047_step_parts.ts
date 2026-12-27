/**
 * Baglib — Migration 047: a pathway step names its source, with a start and an end (KEY-857).
 *
 * A step held only a stage and a title, and its source was guessed. A step can now have one source or several: pages of a
 * book, minutes of a lecture, cards of a deck or parts of a course, with the furthest place reached inside that part.
 * Steps without a part stay as they were.
 */

import type { Migration } from '../migrator';

const migration: Migration = {
  id: 47,
  name: 'step_parts',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS pathway_step_part (
        id TEXT PRIMARY KEY,
        step_id TEXT NOT NULL REFERENCES pathway_item(id) ON DELETE CASCADE,
        sort_order INTEGER NOT NULL DEFAULT 0,
        reference TEXT NOT NULL,
        title TEXT NOT NULL,
        unit TEXT NOT NULL CHECK(unit IN ('pages','seconds','cards','parts','whole')),
        part_start INTEGER,
        part_end INTEGER,
        reached INTEGER,
        done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0,1)),
        created_at TEXT NOT NULL,
        CHECK(part_start IS NULL OR part_end IS NULL OR part_end >= part_start)
      );
      CREATE INDEX IF NOT EXISTS idx_pathway_step_part_step ON pathway_step_part(step_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_pathway_step_part_reference ON pathway_step_part(reference);
    `);
  },
  down(db) { db.exec('DROP TABLE IF EXISTS pathway_step_part;'); },
};

export default migration;
