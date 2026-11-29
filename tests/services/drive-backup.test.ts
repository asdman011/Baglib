import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import Database from 'better-sqlite3';
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate';
import { FakeGoogle } from '../helpers/fake-google';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { SqliteSettingsRepository } from '../../src/main/database/repositories/settings.repository';
import { beginPendingDatabase, cancelPendingDatabase, createStagingFolder, keptDatabases, lastDatabaseSwap, pendingDatabase, publishPendingDatabase } from '../../src/main/database/pending-database';
import { CloudVault } from '../../src/main/services/pdf-editor/cloud-vault';
import { backupFailure, GoogleDriveBackup } from '../../src/main/services/sync/drive-backup';
import { companionEntry } from '../../src/main/services/sync/backup-archive';
import { isDeviceSetting, withoutSecrets } from '../../src/main/services/sync/backup-settings';
import { DriveClient } from '../../src/main/services/sync/drive-client';
import { extractZipEntry, readZipEntries, writeZip } from '../../src/main/services/sync/zip-file';
import { BAGLIB_GOOGLE_CLIENT_ID, DRIVE_BACKUP_ERRORS, type DriveBackupProgress } from '../../src/shared/drive-backup';
import { translations } from '../../src/renderer/translations';

const TITLE = 'عِلْمُ الحديث — Hadith science';
function library(t: TestContext, cipherKey = randomBytes(32)) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-drive-test-'));
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir);
  const file = path.join(dataDir, 'baglib.db');
  let db = new Database(file);
  db.pragma('journal_mode = WAL');
  runMigrations(db, migrations);
  const google = new FakeGoogle();
  const cipher = {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => { const iv = randomBytes(12), enc = createCipheriv('aes-256-gcm', cipherKey, iv); return Buffer.concat([iv, enc.update(value), enc.final(), enc.getAuthTag()]); },
    decryptString: (value: Buffer) => { const dec = createDecipheriv('aes-256-gcm', cipherKey, value.subarray(0, 12)); dec.setAuthTag(value.subarray(-16)); return Buffer.concat([dec.update(value.subarray(12, -16)), dec.final()]).toString('utf8'); },
  };
  const settings = { get: <T,>(key: string) => new SqliteSettingsRepository(db).get<T>(key), set: (key: string, value: unknown) => new SqliteSettingsRepository(db).set(key, value), delete: (key: string) => new SqliteSettingsRepository(db).delete(key) };
  const vault = new CloudVault(settings, cipher);
  const drive = new GoogleDriveBackup({ vault, client: new DriveClient(vault, google.fetch, async () => {}), database: () => db, dataDir: () => dataDir, tempDir: () => path.join(root, 'temp'), migrations, appVersion: '0.1.0', openBrowser: google.openBrowser });
  t.after(() => { db.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });
  const addBook = (id: string, title: string) => db.prepare('INSERT INTO work(id,title) VALUES(?,?)').run(id, title);
  return { root, dataDir, file, google, vault, drive, settings, addBook, get db() { return db; }, restart() { db.close(); const swap = beginPendingDatabase(file); db = new Database(file); runMigrations(db, migrations); swap?.commit(); return swap; } };
}
const code = (expected: string) => (error: unknown) => { assert.equal(backupFailure(error), expected); return true; };
const titles = (db: Database.Database) => (db.prepare('SELECT title FROM work ORDER BY id').all() as { title: string }[]).map(row => row.title);

