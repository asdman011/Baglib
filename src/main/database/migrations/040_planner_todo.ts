/**
 * Baglib — Migration 040: the planner becomes a Microsoft To Do–style task manager (KEY-469, approved by the user on
 * 2026-11-25: "Yes, add the fields").
 *
 * `study_task` gains:
 *   important   INTEGER 0/1   the star; the "Important" smart list
 *   my_day      TEXT NULL     the civil date (YYYY-MM-DD) the task was added to My Day; it shows there only that day
 *   steps_json  TEXT          ordered steps `[{ id, title, done }]` (max 50), validated in src/shared/study-planner.ts
 * `task_list` gains:
 *   theme       TEXT NULL     a theme id from PLANNER_THEMES (colour or picture), shown as the list's header
 * New table `study_time_log`: one row per finished timer session on a task (the study-hours timer in the mini window).
 *   task_id is kept as SET NULL when a task is deleted, so total study time is not lost.
 */

import type { Migration } from '../migrator';

const migration: Migration = {
  id: 40,
  name: 'planner_todo',
  up(db) {
    db.exec(`
      ALTER TABLE study_task ADD COLUMN important INTEGER NOT NULL DEFAULT 0 CHECK (important IN (0, 1));
      ALTER TABLE study_task ADD COLUMN my_day TEXT;
      ALTER TABLE study_task ADD COLUMN steps_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE task_list ADD COLUMN theme TEXT;
      CREATE TABLE study_time_log (
        id TEXT PRIMARY KEY,
        task_id TEXT REFERENCES study_task(id) ON DELETE SET NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT NOT NULL,
        seconds INTEGER NOT NULL CHECK (seconds > 0),
        created_at TEXT NOT NULL,
        CHECK (ended_at >= started_at)
      );
      CREATE INDEX idx_study_time_log_task ON study_time_log(task_id, started_at);
      CREATE INDEX idx_study_task_my_day ON study_task(my_day) WHERE my_day IS NOT NULL;
    `);
  },
  down(db) {
    db.exec(`
      DROP INDEX idx_study_task_my_day;
      DROP INDEX idx_study_time_log_task;
      DROP TABLE study_time_log;
      ALTER TABLE task_list DROP COLUMN theme;
      ALTER TABLE study_task DROP COLUMN steps_json;
      ALTER TABLE study_task DROP COLUMN my_day;
      ALTER TABLE study_task DROP COLUMN important;
    `);
  },
};
export default migration;
