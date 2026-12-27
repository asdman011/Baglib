/**
 * Baglib — Migration 045: folders that keep the library up to date (KEY-843).
 *
 * `watched_folder` holds a folder the user added whole. `watched_folder_file` remembers every file of it that was already
 * looked at, whether it became a book, was here before or could not be read, so that a book the user removes does not come
 * back by itself. The files stay where they are; neither table owns them.
 */

import type { Migration } from '../migrator';

const migration: Migration = {
  id: 45,
  name: 'watched_folders',

  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS watched_folder (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL,
        path_key TEXT NOT NULL UNIQUE,
        pathway_id TEXT REFERENCES collection(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS watched_folder_file (
        folder_id TEXT NOT NULL REFERENCES watched_folder(id) ON DELETE CASCADE,
        path_key TEXT NOT NULL,
        PRIMARY KEY (folder_id, path_key)
      ) WITHOUT ROWID;
    `);
  },

  down(db) {
    db.exec('DROP TABLE IF EXISTS watched_folder_file; DROP TABLE IF EXISTS watched_folder;');
  },
};

export default migration;