test('sign-in, backup, list, restore at the next start and disconnect, end to end against the stand-in', async t => {
  const app = library(t);
  app.addBook('w1', TITLE);
  app.settings.set('baglib.example', { theme: 'sepia' });
  fs.mkdirSync(path.join(app.root, 'boards'));
  fs.writeFileSync(path.join(app.root, 'boards', 'b1.json'), '{"لوحة":1}');
  fs.mkdirSync(path.join(app.dataDir, 'card-media'));
  fs.writeFileSync(path.join(app.dataDir, 'card-media', 'a.png'), randomBytes(5000));
  assert.equal((await app.drive.connect('ar')).connected, true);
  const stages: DriveBackupProgress[] = [];
  const item = await app.drive.backup(progress => stages.push(progress));
  assert.equal(item.books, 1);
  assert.deepEqual([...new Set(stages.map(stage => stage.stage))], ['preparing', 'uploading']);
  assert.equal(stages.at(-1)!.done, stages.at(-1)!.total);
  const list = await app.drive.list();
  assert.equal(list.account.email, app.google.email);
  assert.deepEqual(list.items.map(entry => entry.id), [item.id]);
  const folder = [...app.google.files.values()].find(file => file.mimeType.endsWith('folder'))!;
  assert.deepEqual([folder.name, app.google.files.get(item.id)!.parents[0]], ['BagLib Backups', folder.id]);
  // A second backup uses the same folder.
  await app.drive.backup(() => {});
  assert.equal([...app.google.files.values()].filter(file => file.mimeType.endsWith('folder')).length, 1);

  // The library changes afterwards; the restore must not touch it before the restart.
  app.addBook('w2', 'later');
  fs.rmSync(path.join(app.dataDir, 'card-media', 'a.png'));
  fs.writeFileSync(path.join(app.root, 'boards', 'b1.json'), '{"newer":true}');
  const status = await app.drive.restore(item.id, () => {});
  assert.equal(status.pending?.kind, 'restore');
  assert.deepEqual(titles(app.db), [TITLE, 'later']);
  assert.ok(app.restart());
  assert.deepEqual(titles(app.db), [TITLE]);
  assert.deepEqual(app.settings.get('baglib.example'), { theme: 'sepia' });
  assert.equal(fs.statSync(path.join(app.dataDir, 'card-media', 'a.png')).size, 5000);
  assert.equal(fs.readFileSync(path.join(app.root, 'boards', 'b1.json'), 'utf8'), '{"newer":true}', 'an existing file is never overwritten');
  assert.equal(pendingDatabase(app.dataDir), null);
  assert.deepEqual([lastDatabaseSwap(app.dataDir)?.kind, lastDatabaseSwap(app.dataDir)?.ok], ['restore', true]);
  // The replaced library is kept whole.
  const [kept] = keptDatabases(app.dataDir);
  const earlier = new Database(path.join(app.dataDir, 'kept-databases', kept.name));
  assert.deepEqual(titles(earlier), [TITLE, 'later']);
  earlier.close();
  // This device's sign-in survives its own restore.
  assert.equal(app.drive.status().connected, true);
  assert.equal((await app.drive.list()).items.length, 2);
  assert.equal((await app.drive.disconnect()).connected, false);
  assert.equal(app.google.revoked, true);
  await assert.rejects(app.drive.backup(() => {}), code('not-connected'));
  assert.deepEqual(fs.readdirSync(path.join(app.root, 'temp')), [], 'nothing is left in the temporary folder');
});

