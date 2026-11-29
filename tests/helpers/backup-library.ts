import type { TestContext } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { SqliteSettingsRepository } from '../../src/main/database/repositories/settings.repository';
import { beginPendingDatabase } from '../../src/main/database/pending-database';
import { CloudVault } from '../../src/main/services/pdf-editor/cloud-vault';
import { CloudBackup } from '../../src/main/services/sync/drive-backup';

/** A library on disk with a backup service that talks to a stand-in. */
export function backupLibrary(t: TestContext, remote: { fetch: typeof fetch; openBrowser(url: string, host?: string): Promise<void> }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-drive-test-'));
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir);
  const file = path.join(dataDir, 'baglib.db'), key = randomBytes(32);
  let db = new Database(file);
  db.pragma('journal_mode = WAL');
  runMigrations(db, migrations);
  const cipher = {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => { const iv = randomBytes(12), enc = createCipheriv('aes-256-gcm', key, iv); return Buffer.concat([iv, enc.update(value), enc.final(), enc.getAuthTag()]); },
    decryptString: (value: Buffer) => { const dec = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12)); dec.setAuthTag(value.subarray(-16)); return Buffer.concat([dec.update(value.subarray(12, -16)), dec.final()]).toString('utf8'); },
  };
  const settings = { get: <T,>(name: string) => new SqliteSettingsRepository(db).get<T>(name), set: (name: string, value: unknown) => new SqliteSettingsRepository(db).set(name, value), delete: (name: string) => new SqliteSettingsRepository(db).delete(name) };
  const vault = new CloudVault(settings, cipher);
  const options = { advanced: false };
  const cloud = new CloudBackup({ vault, request: remote.fetch, pause: () => new Promise(resolve => setTimeout(resolve, 1)), database: () => db, dataDir: () => dataDir, tempDir: () => path.join(root, 'temp'), migrations, appVersion: '0.1.0', openBrowser: remote.openBrowser, advanced: () => options.advanced });
  t.after(() => { cloud.cancel(); db.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });
  const addBook = (id: string, title: string) => db.prepare('INSERT INTO work(id,title) VALUES(?,?)').run(id, title);
  return { root, dataDir, file, vault, cloud, options, settings, addBook, get db() { return db; }, restart() { db.close(); const swap = beginPendingDatabase(file); db = new Database(file); runMigrations(db, migrations); swap?.commit(); return swap; } };
}
export const titles = (db: Database.Database) => (db.prepare('SELECT title FROM work ORDER BY id').all() as { title: string }[]).map(row => row.title);
