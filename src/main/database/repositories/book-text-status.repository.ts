/**
 * BagLib — Per-Book Searchable Text Status Repository (KEY-582)
 *
 * Persists and queries `book_text_status` (migration 042), keyed by `work_id`
 * to match `book_content_fts.book_id` and `BookIndexer`.
 */

import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import {
  buildBookFileFingerprint,
  classifyExtractionError,
  classifyPdfTextStatus,
  classifyWithOcrPages,
  emptyBookTextStatusCounts,
  isUnsearchedBookStatus,
  isValidBookTextStatus,
  NON_TEXT_MEDIA_FORMATS,
  type BookTextClassification,
  type BookTextStatus,
  type BookTextStatusRecord,
  type BookTextStatusSummary,
  type UnsearchedBookItem,
} from '../../../shared/book-text-status';
import { splitExtractedPdfPages } from '../../../shared/utils/pdf-page-split';
import type { PdfText } from '../../services/pdf-text';

interface StatusRow {
  work_id: string;
  status: string;
  pages_with_text: number;
  page_count: number;
  file_fingerprint: string;
  checked_at: string;
}

interface DigitalBookRow {
  work_id: string;
  title: string;
  author: string | null;
  work_type_id: string | null;
  file_format: string | null;
  file_path: string | null;
  status: string | null;
  pages_with_text: number | null;
  page_count: number | null;
  checked_at: string | null;
}

const UNSEARCHED_ORDER: Record<BookTextStatus, number> = {
  needs_ocr: 0,
  corrupt_text: 1,
  not_indexed: 2,
  encrypted: 3,
  unreadable: 4,
  partial: 5,
  searchable: 6,
};

function toRecord(row: StatusRow): BookTextStatusRecord {
  return {
    workId: row.work_id,
    status: isValidBookTextStatus(row.status) ? row.status : 'not_indexed',
    pagesWithText: Math.max(0, Number(row.pages_with_text) || 0),
    pageCount: Math.max(0, Number(row.page_count) || 0),
    fileFingerprint: row.file_fingerprint || '',
    checkedAt: row.checked_at,
  };
}

export class BookTextStatusRepository {
  constructor(private db: Database.Database) {}

  public get(workId: string): BookTextStatusRecord | null {
    if (!workId) return null;
    const row = this.db
      .prepare('SELECT work_id, status, pages_with_text, page_count, file_fingerprint, checked_at FROM book_text_status WHERE work_id = ?')
      .get(workId) as StatusRow | undefined;
    return row ? toRecord(row) : null;
  }

  public upsert(record: BookTextStatusRecord): void {
    if (!record.workId || !isValidBookTextStatus(record.status)) return;
    const exists = this.db.prepare('SELECT 1 FROM work WHERE id = ? LIMIT 1').get(record.workId);
    if (!exists) return;

    this.db
      .prepare(`
        INSERT INTO book_text_status (work_id, status, pages_with_text, page_count, file_fingerprint, checked_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(work_id) DO UPDATE SET
          status = excluded.status,
          pages_with_text = excluded.pages_with_text,
          page_count = excluded.page_count,
          file_fingerprint = excluded.file_fingerprint,
          checked_at = excluded.checked_at
      `)
      .run(
        record.workId,
        record.status,
        Math.max(0, Math.floor(record.pagesWithText || 0)),
        Math.max(0, Math.floor(record.pageCount || 0)),
        record.fileFingerprint || '',
        record.checkedAt || new Date().toISOString()
      );
  }

  public delete(workId: string): void {
    if (!workId) return;
    this.db.prepare('DELETE FROM book_text_status WHERE work_id = ?').run(workId);
  }

  /** Resolves a work ID or source ID into the canonical `work.id`. */
  public resolveWorkId(workOrSourceId: string): string | null {
    if (!workOrSourceId) return null;
    const workRow = this.db.prepare('SELECT id FROM work WHERE id = ? LIMIT 1').get(workOrSourceId) as { id: string } | undefined;
    if (workRow?.id) return workRow.id;
    const sourceRow = this.db
      .prepare(`
        SELECT e.work_id
        FROM source s
        JOIN edition e ON e.id = s.edition_id
        WHERE s.id = ?
        LIMIT 1
      `)
      .get(workOrSourceId) as { work_id: string } | undefined;
    return sourceRow?.work_id ?? null;
  }

