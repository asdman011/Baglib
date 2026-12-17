interface ContentSearchRow { content: string; book_id: string; book_title: string; work_type_id?: string; book_author?: string; page_number: number; location_cfi_or_page?: string; chapter_title?: string; rank: number; }
/**
 * Baglib — SQLite FTS5 Book Content Repository (KEY-140)
 *
 * Provides high-performance full-text search indexing and retrieval
 * across the entire Baglib bookshelf using SQLite FTS5 with BM25 ranking
 * and morphology-aware Arabic/multilingual query parsing.
 */

import type Database from 'better-sqlite3';
import type { IndexedBookPage, LibraryFtsQuery, LibraryFtsResult } from '../../../shared/types/full-text-search';
import { foldForSearch, ftsMatch, ftsSnippet, parseFtsQuery } from '../../../shared/utils/fts-query';

export class ContentFtsRepository {
  constructor(private db: Database.Database) {}

  /**
   * Indexes pages of a book into the FTS5 virtual table.
   * Runs inside a transaction and replaces any existing indexed pages for this book.
   */
  /**
   * `fresh`: the caller knows nothing is indexed under this id yet, so the old rows are not looked for.
   * Looking means reading the whole index (book_id is not indexed), seconds on a large library (2026-12-17).
   */
  public indexBook(bookId: string, pages: IndexedBookPage[], options: { fresh?: boolean } = {}): void {
    if (!bookId || !pages || pages.length === 0) return;

    const deleteStmt = this.db.prepare('DELETE FROM book_content_fts WHERE book_id = ?');
    const insertStmt = this.db.prepare(`
      INSERT INTO book_content_fts (
        book_id,
        page_number,
        location_cfi_or_page,
        chapter_title,
        content,
        normalized_content
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    const transaction = this.db.transaction((pageList: IndexedBookPage[]) => {
      if (!options.fresh) deleteStmt.run(bookId);

      for (const p of pageList) {
        if (!p.content || !p.content.trim()) continue;

        const normalized = foldForSearch(p.content);
        insertStmt.run(
          bookId,
          p.pageNumber,
          p.locationCfiOrPage || String(p.pageNumber),
          p.chapterTitle || '',
          p.content,
          normalized
        );
      }
    });

    transaction(pages);
  }

  /**
   * Indexes subtitle cues of a lecture into the FTS5 virtual table.
   * Runs inside a transaction and replaces any existing indexed content for this lecture.
   * Groups subtitle cues into sentence/paragraph passages so searches and quotes
   * return complete sentences with exact start timestamps.
   */
  public indexLectureTranscript(lectureId: string, cues: import('../../../shared/subtitles').SubtitleCue[], options: { fresh?: boolean } = {}): void {
    if (!lectureId || !cues || cues.length === 0) return;
    const valid = cues.filter(c => c.text && c.text.trim());
    if (!valid.length) return;

    const pages: IndexedBookPage[] = [];
    let currentText: string[] = [];
    let startSeconds = valid[0].start;

    for (let i = 0; i < valid.length; i++) {
      const cue = valid[i];
      if (currentText.length === 0) startSeconds = cue.start;
      currentText.push(cue.text.trim());

      const combined = currentText.join(' ');
      const isSentenceEnd = /[.!?\u061f\u06d4]\s*$/u.test(cue.text) || currentText.length >= 6 || combined.length >= 180 || i === valid.length - 1;

      if (isSentenceEnd) {
        const seconds = Math.floor(startSeconds);
        pages.push({
          pageNumber: seconds,
          locationCfiOrPage: `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`,
          content: combined,
        });
        currentText = [];
      }
    }

    this.indexBook(lectureId, pages, options);
  }

  /** The rows of a book by page. */
  public pageRows(bookId: string): Map<number, number[]> {
    const rows = new Map<number, number[]>();
    let list: { id: number; page: number | string }[];
    try {
      // Read c0 (book_id) and c1 (page_number) directly from the FTS5 content shadow table
      // so SQLite skips reading the large c4/c5 text overflow pages.
      list = this.db
        .prepare('SELECT id, c1 AS page FROM book_content_fts_content WHERE c0 = ?')
        .all(bookId) as { id: number; page: number | string }[];
    } catch {
      list = this.db
        .prepare('SELECT rowid AS id, page_number AS page FROM book_content_fts WHERE book_id = ?')
        .all(bookId) as { id: number; page: number | string }[];
    }
    for (const row of list) {
      const page = Number(row.page);
      const existing = rows.get(page);
      if (existing) existing.push(row.id);
      else rows.set(page, [row.id]);
    }
    return rows;
  }

  /**
   * Non-blocking version of pageRows(): scans the FTS5 content shadow table in small rowid
   * slices yielding via setImmediate so large libraries never stall the main-process event loop.
   */
  public async pageRowsAsync(bookId: string, signal?: AbortSignal, batchSize = 500): Promise<Map<number, number[]>> {
    let stmt: Database.Statement;
    try {
      stmt = this.db.prepare(
        'SELECT id, c0, c1 AS page FROM book_content_fts_content WHERE id > ? ORDER BY id LIMIT ?'
      );
    } catch {
      return this.pageRows(bookId);
    }
    const rows = new Map<number, number[]>();
    let lastId = 0;
    for (;;) {
      if (signal?.aborted) return rows;
      const batch = stmt.all(lastId, batchSize) as { id: number; c0: string | null; page: number | string }[];
      for (const row of batch) {
        if (row.c0 !== bookId) continue;
        const page = Number(row.page);
        const existing = rows.get(page);
        if (existing) existing.push(row.id);
        else rows.set(page, [row.id]);
      }
      if (batch.length < batchSize) break;
      lastId = batch[batch.length - 1].id;
      await new Promise<void>(resolve => setImmediate(resolve));
    }
    return rows;
  }

  public deleteRows(ids: readonly number[]): void {
    const drop = this.db.prepare('DELETE FROM book_content_fts WHERE rowid = ?');
    this.db.transaction(() => { for (const id of ids) drop.run(id); })();
  }

  /** Puts these pages in the place of their old rows; every other page of the book stays. */
  public putPages(bookId: string, pages: readonly IndexedBookPage[], rows = this.pageRows(bookId)): void {
    const insert = this.db.prepare('INSERT INTO book_content_fts (book_id, page_number, location_cfi_or_page, chapter_title, content, normalized_content) VALUES (?, ?, ?, ?, ?, ?)');
    const drop = this.db.prepare('DELETE FROM book_content_fts WHERE rowid = ?');
    this.db.transaction(() => {
      for (const page of pages) {
        if (!page.content?.trim() || !Number.isFinite(page.pageNumber)) continue;
        for (const id of rows.get(page.pageNumber) ?? []) drop.run(id);
        const added = insert.run(bookId, page.pageNumber, page.locationCfiOrPage || String(page.pageNumber), page.chapterTitle || '', page.content, foldForSearch(page.content));
        rows.set(page.pageNumber, [Number(added.lastInsertRowid)]);
      }
    })();
  }

  /** Folds the searched copy of the next rows again; the last row done, or null at the end. */
  public refoldAfter(rowid: number, count: number): number | null {
    const rows = this.db.prepare('SELECT rowid AS id, content FROM book_content_fts WHERE rowid > ? ORDER BY rowid LIMIT ?').all(rowid, count) as { id: number; content: string }[];
    if (!rows.length) return null;
    const update = this.db.prepare('UPDATE book_content_fts SET normalized_content = ? WHERE rowid = ?');
    this.db.transaction(() => { for (const row of rows) update.run(foldForSearch(row.content ?? ''), row.id); })();
    return rows[rows.length - 1].id;
  }

  /**
   * Deletes all indexed full-text content for a specific book.
   */
  public deleteBookIndex(bookId: string): void {
    if (!bookId) return;
    this.db.prepare('DELETE FROM book_content_fts WHERE book_id = ?').run(bookId);
  }

  /**
   * Re-indexes a single page's text chunk in the FTS5 virtual table without affecting other pages.
   * Runs inside a transaction. Replaces any existing indexed entry for this (bookId, pageNumber).
   * Preserves existing location_cfi_or_page and chapter_title if omitted in the input.
   */
  public reindexPage(bookId: string, page: IndexedBookPage): void {
    if (!bookId || !page || page.pageNumber === undefined || page.pageNumber === null) return;

    const pageNum = Number(page.pageNumber);
    if (!Number.isFinite(pageNum)) return;

    const selectStmt = this.db.prepare(`
      SELECT location_cfi_or_page, chapter_title
      FROM book_content_fts
      WHERE book_id = ? AND (page_number = ? OR page_number = ?)
      LIMIT 1
    `);

    const deleteStmt = this.db.prepare(`
      DELETE FROM book_content_fts
      WHERE book_id = ? AND (page_number = ? OR page_number = ?)
    `);

    const insertStmt = this.db.prepare(`
      INSERT INTO book_content_fts (
        book_id,
        page_number,
        location_cfi_or_page,
        chapter_title,
        content,
        normalized_content
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    const transaction = this.db.transaction(() => {
      const existing = selectStmt.get(bookId, pageNum, String(pageNum)) as {
        location_cfi_or_page?: string;
        chapter_title?: string;
      } | undefined;

      deleteStmt.run(bookId, pageNum, String(pageNum));

      if (page.content && page.content.trim()) {
        const normalized = foldForSearch(page.content);
        const loc = page.locationCfiOrPage || existing?.location_cfi_or_page || String(pageNum);
        const chapter = page.chapterTitle || existing?.chapter_title || '';

        insertStmt.run(
          bookId,
          pageNum,
          loc,
          chapter,
          page.content,
          normalized
        );
      }
    });

    transaction();
  }

  /**
   * Deletes a single page from the FTS5 virtual table.
   */
  public deletePage(bookId: string, pageNumber: number): void {
    if (!bookId || pageNumber === undefined || pageNumber === null) return;
    const pageNum = Number(pageNumber);
    if (!Number.isFinite(pageNum)) return;

    this.db.prepare(`
      DELETE FROM book_content_fts
      WHERE book_id = ? AND (page_number = ? OR page_number = ?)
    `).run(bookId, pageNum, String(pageNum));
  }

  /**
   * Retrieves the indexed content and metadata for a specific page of a book.
   */
  public getPageContent(bookId: string, pageNumber: number): IndexedBookPage | null {
    if (!bookId || pageNumber === undefined || pageNumber === null) return null;
    const pageNum = Number(pageNumber);
    if (!Number.isFinite(pageNum)) return null;

    const row = this.db.prepare(`
      SELECT page_number, location_cfi_or_page, chapter_title, content
      FROM book_content_fts
      WHERE book_id = ? AND (page_number = ? OR page_number = ?)
      LIMIT 1
    `).get(bookId, pageNum, String(pageNum)) as {
      page_number: number;
      location_cfi_or_page: string;
      chapter_title: string;
      content: string;
    } | undefined;

    if (!row) return null;
    return {
      pageNumber: Number(row.page_number),
      locationCfiOrPage: row.location_cfi_or_page,
      chapterTitle: row.chapter_title,
      content: row.content,
    };
  }

  /**
   * Checks whether a book is already indexed in the FTS5 table.
   */
  public isBookIndexed(bookId: string): boolean {
    if (!bookId) return false;
    const row = this.db
      .prepare('SELECT 1 FROM book_content_fts WHERE book_id = ? LIMIT 1')
      .get(bookId);
    return !!row;
  }

  /** Whether the index can be read. Throws when it cannot. */
  public answers(): boolean {
    this.db.prepare('SELECT rowid FROM book_content_fts LIMIT 1').get();
    return true;
  }

  /**
   * Returns the count of distinct books indexed in FTS5.
   */
  public getIndexedBooksCount(): number {
    const row = this.db
      .prepare('SELECT COUNT(DISTINCT book_id) AS cnt FROM book_content_fts')
      .get() as { cnt: number } | undefined;
    return row?.cnt || 0;
  }

  /**
   * Returns the total count of indexed pages, optionally filtered by book.
   */
  public getIndexedPagesCount(bookId?: string): number {
    if (bookId) {
      const row = this.db
        .prepare('SELECT COUNT(*) AS cnt FROM book_content_fts WHERE book_id = ?')
        .get(bookId) as { cnt: number } | undefined;
      return row?.cnt || 0;
    }

    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM book_content_fts')
      .get() as { cnt: number } | undefined;
    return row?.cnt || 0;
  }

  /**
   * Searches the entire library shelf or a specific book using SQLite FTS5.
   * Supports morphology normalization, Boolean queries (AND, OR, NOT),
   * phrases, prefix wildcards, and BM25 ranking.
   */
  public searchLibrary(query: string, options: LibraryFtsQuery = { query }): LibraryFtsResult[] {
    if (!query || !query.trim()) return [];

    const terms = parseFtsQuery(query);
    const formattedQuery = ftsMatch(terms);
    if (!formattedQuery) return [];

    const limit = options.limit || 50;
    const offset = options.offset || 0;

    // Rank first, on row ids only, then read the text of the pages shown. Sorting whole rows made SQLite carry the
    // text of every matching page (tens of thousands for a word like «الله») into the sort: seconds instead of ms.
    if (this.noLectures(options)) return [];
    const { where, params } = this.libraryFilter(formattedQuery, options);
    const sql = `
      WITH top AS (
        SELECT f.rowid AS id, f.rank AS rank
        FROM book_content_fts f
        WHERE ${where}
        ORDER BY f.rank
        LIMIT ? OFFSET ?
      )
      SELECT
        f.book_id,
        f.page_number,
        f.location_cfi_or_page,
        f.chapter_title,
        f.content,
        w.title AS book_title,
        w.work_type_id AS work_type_id,
        (
          SELECT a.name
          FROM work_author wa
          JOIN author a ON a.id = wa.author_id
          WHERE wa.work_id = f.book_id
          LIMIT 1
        ) AS book_author,
        top.rank AS rank
      FROM top
      JOIN book_content_fts f ON f.rowid = top.id
      LEFT JOIN work w ON w.id = f.book_id
      ORDER BY top.rank
    `;
    params.push(limit, offset);

    let rows: ContentSearchRow[] = [];
    try { rows = this.db.prepare(sql).all(...params) as ContentSearchRow[]; }
    catch (error) { console.warn('[baglib:fts] Search query error:', error); return []; }

    return rows.map((r) => {
      const parts = ftsSnippet(r.content, terms);
      const snippet = parts.map(part => part.hit ? `<mark>${part.text}</mark>` : part.text).join('');

      const isLecture = r.work_type_id === 'wt-lecture';
      return {
        bookId: r.book_id,
        bookTitle: r.book_title || undefined,
        bookAuthor: r.book_author || undefined,
        workType: isLecture ? 'lecture' : 'book',
        pageNumber: Number(r.page_number) || 0,
        locationCfiOrPage: r.location_cfi_or_page || String(r.page_number),
        chapterTitle: r.chapter_title || undefined,
        content: r.content,
        snippet,
        parts,
        rank: r.rank ?? 0,
      };
    });
  }

  /** How many pages match, up to `cap`: for "N results" and paging through all of them. */
  public countLibrary(query: string, options: LibraryFtsQuery = { query }, cap = 10000): number {
    if (!query || !query.trim()) return 0;
    const formattedQuery = ftsMatch(parseFtsQuery(query));
    if (!formattedQuery) return 0;
    if (this.noLectures(options)) return 0;
    const { where, params } = this.libraryFilter(formattedQuery, options);
    const sql = `SELECT count(*) AS n FROM (SELECT 1 FROM book_content_fts f WHERE ${where} LIMIT ?)`;
    try { return Number((this.db.prepare(sql).get(...params, cap) as { n: number }).n) || 0; }
    catch (error) { console.warn('[baglib:fts] Count query error:', error); return 0; }
  }

  /** A lecture search with no lectures in the library: nothing to look through (and no full scan to find that out). */
  private noLectures(options: LibraryFtsQuery): boolean {
    return (options.scope === 'lectures' || options.workType === 'lecture') && !this.hasLectures();
  }

  private hasLectures(): boolean {
    try { return Boolean(this.db.prepare(`SELECT 1 FROM work WHERE work_type_id = 'wt-lecture' LIMIT 1`).get()); }
    catch { return true; }
  }

  private libraryFilter(formattedQuery: string, options: LibraryFtsQuery): { where: string; params: unknown[] } {
    let where = 'book_content_fts MATCH ?';
    const params: unknown[] = [`{chapter_title normalized_content}: (${formattedQuery})`];
    if (options.bookId) {
      where += ' AND f.book_id = ?';
      params.push(options.bookId);
    }
    // Reading book_id makes FTS5 load each matching page's whole record, so filter only when there is something to leave out.
    if ((options.scope === 'books' || options.workType === 'book') && this.hasLectures()) {
      where += ` AND f.book_id NOT IN (SELECT id FROM work WHERE work_type_id = 'wt-lecture')`;
    } else if (options.scope === 'lectures' || options.workType === 'lecture') {
      where += ` AND f.book_id IN (SELECT id FROM work WHERE work_type_id = 'wt-lecture')`;
    }
    return { where, params };
  }
}