test('no password, key, token or app lock is in the file sent to Drive, and a restore keeps the ones on the device', async t => {
  const app = library(t);
  app.settings.set('ai_settings', { provider: 'gemini', geminiApiKey: 'SECRET-GEMINI', maxTokens: 900 });
  app.settings.set('cloud_storage_config', { provider: 'webdav', webdav: { url: 'https://dav.invalid', username: 'reader', password: 'SECRET-DAV' } });
  app.settings.set('app_lock:pin_hash', 'SECRET-PIN');
  app.settings.set('private.other', 'SECRET-PRIVATE');
  await app.drive.connect('en');
  const refresh = app.vault.read('google-backup').tokens!.refresh!;
  const item = await app.drive.backup(() => {});
  const zip = unzipSync(new Uint8Array(app.google.files.get(item.id)!.bytes));
  const manifest = JSON.parse(strFromU8(zip['manifest.json'])) as { checksum: string };
  assert.equal(createHash('sha256').update(zip['baglib.db']).digest('hex'), manifest.checksum, 'fflate (the local snapshot restore) reads the file too');
  const text = Buffer.from(zip['baglib.db']).toString('latin1');
  for (const secret of ['SECRET-', refresh, 'private.pdf-cloud']) assert.ok(!text.includes(secret), secret);
  assert.ok(text.includes('https://dav.invalid'));
  // Another moment: the keys on the device have changed since.
  app.settings.set('ai_settings', { provider: 'claude', claudeApiKey: 'NEW-KEY' });
  app.settings.set('app_lock:pin_hash', 'NEW-PIN');
  await app.drive.restore(item.id, () => {});
  app.restart();
  assert.deepEqual(app.settings.get('ai_settings'), { provider: 'claude', claudeApiKey: 'NEW-KEY' });
  assert.equal(app.settings.get('app_lock:pin_hash'), 'NEW-PIN');
  assert.equal(app.settings.get('private.other'), 'SECRET-PRIVATE');
  assert.equal(app.drive.status().connected, true);
});

test('a first device without sign-ins gets the settings with their secrets empty', () => {
  assert.deepEqual(withoutSecrets({ a: [{ apiKey: 'x', name: 'n' }], secretAccessKey: 'y', maxTokens: 5, tokens: ['t'] }), { value: { a: [{ apiKey: '', name: 'n' }], secretAccessKey: '', maxTokens: 5, tokens: ['t'] }, found: true });
  assert.equal(withoutSecrets({ password: '' }).found, false);
  for (const key of ['private.x', 'app_lock:config', 'courses.coursera.account.v1', 'some_api_key']) assert.ok(isDeviceSetting(key), key);
  for (const key of ['theme', 'planner.prefs.v1', 'anki.collection.v1']) assert.ok(!isDeviceSetting(key), key);
});

test('sign-in: refusal, cancellation, a missing or wrong client secret, a withheld permission and no network', async t => {
  const app = library(t);
  app.google.browser = 'deny';
  await assert.rejects(app.drive.connect('ar'), code('cancelled'));
  app.google.browser = 'ignore';
  const waiting = app.drive.connect('ar');
  assert.equal(app.drive.status().signingIn, true);
  await assert.rejects(app.drive.connect('ar'), code('busy'));
  await new Promise(resolve => setTimeout(resolve, 50));
  app.drive.cancel();
  await assert.rejects(waiting, code('cancelled'));
  assert.equal(app.drive.status().signingIn, false);
  app.google.browser = 'accept';
  app.google.requireSecret = 'stand-in-only';
  await assert.rejects(app.drive.connect('ar'), code('client-secret'));
  assert.equal(app.drive.setSecret('wrong').hasSecret, true);
  await assert.rejects(app.drive.connect('ar'), code('client-secret'));
  const status = app.drive.setSecret(' stand-in-only ');
  assert.ok(!JSON.stringify(status).includes('stand-in-only'), 'the secret is never returned');
  assert.ok(!JSON.stringify(app.db.prepare('SELECT value FROM app_settings').all()).includes('stand-in-only'), 'the secret is stored encrypted');
  app.google.scope = 'openid';
  await assert.rejects(app.drive.connect('ar'), code('permission-denied'));
  assert.equal(app.drive.status().connected, false);
  app.google.scope = 'https://www.googleapis.com/auth/drive.file';
  app.google.offline = true;
  await assert.rejects(app.drive.connect('en'), code('offline'));
  app.google.offline = false;
  assert.equal((await app.drive.connect('en')).connected, true);
  assert.equal(app.vault.read('google-backup').config.clientId, BAGLIB_GOOGLE_CLIENT_ID);
  // The PDF tools' own sign-in is another one.
  assert.equal(app.vault.read('google').tokens, undefined);
  assert.equal(app.drive.setSecret('').hasSecret, false);
  for (const bad of [5, 'a b', 'x'.repeat(300), 'سر']) assert.throws(() => app.drive.setSecret(bad), /invalid-request/u);
});

