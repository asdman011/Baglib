import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { SqliteAnnotationRepository } from '../../src/main/database/repositories/annotation.repository';
import { researchEditorAssets } from '../../src/main/services/research-editor-assets';
import { exportData } from '../../src/main/services/data-export.service';
import type { DataExportParts } from '../../src/shared/data-export';

const CONTAINER = `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;
const OPF = `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:language>ar</dc:language></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`;
const CH = `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ar" dir="rtl"><head><title>ف</title></head><body><p>العلم نور والجهل ظلام</p></body></html>`;

function addBook(db: Database.Database, id: string, title: string, filePath: string, format: string) {
  db.prepare(`INSERT INTO work (id, work_type_id, title, original_language, created_at) VALUES (?, 'wt-book', ?, 'العربية', '2026-12-10T10:00:00.000Z')`).run(id, title);
  db.prepare(`INSERT INTO edition (id, work_id, label) VALUES (?, ?, 'ط1')`).run(`ed-${id}`, id);
  db.prepare(`INSERT INTO source (id, edition_id, source_type, status, added_at) VALUES (?, ?, 'digital', 'available', '2026-12-10T10:00:00.000Z')`).run(`src-${id}`, `ed-${id}`);
  db.prepare(`INSERT INTO file_source_detail (source_id, file_path, file_format, file_size_bytes) VALUES (?, ?, ?, ?)`).run(`src-${id}`, filePath, format, fs.statSync(filePath).size);
}

test('KEY-605: exported book files carry marks: EPUB copy is annotated, prepared PDF copy replaces the file, originals stay untouched', async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'baglib-key605-'));
  try {
    const dbPath = path.join(rootDir, 'baglib.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    runMigrations(db, migrations);

    const epubPath = path.join(rootDir, 'كتاب.epub');
    const epubBytes = zipSync({
      mimetype: [strToU8('application/epub+zip'), { level: 0 }],
      'META-INF/container.xml': strToU8(CONTAINER),
      'content.opf': strToU8(OPF),
      'c1.xhtml': strToU8(CH),
    });
    await writeFile(epubPath, epubBytes);
    const pdfPath = path.join(rootDir, 'Book.pdf');
    await writeFile(pdfPath, '%PDF-1.7 original without newest marks');
    const preparedPdf = path.join(rootDir, 'prepared.pdf');
    await writeFile(preparedPdf, '%PDF-1.7 copy WITH every mark');

    addBook(db, 'w-epub', 'العلم نور', epubPath, 'EPUB');
    addBook(db, 'w-pdf', 'Signed Book', pdfPath, 'PDF');
    new SqliteAnnotationRepository(db).save({
      id: 'hl-1', bookId: 'w-epub', type: 'highlight',
      locationCfiOrPage: JSON.stringify({ cfi: 'epubcfi(/6/2!/4/2,/1:6,/1:9)', text: 'نور' }),
      selectedText: 'نور', noteContent: 'فكرة مهمة', color: 'emerald', tags: [],
    });

    const parts: DataExportParts = { settings: false, writing: false, books: false, highlights: true, bookFiles: true };
    const target = path.join(rootDir, 'out');
    const summary = await exportData({
      db, assets: researchEditorAssets(dbPath), targetPath: target, format: 'folder', parts, lang: 'ar', appVersion: 't',
      now: new Date('2026-12-10T12:00:00.000Z'), runId: 'key605',
      preparedBookFiles: { [pdfPath.toLowerCase()]: preparedPdf },
      preparedWarnings: [{ code: 'marks-not-in-file-signed', message: 'signed', workId: 'w-pdf' }],
    });
    db.close();

    const files = fs.readdirSync(path.join(target, 'files'));
    const exportedPdf = files.find(name => name.endsWith('.pdf'))!;
    const exportedEpub = files.find(name => name.endsWith('.epub'))!;
    assert.equal(await readFile(path.join(target, 'files', exportedPdf), 'utf8'), '%PDF-1.7 copy WITH every mark');

    const out = unzipSync(await readFile(path.join(target, 'files', exportedEpub)));
    const chapter = strFromU8(out['c1.xhtml']);
    assert.match(chapter, /data-baglib-id="hl-1"/u);
    assert.match(chapter, />نور<\/span>/u);
    assert.match(strFromU8(out['baglib-notes.xhtml']), /فكرة مهمة/u);
    assert.ok(out['META-INF/baglib-annotations.json']);

    // Originals never change, and the highlights folder still has the marks.
    assert.deepEqual(new Uint8Array(await readFile(epubPath)), epubBytes);
    assert.equal(await readFile(pdfPath, 'utf8'), '%PDF-1.7 original without newest marks');
    assert.ok(fs.readdirSync(path.join(target, 'highlights', 'by-book')).length >= 1);

    const signed = summary.warnings.find(w => w.code === 'marks-not-in-file-signed');
    assert.equal(signed?.title, 'Signed Book', 'the warning names the book');
    assert.equal(fs.existsSync(path.join(os.tmpdir(), 'baglib-export-marks-key605')), false, 'scratch copies are removed');
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});
