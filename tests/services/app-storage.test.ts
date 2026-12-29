import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyStoragePath, limitState, normalizeLimitGb, GB } from '../../src/shared/app-storage';
import { checkMoveTarget, copyDataFolder, isLenientPath, locationFileFor, measureDataFolder, readDataLocation, removeOldDataFolder, writeDataLocation } from '../../src/main/services/app-storage';

const made: string[] = [];
after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
const tmp = () => { made.push(fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-app-storage-'))); return made[made.length - 1]; };
const put = (file: string, bytes: number) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.alloc(bytes)); };

test('KEY-623: files are grouped the way the Storage page shows them', () => {
  assert.equal(classifyStoragePath('data/baglib.db'), 'library');
  assert.equal(classifyStoragePath('data\\migration-backups\\before-migration-1.db'), 'backups');
  assert.equal(classifyStoragePath('snapshots/a.zip'), 'backups');
  assert.equal(classifyStoragePath('quran/packs/x/0.sqlite'), 'quran');
  assert.equal(classifyStoragePath('partitions/bayan_poetry.sqlite-wal'), 'references');
  assert.equal(classifyStoragePath('sunnah/corpus.sqlite'), 'references');
  assert.equal(classifyStoragePath('partitions/baglib_feed.sqlite'), 'feed');
  assert.equal(classifyStoragePath('Partitions/baglib-feed/Cache/Cache_Data/f_01'), 'browserCache');
  assert.equal(classifyStoragePath('Code Cache/js/abc'), 'browserCache');
  assert.equal(classifyStoragePath('partitions/coursera/IndexedDB/x.ldb'), 'browserData');
  assert.equal(classifyStoragePath('Local State'), 'browserData');
  assert.equal(classifyStoragePath('extensions/ublock/manifest.json'), 'other');
});

test('KEY-623: the limit warns at 90% and when it is passed', () => {
  assert.equal(normalizeLimitGb('15'), 15);
  assert.equal(normalizeLimitGb(-3), 0);
  assert.equal(normalizeLimitGb(null), 0);
  assert.equal(limitState(20 * GB, 0), 'none');
  assert.equal(limitState(8 * GB, 10), 'ok');
  assert.equal(limitState(9 * GB, 10), 'near');
  assert.equal(limitState(10 * GB, 10), 'over');
});

test('KEY-623: measuring adds up every file by group', async () => {
  const root = tmp();
  put(path.join(root, 'data', 'baglib.db'), 300);
  put(path.join(root, 'data', 'migration-backups', 'b.db'), 200);
  put(path.join(root, 'Cache', 'Cache_Data', 'f'), 50);
  const result = await measureDataFolder(root, 1);
  assert.equal(result.totalBytes, 550);
  assert.equal(result.categories.library, 300);
  assert.equal(result.categories.backups, 200);
  assert.equal(result.categories.browserCache, 50);
  assert.equal((await measureDataFolder(path.join(root, 'missing'))).totalBytes, 0);
});

test('KEY-623: the location file survives a round trip and ignores junk', () => {
  const dir = tmp();
  const file = locationFileFor(path.join(dir, 'baglib'));
  assert.equal(file, path.join(dir, 'baglib.location.json'));
  assert.deepEqual(readDataLocation(file), {});
  writeDataLocation(file, { path: path.join(dir, 'D'), pending: { to: path.join(dir, 'E') }, previous: undefined });
  assert.deepEqual(readDataLocation(file), { path: path.join(dir, 'D'), pending: { to: path.join(dir, 'E') }, previous: undefined, error: undefined });
  fs.writeFileSync(file, JSON.stringify({ path: 'relative/path', pending: { to: 5 } }));
  assert.deepEqual(readDataLocation(file), { path: undefined, pending: undefined, previous: undefined, error: undefined });
});

test('KEY-623: a move target must be outside the data folder and empty', async () => {
  const root = tmp();
  const current = path.join(root, 'baglib');
  put(path.join(current, 'data', 'baglib.db'), 10);
  const emptyDir = path.join(root, 'empty'); fs.mkdirSync(emptyDir);
  const busyDir = path.join(root, 'busy'); put(path.join(busyDir, 'notes.txt'), 1);
  assert.deepEqual(await checkMoveTarget(current, current, emptyDir, 10), { ok: true, target: emptyDir });
  assert.deepEqual(await checkMoveTarget(current, current, busyDir, 10), { ok: true, target: path.join(busyDir, 'BagLib') });
  assert.deepEqual(await checkMoveTarget(current, current, current, 10), { ok: false, reason: 'same' });
  assert.deepEqual(await checkMoveTarget(current, current, path.join(current, 'data'), 10), { ok: false, reason: 'inside' });
  put(path.join(busyDir, 'BagLib', 'x'), 1);
  assert.deepEqual(await checkMoveTarget(current, current, busyDir, 10), { ok: false, reason: 'not-empty' });
  assert.deepEqual(await checkMoveTarget(current, current, emptyDir, Number.MAX_SAFE_INTEGER), { ok: false, reason: 'no-space' });
});

test('KEY-623: the copy skips caches, keeps everything else, and only Chromium files may be skipped on error', async () => {
  const from = tmp(), to = path.join(tmp(), 'moved');
  put(path.join(from, 'data', 'baglib.db'), 100);
  put(path.join(from, 'quran', 'packs', 'a', '0.sqlite'), 50);
  put(path.join(from, 'Cache', 'Cache_Data', 'f'), 999);
  put(path.join(from, 'Partitions', 'feed', 'Code Cache', 'js', 'x'), 999);
  put(path.join(from, 'Partitions', 'feed', 'Local Storage', 'leveldb', '000.ldb'), 7);
  put(path.join(from, 'lockfile'), 0);
  const seen: number[] = [];
  const result = await copyDataFolder(from, to, p => seen.push(p.copiedBytes));
  assert.equal(result.copiedBytes, 157);
  assert.equal(result.files, 3);
  assert.ok(fs.existsSync(path.join(to, 'data', 'baglib.db')));
  assert.ok(!fs.existsSync(path.join(to, 'Cache')));
  assert.ok(!fs.existsSync(path.join(to, 'Partitions', 'feed', 'Code Cache')));
  assert.equal(seen.at(-1), 157);
  assert.equal(isLenientPath('Partitions/feed/Network/Cookies'), true);
  assert.equal(isLenientPath('Local State'), true);
  assert.equal(isLenientPath('partitions/baglib_feed.sqlite'), false);
  assert.equal(isLenientPath('data/baglib.db'), false);
});

test('KEY-623: the old folder is removed after a move, never the one in use', async () => {
  const root = tmp();
  const old = path.join(root, 'old'), current = path.join(root, 'new');
  put(path.join(old, 'data', 'baglib.db'), 10); fs.mkdirSync(current);
  assert.equal(await removeOldDataFolder(current, current), null);
  assert.ok(fs.existsSync(current));
  assert.equal(await removeOldDataFolder(old, current), null);
  assert.deepEqual(fs.readdirSync(root), ['new']);
  assert.equal(await removeOldDataFolder(path.join(root, 'gone'), current), null);
});
