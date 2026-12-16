import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { BookTextStatusRepository } from '../../src/main/database/repositories/book-text-status.repository';
import { ContentFtsRepository } from '../../src/main/database/repositories/content-fts.repository';
import { BookIndexer } from '../../src/main/services/search/book-indexer';
import {
  analyzeTextQuality,
  buildBookFileFingerprint,
  canRunOcrForTextStatus,
  classifyExtractionError,
  classifyPdfTextStatus,
  classifyWithOcrPages,
  isArabicExpected,
  isUnsearchedBookStatus,
} from '../../src/shared/book-text-status';
import type { PdfText } from '../../src/main/services/pdf-text';

function openMigratedDb() {
  const db = new Database(':memory:');
  runMigrations(db, migrations);
  const addWork = (
    id: string,
    title: string,
    filePath: string,
    format = 'PDF',
    language: string | null = null,
    workType = 'wt-book'
  ) => {
    db.prepare('INSERT OR IGNORE INTO work_type (id, name, icon) VALUES (?, ?, ?)').run(workType, workType, 'book');
    db.prepare('INSERT INTO work (id, title, work_type_id, original_language) VALUES (?, ?, ?, ?)').run(
      id,
      title,
      workType,
      language
    );
    db.prepare('INSERT INTO edition (id, work_id, language) VALUES (?, ?, ?)').run(`ed-${id}`, id, language);
    db.prepare("INSERT INTO source (id, edition_id, source_type) VALUES (?, ?, 'file')").run(`src-${id}`, `ed-${id}`);
    db.prepare('INSERT INTO file_source_detail (source_id, file_path, file_format) VALUES (?, ?, ?)').run(
      `src-${id}`,
      filePath,
      format
    );
  };
  return {
    db,
    statusRepo: new BookTextStatusRepository(db),
    ftsRepo: new ContentFtsRepository(db),
    addWork,
  };
}

