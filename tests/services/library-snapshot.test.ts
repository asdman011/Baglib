/**
 * Baglib — Library Snapshot & Safe Rollback Unit Tests (KEY-147)
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import os from 'os';
import * as fflate from 'fflate';
import Database from 'better-sqlite3';
import { LibrarySnapshotService } from '../../src/main/services/sync/library-snapshot.service';
import { getDatabase, closeDatabase } from '../../src/main/database/connection';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { getDatabasePath } from '../../src/main/database/connection';
import { beginPendingDatabase, keptDatabases, pendingDatabase } from '../../src/main/database/pending-database';
import { settingsRepository } from '../../src/main/database/repositories/settings.repository';
import { StudyNotesService } from '../../src/main/services/study-notes';
import { CardMediaStore } from '../../src/main/services/card-media';

/** What starting BagLib again does with a prepared library. */
function nextStart() {
  closeDatabase();
  const swap = beginPendingDatabase(getDatabasePath());
  assert.ok(swap);
  runMigrations(getDatabase(), migrations);
  swap.commit();
}

describe('Library Snapshot & Atomic Rollback Service (KEY-147)', () => {
  let tempSnapshotsDir: string;
  let service: LibrarySnapshotService;

  beforeEach(() => {
    tempSnapshotsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-snapshot-test-'));
    process.env.BAGLIB_DATA_DIR = tempSnapshotsDir;
    closeDatabase();
    service = new LibrarySnapshotService(tempSnapshotsDir);

    // The library lives in <dir>/data, as in the app.
    const db = getDatabase();
    runMigrations(db, migrations);
    db.exec(`INSERT INTO work (id, title) VALUES ('work_mukaddimah', 'مقدمة ابن خلدون');
      INSERT INTO app_settings (key, value) VALUES ('theme', '{"mode":"dark"}'), ('private.token', '"secret-here"');
      INSERT INTO knowledge (id, work_id, knowledge_type, location) VALUES ('n1', 'work_mukaddimah', 'note', '1'), ('n2', 'work_mukaddimah', 'highlight', '1'), ('c1', 'work_mukaddimah', 'card', '1');`);
    db.exec("INSERT INTO knowledge (id, work_id, knowledge_type, location, deleted_at) VALUES ('gone', 'work_mukaddimah', 'note', '1', '2026-01-01')");
  });

  afterEach(() => {
    try {
      closeDatabase();
      delete process.env.BAGLIB_DATA_DIR;
      if (fs.existsSync(tempSnapshotsDir)) {
        fs.rmSync(tempSnapshotsDir, { recursive: true, force: true });
      }
    } catch {}
  });

  describe('Snapshot Creation & Packaging', () => {
    it('creates a compressed zip snapshot containing baglib.db and manifest', async () => {
      const res = await service.createSnapshot('Test snapshot creation');
      assert.strictEqual(res.success, true);
      assert.ok(res.data);

      const metadata = res.data;
      assert.ok(metadata.fileName.startsWith('Baglib-Backup-'));
      assert.ok(metadata.fileName.endsWith('.zip'));
      assert.strictEqual(metadata.description, 'Test snapshot creation');
      assert.ok(metadata.sizeBytes > 0);
      assert.equal(metadata.stats.booksCount, 1);
      assert.equal(metadata.stats.annotationsCount, 2, 'notes and highlights; not cards, not the bin');

      // Verify physical ZIP file
      const zipPath = path.join(tempSnapshotsDir, metadata.fileName);
      assert.strictEqual(fs.existsSync(zipPath), true);

      const zipBytes = fs.readFileSync(zipPath);
      const unzipped = fflate.unzipSync(new Uint8Array(zipBytes));

      assert.ok(unzipped['baglib.db'], 'baglib.db should be inside the zip');
      assert.ok(unzipped['manifest.json'], 'manifest.json should be inside the zip');

      const manifestInside = JSON.parse(fflate.strFromU8(unzipped['manifest.json']));
      assert.strictEqual(manifestInside.id, metadata.id);
      assert.strictEqual(manifestInside.checksum, metadata.checksum);
      // Keys and sign-ins stay on this device; nothing half-made is left behind.
      assert.equal(Buffer.from(unzipped['baglib.db']).includes('secret-here'), false);
      assert.deepEqual(fs.readdirSync(tempSnapshotsDir).filter(name => name.startsWith('.')), []);
    });

    it('carries card images (card-media/) and restores them, verified by content hash (KEY-391)', async () => {
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5]);
      const store = new CardMediaStore();
      const { name } = store.save(png);
      assert.match(name, /^[a-f0-9]{40}\.png$/u);
      const res = await service.createSnapshot('With card media');
      assert.strictEqual(res.success, true);
      const unzipped = fflate.unzipSync(new Uint8Array(fs.readFileSync(path.join(tempSnapshotsDir, res.data!.fileName))));
      assert.deepEqual(unzipped[`card-media/${name}`], png);

      fs.rmSync(path.join(store.dir, name));
      const restored = await service.restoreSnapshot(res.data!.fileName);
      assert.strictEqual(restored.success, true, restored.error);
      nextStart();
      assert.deepEqual(store.readBytes(name), png, 'the image comes back from the backup');
      // A tampered entry (bytes that don't match the name's hash) is ignored.
      assert.equal(store.restore(name.replace(/^./u, c => (c === 'a' ? 'b' : 'a')), png), false);
    });

    it('lists created snapshots sorted by timestamp descending', async () => {
      await service.createSnapshot('Snapshot 1');
      await service.createSnapshot('Snapshot 2');

      const list = await service.listSnapshots();
      assert.deepEqual(list.map(item => item.description), ['Snapshot 2', 'Snapshot 1']);
      assert.equal(list[0].stats.annotationsCount, 2);
      assert.ok(list.length >= 2);
      assert.ok(list[0].timestamp >= list[1].timestamp);
    });
  });

  describe('Atomic Safe Restore & Rollback Guarantee', () => {
    it('restores database state from a valid snapshot archive', async () => {
      // 1. Create a snapshot with initial state
      const snapRes = await service.createSnapshot('Restore test baseline');
      assert.strictEqual(snapRes.success, true);
      const snapshotFileName = snapRes.data!.fileName;

      // 2. Modify live database
      const liveDb = getDatabase();
      liveDb.prepare("UPDATE work SET title = 'تعديل عنوان تجريبي' WHERE id = 'work_mukaddimah'").run();
      const modifiedRow = liveDb.prepare("SELECT title FROM work WHERE id = 'work_mukaddimah'").get() as { title: string };
      assert.strictEqual(modifiedRow.title, 'تعديل عنوان تجريبي');

      // 3. The library in use stays as it is; the checked one waits for the next start.
      const restoreRes = await service.restoreSnapshot(snapshotFileName);
      assert.deepEqual([restoreRes.success, restoreRes.data], [true, { restored: false }]);
      assert.equal((liveDb.prepare("SELECT title FROM work WHERE id = 'work_mukaddimah'").get() as { title: string }).title, 'تعديل عنوان تجريبي', 'the open library is not swapped');
      assert.equal(pendingDatabase(path.dirname(getDatabasePath()))?.kind, 'restore');

      // 4. After a restart it is in place, this device's keys are kept, and the replaced library is kept too.
      nextStart();
      const restored = getDatabase();
      assert.equal((restored.prepare("SELECT title FROM work WHERE id = 'work_mukaddimah'").get() as { title: string }).title, 'مقدمة ابن خلدون');
      assert.equal((restored.prepare("SELECT value FROM app_settings WHERE key = 'private.token'").get() as { value: string }).value, '"secret-here"');
      assert.equal(keptDatabases(path.dirname(getDatabasePath())).length, 1);
    });

    it('upgrades a snapshot from an older schema and converts its notes', async () => {
      const oldPath = path.join(tempSnapshotsDir, 'old.db');
      const old = new Database(oldPath);
      runMigrations(old, migrations.filter((migration) => migration.id < 21));
      old.prepare(`INSERT INTO app_settings (key, value) VALUES (?, ?)`).run('study.note.v1:old-note', JSON.stringify({
        id: 'old-note', title: 'قديم', content: 'نص', aliases: [], tags: [], createdAt: '2026-01-01', updatedAt: '2026-01-01',
      }));
      old.close();
      fs.writeFileSync(path.join(tempSnapshotsDir, 'old.zip'), Buffer.from(fflate.zipSync({ 'baglib.db': new Uint8Array(fs.readFileSync(oldPath)) })));

      const restoreRes = await service.restoreSnapshot('old.zip');
      assert.strictEqual(restoreRes.success, true, restoreRes.error);
      nextStart();
      new StudyNotesService(settingsRepository, getDatabase()).convertLegacy();
      const row = getDatabase().prepare(`SELECT s.content FROM knowledge k JOIN study_note_detail s ON s.knowledge_id = k.id WHERE k.id = 'old-note' AND k.deleted_at IS NULL`).get() as { content: string };
      assert.strictEqual(row.content, 'نص');
    });

    it('rejects corrupt archive and guarantees live database remains untouched via rollback', async () => {
      // Create a corrupted zip file
      const corruptZipPath = path.join(tempSnapshotsDir, 'corrupt-backup.zip');
      const fakeZip = fflate.zipSync({
        'baglib.db': fflate.strToU8('NOT A VALID SQLITE HEADER CORRUPTED FILE CONTENT'),
      });
      fs.writeFileSync(corruptZipPath, Buffer.from(fakeZip));

      const restoreRes = await service.restoreSnapshot('corrupt-backup.zip');
      assert.strictEqual(restoreRes.success, false);
      assert.equal(restoreRes.error, 'not-a-backup');
      assert.equal(pendingDatabase(path.dirname(getDatabasePath())), null);

      // Ensure live database is still healthy and accessible
      const liveDb = getDatabase();
      const checkRow = liveDb.prepare("SELECT title FROM work WHERE id = 'work_mukaddimah'").get() as { title: string };
      assert.ok(checkRow !== undefined);
    });
  });

  describe('Snapshot Deletion & Export', () => {
    it('refuses names that leave the folder, and a damaged snapshot', async () => {
      assert.equal(service.deleteSnapshot('../other.zip'), false);
      assert.equal((await service.restoreSnapshot('missing.zip')).error, 'not-found');
      const snap = await service.createSnapshot('x');
      const file = path.join(tempSnapshotsDir, snap.data!.fileName), bytes = fs.readFileSync(file);
      bytes[200] ^= 0xff;
      fs.writeFileSync(file, bytes);
      assert.equal((await service.restoreSnapshot(snap.data!.fileName)).error, 'damaged');
      assert.equal(pendingDatabase(path.dirname(getDatabasePath())), null);
    });

    it('deletes snapshot file when requested', async () => {
      const snap = await service.createSnapshot('To be deleted');
      const fileName = snap.data!.fileName;

      assert.strictEqual(fs.existsSync(path.join(tempSnapshotsDir, fileName)), true);
      const deleted = service.deleteSnapshot(fileName);
      assert.strictEqual(deleted, true);
      assert.strictEqual(fs.existsSync(path.join(tempSnapshotsDir, fileName)), false);
    });

    it('exports snapshot archive to external destination directory', async () => {
      const snap = await service.createSnapshot('To be exported');
      const fileName = snap.data!.fileName;

      const exportTargetDir = path.join(tempSnapshotsDir, 'exported');
      const exportedPath = service.exportSnapshot(fileName, exportTargetDir);

      assert.strictEqual(fs.existsSync(exportedPath), true);
      assert.strictEqual(path.basename(exportedPath), fileName);
    });
  });
});
