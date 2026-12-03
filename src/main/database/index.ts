/**
 * Baglib — Database Module Entry Point
 *
 * Initializes the SQLite database and runs pending migrations.
 * Import and call `initializeDatabase()` once during app startup
 * (before registering IPC handlers that depend on the database).
 *
 * Re-exports `getDatabase` and `closeDatabase` for use by
 * repository implementations and the shutdown hook.
 */

import { getDatabase, getDatabasePath, closeDatabase } from './connection';
import path from 'node:path';
import { beginPendingDatabase, pendingDatabase, type DatabaseSwap } from './pending-database';
import { runMigrations } from './migrator';
import { migrations } from './migrations';

import { SeedService } from './seed.service';
import { backupBeforeMigrations } from './migration-backup';
import { StudyNotesService } from '../services/study-notes';
import { settingsRepository } from './repositories/settings.repository';

let swap: DatabaseSwap | null = null;
/** Startup only, after the single-instance lock and before the handlers are registered: put a prepared library (KEY-64) in place. */
export function applyPendingDatabase(): void {
  if (!pendingDatabase(path.dirname(getDatabasePath()))) return;
  // Reading a setting while modules load opens the library; the settings repository reopens it by itself.
  closeDatabase();
  swap = beginPendingDatabase(getDatabasePath());
}

/**
 * Opens the database, runs any pending migrations, and returns the instance.
 * Safe to call multiple times — connection is a singleton, migrations are idempotent.
 */
export async function initializeDatabase() {
  let db: ReturnType<typeof getDatabase>;
  try {
    db = getDatabase();
    backupBeforeMigrations(db,migrations);
    runMigrations(db, migrations);
    swap?.commit();
  } catch (error) {
    // The library that was replaced goes back, so the next start opens it again.
    if (swap) { closeDatabase(); swap.rollback(); }
    throw error;
  } finally { swap = null; }
  // Legacy notes stay in place until converted, so a failure here must not stop the app opening.
  try {
    new StudyNotesService(settingsRepository,db).convertLegacy();
  } catch (error) {
    console.error('[baglib] Legacy note conversion failed:', error);
  }
  
  // Seed the database if it's empty
  // Development runs (not inside app.asar) also seed the committed sample books; live harnesses only when they ask.
  const live = Boolean(process.env.BAGLIB_LIVE_DIR) && process.env.BAGLIB_SAMPLES_ONLY !== '1';
  const sampleBooks = __dirname.includes('app.asar') || live ? null : path.join(process.cwd(), 'samples', 'books');
  const seeder = new SeedService(db, sampleBooks);
  await seeder.seedIfEmpty();

  return db;
}

export { getDatabase, closeDatabase };
