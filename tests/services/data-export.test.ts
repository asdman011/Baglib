import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { ManuscriptRepository } from '../../src/main/database/repositories/manuscript.repository';
import { SqliteAnnotationRepository } from '../../src/main/database/repositories/annotation.repository';
import { SqliteKnowledgeRepository } from '../../src/main/database/repositories/knowledge.repository';
import { StudyNotesService } from '../../src/main/services/study-notes';
import { researchEditorAssets } from '../../src/main/services/research-editor-assets';
import { pictureIdOf } from '../../src/main/services/note-pictures';
import { extractZipEntry, readZipEntries } from '../../src/main/services/sync/zip-file';
import {
  dedupeExportPath,
  fitExportInnerPath,
  isWindowsReservedName,
  sanitizeExportFilename,
  sanitizeExportSegment,
  utf8ByteLength,
} from '../../src/shared/export-names';
import {
  DEFAULT_DATA_EXPORT_PARTS,
  recommendedDataExportFormat,
  type DataExportManifest,
  type DataExportParts,
} from '../../src/shared/data-export';
import { filterPortableSettings } from '../../src/main/services/data-export-settings';
import {
  estimateDataExportFromDb,
  exportData,
  runDataExportJob,
} from '../../src/main/services/data-export.service';
import { InsufficientSpaceError } from '../../src/main/services/data-export-sinks';
import { initialManuscriptSnapshot } from '../../src/shared/manuscript-snapshot';
import { parseCsv } from '../../src/shared/note-import';
import { pictureText } from '../../src/shared/note-pictures';

const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAA=',
  'base64',
);

