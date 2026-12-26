/**
 * Baglib — Migration 044: lectures that play from YouTube (KEY-835).
 *
 * Such a lecture is a Work of the type lecture with an Edition and a Source, like every other; where a file has
 * `file_source_detail`, it has `online_source_detail`. The names and pictures are kept, the video never is.
 * `title` and `thumbnail_path` are what YouTube gave last, so that a name or a picture the user chose is not replaced
 * when YouTube is asked again. `online_playlist` says which playlist a series came from and which of its videos were
 * already here, so that looking for new videos does not bring back what was removed.
 */

import type { Migration } from '../migrator';

const migration: Migration = {
  id: 44,
  name: 'online_lectures',

  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS online_source_detail (
        source_id TEXT PRIMARY KEY REFERENCES source(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        external_id TEXT NOT NULL,
        title TEXT NOT NULL,
        channel TEXT,
        thumbnail_path TEXT,
        state TEXT NOT NULL DEFAULT 'available' CHECK (state IN ('available', 'gone', 'blocked')),
        checked_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_online_source_external ON online_source_detail(provider, external_id);

      CREATE TABLE IF NOT EXISTS online_playlist (
        series_id TEXT PRIMARY KEY REFERENCES lecture_series(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        external_id TEXT NOT NULL,
        known_ids TEXT NOT NULL DEFAULT '[]',
        checked_at TEXT NOT NULL
      );
    `);
  },

  down(db) {
    db.exec('DROP TABLE IF EXISTS online_playlist; DROP TABLE IF EXISTS online_source_detail;');
  },
};

export default migration;
