import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { IpcMainInvokeEvent } from 'electron';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { ManuscriptRepository } from '../../src/main/database/repositories/manuscript.repository';
import { StudyNotesService } from '../../src/main/services/study-notes';
import { researchEditorAssets } from '../../src/main/services/research-editor-assets';
import { pictureIdOf } from '../../src/main/services/note-pictures';
import {
  exportWritingToZip,
  runWritingExportJob,
} from '../../src/main/services/writing-export.service';
import { extractZipEntry, readZipEntries } from '../../src/main/services/sync/zip-file';
import { AddonStateService } from '../../src/main/services/addons';
import { AddonHost, type IpcMainLike } from '../../src/main/services/addon-host';
import { MANUSCRIPT_READ_ONLY_CHANNELS } from '../../src/main/ipc/manuscripts';
import {
  RESEARCH_EDITOR_AVAILABILITY_CHANNEL,
  RESEARCH_EDITOR_BLOB_READ_CHANNEL,
} from '../../src/main/ipc/research-editor';
import { ADDON_DISABLED_ERROR } from '../../src/shared/addons';
import { initialManuscriptSnapshot } from '../../src/shared/manuscript-snapshot';
import { pictureText } from '../../src/shared/note-pictures';
import { NOTE_FOLDERS_SETTING } from '../../src/shared/notes-filing';
import {
  defaultWritingExportFilename,
  type WritingExportProgress,
} from '../../src/shared/writing-export';

const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAA=',
  'base64',
);

const SECOND_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAQAAAD41684AAAADElEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

function createMemorySettings() {
  const store = new Map<string, unknown>();
  return {
    store,
    get<T = unknown>(key: string, defaultValue?: T): T | undefined {
      return store.has(key) ? (store.get(key) as T) : defaultValue;
    },
    set<T = unknown>(key: string, value: T): void {
      store.set(key, value);
    },
    delete(key: string): void {
      store.delete(key);
    },
    getAll(): Record<string, unknown> {
      return Object.fromEntries(store.entries());
    },
  };
}

function setAppSetting(db: Database.Database, key: string, value: unknown): void {
  db.prepare(
    'INSERT INTO app_settings(key, value, updated_at) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
  ).run(key, JSON.stringify(value), new Date().toISOString());
}

async function readZipEntryText(zipPath: string, entryName: string, tempDir: string): Promise<string> {
  const entries = await readZipEntries(zipPath);
  const entry = entries.find(e => e.name === entryName);
  assert.ok(entry, `Expected ZIP entry "${entryName}" to exist`);
  const out = path.join(tempDir, `extract-${Math.random().toString(36).slice(2)}.tmp`);
  await extractZipEntry(zipPath, entry, out);
  return readFile(out, 'utf8');
}

async function readZipEntryBuffer(zipPath: string, entryName: string, tempDir: string): Promise<Buffer> {
  const entries = await readZipEntries(zipPath);
  const entry = entries.find(e => e.name === entryName);
  assert.ok(entry, `Expected ZIP entry "${entryName}" to exist`);
  const out = path.join(tempDir, `extract-${Math.random().toString(36).slice(2)}.tmp`);
  await extractZipEntry(zipPath, entry, out);
  return readFile(out);
}

