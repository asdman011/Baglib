/**
 * BagLib — installs the user's Arabic lexicons pack when BagLib starts (KEY-494).
 * The pack stays a local file the user supplied; nothing is fetched. It runs once per profile: after a
 * successful import, or once the user removes the lexicons, it never runs again by itself.
 */
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { ARABIC_LEXICON_SPECS } from './arabic-lexicons';

const AUTO_INSTALL_STATE = 'dictionary.lexiconPack.v1';
const PACK_NAME = 'arabic_lexicons-main.zip';

/** Where a pack supplied by the user is looked for: beside the app, then in the profile's dictionaries folder. */
export function findLexiconPack(appPath: string, userDataDir: string): string | null {
  const places = [path.join(appPath, 'repos', PACK_NAME), path.join(userDataDir, 'dictionaries', PACK_NAME)];
  return places.find(file => { try { return fs.statSync(file).isFile(); } catch { return false; } }) ?? null;
}

export function settleLexiconPack(db: Database.Database, state: 'installed' | 'removed'): void {
  db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .run(AUTO_INSTALL_STATE, JSON.stringify(state), new Date().toISOString());
}

/** True while the pack was never installed here (an interrupted import leaves some lexicons and no settled state). */
export function needsLexiconPack(db: Database.Database): boolean {
  if (db.prepare(`SELECT 1 FROM app_settings WHERE key = ?`).get(AUTO_INSTALL_STATE)) return false;
  const { c } = db.prepare(`SELECT COUNT(*) AS c FROM dictionaries WHERE id LIKE 'arlex-%'`).get() as { c: number };
  if (c >= ARABIC_LEXICON_SPECS.filter(spec => spec.table !== null).length) {
    settleLexiconPack(db, 'installed');
    return false;
  }
  return true;
}