  /** Resolves a work from an `ocrPage:<scope>:p<N>` app_settings key. */
  public resolveWorkIdFromOcrSettingKey(key: string): { workId: string; pageNumber: number } | null {
    if (!key.startsWith('ocrPage:')) return null;
    const match = /^ocrPage:(?:book:([^:]+)|([^:]+)):p(\d+)$/u.exec(key);
    if (!match) return null;
    const pageNumber = Number(match[3]);
    if (!Number.isInteger(pageNumber) || pageNumber < 1) return null;
    const target = match[1] ?? match[2];
    if (!target) return null;
    const workId = this.resolveWorkId(target);
    return workId ? { workId, pageNumber } : null;
  }

  /** Returns 1-based page numbers that already have saved OCR pages in `app_settings`. */
  public getOcrPageNumbers(workId: string): number[] {
    if (!workId) return [];
    const rows = this.db
      .prepare(`
        SELECT key FROM app_settings
        WHERE key LIKE 'ocrPage:%' AND (
          key LIKE 'ocrPage:book:' || ? || ':p%'
          OR EXISTS (
            SELECT 1 FROM source s
            JOIN edition e ON e.id = s.edition_id
            WHERE e.work_id = ? AND app_settings.key LIKE 'ocrPage:' || s.id || ':p%'
          )
        )
      `)
      .all(workId, workId) as { key: string }[];

    const pages = new Set<number>();
    for (const row of rows) {
      const n = Number(/:p(\d+)$/u.exec(row.key)?.[1]);
      if (Number.isInteger(n) && n >= 1) pages.add(n);
    }
    return [...pages].sort((a, b) => a - b);
  }

  /** Returns metadata needed to classify a work's PDF text (title, language, file path, hash). */
  public getWorkMeta(workId: string): {
    workId: string;
    title: string;
    language: string | null;
    format: string | null;
    filePath: string | null;
    fileHash: string | null;
  } | null {
    if (!workId) return null;
    const row = this.db
      .prepare(`
        SELECT
          w.id AS work_id,
          w.title AS title,
          COALESCE(NULLIF(e.language, ''), NULLIF(w.original_language, '')) AS language,
          f.file_format AS file_format,
          f.file_path AS file_path,
          f.file_hash AS file_hash
        FROM work w
        LEFT JOIN edition e ON e.work_id = w.id
        LEFT JOIN source s ON s.edition_id = e.id
        LEFT JOIN file_source_detail f ON f.source_id = s.id
        WHERE w.id = ? AND w.deleted_at IS NULL
        ORDER BY CASE WHEN UPPER(COALESCE(f.file_format, '')) = 'PDF' THEN 0 ELSE 1 END, s.added_at DESC
        LIMIT 1
      `)
      .get(workId) as {
        work_id: string;
        title: string;
        language: string | null;
        file_format: string | null;
        file_path: string | null;
        file_hash: string | null;
      } | undefined;
    if (!row) return null;
    return {
      workId: row.work_id,
      title: row.title,
      language: row.language,
      format: row.file_format,
      filePath: row.file_path,
      fileHash: row.file_hash,
    };
  }

