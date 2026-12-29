import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanUpLeftovers, pruneMigrationBackups, removeStalePoetryStaging } from '../../src/main/services/storage-cleanup';

const made: string[] = [];
after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
const tmp = () => { made.push(fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-cleanup-'))); return made[made.length - 1]; };
const write = (file: string, bytes: number, ageMs = 0) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.alloc(bytes));
  const at = new Date(Date.now() - ageMs);
  fs.utimesSync(file, at, at);
};
const age = (target: string, ageMs: number) => { const at = new Date(Date.now() - ageMs); fs.utimesSync(target, at, at); };
const uuid = 'e8a7b161-5b65-484c-8ead-9cc90c653a16';
const HOUR = 3_600_000;

test('KEY-622: keeps the two newest update backups and removes older ones and stale temporary copies', async () => {
  const dir = tmp();
  for (const at of [1793616415764, 1793847551577, 1794001656305, 1797000000000]) write(path.join(dir, `before-migration-${at}-${uuid}.db`), 100);
  write(path.join(dir, `before-migration-1793616415764-${uuid}.db.tmp-shm`), 10, 2 * HOUR);
  write(path.join(dir, `before-migration-1797000000001-${uuid}.db.tmp`), 10); // a copy being made right now
  write(path.join(dir, 'notes.txt'), 10, 100 * HOUR); // not ours
  write(path.join(dir, `before-migration-1793616415764-${uuid}.db-wal`), 7); // side file of an old backup
  write(path.join(dir, `before-migration-1797000000000-${uuid}.db-shm`), 7); // side file of a kept backup
  const result = await pruneMigrationBackups(dir);
  assert.deepEqual(fs.readdirSync(dir).sort(), [`before-migration-1794001656305-${uuid}.db`, `before-migration-1797000000000-${uuid}.db`, `before-migration-1797000000000-${uuid}.db-shm`, `before-migration-1797000000001-${uuid}.db.tmp`, 'notes.txt'].sort());
  assert.equal(result.removed.length, 4);
  assert.equal(result.bytes, 217);
  assert.deepEqual(await pruneMigrationBackups(path.join(dir, 'missing')), { removed: [], bytes: 0 });
});

test('KEY-622: removes poetry import leftovers untouched for a day, never a running or finished import', async () => {
  const parts = tmp();
  write(path.join(parts, '.poetry-old', 'partitions', 'bayan_poetry.sqlite'), 500, 30 * 24 * HOUR);
  age(path.join(parts, '.poetry-old', 'partitions'), 30 * 24 * HOUR);
  age(path.join(parts, '.poetry-old'), 30 * 24 * HOUR);
  write(path.join(parts, '.poetry-pack-old.sqlite'), 300, 48 * HOUR);
  write(path.join(parts, '.poetry-running', 'partitions', 'bayan_poetry.sqlite'), 50, 0); // still being written
  fs.utimesSync(path.join(parts, '.poetry-running'), new Date(Date.now() - 48 * HOUR), new Date(Date.now() - 48 * HOUR));
  write(path.join(parts, 'bayan_poetry.sqlite'), 900, 48 * HOUR); // the real corpus
  const result = await removeStalePoetryStaging(parts);
  assert.deepEqual(fs.readdirSync(parts).sort(), ['.poetry-running', 'bayan_poetry.sqlite']);
  assert.equal(result.bytes, 800);
});

test('KEY-622: cleanUpLeftovers covers both places', async () => {
  const user = tmp();
  for (const at of [1, 2, 3]) write(path.join(user, 'data', 'migration-backups', `before-migration-${at}-${uuid}.db`), 10);
  write(path.join(user, 'partitions', '.poetry-x', 'f'), 5, 72 * HOUR);
  age(path.join(user, 'partitions', '.poetry-x'), 72 * HOUR);
  const result = await cleanUpLeftovers(user, path.join(user, 'data'));
  assert.equal(result.removed.length, 2);
  assert.equal(result.bytes, 15);
});