describe('KEY-582: pure book text status classifier', () => {
  it('classifies clean English and Arabic books as searchable', () => {
    const enPages = [
      '',
      'Why Lyrics Last: evolution, cognition, and Shakespeare sonnets by Brian Boyd.',
      'Poetry survives across centuries because memory and rhythm reinforce human attention.',
      'In this chapter we examine how verse patterns assist long-term recall in oral traditions.',
      'The structure of the English sonnet balances compression with emotional resonance.',
    ];
    const enResult = classifyPdfTextStatus({
      pages: enPages,
      pageCount: 5,
      isScannedImagePdf: false,
      bookTitle: 'Why lyrics last',
      bookLanguage: 'English',
    });
    assert.equal(enResult.status, 'searchable');
    assert.equal(enResult.pagesWithText, 4);
    assert.equal(enResult.pageCount, 5);
    assert.equal(enResult.nativeTextCorrupt, false);

    // Real-world Arabic text with occasional decorative PUA brackets (~5% strange chars) remains searchable
    const arPages = [
      'الدفاع عن أراضي المسلمين أهم فروض الأعيان للشيخ عبد الله عزام رحمه الله تعالى \uF22B',
      'الحمد لله رب العالمين والصلاة والسلام على أشرف الأنبياء والمرسلين سيدنا محمد وعلى آله وصحبه أجمعين.',
      'الفصل الأول في بيان حكم الجهاد وأقسامه عند فقهاء المذاهب الأربعة المتبوعة.',
      'قال العلماء إن الفرض العيني يتعين على كل مكلف قادر بحسب الاستطاعة والوسع.',
    ];
    const arResult = classifyPdfTextStatus({
      pages: arPages,
      pageCount: 4,
      isScannedImagePdf: false,
      bookTitle: 'الدفاع عن أراضي المسلمين',
      bookLanguage: 'العربية',
    });
    assert.equal(arResult.status, 'searchable');
    assert.equal(arResult.pagesWithText, 4);
    assert.equal(arResult.nativeTextCorrupt, false);
  });

  it('classifies mixed text + image-only PDFs below threshold as partial', () => {
    const pages = [
      'Introduction chapter with full readable English prose explaining the scope of the book.',
      'Table of contents listing chapters and major sections for readers.',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ];
    const res = classifyPdfTextStatus({
      pages,
      pageCount: 10,
      isScannedImagePdf: false,
      bookTitle: 'Mixed Scan Book',
      bookLanguage: 'English',
    });
    assert.equal(res.status, 'partial');
    assert.equal(res.pagesWithText, 2);
    assert.equal(res.pageCount, 10);
    assert.equal(res.nativeTextCorrupt, false);
  });

  it('classifies image-only PDFs as needs_ocr', () => {
    const res = classifyPdfTextStatus({
      pages: ['', '', '', ''],
      pageCount: 42,
      isScannedImagePdf: true,
      bookTitle: 'تفسير المعوذتين لابن تيمية',
      bookLanguage: 'العربية',
    });
    assert.equal(res.status, 'needs_ocr');
    assert.equal(res.pagesWithText, 0);
    assert.equal(res.pageCount, 42);
    assert.equal(res.nativeTextCorrupt, false);
  });

  it('detects garbage ASCII / broken font-map text (like مآلات الخطاب المدني) as corrupt_text', () => {
    const garbagePage =
      `-"' 11'• '~_,.::)1., _r.:.U <./' }1 )>© _r.:.JI.Wl :;,:.1> }I~ ..!.LUI~ l.... ~ ~ I""' I A ' .;,I _,.s:...ll -" ' 1.,.. ' ..,;, ~)I - "I _,.s:...J I ~ I""' I A I ,;..U.I "-:·Ak .... \\.`;
    const res = classifyPdfTextStatus({
      pages: [garbagePage, garbagePage, garbagePage],
      pageCount: 359,
      isScannedImagePdf: false,
      bookTitle: 'مآلات الخطاب المدني',
      bookLanguage: 'العربية',
    });
    assert.equal(res.status, 'corrupt_text');
    assert.equal(res.nativeTextCorrupt, true);
    assert.equal(res.pagesWithText, 0);
    assert.ok(res.corruptReason !== null);
  });

  it('detects PUA/replacement-glyph corrupt pages and worker-reported unreadablePageCount as corrupt_text', () => {
    const puaJunk = '\uE012\uE013\uE014\uFFFD\uE015 a \uE016\uE017\uE018\uFFFD '.repeat(12);
    const direct = classifyPdfTextStatus({
      pages: [puaJunk, puaJunk],
      pageCount: 2,
      isScannedImagePdf: false,
    });
    assert.equal(direct.status, 'corrupt_text');
    assert.equal(direct.corruptReason, 'strange_glyphs');

    // When pdf-text-worker stripped PUA pages to '' and reported unreadablePageCount
    const strippedByWorker = classifyPdfTextStatus({
      pages: ['', '', ''],
      pageCount: 3,
      isScannedImagePdf: true,
      unreadablePageCount: 3,
      rawTotalChars: 1400,
    });
    assert.equal(strippedByWorker.status, 'corrupt_text');
    assert.equal(strippedByWorker.corruptReason, 'unreadable_pages');
  });

  it('detects Arabic script mismatch when an Arabic book extracts legacy WinAnsi consonant soup, without flagging real English prose', () => {
    const legacyFontMapSoup = 'hgd,l hguhgld bdrt kjhfg qwrtl mnbvc zxcvb dfghj klmnp qrstv bcdfr '.repeat(6);
    const mismatch = analyzeTextQuality([legacyFontMapSoup], {
      bookTitle: 'كتاب التوحيد',
      bookLanguage: 'العربية',
    });
    assert.equal(mismatch.isCorrupt, true);
    assert.equal(mismatch.corruptReason, 'arabic_script_mismatch');

    // Clean English book whose user-entered title happens to be in Arabic must NOT be falsely flagged corrupt
    const cleanEnglish = 'This monograph examines classical philosophy, grammar, and historical jurisprudence in clear academic prose. '.repeat(4);
    const notCorrupt = analyzeTextQuality([cleanEnglish], {
      bookTitle: 'دراسة في الفلسفة',
      bookLanguage: null,
    });
    assert.equal(notCorrupt.isCorrupt, false);
  });

  it('classifies extraction errors into encrypted vs unreadable', () => {
    assert.equal(classifyExtractionError('PasswordException: No password given'), 'encrypted');
    assert.equal(classifyExtractionError('PDF file is encrypted and requires a password'), 'encrypted');
    assert.equal(classifyExtractionError('Invalid PDF structure'), 'unreadable');
    assert.equal(classifyExtractionError(undefined), 'unreadable');
  });

  it('lifts a book out of needs_ocr or corrupt_text when OCR pages are added', () => {
    // 2 of 10 pages OCR'd -> partial
    const partial = classifyPdfTextStatus({
      pages: Array(10).fill(''),
      pageCount: 10,
      isScannedImagePdf: true,
      ocrPageNumbers: [1, 2],
    });
    assert.equal(partial.status, 'partial');
    assert.equal(partial.pagesWithText, 2);

    // 7 of 10 pages OCR'd -> searchable
    const searchable = classifyPdfTextStatus({
      pages: Array(10).fill(''),
      pageCount: 10,
      isScannedImagePdf: true,
      ocrPageNumbers: [1, 2, 3, 4, 5, 6, 7],
    });
    assert.equal(searchable.status, 'searchable');
    assert.equal(searchable.pagesWithText, 7);

    // Corrupt native text lifted by OCR pages
    const garbage = `-"' _r.:.JI.Wl :;,:.1> ..!.LUI~ _,.s:...ll `.repeat(8);
    const liftedCorrupt = classifyPdfTextStatus({
      pages: [garbage, garbage, garbage],
      pageCount: 3,
      ocrPageNumbers: [1, 2],
      bookTitle: 'مآلات الخطاب المدني',
      bookLanguage: 'العربية',
    });
    assert.equal(liftedCorrupt.nativeTextCorrupt, true);
    assert.equal(liftedCorrupt.status, 'searchable');
    assert.equal(liftedCorrupt.pagesWithText, 2);

    // Incremental OCR helper
    const incPartial = classifyWithOcrPages({
      previousStatus: 'needs_ocr',
      previousPagesWithText: 0,
      pageCount: 10,
      ocrPageNumbers: [1, 2, 3],
    });
    assert.equal(incPartial.status, 'partial');
    assert.equal(incPartial.pagesWithText, 3);

    const incSearchable = classifyWithOcrPages({
      previousStatus: 'partial',
      previousPagesWithText: 3,
      pageCount: 10,
      ocrPageNumbers: [1, 2, 3, 4, 5, 6],
    });
    assert.equal(incSearchable.status, 'searchable');
    assert.equal(incSearchable.pagesWithText, 6);
  });

  it('enforces OCR safety guard and helpers', () => {
    assert.equal(canRunOcrForTextStatus('searchable'), false);
    assert.equal(canRunOcrForTextStatus('not_indexed'), false);
    assert.equal(canRunOcrForTextStatus('encrypted'), false);
    assert.equal(canRunOcrForTextStatus('unreadable'), false);
    assert.equal(canRunOcrForTextStatus('needs_ocr'), true);
    assert.equal(canRunOcrForTextStatus('corrupt_text'), true);
    assert.equal(canRunOcrForTextStatus('partial'), true);

    assert.equal(isUnsearchedBookStatus('searchable'), false);
    assert.equal(isUnsearchedBookStatus('partial'), false);
    assert.equal(isUnsearchedBookStatus('needs_ocr'), true);
    assert.equal(isUnsearchedBookStatus('corrupt_text'), true);
    assert.equal(isUnsearchedBookStatus('not_indexed'), true);
    assert.equal(isUnsearchedBookStatus('encrypted'), true);
    assert.equal(isUnsearchedBookStatus('unreadable'), true);

    assert.equal(isArabicExpected('مآلات الخطاب المدني', null), true);
    assert.equal(isArabicExpected('Book', 'العربية'), true);
    assert.equal(isArabicExpected('Why Lyrics Last', 'English'), false);

    const fp1 = buildBookFileFingerprint({ filePath: '/a.pdf', size: 100, mtimeMs: 1000 });
    const fp2 = buildBookFileFingerprint({ filePath: '/a.pdf', size: 101, mtimeMs: 1000 });
    assert.notEqual(fp1, fp2);
  });
});

