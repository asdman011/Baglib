/**
 * Baglib — Migration 042: per-book searchable text status (KEY-582, approved 2026-12-08).
 *
 * One small table keyed by `work_id` (matching `book_content_fts.book_id` and `BookIndexer`,
 * preserving BagLib's Work → Edition → Source model) tracking whether a book's text layer is
 * searchable, partial, image-only (`needs_ocr`), garbled (`corrupt_text`), `encrypted`,
 * `unreadable`, or `not_indexed`, along with the file fingerprint it was measured on.
 */

import type { Migration } from '../migrator';

const migration: Migration = {
  id: 42,
  name: 'book_text_status',

  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS book_text_status (
        work_id TEXT PRIMARY KEY REFERENCES work(id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (
          status IN ('searchable', 'partial', 'needs_ocr', 'corrupt_text', 'encrypted', 'unreadable', 'not_indexed')
        ),
        pages_with_text INTEGER NOT NULL DEFAULT 0 CHECK (pages_with_text >= 0),
        page_count INTEGER NOT NULL DEFAULT 0 CHECK (page_count >= 0),
        file_fingerprint TEXT NOT NULL DEFAULT '',
        checked_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_book_text_status_status ON book_text_status(status);
    `);
  },

  down(db) {
    db.exec(`
      DROP INDEX IF EXISTS idx_book_text_status_status;
      DROP TABLE IF EXISTS book_text_status;
    `);
  },
};

export default migration;