  /** Finds a non-deleted work associated with a given file path (exact or resolved path match). */
  public findWorkByFilePath(filePath: string): {
    workId: string;
    title: string;
    language: string | null;
    fileHash: string | null;
  } | null {
    if (!filePath) return null;
    const normalized = path.resolve(filePath);
    const candidates = Array.from(new Set([filePath, normalized, normalized.replace(/\\/g, '/')]));
    const stmt = this.db.prepare(`
      SELECT
        w.id AS work_id,
        w.title AS title,
        COALESCE(NULLIF(e.language, ''), NULLIF(w.original_language, '')) AS language,
        f.file_hash AS file_hash
      FROM file_source_detail f
      JOIN source s ON s.id = f.source_id
      JOIN edition e ON e.id = s.edition_id
      JOIN work w ON w.id = e.work_id
      WHERE w.deleted_at IS NULL AND (f.file_path = ? OR LOWER(f.file_path) = LOWER(?))
      LIMIT 1
    `);
    for (const candidate of candidates) {
      const row = stmt.get(candidate, candidate) as {
        work_id: string;
        title: string;
        language: string | null;
        file_hash: string | null;
      } | undefined;
      if (row) {
        return {
          workId: row.work_id,
          title: row.title,
          language: row.language,
          fileHash: row.file_hash,
        };
      }
    }
    return null;
  }

  /**
   * Computes a file fingerprint for `filePath` (using stat size+mtime and optional hash).
   * Returns an empty string if the file cannot be stat'd.
   */
  public fingerprintForFile(filePath: string | null | undefined, fileHash?: string | null): string {
    if (!filePath) return '';
    try {
      const stat = fs.statSync(filePath);
      return buildBookFileFingerprint({
        filePath,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        fileHash,
      });
    } catch {
      return buildBookFileFingerprint({ filePath, fileHash });
    }
  }

  /**
   * Records a PDF extraction result for a work (called by `BookIndexer` and `system:extract-pdf-text`).
   */
  public recordPdfExtraction(params: {
    workId: string;
    filePath: string;
    pdfText: PdfText | null;
    error?: unknown;
    bookTitle?: string | null;
    bookLanguage?: string | null;
    fileHash?: string | null;
    ocrPageNumbers?: readonly number[];
  }): { record: BookTextStatusRecord; classification: BookTextClassification | null } {
    const checkedAt = new Date().toISOString();
    const fingerprint = this.fingerprintForFile(params.filePath, params.fileHash);
    const ocrPages = params.ocrPageNumbers ?? this.getOcrPageNumbers(params.workId);

    if (params.error !== undefined) {
      const errMsg = params.error instanceof Error ? params.error.message : String(params.error ?? '');
      const status: BookTextStatus = ocrPages.length > 0 ? 'partial' : classifyExtractionError(errMsg);
      const record: BookTextStatusRecord = {
        workId: params.workId,
        status,
        pagesWithText: ocrPages.length,
        pageCount: ocrPages.length,
        fileFingerprint: fingerprint,
        checkedAt,
      };
      this.upsert(record);
      return { record, classification: null };
    }

    if (!params.pdfText) {
      const status: BookTextStatus = ocrPages.length > 0 ? 'partial' : 'unreadable';
      const record: BookTextStatusRecord = {
        workId: params.workId,
        status,
        pagesWithText: ocrPages.length,
        pageCount: ocrPages.length,
        fileFingerprint: fingerprint,
        checkedAt,
      };
      this.upsert(record);
      return { record, classification: null };
    }

    const pages = splitExtractedPdfPages(params.pdfText.text);
    const classification = classifyPdfTextStatus({
      pages,
      pageCount: Math.max(params.pdfText.numpages || 0, pages.length),
      isScannedImagePdf: params.pdfText.isScannedImagePdf,
      unreadablePageCount: params.pdfText.unreadablePageCount,
      rawTotalChars: params.pdfText.rawTotalChars,
      ocrPageNumbers: ocrPages,
      bookTitle: params.bookTitle,
      bookLanguage: params.bookLanguage,
    });

    const record: BookTextStatusRecord = {
      workId: params.workId,
      status: classification.status,
      pagesWithText: classification.pagesWithText,
      pageCount: classification.pageCount,
      fileFingerprint: fingerprint,
      checkedAt,
    };
    this.upsert(record);
    return { record, classification };
  }