describe('KEY-582: migration 042, BookTextStatusRepository, and BookIndexer integration', () => {
  it('runs migration 042 cleanly on a fresh database and enforces constraints', () => {
    const { db, addWork, statusRepo } = openMigratedDb();
    try {
      const table = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='book_text_status'")
        .get() as { name?: string } | undefined;
      assert.equal(table?.name, 'book_text_status');

      addWork('w1', 'Test Book', '/tmp/a.pdf');
      statusRepo.upsert({
        workId: 'w1',
        status: 'needs_ocr',
        pagesWithText: 0,
        pageCount: 42,
        fileFingerprint: 'v1|s:100:200|/tmp/a.pdf',
        checkedAt: '2026-12-08T12:00:00.000Z',
      });
      const stored = statusRepo.get('w1');
      assert.ok(stored);
      assert.equal(stored.status, 'needs_ocr');
      assert.equal(stored.pageCount, 42);

      // Invalid status rejected by CHECK constraint
      assert.throws(() => {
        db.prepare(
          "INSERT INTO book_text_status (work_id, status, pages_with_text, page_count, file_fingerprint, checked_at) VALUES ('w1', 'bogus', 0, 1, '', '2026-12-08T00:00:00.000Z')"
        ).run();
      });

      // ON DELETE CASCADE cleans up book_text_status when work is deleted
      db.prepare('DELETE FROM work WHERE id = ?').run('w1');
      assert.equal(statusRepo.get('w1'), null);
    } finally {
      db.close();
    }
  });

  it('fills book_text_status via BookIndexer, skips indexing corrupt native text, re-checks on fingerprint change, and lifts status on OCR', async () => {
    const { db, addWork, statusRepo, ftsRepo } = openMigratedDb();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'key582-'));
    try {
      const goodFile = path.join(dir, 'good.pdf');
      const scanFile = path.join(dir, 'scan.pdf');
      const corruptFile = path.join(dir, 'corrupt.pdf');
      const encFile = path.join(dir, 'enc.pdf');
      const epubFile = path.join(dir, 'book.epub');
      for (const f of [goodFile, scanFile, corruptFile, encFile, epubFile]) fs.writeFileSync(f, 'seed');

      addWork('w-good', 'Why Lyrics Last', goodFile, 'PDF', 'English');
      addWork('w-scan', 'تفسير المعوذتين', scanFile, 'PDF', 'العربية');
      addWork('w-corrupt', 'مآلات الخطاب المدني', corruptFile, 'PDF', 'العربية');
      addWork('w-enc', 'Locked Manual', encFile, 'PDF', 'English');
      addWork('w-epub', 'Indexed EPUB', epubFile, 'EPUB', 'English');

      // Mark EPUB indexed -> immediately searchable
      ftsRepo.indexBook('w-epub', [{ pageNumber: 1, content: 'Chapter one of an EPUB book.' }]);
      statusRepo.recordIndexedTextBook('w-epub', 1, 1);
      assert.equal(statusRepo.get('w-epub')?.status, 'searchable');

      // Before running indexer, all 4 PDFs are not_indexed
      const initialSummary = statusRepo.getUnsearchedSummary(false);
      assert.equal(initialSummary.unsearchedCount, 4);
      assert.equal(initialSummary.counts.not_indexed, 4);
      assert.equal(initialSummary.counts.searchable, 1);

      let scanNowHasText = false;
      const readCalls: string[] = [];
      const garbagePage =
        `-"' 11'• '~_,.::)1., _r.:.U <./' }1 )>© _r.:.JI.Wl :;,:.1> }I~ ..!.LUI~ l.... ~ ~ I""' I A ' .;,I _,.s:...ll -" ' 1.,.. ' ..,;, ~)I - "I _,.s:...J I ~ I""' I A I ,;..U.I "-:·Ak .... \\.`;

      const mockReader = async (filename: string): Promise<PdfText | null> => {
        readCalls.push(path.basename(filename));
        if (filename === goodFile) {
          return {
            text: '\n---PAGE_SPLIT_MARKER---\nShakespeare sonnets and human cognition in verse.\n---PAGE_SPLIT_MARKER---\nEvolutionary psychology of lyric poetry across cultures.',
            numpages: 2,
            info: {},
            isScannedImagePdf: false,
            avgCharsPerPage: 60,
            totalChars: 120,
          };
        }
        if (filename === scanFile) {
          if (scanNowHasText) {
            return {
              text: '\n---PAGE_SPLIT_MARKER---\nتفسير سورة الفلق وبيان الاستعاذة برب الفلق.\n---PAGE_SPLIT_MARKER---\nتفسير سورة الناس وبيان الوسواس الخناس.',
              numpages: 2,
              info: {},
              isScannedImagePdf: false,
              avgCharsPerPage: 45,
              totalChars: 90,
            };
          }
          return {
            text: '',
            numpages: 10,
            info: {},
            isScannedImagePdf: true,
            avgCharsPerPage: 0,
            totalChars: 0,
          };
        }
        if (filename === corruptFile) {
          return {
            text: `\n---PAGE_SPLIT_MARKER---\n${garbagePage}\n---PAGE_SPLIT_MARKER---\n${garbagePage}`,
            numpages: 2,
            info: {},
            isScannedImagePdf: false,
            avgCharsPerPage: 180,
            totalChars: 360,
          };
        }
        if (filename === encFile) {
          throw new Error('PasswordException: No password given');
        }
        return null;
      };

      const indexer = new BookIndexer(() => db, mockReader, () => {}, 0);
      indexer.setAll(true);
      await indexer.idle();

      assert.equal(statusRepo.get('w-good')?.status, 'searchable');
      assert.equal(statusRepo.get('w-scan')?.status, 'needs_ocr');
      assert.equal(statusRepo.get('w-corrupt')?.status, 'corrupt_text');
      assert.equal(statusRepo.get('w-enc')?.status, 'encrypted');

      // Corrupt native text must NOT be indexed into book_content_fts
      assert.equal(ftsRepo.isBookIndexed('w-good'), true);
      assert.equal(ftsRepo.isBookIndexed('w-corrupt'), false);
      assert.equal(ftsRepo.isBookIndexed('w-scan'), false);

      // Summary counts 3 unsearched books (needs_ocr, corrupt_text, encrypted)
      const afterIndex = statusRepo.getUnsearchedSummary(false);
      assert.equal(afterIndex.unsearchedCount, 3);
      assert.deepEqual(
        afterIndex.unsearchedBooks.map(b => `${b.workId}:${b.status}`),
        ['w-scan:needs_ocr', 'w-corrupt:corrupt_text', 'w-enc:encrypted']
      );

      // Re-running start() without file changes does NOT re-read any file
      const countBefore = readCalls.length;
      indexer.start();
      await indexer.idle();
      assert.equal(readCalls.length, countBefore);

      // OCR pages added to w-scan lift it out of needs_ocr -> partial (2/10), then searchable (6/10)
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('ocrPage:src-w-scan:p1', '{}'), ('ocrPage:src-w-scan:p2', '{}')").run();
      const after2Ocr = statusRepo.recordOcrUpdate('w-scan', [1, 2]);
      assert.equal(after2Ocr?.status, 'partial');
      assert.equal(after2Ocr?.pagesWithText, 2);
      assert.equal(statusRepo.getUnsearchedSummary(false).unsearchedCount, 2, 'partial book is no longer unsearched');

      for (const p of [3, 4, 5, 6]) {
        db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(`ocrPage:src-w-scan:p${p}`, '{}');
      }
      const after6Ocr = statusRepo.recordOcrUpdate('w-scan', [3, 4, 5, 6]);
      assert.equal(after6Ocr?.status, 'searchable');
      assert.equal(after6Ocr?.pagesWithText, 6);

      // Changing scanFile on disk changes fingerprint and triggers re-check in BookIndexer
      scanNowHasText = true;
      fs.writeFileSync(scanFile, 'replaced-with-embedded-text-layer-pdf-bytes');
      indexer.start();
      await indexer.idle();
      assert.ok(readCalls.slice(countBefore).includes('scan.pdf'), 'fingerprint change must trigger re-check');
      assert.equal(statusRepo.get('w-scan')?.status, 'searchable');

      await indexer.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      db.close();
    }
  });
});