test('a refused access token is renewed once; an ended sign-in is forgotten and asks to sign in again', async t => {
  const app = library(t);
  await app.drive.connect('en');
  app.google.expireAccess();
  assert.equal((await app.drive.list()).items.length, 0);
  app.google.expireAccess();
  app.google.refreshValid = false;
  await assert.rejects(app.drive.list(), code('sign-in-expired'));
  assert.equal(app.drive.status().connected, false);
  await assert.rejects(app.drive.backup(() => {}), code('not-connected'));
});

test('a dropped connection resumes the upload; a full Drive, no network and cancelling leave nothing behind', async t => {
  const app = library(t);
  // More than two parts of 8 MB that do not compress.
  fs.mkdirSync(path.join(app.root, 'covers'));
  fs.writeFileSync(path.join(app.root, 'covers', 'big.jpg'), randomBytes(18 * 1024 * 1024));
  await app.drive.connect('en');
  app.google.partFailures = ['drop', 503];
  app.google.keepOnly = 256 * 1024 * 3;
  const item = await app.drive.backup(() => {});
  const stored = app.google.files.get(item.id)!;
  assert.equal(createHash('sha256').update(stored.bytes).digest('hex'), stored.appProperties.sha256);
  const before = app.google.files.size;
  app.google.partFailures = [403];
  await assert.rejects(app.drive.backup(() => {}), code('drive-full'));
  app.google.limit = String(app.google.usage + 1000);
  await assert.rejects(app.drive.backup(() => {}), code('drive-full'));
  app.google.limit = null; // Unlimited storage.
  app.google.partFailures = ['drop', 'drop', 'drop', 'drop', 'drop', 'drop'];
  await assert.rejects(app.drive.backup(() => {}), code('offline'));
  app.google.partFailures = [];
  app.google.beforePart = () => app.drive.cancel();
  await assert.rejects(app.drive.backup(() => {}), code('cancelled'));
  app.google.beforePart = null;
  for (const [reason, status, expected] of [['accessNotConfigured', 403, 'api-disabled'], ['userRateLimitExceeded', 403, 'rate-limited'], ['forbidden', 403, 'permission-denied'], ['backendError', 500, 'network']] as const) {
    app.google.refuse = { status, reason };
    await assert.rejects(app.drive.list(), code(expected));
  }
  app.google.refuse = null;
  app.google.offline = true;
  await assert.rejects(app.drive.list(), code('offline'));
  app.google.offline = false;
  assert.equal(app.google.files.size, before);
  assert.deepEqual(fs.readdirSync(path.join(app.root, 'temp')), []);
  assert.equal(app.drive.status().busy, null);
});