  /**
   * Marks an indexed non-PDF text book (EPUB, TXT, DOCX, HTML, MD, etc.) as `searchable`.
   */
  public recordIndexedTextBook(workId: string, pagesWithText: number, pageCount: number): BookTextStatusRecord | null {
    const resolved = this.resolveWorkId(workId);
    if (!resolved) return null;
    const meta = this.getWorkMeta(resolved);
    if (!meta) return null;
    const isPdf = (meta.format ?? '').toUpperCase() === 'PDF';
    if (isPdf) {
      // PDFs go through `recordPdfExtraction` or `recordOcrUpdate` so corrupt/partial PDFs aren't mislabelled.
      return this.get(resolved);
    }
    const validPages = Math.max(1, Math.floor(pagesWithText || 0));
    const totalPages = Math.max(validPages, Math.floor(pageCount || 0));
    const record: BookTextStatusRecord = {
      workId: resolved,
      status: 'searchable',
      pagesWithText: validPages,
      pageCount: totalPages,
      fileFingerprint: this.fingerprintForFile(meta.filePath, meta.fileHash) || 'indexed',
      checkedAt: new Date().toISOString(),
    };
    this.upsert(record);
    return record;
  }

  /**
   * Recomputes a book's text status after OCR pages are saved or re-indexed.
   * OCR pages lift a book out of `needs_ocr` / `corrupt_text` into `partial` or `searchable`.
   */
  public recordOcrUpdate(workOrSourceId: string, extraOcrPages: readonly number[] = [], knownPageCount?: number): BookTextStatusRecord | null {
    const workId = this.resolveWorkId(workOrSourceId);
    if (!workId) return null;

    const existing = this.get(workId);
    const meta = this.getWorkMeta(workId);
    if (!meta) return null;

    const storedOcrPages = this.getOcrPageNumbers(workId);
    const mergedOcr = Array.from(new Set([...storedOcrPages, ...extraOcrPages.filter(n => Number.isInteger(n) && n >= 1)]));
    const ftsRow = this.db
      .prepare('SELECT COUNT(DISTINCT page_number) AS cnt FROM book_content_fts WHERE book_id = ?')
      .get(workId) as { cnt?: number } | undefined;
    const ftsPages = Number(ftsRow?.cnt) || 0;

    const next = classifyWithOcrPages({
      previousStatus: existing?.status ?? null,
      previousPagesWithText: existing?.pagesWithText ?? 0,
      pageCount: Math.max(knownPageCount ?? 0, existing?.pageCount ?? 0),
      ocrPageNumbers: mergedOcr,
      ftsPageCount: ftsPages,
    });

    const fingerprint = existing?.fileFingerprint || this.fingerprintForFile(meta.filePath, meta.fileHash);
    const record: BookTextStatusRecord = {
      workId,
      status: next.status,
      pagesWithText: next.pagesWithText,
      pageCount: next.pageCount,
      fileFingerprint: fingerprint,
      checkedAt: new Date().toISOString(),
    };
    this.upsert(record);
    return record;
  }