describe('KEY-691: BookIndexer indexedIds cache', () => {
  it('reuses cached indexedIds on repeated status() calls and follows external insert, delete, and delete+insert', async () => {
    const { db, ftsRepo, addWork } = openMigratedDb();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-key691-'));
    try {
      const fileA = path.join(dir, 'a.pdf');
      const fileB = path.join(dir, 'b.pdf');
      const fileC = path.join(dir, 'c.pdf');
      fs.writeFileSync(fileA, '%PDF-1.4 a');
      fs.writeFileSync(fileB, '%PDF-1.4 b');
      fs.writeFileSync(fileC, '%PDF-1.4 c');
      addWork('w-a', 'Book A', fileA, 'PDF', 'en');
      addWork('w-b', 'Book B', fileB, 'PDF', 'en');
      addWork('w-c', 'Book C', fileC, 'PDF', 'ar');

      let distinctScans = 0;
      const origPrepare = db.prepare.bind(db);
      db.prepare = ((sql: string) => {
        if (/SELECT\s+DISTINCT\s+(?:book_id|c0)/i.test(sql)) distinctScans += 1;
        return origPrepare(sql);
      }) as typeof db.prepare;

      const indexer = new BookIndexer(() => db, async () => null, () => {}, 0);

      // Initial empty status scans once, then repeated status() hits the cache.
      assert.equal(indexer.status().searchable, 0);
      assert.equal(distinctScans, 1);
      assert.equal(indexer.status().searchable, 0);
      assert.equal(distinctScans, 1, 'repeated status() without FTS writes must reuse cache');

      // 1. External insert of Book A
      ftsRepo.indexBook('w-a', [{ pageNumber: 1, content: 'Alpha text page one' }]);
      assert.equal(indexer.status().searchable, 1);
      assert.equal(distinctScans, 2);
      assert.equal(indexer.status().searchable, 1);
      assert.equal(distinctScans, 2);

      // Insert Book B as well
      ftsRepo.indexBook('w-b', [{ pageNumber: 1, content: 'Beta text page one' }]);
      assert.equal(indexer.status().searchable, 2);
      assert.equal(distinctScans, 3);

      // 2. Delete of one book (Book A)
      ftsRepo.deleteBookIndex('w-a');
      assert.equal(indexer.status().searchable, 1);
      assert.equal(distinctScans, 4);

      // 3. Delete remaining book (Book B) plus insert Book C without status() in between
      ftsRepo.deleteBookIndex('w-b');
      ftsRepo.indexBook('w-c', [{ pageNumber: 1, content: 'نص عربي للصفحة الأولى' }]);
      const afterSwap = indexer.status();
      assert.equal(afterSwap.searchable, 1);
      assert.equal(distinctScans, 5, 'delete + insert must invalidate the cache');
      // Verify Book C is actually in the cached set and Book B is not (waiting count: 2 unindexed PDFs)
      assert.equal(afterSwap.books, 3);
      assert.equal(afterSwap.waiting, 2);

      // Delete Book C plus insert Book A (single-row rowid reuse edge case)
      ftsRepo.deleteBookIndex('w-c');
      ftsRepo.indexBook('w-a', [{ pageNumber: 1, content: 'Alpha replacement page' }]);
      assert.equal(indexer.status().searchable, 1);
      assert.equal(distinctScans, 6, 'single-row delete + insert reusing rowid must invalidate the cache');

      // A fresh BookIndexer instance on the same DB hits the persisted cache with 0 scans.
      const secondIndexer = new BookIndexer(() => db, async () => null, () => {}, 0);
      assert.equal((await secondIndexer.statusAsync()).searchable, 1);
      assert.equal(distinctScans, 6, 'persisted cache must avoid rescanning on restart');

      await secondIndexer.close();
      await indexer.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      db.close();
    }
  });

  it('falls back to SELECT DISTINCT when book_content_fts_docsize is absent', async () => {
    const db = new Database(':memory:');
    try {
      db.exec(`
        CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE work (id TEXT PRIMARY KEY, title TEXT NOT NULL, deleted_at TEXT, original_language TEXT);
        CREATE TABLE edition (id TEXT PRIMARY KEY, work_id TEXT NOT NULL, language TEXT);
        CREATE TABLE source (id TEXT PRIMARY KEY, edition_id TEXT NOT NULL);
        CREATE TABLE file_source_detail (source_id TEXT PRIMARY KEY, file_path TEXT, file_format TEXT, file_hash TEXT);
        CREATE TABLE book_content_fts (book_id TEXT, page_number INTEGER, content TEXT);
      `);
      db.prepare("INSERT INTO work (id, title) VALUES ('w-1', 'Plain')").run();
      db.prepare("INSERT INTO edition (id, work_id) VALUES ('e-1', 'w-1')").run();
      db.prepare("INSERT INTO source (id, edition_id) VALUES ('s-1', 'e-1')").run();
      db.prepare("INSERT INTO file_source_detail (source_id, file_path, file_format) VALUES ('s-1', '/nonexistent.pdf', 'PDF')").run();

      const indexer = new BookIndexer(() => db, async () => null, () => {}, 0);
      assert.equal(indexer.status().searchable, 0);

      db.prepare("INSERT INTO book_content_fts (book_id, page_number, content) VALUES ('w-1', 1, 'hello')").run();
      assert.equal(indexer.status().searchable, 1);

      db.prepare("DELETE FROM book_content_fts WHERE book_id = 'w-1'").run();
      assert.equal(indexer.status().searchable, 0);

      await indexer.close();
    } finally {
      db.close();
    }
  });
});