test('a damaged, foreign, newer or unsafe file is refused before anything is prepared', async t => {
  const app = library(t);
  app.addBook('w1', TITLE);
  await app.drive.connect('en');
  const item = await app.drive.backup(() => {});
  const stored = app.google.files.get(item.id)!, good = stored.bytes;
  const put = (bytes: Buffer) => { stored.bytes = bytes; stored.appProperties.sha256 = createHash('sha256').update(bytes).digest('hex'); };
  const remake = (change: (entries: Record<string, Uint8Array>, manifest: Record<string, unknown>) => void) => {
    const entries = unzipSync(new Uint8Array(good)), manifest = JSON.parse(strFromU8(entries['manifest.json'])) as Record<string, unknown>;
    change(entries, manifest);
    if (entries['manifest.json']) entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    put(Buffer.from(zipSync(entries)));
  };
  const refused = async (expected: string) => {
    await assert.rejects(app.drive.restore(item.id, () => {}), code(expected));
    assert.equal(pendingDatabase(app.dataDir), null);
    assert.deepEqual(fs.readdirSync(app.dataDir).filter(name => name.startsWith('pending')), []);
  };
  // Changed in Drive without its description.
  stored.bytes = Buffer.concat([good.subarray(0, -1), Buffer.from([1])]);
  await refused('damaged');
  put(Buffer.from('not a zip at all, but long enough to look at'));
  await refused('damaged');
  put(good.subarray(0, good.length - 100));
  await refused('damaged');
  remake(entries => { delete entries['baglib.db']; });
  await refused('not-a-backup');
  remake((_, manifest) => { manifest.format = 'other'; });
  await refused('not-a-backup');
  remake((_, manifest) => { manifest.schema = 100000; });
  await refused('too-new');
  remake(entries => { entries['baglib.db'][5000] ^= 0xff; });
  await refused('damaged');
  remake((entries, manifest) => {
    entries['boards/../../evil.json'] = strToU8('{}');
    (manifest.files as unknown[]).push({ name: 'boards/../../evil.json', bytes: 2, sha256: createHash('sha256').update('{}').digest('hex') });
  });
  await refused('damaged');
  remake((entries, manifest) => {
    const text = strToU8('not sqlite');
    entries['baglib.db'] = text;
    const sha256 = createHash('sha256').update(text).digest('hex');
    manifest.checksum = sha256;
    manifest.files = (manifest.files as { name: string }[]).map(file => file.name === 'baglib.db' ? { name: 'baglib.db', bytes: text.length, sha256 } : file);
  });
  await refused('not-a-backup');
  stored.appProperties = {};
  await refused('not-a-backup');
  stored.trashed = true;
  await refused('not-found');
  await assert.rejects(app.drive.restore("x' or 1", () => {}), code('network'));
  assert.deepEqual(titles(app.db), [TITLE]);
});

test('a newer backup is marked in the list', async t => {
  const app = library(t);
  await app.drive.connect('en');
  const item = await app.drive.backup(() => {});
  assert.equal((await app.drive.list()).items[0].tooNew, false);
  app.google.files.get(item.id)!.appProperties.schema = '99999';
  assert.equal((await app.drive.list()).items[0].tooNew, true);
});