  /**
   * Lists the effective text status of every non-deleted digital document book in the library.
   * Pure SQLite read (< 2 ms), suitable for the live grouped search footer.
   */
  public listDigitalBookStatuses(): UnsearchedBookItem[] {
    const rows = this.db
      .prepare(`
        SELECT
          w.id AS work_id,
          w.title AS title,
          (
            SELECT a.name
            FROM work_author wa
            JOIN author a ON a.id = wa.author_id
            WHERE wa.work_id = w.id
            LIMIT 1
          ) AS author,
          w.work_type_id AS work_type_id,
          f.file_format AS file_format,
          f.file_path AS file_path,
          bts.status AS status,
          bts.pages_with_text AS pages_with_text,
          bts.page_count AS page_count,
          bts.checked_at AS checked_at
        FROM work w
        JOIN edition e ON e.work_id = w.id
        JOIN source s ON s.edition_id = e.id
        JOIN file_source_detail f ON f.source_id = s.id
        LEFT JOIN book_text_status bts ON bts.work_id = w.id
        WHERE w.deleted_at IS NULL
          AND f.file_path IS NOT NULL
          AND TRIM(f.file_path) != ''
          AND COALESCE(w.work_type_id, '') != 'wt-lecture'
        ORDER BY CASE WHEN UPPER(COALESCE(f.file_format, '')) = 'PDF' THEN 0 ELSE 1 END, w.title COLLATE NOCASE ASC
      `)
      .all() as DigitalBookRow[];

    const ftsRows = this.db
      .prepare('SELECT book_id, COUNT(DISTINCT page_number) AS cnt FROM book_content_fts GROUP BY book_id')
      .all() as { book_id: string; cnt: number }[];
    const ftsCounts = new Map<string, number>();
    for (const row of ftsRows) ftsCounts.set(row.book_id, Number(row.cnt) || 0);

    const seen = new Set<string>();
    const items: UnsearchedBookItem[] = [];

    for (const row of rows) {
      if (seen.has(row.work_id)) continue;
      const format = (row.file_format ?? '').trim().toUpperCase();
      if (format && NON_TEXT_MEDIA_FORMATS.has(format)) continue;
      seen.add(row.work_id);

      let status: BookTextStatus;
      let pagesWithText = Math.max(0, Number(row.pages_with_text) || 0);
      let pageCount = Math.max(0, Number(row.page_count) || 0);
      const checkedAt = row.checked_at ?? null;

      if (row.status && isValidBookTextStatus(row.status)) {
        status = row.status;
      } else {
        const indexedPages = ftsCounts.get(row.work_id) ?? 0;
        if (indexedPages > 0) {
          status = 'searchable';
          pagesWithText = indexedPages;
          pageCount = Math.max(pageCount, indexedPages);
        } else {
          status = 'not_indexed';
        }
      }

      items.push({
        workId: row.work_id,
        title: row.title,
        author: row.author ?? null,
        format: format || null,
        status,
        pagesWithText,
        pageCount,
        checkedAt,
      });
    }

    return items;
  }

  /**
   * Returns the effective text status record for a single work (falling back to FTS / `not_indexed`
   * when no `book_text_status` row has been written yet).
   */
  public getEffectiveStatus(workId: string): BookTextStatusRecord | null {
    const resolved = this.resolveWorkId(workId);
    if (!resolved) return null;
    const stored = this.get(resolved);
    if (stored) return stored;

    const meta = this.getWorkMeta(resolved);
    if (!meta || !meta.filePath) return null;
    const format = (meta.format ?? '').trim().toUpperCase();
    if (format && NON_TEXT_MEDIA_FORMATS.has(format)) return null;

    const ftsRow = this.db
      .prepare('SELECT COUNT(DISTINCT page_number) AS cnt FROM book_content_fts WHERE book_id = ?')
      .get(resolved) as { cnt?: number } | undefined;
    const indexedPages = Number(ftsRow?.cnt) || 0;
    if (indexedPages > 0) {
      return {
        workId: resolved,
        status: 'searchable',
        pagesWithText: indexedPages,
        pageCount: indexedPages,
        fileFingerprint: '',
        checkedAt: '',
      };
    }

    return {
      workId: resolved,
      status: 'not_indexed',
      pagesWithText: 0,
      pageCount: 0,
      fileFingerprint: '',
      checkedAt: '',
    };
  }

  /**
   * Computes the grouped-search footer summary: count and sorted list of books with no searchable text.
   */
  public getUnsearchedSummary(running = false): BookTextStatusSummary {
    const all = this.listDigitalBookStatuses();
    const counts = emptyBookTextStatusCounts();
    const unsearchedBooks: UnsearchedBookItem[] = [];

    for (const item of all) {
      counts[item.status] = (counts[item.status] ?? 0) + 1;
      if (isUnsearchedBookStatus(item.status)) {
        unsearchedBooks.push(item);
      }
    }

    unsearchedBooks.sort((a, b) => {
      const orderDiff = UNSEARCHED_ORDER[a.status] - UNSEARCHED_ORDER[b.status];
      if (orderDiff !== 0) return orderDiff;
      return a.title.localeCompare(b.title);
    });

    return {
      unsearchedCount: unsearchedBooks.length,
      unsearchedBooks,
      counts,
      running,
    };
  }
}