async function seedFixture(rootDir: string) {
  const dbPath = path.join(rootDir, 'baglib.db');
  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
  runMigrations(db, migrations);

  const assets = researchEditorAssets(dbPath);
  const notePicId = pictureIdOf(SAMPLE_PNG);
  await assets.set(notePicId, { bytes: new Uint8Array(SAMPLE_PNG), type: 'image/png' });
  const docPicId = pictureIdOf(SECOND_PNG);
  await assets.set(docPicId, { bytes: new Uint8Array(SECOND_PNG), type: 'image/png' });

  const notesService = new StudyNotesService(createMemorySettings(), db);

  // Active Arabic note filed in a custom Notes folder with an embedded picture
  const arNote = notesService.save({
    title: 'فائدة أصولية مهمة',
    content: `ملاحظة حول دلالة الأمر.\n\n${pictureText({ id: notePicId, caption: 'صورة مخطوط', width: 1, height: 1 })}`,
    tags: ['أصول الفقه'],
    aliases: ['دلالة الأمر'],
  });
  setAppSetting(db, NOTE_FOLDERS_SETTING, {
    folders: [{ id: 'folder-usul', name: 'فوائد الأصول', parent: null }],
    notes: { [arNote.id]: ['folder-usul'] },
  });

  // Active English note linked to Quran surah 2 (Al-Baqarah)
  notesService.save({
    title: 'Ayat al-Kursi: notes / reflections?',
    content: 'Reflection on [[quran:hafs:2:255|Al-Baqarah 255]] with English text.',
    tags: ['tafsir'],
    aliases: [],
  });

  // Duplicate-title active notes
  notesService.save({
    title: 'Repeated Note',
    content: 'First copy of repeated note.',
    tags: [],
    aliases: [],
  });
  notesService.save({
    title: 'Repeated Note',
    content: 'Second copy of repeated note.',
    tags: [],
    aliases: [],
  });

  // Deleted study note — MUST be excluded from ZIP and counts
  const deletedNote = notesService.save({
    title: 'ملاحظة محذوفة',
    content: 'هذه الملاحظة يجب ألا تظهر في التصدير.',
    tags: [],
    aliases: [],
  });
  notesService.remove(deletedNote.id);

  // Active Arabic manuscript with nested chapter + embedded image + trashed sibling
  const manuscriptRepo = new ManuscriptRepository(db);
  const arManuscript = manuscriptRepo.create('دراسة بلاغية', 'book');
  const rootDoc = manuscriptRepo.createDocument(arManuscript.id, 'الفصل الأول: الاستشهاد');
  const rootSnap = JSON.parse(initialManuscriptSnapshot(rootDoc.id, rootDoc.title));
  rootSnap.blocks.children[1].children = [
    {
      type: 'block',
      id: 'p-ar-1',
      flavour: 'affine:paragraph',
      version: 1,
      props: {
        type: 'text',
        text: { '$blocksuite:internal:text$': true, delta: [{ insert: 'نص عربي مشكول: بِسْمِ اللَّهِ.' }] },
      },
      children: [],
    },
    {
      type: 'block',
      id: 'img-ar-1',
      flavour: 'affine:image',
      version: 1,
      props: { sourceId: docPicId, caption: 'شكل توضيحي' },
      children: [],
    },
  ];
  manuscriptRepo.save({ id: rootDoc.id, snapshot: JSON.stringify(rootSnap) });

  const childDoc = manuscriptRepo.createDocument(arManuscript.id, 'المبحث الأول', rootDoc.id);
  const childSnap = JSON.parse(initialManuscriptSnapshot(childDoc.id, childDoc.title));
  childSnap.blocks.children[1].children = [
    {
      type: 'block',
      id: 'img-child-1',
      flavour: 'affine:image',
      version: 1,
      props: { sourceId: docPicId, caption: 'صورة فرعية' },
      children: [],
    },
  ];
  manuscriptRepo.save({ id: childDoc.id, snapshot: JSON.stringify(childSnap) });

  // Trashed document + child of trashed document — MUST be excluded
  const trashedParent = manuscriptRepo.createDocument(arManuscript.id, 'فصل محذوف');
  manuscriptRepo.createDocument(arManuscript.id, 'فرع داخل المحذوف', trashedParent.id);
  manuscriptRepo.trashDocument(trashedParent.id);

  // Active English manuscript with duplicate sibling document titles + unsafe chars
  const enManuscript = manuscriptRepo.create('Research Draft: Part 1 / Notes', 'research');
  const dupA = manuscriptRepo.createDocument(enManuscript.id, 'Section');
  const dupASnap = JSON.parse(initialManuscriptSnapshot(dupA.id, dupA.title));
  dupASnap.blocks.children[1].children = [
    {
      type: 'block',
      id: 'p-en-1',
      flavour: 'affine:paragraph',
      version: 1,
      props: {
        type: 'text',
        text: { '$blocksuite:internal:text$': true, delta: [{ insert: 'First section body.' }] },
      },
      children: [],
    },
  ];
  manuscriptRepo.save({ id: dupA.id, snapshot: JSON.stringify(dupASnap) });
  manuscriptRepo.createDocument(enManuscript.id, 'Section');

  // Trashed manuscript — MUST be excluded completely
  const trashedManuscript = manuscriptRepo.create('مخطوط محذوف', 'book');
  manuscriptRepo.createDocument(trashedManuscript.id, 'فصل لن يظهر');
  manuscriptRepo.trash(trashedManuscript.id);

  return { db, dbPath, assets, notePicId, docPicId };
}

