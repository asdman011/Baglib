import { parentPort, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';
import { ContentFtsRepository } from './database/repositories/content-fts.repository';
import type { LibraryFtsQuery } from '../shared/types/full-text-search';

// Searches inside books on a read-only connection of its own, so a slow search never holds up the main process (KEY-595).
const db = new Database(workerData.filename, { readonly: true, fileMustExist: true });
db.pragma('busy_timeout = 2000');
const repo = new ContentFtsRepository(db);
parentPort!.on('message', ({ id, query, options, count }: { id: number; query: string; options?: LibraryFtsQuery; count?: boolean }) => {
  try { parentPort!.postMessage({ id, ok: true, data: count ? repo.countLibrary(query, options) : repo.searchLibrary(query, options) }); }
  catch { parentPort!.postMessage({ id, ok: false }); }
});