function createMemorySettings() {
  const store = new Map<string, unknown>();
  return {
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

function sha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

async function readZipEntryBuffer(zipPath: string, entryName: string, tmpDir: string): Promise<Buffer> {
  const entries = await readZipEntries(zipPath);
  const entry = entries.find(e => e.name === entryName);
  assert.ok(entry, `Expected entry "${entryName}" in ${path.basename(zipPath)}`);
  const out = path.join(tmpDir, `ex-${Math.random().toString(36).slice(2)}.tmp`);
  await extractZipEntry(zipPath, entry, out);
  const buf = await readFile(out);
  await rm(out, { force: true });
  return buf;
}

async function walkFolderFiles(rootDir: string, prefix = ''): Promise<Map<string, Buffer>> {
  const result = new Map<string, Buffer>();
  const items = await readdir(rootDir, { withFileTypes: true });
  for (const item of items) {
    const full = path.join(rootDir, item.name);
    const rel = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isDirectory()) {
      for (const [k, v] of await walkFolderFiles(full, rel)) {
        result.set(k, v);
      }
    } else if (item.isFile()) {
      result.set(rel, await readFile(full));
    }
  }
  return result;
}

async function seedRichLibrary(rootDir: string) {
  const dbPath = path.join(rootDir, 'baglib.db');
  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
  runMigrations(db, migrations);

  const assets = researchEditorAssets(dbPath);
  const picId = pictureIdOf(SAMPLE_PNG);
  await assets.set(picId, { bytes: new Uint8Array(SAMPLE_PNG), type: 'image/png' });

  // Settings: mix of portable preferences, secrets, device-only keys, window state, recent lists, and paths
  setAppSetting(db, 'baglib-lang', 'ar');
  setAppSetting(db, 'baglib-theme', 'dark');
  setAppSetting(db, 'srs.rolloverHour', 4);
  setAppSetting(db, 'onboarding.v1', { seen: true, libraryFolder: 'D:\\SecretUser\\MyBooks' });
  setAppSetting(db, 'ai_settings', {
    provider: 'openai',
    model: 'gpt-4o',
    apiKey: 'sk-live-secret-9999',
    nested: { token: 'tok-abc', authorization: 'Bearer xyz' },
  });
  setAppSetting(db, 'private.drive.token', 'drive-refresh-secret');
  setAppSetting(db, 'app_lock:pin_hash', 'hash-secret');
  setAppSetting(db, 'courses.coursera.account.v1', { cookie: 'CAUTH=secret' });
  setAppSetting(db, 'save.backupFolder.v1', 'C:\\Users\\Alice\\Backups');
  setAppSetting(db, 'search.window.position.v1', { x: 120, y: 200, width: 800, height: 600 });
  setAppSetting(db, 'workspace.recent.v1', ['book-1', 'book-2']);
  setAppSetting(db, 'custom_api_key', 'raw-key-secret');

  // Create two real-ish binary book files (incompressible random-like data) + one missing book path
  const filesDir = path.join(rootDir, 'books-disk');
  fs.mkdirSync(filesDir, { recursive: true });
  const arPdfPath = path.join(filesDir, 'مقدمة ابن خلدون.pdf');
  const enPdfPath = path.join(filesDir, 'The Art of Research.pdf');
  const missingPdfPath = path.join(filesDir, 'missing-on-disk.pdf');

  // Deterministic pseudo-random buffers (~45 KB and ~50 KB) so they don't compress to tiny sizes
  const makePseudoRandom = (seed: number, len: number): Buffer => {
    const out = Buffer.alloc(len);
    let x = seed >>> 0;
    for (let i = 0; i < len; i += 1) {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      out[i] = (x >>> 24) & 0xff;
    }
    return out;
  };
  const arPdfBuf = Buffer.concat([Buffer.from('%PDF-1.4\n'), makePseudoRandom(101, 45_000)]);
  const enPdfBuf = Buffer.concat([Buffer.from('%PDF-1.4\n'), makePseudoRandom(202, 50_000)]);
  await writeFile(arPdfPath, arPdfBuf);
  await writeFile(enPdfPath, enPdfBuf);

  // Insert Works -> Editions -> Sources + Authors + Tags
  db.prepare(`INSERT INTO author (id, name) VALUES (?, ?)`).run('auth-1', 'عبد الرحمن بن خلدون');
  db.prepare(`INSERT INTO author (id, name) VALUES (?, ?)`).run('auth-2', 'Wayne C. Booth');
  db.prepare(`INSERT INTO tag (id, name) VALUES (?, ?)`).run('tag-1', 'التاريخ');
  db.prepare(`INSERT INTO tag (id, name) VALUES (?, ?)`).run('tag-2', 'methodology');

  db.prepare(
    `INSERT INTO work (id, work_type_id, title, original_language, description, reading_status, reading_progress, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'work-ar-1',
    'wt-book',
    'المقدمة: "تاريخ، وعمران"',
    'العربية',
    'كتاب في علم العمران البشري.',
    'reading',
    40,
    '2026-12-01T10:00:00.000Z',
  );
  db.prepare(`INSERT INTO work_author (work_id, author_id, role) VALUES (?, ?, ?)`).run(
    'work-ar-1',
    'auth-1',
    'author',
  );
  db.prepare(`INSERT INTO work_tag (work_id, tag_id) VALUES (?, ?)`).run('work-ar-1', 'tag-1');
  db.prepare(
    `INSERT INTO edition (id, work_id, label, publisher, publication_year, language, isbn)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run('ed-ar-1', 'work-ar-1', 'الطبعة الأولى', 'دار الفكر', 2004, 'العربية', '978-9953-0-0001-1');
  db.prepare(
    `INSERT INTO source (id, edition_id, source_type, status, added_at) VALUES (?, ?, ?, ?, ?)`,
  ).run('src-ar-1', 'ed-ar-1', 'digital', 'available', '2026-12-01T10:00:00.000Z');
  db.prepare(
    `INSERT INTO file_source_detail (source_id, file_path, file_format, file_size_bytes) VALUES (?, ?, ?, ?)`,
  ).run('src-ar-1', arPdfPath, 'PDF', arPdfBuf.length);

  db.prepare(
    `INSERT INTO work (id, work_type_id, title, original_language, description, reading_status, reading_progress, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'work-en-1',
    'wt-book',
    'The Craft of Research',
    'English',
    'Guide to planning and writing research.',
    'finished',
    100,
    '2026-12-02T10:00:00.000Z',
  );
  db.prepare(`INSERT INTO work_author (work_id, author_id, role) VALUES (?, ?, ?)`).run(
    'work-en-1',
    'auth-2',
    'author',
  );
  db.prepare(`INSERT INTO work_tag (work_id, tag_id) VALUES (?, ?)`).run('work-en-1', 'tag-2');
  db.prepare(
    `INSERT INTO edition (id, work_id, label, publisher, publication_year, language, isbn)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run('ed-en-1', 'work-en-1', '4th ed.', 'University of Chicago Press', 2016, 'English', '978-0226239736');
  db.prepare(
    `INSERT INTO source (id, edition_id, source_type, status, added_at) VALUES (?, ?, ?, ?, ?)`,
  ).run('src-en-1', 'ed-en-1', 'digital', 'available', '2026-12-02T10:00:00.000Z');
  db.prepare(
    `INSERT INTO file_source_detail (source_id, file_path, file_format, file_size_bytes) VALUES (?, ?, ?, ?)`,
  ).run('src-en-1', enPdfPath, 'PDF', enPdfBuf.length);

  // Work with a missing file on disk
  db.prepare(
    `INSERT INTO work (id, work_type_id, title, original_language, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run('work-missing-1', 'wt-book', 'Book With Missing File', 'English', '2026-12-03T10:00:00.000Z');
  db.prepare(`INSERT INTO edition (id, work_id) VALUES (?, ?)`).run('ed-miss-1', 'work-missing-1');
  db.prepare(`INSERT INTO source (id, edition_id, source_type) VALUES (?, ?, ?)`).run(
    'src-miss-1',
    'ed-miss-1',
    'digital',
  );
  db.prepare(
    `INSERT INTO file_source_detail (source_id, file_path, file_format) VALUES (?, ?, ?)`,
  ).run('src-miss-1', missingPdfPath, 'PDF');

  // Soft-deleted work — MUST be excluded
  db.prepare(
    `INSERT INTO work (id, work_type_id, title, deleted_at, created_at) VALUES (?, ?, ?, ?, ?)`,
  ).run('work-del-1', 'wt-book', 'Deleted Secret Book', '2026-12-05T00:00:00.000Z', '2026-12-01T00:00:00.000Z');

  // Notes and Research Document
  const notesService = new StudyNotesService(createMemorySettings(), db);
  notesService.save({
    title: 'فائدة حول العمران',
    content: `العمران البشري ضروري.\n\n${pictureText({ id: picId, caption: 'شكل', width: 1, height: 1 })}`,
    tags: ['تاريخ'],
    aliases: [],
  });
  const manuscriptRepo = new ManuscriptRepository(db);
  const ms = manuscriptRepo.create('مسودة بحث', 'research');
  const doc = manuscriptRepo.createDocument(ms.id, 'مقدمة البحث');
  const snap = JSON.parse(initialManuscriptSnapshot(doc.id, doc.title));
  snap.blocks.children[1].children = [
    {
      type: 'block',
      id: 'p-1',
      flavour: 'affine:paragraph',
      version: 1,
      props: { type: 'text', text: { '$blocksuite:internal:text$': true, delta: [{ insert: 'فقرة بحثية عربية.' }] } },
      children: [],
    },
  ];
  manuscriptRepo.save({ id: doc.id, snapshot: JSON.stringify(snap) });

  // Highlights & annotations (via both SqliteAnnotationRepository and SqliteKnowledgeRepository)
  const annRepo = new SqliteAnnotationRepository(db);
  annRepo.save({
    id: 'hl-ar-1',
    bookId: 'work-ar-1',
    type: 'highlight',
    locationCfiOrPage: '12',
    selectedText: 'الاجتماع الإنساني ضروري.',
    noteContent: 'أصل مهم في فلسفة التاريخ.',
    color: 'amber',
    tags: ['عمران'],
  });
  const knRepo = new SqliteKnowledgeRepository(db);
  knRepo.saveKnowledge({
    id: 'hl-en-1',
    workId: 'work-en-1',
    knowledgeType: 'highlight',
    location: '42',
    quotedText: 'Research is a conversation with readers.',
    color: 'emerald',
  });
  // Deleted highlight — MUST be excluded
  knRepo.saveKnowledge({
    id: 'hl-del-1',
    workId: 'work-en-1',
    knowledgeType: 'highlight',
    location: '99',
    quotedText: 'Deleted highlight text',
    color: 'rose',
  });
  knRepo.deleteKnowledge('hl-del-1');

  return { db, dbPath, assets, arPdfBuf, enPdfBuf, arPdfPath, enPdfPath };
}

test('KEY-600: name sanitising keeps Arabic NFC, strips bidi/unsafe chars, avoids reserved names, caps UTF-8 bytes & inner path, and dedupes case-insensitively', () => {
  // NFD combining mark -> NFC
  const nfd = 'e\u0301 \u0627\u0644\u0639\u0631\u0628\u064a\u0629';
  const norm = sanitizeExportSegment(nfd);
  assert.equal(norm, norm.normalize('NFC'));
  assert.ok(norm.includes('العربية'));

  // Bidi control chars stripped
  const withBidi = '\u202Eكتاب\u200F \u200Eالتاريخ\u2066\u2069';
  const cleanedBidi = sanitizeExportSegment(withBidi);
  assert.equal(cleanedBidi, 'كتاب التاريخ');
  assert.ok(!/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/u.test(cleanedBidi));

  // Unsafe chars & trailing dots/spaces
  const unsafe = '  Title<>:"/\\|?*\u0001\u001F...   ';
  const cleanedUnsafe = sanitizeExportSegment(unsafe);
  assert.equal(cleanedUnsafe, 'Title');

  // Windows reserved names
  for (const name of ['CON', 'prn', 'Aux', 'NUL', 'COM1', 'com9', 'LPT1', 'lpt9']) {
    const safeSeg = sanitizeExportSegment(name);
    assert.ok(!isWindowsReservedName(safeSeg), `${name} -> ${safeSeg} must not be reserved`);
    const safeFile = sanitizeExportFilename(name, { extension: '.md' });
    assert.ok(!isWindowsReservedName(safeFile), `${name}.md -> ${safeFile} must not be reserved`);
  }

  // Long Arabic title capped by UTF-8 bytes (~100) without splitting characters + shortId preserved
  const longArabic = 'تفسير القرآن العظيم للإمام الحافظ عماد الدين أبي الفداء إسماعيل بن عمر بن كثير القرشي الدمشقي الشافعي رحمه الله تعالى';
  const cappedFile = sanitizeExportFilename(longArabic, {
    extension: '.md',
    shortId: 'work-12345678',
    maxBytes: 100,
  });
  assert.ok(utf8ByteLength(cappedFile) <= 100, `Expected <= 100 UTF-8 bytes, got ${utf8ByteLength(cappedFile)}`);
  assert.ok(cappedFile.endsWith('__work-123.md'), `Expected shortId + .md suffix, got ${cappedFile}`);
  assert.ok(!cappedFile.includes('\uFFFD'), 'must never split UTF-8 code points');

  // Whole inner path under ~150 chars
  const deepPath = fitExportInnerPath(
    ['notes', 'أ'.repeat(45), 'ب'.repeat(45), 'ج'.repeat(45)],
    `${'د'.repeat(45)}__abc12345.md`,
    150,
  );
  assert.ok(deepPath.length <= 150, `Expected <= 150 chars, got ${deepPath.length}`);
  assert.ok(deepPath.endsWith('__abc12345.md'));

  // Case-insensitive deduplication
  const used = new Set<string>();
  const a = dedupeExportPath('notes/Report.md', used);
  const b = dedupeExportPath('notes/report.md', used);
  const c = dedupeExportPath('notes/REPORT.md', used);
  assert.equal(a, 'notes/Report.md');
  assert.equal(b, 'notes/report (2).md');
  assert.equal(c, 'notes/REPORT (3).md');
});

test('KEY-600: portable settings filter drops secrets, device keys, absolute paths, window state, and recent-file lists', () => {
  const result = filterPortableSettings({
    'baglib-lang': 'ar',
    'baglib-theme': 'dark',
    'srs.rolloverHour': 4,
    'private.drive.token': 'secret-drive',
    'app_lock:pin_hash': 'secret-hash',
    'app_lock:config': { enabled: true },
    'courses.coursera.account.v1': { cookie: 'secret-cookie' },
    'custom.secret': 'nope',
    'my_api_key': 'sk-123',
    'ai_settings': {
      provider: 'openai',
      model: 'gpt-4o',
      apiKey: 'sk-nested-secret',
      auth: { token: 'nested-tok', password: 'pw' },
    },
    'onboarding.v1': {
      seen: true,
      libraryFolder: 'D:\\Users\\Ammar\\Books',
      unixPath: '/Users/ammar/Documents/library',
      fileUrl: 'file:///C:/books',
    },
    'save.backupFolder.v1': 'C:\\Backups\\BagLib',
    'search.window.position.v1': { x: 10, y: 20, width: 800, height: 600 },
    'companion.widget.position.v1': { x: 50, y: 50 },
    'workspace.tabs.v1': [{ id: 'tab-1' }],
    'workspace.recent.v1': ['book-1'],
    'dictionary.history.v1': ['word-1'],
    'baglib.panel-widths.v1': { left: 240 },
    'onlyPathSetting': 'E:\\Some\\Path\\file.pdf',
  });

  const serialized = JSON.stringify(result.settings);
  assert.equal(result.settings['baglib-lang'], 'ar');
  assert.equal(result.settings['baglib-theme'], 'dark');
  assert.equal(result.settings['srs.rolloverHour'], 4);
  assert.deepEqual(result.settings['onboarding.v1'], { seen: true });
  assert.deepEqual(result.settings['ai_settings'], { provider: 'openai', model: 'gpt-4o' });

  for (const forbidden of [
    'secret-drive',
    'secret-hash',
    'secret-cookie',
    'sk-123',
    'sk-nested-secret',
    'nested-tok',
    'D:\\\\Users',
    '/Users/ammar',
    'file:///',
    'C:\\\\Backups',
    'private.drive.token',
    'app_lock',
    'search.window.position',
    'workspace.recent',
    'workspace.tabs',
    'dictionary.history',
    'baglib.panel-widths',
    'onlyPathSetting',
  ]) {
    assert.ok(!serialized.includes(forbidden), `Exported settings must not contain "${forbidden}"`);
  }
});

test('KEY-600: CSV has UTF-8 BOM and round-trips Arabic; folder and ZIP outputs hold identical entries with accurate manifest SHA-256 and missing-file warning', async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'baglib-key600-parity-'));
  try {
    const { db, assets, arPdfBuf, enPdfBuf } = await seedRichLibrary(rootDir);
    const allParts: DataExportParts = {
      settings: true,
      writing: true,
      books: true,
      highlights: true,
      bookFiles: true,
    };

    // Check live estimate + recommendation
    const est = await estimateDataExportFromDb(db, assets);
    assert.equal(est.books.count, 3);
    assert.equal(est.bookFiles.count, 2);
    assert.equal(est.bookFiles.missingCount, 1);
    assert.equal(est.bookFiles.bytes, arPdfBuf.length + enPdfBuf.length);
    assert.equal(est.highlights.count, 2);
    assert.equal(recommendedDataExportFormat(DEFAULT_DATA_EXPORT_PARTS, est), 'zip');
    assert.equal(recommendedDataExportFormat(allParts, est), 'folder');

    const fixedNow = new Date('2026-12-10T14:00:00.000Z');
    const folderTarget = path.join(rootDir, 'out-folder');
    const zipTarget = path.join(rootDir, 'out-archive.zip');

    const folderSummary = await exportData({
      db,
      assets,
      targetPath: folderTarget,
      format: 'folder',
      parts: allParts,
      lang: 'ar',
      appVersion: '0.2.0-test',
      now: fixedNow,
    });

    const zipSummary = await exportData({
      db,
      assets,
      targetPath: zipTarget,
      format: 'zip',
      parts: allParts,
      lang: 'ar',
      appVersion: '0.2.0-test',
      now: fixedNow,
    });
    db.close();

    // Missing book file must become a warning without aborting
    assert.equal(folderSummary.warnings.length, 1);
    assert.equal(folderSummary.warnings[0].code, 'missing-book-file');
    assert.equal(zipSummary.warnings.length, 1);
    assert.equal(zipSummary.warnings[0].code, 'missing-book-file');

    // Read all files from folder and from ZIP
    const folderFiles = await walkFolderFiles(folderTarget);
    const zipEntries = await readZipEntries(zipTarget);
    const zipFiles = new Map<string, Buffer>();
    for (const entry of zipEntries) {
      zipFiles.set(entry.name, await readZipEntryBuffer(zipTarget, entry.name, rootDir));
    }

    // Folder and ZIP must hold the EXACT same inner paths!
    assert.deepEqual([...folderFiles.keys()].sort(), [...zipFiles.keys()].sort());

    // Every content file (other than README.md / manifest.json which note outputFormat) must be byte-identical
    for (const [entryPath, folderBuf] of folderFiles.entries()) {
      if (entryPath === 'README.md' || entryPath === 'manifest.json') continue;
      const zipBuf = zipFiles.get(entryPath);
      assert.ok(zipBuf, `Missing ${entryPath} in ZIP`);
      assert.deepEqual(zipBuf, folderBuf, `Content mismatch between folder and ZIP for ${entryPath}`);
    }

    // Verify manifest lists every file (except manifest.json itself) with exact size & SHA-256
    for (const [label, fileMap] of [
      ['folder', folderFiles],
      ['zip', zipFiles],
    ] as const) {
      const manifestRaw = fileMap.get('manifest.json');
      assert.ok(manifestRaw, `${label}: manifest.json missing`);
      const manifest = JSON.parse(manifestRaw.toString('utf8')) as DataExportManifest;
      assert.equal(manifest.format, 'baglib-data-export');
      assert.equal(manifest.version, 1);
      assert.equal(manifest.appVersion, '0.2.0-test');
      assert.equal(manifest.warnings.length, 1);

      const manifestPaths = manifest.files.map(f => f.path).sort();
      const actualPaths = [...fileMap.keys()].filter(p => p !== 'manifest.json').sort();
      assert.deepEqual(manifestPaths, actualPaths, `${label}: manifest must list every file`);

      for (const mf of manifest.files) {
        const buf = fileMap.get(mf.path);
        assert.ok(buf, `${label}: missing file ${mf.path}`);
        assert.equal(mf.bytes, buf.length, `${label}: byte count mismatch for ${mf.path}`);
        assert.equal(mf.sha256, sha256(buf), `${label}: SHA-256 mismatch for ${mf.path}`);
      }
    }

    // Verify CSV starts with UTF-8 BOM (0xEF 0xBB 0xBF) and round-trips Arabic + quotes + commas
    const csvBuf = folderFiles.get('library/books.csv');
    assert.ok(csvBuf);
    assert.equal(csvBuf[0], 0xef);
    assert.equal(csvBuf[1], 0xbb);
    assert.equal(csvBuf[2], 0xbf);
    const rows = parseCsv(csvBuf.toString('utf8'));
    assert.equal(rows.length, 4, 'header + 3 active works (deleted work excluded)');
    const header = rows[0];
    const titleCol = header.indexOf('title');
    const authorCol = header.indexOf('authors');
    const arRow = rows.find(r => r[0] === 'work-ar-1');
    assert.ok(arRow, 'Arabic work row missing from CSV');
    assert.equal(arRow[titleCol], 'المقدمة: "تاريخ، وعمران"');
    assert.equal(arRow[authorCol], 'عبد الرحمن بن خلدون');
    assert.ok(!rows.some(r => r[0] === 'work-del-1'), 'deleted work must be excluded');

    // Verify BibTeX and lossless JSON
    const bibText = folderFiles.get('library/books.bib')!.toString('utf8');
    assert.ok(bibText.includes('@book{'));
    assert.ok(bibText.includes('عبد الرحمن بن خلدون'));
    assert.ok(bibText.includes('The Craft of Research'));

    const booksJson = JSON.parse(folderFiles.get('library/books.json')!.toString('utf8'));
    assert.equal(booksJson.books.length, 3);
    assert.ok(!JSON.stringify(booksJson).includes(rootDir), 'books.json must not leak absolute disk paths');

    // Verify highlights by-book Markdown & JSON
    const hlFiles = [...folderFiles.keys()].filter(k => k.startsWith('highlights/by-book/'));
    assert.equal(hlFiles.length, 2);
    const arHlPath = hlFiles.find(k => k.includes('work-ar-'));
    assert.ok(arHlPath);
    const arHlMd = folderFiles.get(arHlPath)!.toString('utf8');
    assert.ok(arHlMd.includes('الاجتماع الإنساني ضروري.'));
    assert.ok(arHlMd.includes('أصل مهم في فلسفة التاريخ.'));
    assert.ok(arHlMd.includes('amber'));
    const hlJson = JSON.parse(folderFiles.get('highlights/highlights.json')!.toString('utf8'));
    assert.equal(hlJson.highlightsCount, 2, 'deleted highlight excluded & synced items deduplicated');

    // Verify PDFs in ZIP used store method (0)
    const pdfZipEntries = zipEntries.filter(e => e.name.startsWith('files/') && e.name.endsWith('.pdf'));
    assert.equal(pdfZipEntries.length, 2);
    for (const pe of pdfZipEntries) {
      assert.equal(pe.method, 0, `${pe.name} must use ZIP store method`);
    }

    // Verify settings.json contains zero secrets or local paths
    const settingsText = folderFiles.get('settings/settings.json')!.toString('utf8');
    assert.ok(!settingsText.includes('sk-live-secret-9999'));
    assert.ok(!settingsText.includes('drive-refresh-secret'));
    assert.ok(!settingsText.includes('hash-secret'));
    assert.ok(!settingsText.includes('SecretUser'));
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('KEY-600: multi-part ZIP splits Google-Takeout style under cap, each part opens alone, part 001 holds README + manifest + text', async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'baglib-key600-multipart-'));
  try {
    const { db, dbPath } = await seedRichLibrary(rootDir);
    db.close();

    // Two PDFs are 45 KB and 50 KB -> 65 KB part cap forces independent parts:
    // -001.zip: README, manifest, all text; -002.zip: PDF 1; -003.zip: PDF 2
    const capBytes = 65_000;
    const baseTarget = path.join(rootDir, 'exports', 'baglib-export.zip');

    const summary = await runDataExportJob({
      database: dbPath,
      targetPath: baseTarget,
      format: 'zip',
      parts: { settings: true, writing: true, books: true, highlights: true, bookFiles: true },
      lang: 'en',
      appVersion: '0.2.0-test',
      nowIso: '2026-12-10T15:00:00.000Z',
      maxZipPartBytes: capBytes,
    });

    assert.equal(summary.outputPaths.length, 3, `Expected 3 independent parts, got ${summary.outputPaths.length}`);
    assert.ok(summary.outputPaths[0].endsWith('baglib-export-001.zip'));
    assert.ok(summary.outputPaths[1].endsWith('baglib-export-002.zip'));
    assert.ok(summary.outputPaths[2].endsWith('baglib-export-003.zip'));

    // Every part must be strictly <= capBytes and independently readable
    const allExtracted = new Map<string, { part: string; buf: Buffer }>();
    for (const partPath of summary.outputPaths) {
      const info = await stat(partPath);
      assert.ok(info.size <= capBytes, `${path.basename(partPath)} (${info.size}) exceeds cap (${capBytes})`);
      const entries = await readZipEntries(partPath);
      assert.ok(entries.length > 0);
      for (const entry of entries) {
        const buf = await readZipEntryBuffer(partPath, entry.name, rootDir);
        allExtracted.set(entry.name, { part: path.basename(partPath), buf });
      }
    }

    // Part 001 holds README, manifest, and all text; later parts hold book files
    const part1Entries = (await readZipEntries(summary.outputPaths[0])).map(e => e.name);
    assert.ok(part1Entries.includes('README.md'));
    assert.ok(part1Entries.includes('manifest.json'));
    assert.ok(part1Entries.includes('settings/settings.json'));
    assert.ok(part1Entries.includes('library/books.csv'));
    assert.ok(part1Entries.includes('highlights/highlights.json'));
    assert.ok(!part1Entries.some(n => n.startsWith('files/')), 'book files should spill into later parts');

    const part2Entries = (await readZipEntries(summary.outputPaths[1])).map(e => e.name);
    const part3Entries = (await readZipEntries(summary.outputPaths[2])).map(e => e.name);
    assert.ok(part2Entries.every(n => n.startsWith('files/')));
    assert.ok(part3Entries.every(n => n.startsWith('files/')));

    // Manifest lists every file across all parts with exact SHA-256 and part filename
    const manifest = JSON.parse(allExtracted.get('manifest.json')!.buf.toString('utf8')) as DataExportManifest;
    assert.deepEqual(manifest.archiveParts, [
      'baglib-export-001.zip',
      'baglib-export-002.zip',
      'baglib-export-003.zip',
    ]);
    for (const mf of manifest.files) {
      const found = allExtracted.get(mf.path);
      assert.ok(found, `Manifest entry ${mf.path} not found in any part`);
      assert.equal(mf.part, found.part);
      assert.equal(mf.bytes, found.buf.length);
      assert.equal(mf.sha256, sha256(found.buf));
    }

    // Zero leftover temp files
    const dirItems = fs.readdirSync(path.dirname(baseTarget));
    assert.equal(dirItems.filter(n => n.endsWith('.tmp')).length, 0);
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('KEY-600: free-space check refuses clearly and cancel leaves nothing behind for both folder and ZIP', async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'baglib-key600-safety-'));
  try {
    const { db, assets } = await seedRichLibrary(rootDir);
    const parts: DataExportParts = {
      settings: true,
      writing: true,
      books: true,
      highlights: true,
      bookFiles: true,
    };

    // 1. Insufficient disk space refusal
    const noSpaceTarget = path.join(rootDir, 'no-space.zip');
    await assert.rejects(
      () =>
        exportData({
          db,
          assets,
          targetPath: noSpaceTarget,
          format: 'zip',
          parts,
          freeSpaceBytesOverride: 1024,
        }),
      (err: unknown) =>
        err instanceof InsufficientSpaceError &&
        err.code === 'insufficient-space' &&
        err.availableBytes === 1024 &&
        err.requiredBytes > 1024,
    );
    assert.equal(fs.existsSync(noSpaceTarget), false);
    assert.equal(fs.readdirSync(rootDir).filter(n => n.includes('.baglib-export-')).length, 0);

    // 2. Cancel ZIP mid-export leaves zero temp files and preserves pre-existing file
    const cancelZip = path.join(rootDir, 'cancel-existing.zip');
    await writeFile(cancelZip, 'keep-me', 'utf8');
    const zipAbort = new AbortController();
    await assert.rejects(
      () =>
        exportData({
          db,
          assets,
          targetPath: cancelZip,
          format: 'zip',
          parts,
          signal: zipAbort.signal,
          progress: p => {
            if (p.stage === 'writingOutput') zipAbort.abort();
          },
        }),
      /cancelled/,
    );
    assert.equal(await readFile(cancelZip, 'utf8'), 'keep-me');
    assert.equal(fs.readdirSync(rootDir).filter(n => n.includes('.baglib-export-')).length, 0);

    // 3. Cancel folder mid-export leaves zero temp folders and no partial output directory
    const cancelFolder = path.join(rootDir, 'cancel-folder');
    const folderAbort = new AbortController();
    await assert.rejects(
      () =>
        exportData({
          db,
          assets,
          targetPath: cancelFolder,
          format: 'folder',
          parts,
          signal: folderAbort.signal,
          progress: p => {
            if (p.stage === 'writingOutput') folderAbort.abort();
          },
        }),
      /cancelled/,
    );
    assert.equal(fs.existsSync(cancelFolder), false);
    assert.equal(fs.readdirSync(rootDir).filter(n => n.includes('.baglib-export-')).length, 0);

    db.close();
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});