test('the swap at startup: reset, cancel, a changed file, a failing start and a start that was cut off', t => {
  const app = library(t);
  app.addBook('w1', TITLE);
  // Cancelled before the restart.
  publishPendingDatabase(app.dataDir, createStagingFolder(app.dataDir), 'reset', '');
  assert.equal(pendingDatabase(app.dataDir)?.kind, 'reset');
  cancelPendingDatabase(app.dataDir);
  assert.equal(app.restart(), null);
  assert.deepEqual(titles(app.db), [TITLE]);
  // The prepared file changed on disk: the current library stays.
  let staging = createStagingFolder(app.dataDir);
  fs.writeFileSync(path.join(staging, 'baglib.db'), 'first');
  publishPendingDatabase(app.dataDir, staging, 'restore', 'x');
  fs.writeFileSync(path.join(app.dataDir, 'pending-database', 'baglib.db'), 'changed');
  assert.equal(app.restart(), null);
  assert.deepEqual(titles(app.db), [TITLE]);
  assert.equal(lastDatabaseSwap(app.dataDir)?.ok, false);
  assert.equal(pendingDatabase(app.dataDir), null);
  // Another program holds the library: it stays, and the prepared one waits.
  if (process.platform === 'win32') {
    publishPendingDatabase(app.dataDir, createStagingFolder(app.dataDir), 'reset', '');
    app.db.prepare('SELECT 1').get();
    assert.equal(beginPendingDatabase(app.file), null);
    assert.deepEqual(titles(app.db), [TITLE]);
    assert.equal(pendingDatabase(app.dataDir)?.kind, 'reset');
    cancelPendingDatabase(app.dataDir);
  }
  // The new library cannot be opened: rolled back.
  staging = createStagingFolder(app.dataDir);
  fs.writeFileSync(path.join(staging, 'baglib.db'), 'not a database');
  publishPendingDatabase(app.dataDir, staging, 'restore', 'x');
  app.db.close();
  const swap = beginPendingDatabase(app.file)!;
  assert.equal(fs.readFileSync(app.file, 'utf8'), 'not a database');
  swap.rollback();
  assert.equal(app.restart(), null);
  assert.deepEqual(titles(app.db), [TITLE]);
  assert.deepEqual(keptDatabases(app.dataDir), []);
  // Cut off after the old library was moved and before the new one arrived.
  staging = createStagingFolder(app.dataDir);
  const other = new Database(path.join(staging, 'baglib.db'));
  runMigrations(other, migrations);
  other.prepare('INSERT INTO work(id,title) VALUES(?,?)').run('o', 'other');
  other.close();
  const pending = publishPendingDatabase(app.dataDir, staging, 'restore', 'x');
  app.db.close();
  fs.mkdirSync(path.join(app.dataDir, 'kept-databases'), { recursive: true });
  fs.renameSync(app.file, path.join(app.dataDir, 'kept-databases', `baglib-${pending.createdAt.replace(/[:.]/gu, '-')}-restore.db`));
  assert.ok(app.restart());
  assert.deepEqual(titles(app.db), ['other']);
  // Reset: an empty library, the previous one kept.
  publishPendingDatabase(app.dataDir, createStagingFolder(app.dataDir), 'reset', '');
  assert.equal(app.restart()?.kind, 'reset');
  assert.deepEqual(titles(app.db), []);
  assert.deepEqual(keptDatabases(app.dataDir).map(item => item.reason).sort(), ['reset', 'restore']);
});

test('ZIP files: round trip with Arabic names, empty files, and readers that agree', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-zip-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const big = path.join(root, 'big.bin'), bytes = randomBytes(3 * 1024 * 1024);
  fs.writeFileSync(big, bytes);
  const target = path.join(root, 'a.zip');
  await writeZip(target, [{ name: 'boards/لوحة.json', data: Buffer.from('{"أ":1}'.repeat(5000)) }, { name: 'covers/big.jpg', file: big, store: true }, { name: 'covers/empty.jpg', data: Buffer.alloc(0), store: true }]);
  const read = unzipSync(new Uint8Array(fs.readFileSync(target)));
  assert.equal(strFromU8(read['boards/لوحة.json']), '{"أ":1}'.repeat(5000));
  assert.deepEqual(Buffer.from(read['covers/big.jpg']), bytes);
  const entries = await readZipEntries(target);
  for (const [index, entry] of entries.entries()) await extractZipEntry(target, entry, path.join(root, 'out' + index));
  assert.deepEqual(fs.readFileSync(path.join(root, 'out1')), bytes);
  assert.equal(fs.statSync(path.join(root, 'out2')).size, 0);
  await assert.rejects(extractZipEntry(target, { ...entries[0], bytes: 10 }, path.join(root, 'bomb')), /damaged/u);
  assert.ok(fs.statSync(path.join(root, 'bomb')).size <= 10, 'never writes more than announced');
  for (const name of ['boards/a.json', 'manuscript-assets/id==/data', 'boards/لوحة.json']) assert.ok(companionEntry(name), name);
  for (const name of ['boards/../x', 'boards', 'other/x', 'boards//x', 'boards/C:x', 'boards/..', 'boards/con.txt', 'boards/x.', 'boards\\x', '/boards/x', 'boards/a\u0000']) assert.equal(companionEntry(name), null, name);
});

test('every error has words in both languages', () => {
  for (const error of DRIVE_BACKUP_ERRORS) for (const language of ['ar', 'en'] as const) assert.ok(translations[language][`driveBackupError_${error}`], error);
});
