/**
 * Baglib — Migration 043: a note's canvas (KEY-715, chosen by Ammar 2026-12-17).
 *
 * A note in the notes log can be opened as a canvas (AFFiNE's edgeless view of the same note). Its text
 * stays Markdown in `study_note_detail.content`, so search, links, history and export are unchanged.
 * The canvas, with its shapes, connectors, frames and canvas-only text boxes, is kept here as a BlockSuite
 * snapshot, with a hash of the Markdown it was saved with. A row exists only once the canvas has been used.
 */

import type { Migration } from '../migrator';

const migration: Migration = {
  id: 43,
  name: 'study_note_canvas',

  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS study_note_canvas (
        knowledge_id TEXT PRIMARY KEY REFERENCES knowledge(id) ON DELETE CASCADE,
        snapshot TEXT NOT NULL,
        markdown_hash TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'page' CHECK (mode IN ('page', 'edgeless')),
        updated_at TEXT NOT NULL
      );
    `);
  },

  down(db) {
    db.exec('DROP TABLE IF EXISTS study_note_canvas;');
  },
};

export default migration;