describe('KEY-700: ContentFtsRepository.pageRows & pageRowsAsync', () => {
  it('returns the exact same rowid map as the FTS virtual table across multiple books, deletes, and inserts', async () => {
    const { db, ftsRepo } = openMigratedDb();
    try {
      const expectedFromVirtualTable = (bookId: string): Map<number, number[]> => {
        const map = new Map<number, number[]>();
        const rows = db
          .prepare('SELECT rowid AS id, page_number AS page FROM book_content_fts WHERE book_id = ?')
          .all(bookId) as { id: number; page: number | string }[];
        for (const r of rows) {
          const p = Number(r.page);
          map.set(p, [...(map.get(p) ?? []), r.id]);
        }
        return map;
      };

      ftsRepo.indexBook('book-a', [
        { pageNumber: 1, content: 'First page of book A' },
        { pageNumber: 2, content: 'Second page of book A' },
        { pageNumber: 5, content: 'Fifth page of book A' },
      ]);
      ftsRepo.indexBook('book-b', [
        { pageNumber: 1, content: 'الصفحة الأولى من الكتاب ب' },
        { pageNumber: 2, content: 'الصفحة الثانية من الكتاب ب' },
      ]);
      ftsRepo.indexBook('book-c', [
        { pageNumber: 10, content: 'Tenth page of book C' },
      ]);

      for (const id of ['book-a', 'book-b', 'book-c', 'book-missing']) {
        const expected = expectedFromVirtualTable(id);
        assert.deepEqual(ftsRepo.pageRows(id), expected, `sync pageRows mismatch for ${id}`);
        assert.deepEqual(await ftsRepo.pageRowsAsync(id, undefined, 2), expected, `async pageRows mismatch for ${id}`);
      }

      // Delete one page from book-a, delete book-b completely, and insert/replace pages via putPages
      ftsRepo.deletePage('book-a', 2);
      ftsRepo.deleteBookIndex('book-b');
      ftsRepo.putPages('book-a', [
        { pageNumber: 1, content: 'Replaced first page of book A' },
        { pageNumber: 3, content: 'Newly inserted third page of book A' },
      ]);
      ftsRepo.indexBook('book-b', [
        { pageNumber: 4, content: 'صفحة جديدة للكتاب ب' },
      ]);

      for (const id of ['book-a', 'book-b', 'book-c']) {
        const expected = expectedFromVirtualTable(id);
        assert.deepEqual(ftsRepo.pageRows(id), expected, `sync pageRows mismatch after mutations for ${id}`);
        assert.deepEqual(await ftsRepo.pageRowsAsync(id, undefined, 2), expected, `async pageRows mismatch after mutations for ${id}`);
      }
    } finally {
      db.close();
    }
  });

  it('falls back to querying book_content_fts when book_content_fts_content shadow table is absent', async () => {
    const db = new Database(':memory:');
    try {
      db.exec(`CREATE TABLE book_content_fts (book_id TEXT, page_number INTEGER, content TEXT);`);
      db.prepare("INSERT INTO book_content_fts (book_id, page_number, content) VALUES ('w-1', 1, 'hello')").run();
      db.prepare("INSERT INTO book_content_fts (book_id, page_number, content) VALUES ('w-1', 2, 'world')").run();
      db.prepare("INSERT INTO book_content_fts (book_id, page_number, content) VALUES ('w-2', 1, 'other')").run();

      const repo = new ContentFtsRepository(db);
      const syncMap = repo.pageRows('w-1');
      const asyncMap = await repo.pageRowsAsync('w-1');
      assert.deepEqual(syncMap, new Map([[1, [1]], [2, [2]]]));
      assert.deepEqual(asyncMap, syncMap);
    } finally {
      db.close();
    }
  });
});