test('KEY-598: writing export ZIP includes Arabic/English notes & documents, pictures, README counts, and excludes deleted items', async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'baglib-key598-zip-'));
  try {
    const { db, dbPath, assets } = await seedFixture(rootDir);
    const targetZip = path.join(rootDir, 'exports', defaultWritingExportFilename(new Date(2026, 11, 10), 'ar'));
    const progressEvents: WritingExportProgress[] = [];

    const summary = await exportWritingToZip({
      db,
      assets,
      targetPath: targetZip,
      lang: 'ar',
      now: new Date('2026-12-10T12:00:00.000Z'),
      progress: event => progressEvents.push(event),
    });
    db.close();

    assert.equal(summary.filePath, targetZip);
    assert.equal(summary.notesCount, 4, 'only 4 non-deleted study notes');
    assert.equal(summary.manuscriptsCount, 2, 'only 2 non-deleted manuscripts');
    assert.equal(summary.documentsCount, 4, 'only 4 non-deleted documents');
    assert.equal(summary.picturesCount, 2, '1 note picture + 1 document picture');
    assert.ok(progressEvents.some(p => p.stage === 'preparing'));
    assert.ok(progressEvents.some(p => p.stage === 'notes'));
    assert.ok(progressEvents.some(p => p.stage === 'documents'));
    assert.ok(progressEvents.some(p => p.stage === 'zipping'));
    assert.ok(progressEvents.some(p => p.stage === 'done'));

    // No temp files left behind
    const exportDirFiles = fs.readdirSync(path.dirname(targetZip));
    assert.equal(
      exportDirFiles.filter(name => name.endsWith('.tmp')).length,
      0,
      'temp files must be cleaned up after atomic rename',
    );

    const entries = await readZipEntries(targetZip);
    const names = entries.map(e => e.name);

    // README.md exists with bilingual text, date, and exact counts
    assert.ok(names.includes('README.md'));
    const readme = await readZipEntryText(targetZip, 'README.md', rootDir);
    assert.ok(readme.includes('نسخة من ملاحظاتك ومستنداتك في بَغْلِب'));
    assert.ok(readme.includes('Copy of your BagLib notes and research documents'));
    assert.ok(readme.includes('2026-12-10'));
    assert.ok(readme.includes('العدد: 4'));
    assert.ok(readme.includes('4 notes'));
    assert.ok(readme.includes('2 manuscripts, 4 documents'));

    // Notes mirrored into Notes tab folders with Arabic Unicode preserved
    const arNoteEntry = names.find(
      name => name.startsWith('notes/مجلداتي/فوائد الأصول/') && name.endsWith('فائدة أصولية مهمة.md'),
    );
    assert.ok(arNoteEntry, `Expected Arabic foldered note entry, got: ${names.join(', ')}`);
    const arNoteMd = await readZipEntryText(targetZip, arNoteEntry, rootDir);
    assert.ok(arNoteMd.includes('../../images/'), 'depth-2 note must link to ../../images/<pic>');

    const noteImgEntry = names.find(name => name.startsWith('notes/images/') && name.endsWith('.png'));
    assert.ok(noteImgEntry, 'note picture must be under notes/images/');
    assert.equal(entries.find(e => e.name === noteImgEntry)?.method, 0, 'PNG should use store method');
    assert.deepEqual(await readZipEntryBuffer(targetZip, noteImgEntry, rootDir), SAMPLE_PNG);

    // Quran-linked note with unsafe chars sanitized and duplicate notes deduplicated
    assert.ok(
      names.some(name => name.startsWith('notes/القرآن الكريم/') && name.endsWith('.md')),
      'Quran-linked note must mirror Quran folder',
    );
    const repeatedNotes = names.filter(name => name.includes('Repeated Note'));
    assert.equal(repeatedNotes.length, 2, 'both duplicate-titled notes must be exported');

    // Research documents grouped by manuscript with nested hierarchy and image links
    const rootDocEntry = names.find(
      name => name.startsWith('documents/دراسة بلاغية/') && name.includes('الفصل الأول') && name.endsWith('.md') && name.split('/').length === 3,
    );
    assert.ok(rootDocEntry, `Expected Arabic root document entry, got: ${names.join(', ')}`);
    const rootDocMd = await readZipEntryText(targetZip, rootDocEntry, rootDir);
    assert.ok(rootDocMd.includes('نص عربي مشكول: بِسْمِ اللَّهِ.'));
    assert.ok(rootDocMd.includes('](../images/'), 'depth-1 document must link to ../images/<pic>');

    const childDocEntry = names.find(
      name => name.startsWith('documents/دراسة بلاغية/') && name.endsWith('/المبحث الأول.md'),
    );
    assert.ok(childDocEntry, `Expected nested Arabic child document entry, got: ${names.join(', ')}`);
    const childDocMd = await readZipEntryText(targetZip, childDocEntry, rootDir);
    assert.ok(childDocMd.includes('](../../images/'), 'depth-2 document must link to ../../images/<pic>');

    const docImgEntry = names.find(name => name.startsWith('documents/images/') && name.endsWith('.png'));
    assert.ok(docImgEntry, 'document picture must be under documents/images/');
    assert.equal(entries.find(e => e.name === docImgEntry)?.method, 0, 'PNG should use store method');
    assert.deepEqual(await readZipEntryBuffer(targetZip, docImgEntry, rootDir), SECOND_PNG);

    // Duplicate sibling documents under English manuscript
    const enDocs = names.filter(name => name.startsWith('documents/Research Draft Part 1 Notes/'));
    assert.equal(enDocs.length, 2, `Expected 2 deduplicated English docs, got: ${enDocs.join(', ')}`);
    assert.ok(enDocs.some(name => name.endsWith('/Section.md')));
    assert.ok(enDocs.some(name => name.endsWith('/Section (2).md')));

    // Deleted items MUST be absent
    for (const name of names) {
      assert.ok(!name.includes('ملاحظة محذوفة'), 'deleted note must not be exported');
      assert.ok(!name.includes('فصل محذوف'), 'trashed document must not be exported');
      assert.ok(!name.includes('فرع داخل المحذوف'), 'child of trashed document must not be exported');
      assert.ok(!name.includes('مخطوط محذوف'), 'trashed manuscript must not be exported');
      assert.ok(!name.includes('فصل لن يظهر'), 'document in trashed manuscript must not be exported');
    }

    // Also verify runWritingExportJob opens SQLite file read-only in EN mode
    const enZip = path.join(rootDir, 'exports', defaultWritingExportFilename(new Date(2026, 11, 10), 'en'));
    const enSummary = await runWritingExportJob({
      database: dbPath,
      targetPath: enZip,
      lang: 'en',
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    assert.equal(enSummary.notesCount, 4);
    assert.equal(enSummary.documentsCount, 4);
    const enNames = (await readZipEntries(enZip)).map(e => e.name);
    assert.ok(enNames.some(name => name.startsWith('notes/My folders/فوائد الأصول/')));
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('KEY-598: cancelling writing export cleans up temp files and preserves any existing target file', async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'baglib-key598-cancel-'));
  try {
    const { db, assets } = await seedFixture(rootDir);
    const targetZip = path.join(rootDir, 'existing.zip');
    await writeFile(targetZip, 'previous-content', 'utf8');

    const controller = new AbortController();
    await assert.rejects(
      () =>
        exportWritingToZip({
          db,
          assets,
          targetPath: targetZip,
          lang: 'en',
          signal: controller.signal,
          progress: event => {
            if (event.stage === 'zipping') controller.abort();
          },
        }),
      /cancelled/,
    );
    db.close();

    assert.equal(await readFile(targetZip, 'utf8'), 'previous-content', 'existing file must not be clobbered on cancel');
    const leftoverTemps = fs.readdirSync(rootDir).filter(name => name.endsWith('.tmp'));
    assert.deepEqual(leftoverTemps, [], 'cancelled export must leave zero .tmp files');
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('KEY-598: read-only manuscript channels stay on while researchEditor is off; editing channels still refuse with addon-disabled', () => {
  const settings = createMemorySettings();
  const state = new AddonStateService(settings);
  state.setEnabled('researchEditor', false);

  const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
  const ipc: IpcMainLike = {
    handle(channel, listener) {
      handlers.set(channel, listener);
    },
    on() {
      return ipc as never;
    },
    removeListener() {
      return ipc as never;
    },
  };
  const invoke = (channel: string, ...args: unknown[]) => {
    const fn = handlers.get(channel);
    assert.ok(fn, `Expected handler for ${channel}`);
    return fn({} as IpcMainInvokeEvent, ...args);
  };

  const host = new AddonHost({ stateReader: state, ipc, log: () => {} });
  host.withAddon(
    'researchEditor',
    () => {
      // Read-only & availability channels
      ipc.handle('manuscripts:list', () => [{ id: 'm1', title: 'كتاب' }]);
      ipc.handle('manuscripts:documents', () => [{ id: 'd1', title: 'فصل' }]);
      ipc.handle('manuscripts:document', () => ({ id: 'd1', title: 'فصل', plain_text: 'نص' }));
      ipc.handle('manuscripts:export', () => ({ format: 'markdown', filename: 'doc.md', content: '# فصل' }));
      ipc.handle(RESEARCH_EDITOR_AVAILABILITY_CHANNEL, () => host.isEnabled('researchEditor'));
      ipc.handle(RESEARCH_EDITOR_BLOB_READ_CHANNEL, () => ({ bytes: new Uint8Array([1]), type: 'image/png' }));

      // Mutating / editing channels
      for (const ch of [
        'manuscripts:create',
        'manuscripts:rename',
        'manuscripts:trash',
        'manuscripts:restore',
        'manuscripts:createDocument',
        'manuscripts:renameDocument',
        'manuscripts:moveDocument',
        'manuscripts:trashDocument',
        'manuscripts:restoreDocument',
        'manuscripts:save',
        'manuscripts:checkpoint',
        'manuscripts:restoreVersion',
        'manuscripts:updateSettings',
        'manuscripts:importNote',
        'manuscripts:importMarkdown',
        'researchEditor.blob.set',
        'researchEditor.blob.delete',
      ]) {
        ipc.handle(ch, () => 'should-not-run');
      }
    },
    {
      alwaysOn: [
        RESEARCH_EDITOR_AVAILABILITY_CHANNEL,
        RESEARCH_EDITOR_BLOB_READ_CHANNEL,
        ...MANUSCRIPT_READ_ONLY_CHANNELS,
      ],
    },
  );
  host.start();

  // Read-only channels answer while researchEditor is off
  assert.deepEqual(invoke('manuscripts:list'), [{ id: 'm1', title: 'كتاب' }]);
  assert.deepEqual(invoke('manuscripts:documents'), [{ id: 'd1', title: 'فصل' }]);
  assert.deepEqual(invoke('manuscripts:document'), { id: 'd1', title: 'فصل', plain_text: 'نص' });
  assert.deepEqual(invoke('manuscripts:export'), { format: 'markdown', filename: 'doc.md', content: '# فصل' });
  assert.equal(invoke(RESEARCH_EDITOR_AVAILABILITY_CHANNEL), false);
  assert.ok(invoke(RESEARCH_EDITOR_BLOB_READ_CHANNEL));

  // Every editing/mutating channel refuses with exact 'addon-disabled'
  for (const ch of [
    'manuscripts:create',
    'manuscripts:rename',
    'manuscripts:trash',
    'manuscripts:restore',
    'manuscripts:createDocument',
    'manuscripts:renameDocument',
    'manuscripts:moveDocument',
    'manuscripts:trashDocument',
    'manuscripts:restoreDocument',
    'manuscripts:save',
    'manuscripts:checkpoint',
    'manuscripts:restoreVersion',
    'manuscripts:updateSettings',
    'manuscripts:importNote',
    'manuscripts:importMarkdown',
    'researchEditor.blob.set',
    'researchEditor.blob.delete',
  ]) {
    assert.throws(
      () => invoke(ch),
      (err: unknown) => err instanceof Error && err.message === ADDON_DISABLED_ERROR,
      `${ch} must throw addon-disabled when researchEditor is off`,
    );
  }
});
