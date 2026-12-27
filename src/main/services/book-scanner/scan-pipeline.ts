/**
 * KEY-627: reads and matches scans in the background, two at a time, so the reader can keep adding photos.
 *
 * Steps per scan: read the cover (and rights page) with the reader's OCR engine → printed ISBN → catalogue lookup by
 * ISBN or by title and author → the local Shamela catalogue for Arabic works → online cover → duplicate check →
 * judgement. Every step is injected, so tests run without OCR, network or database.
 */
import {
  dropEmpty, judgeScan, sameTitle, matchShamela, mergeFields, queryTitle, readCover, titleSimilarity, usableOnlineCover, volumeKey,
  uniqueNames, visionLines, type CoverLine, type ImageSize, type ScanCover, type ScanDuplicate, type ScanFields, type ScanItem, type ShamelaEntry,
} from '../../../shared/book-scanner';
import { bookVolumeIssue } from '../../../shared/book-volumes';
import type { ScanStore } from './scan-store';

export interface CatalogueMatch {
  title?: string;
  authors?: string[];
  translators?: string[];
  publisher?: string;
  publicationYear?: number;
  edition?: string;
  language?: string;
  isbn?: string;
  description?: string;
  pagesCount?: number;
  coverUrl?: string;
  provider?: string;
  /** The catalogue found the book by the ISBN that was asked for. */
  byIsbn: boolean;
}

export interface ScanDeps {
  ocr(file: string): Promise<{ lines: CoverLine[]; engine: string }>;
  isbnFromText(text: string): string | undefined;
  editionFromText(text: string): { label?: string; number?: number; publisher?: string; year?: number } | undefined;
  lookup(query: { title?: string; author?: string; isbn?: string }): Promise<CatalogueMatch | null>;
  fetchCover(query: { coverUrl?: string; isbn?: string; title?: string; author?: string }): Promise<string | undefined>;
  /** KEY-865: a picture on the web that looks like the photographed cover. */
  coverLike?(item: ScanItem, fields: ScanFields): Promise<ScanCover | undefined>;
  imageSize(file: string): ImageSize | undefined;
  shamela(): readonly ShamelaEntry[];
  findDuplicate(fields: ScanFields): Promise<ScanDuplicate | undefined>;
  /** KEY-629: reads the cover (and rights page) with Gemini. Throws when Gemini is not set up or fails. */
  vision?(photo: string, imprint?: string): Promise<ScanFields>;
  /** The short error code shown when Gemini could not read a cover. */
  visionErrorCode?(error: unknown): string;
}

const LOOKUP_TIMEOUT_MS = 25_000;
const withTimeout = <T>(work: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([work, new Promise<null>(resolve => setTimeout(() => resolve(null), ms).unref?.())]);

export class ScanPipeline {
  private readonly waiting: { sessionId: string; itemId: string; full: boolean }[] = [];
  private running = 0;
  private idleWaiters: (() => void)[] = [];

  constructor(
    private readonly store: ScanStore,
    private readonly deps: ScanDeps,
    private readonly onChange: (sessionId: string, item: ScanItem) => void = () => {},
    private readonly concurrency = 2,
  ) {}

  /** `full` reads the photos again; otherwise only the search runs, on the fields as they are now. */
  enqueue(sessionId: string, itemId: string, full = true): void {
    if (this.waiting.some(job => job.sessionId === sessionId && job.itemId === itemId)) return;
    this.waiting.push({ sessionId, itemId, full });
    this.pump();
  }

  /** Puts every scan that was waiting when BagLib closed back in the queue. */
  resume(sessionId: string): void {
    const session = this.store.read(sessionId);
    for (const item of session?.items ?? []) if (item.status === 'queued' && !item.fresh) this.enqueue(sessionId, item.id, !item.readLines);
  }

  /** Resolves when nothing is waiting or running (tests and the live harness). */
  idle(): Promise<void> {
    if (!this.running && !this.waiting.length) return Promise.resolve();
    return new Promise(resolve => this.idleWaiters.push(resolve));
  }

  private pump(): void {
    while (this.running < this.concurrency && this.waiting.length) {
      const job = this.waiting.shift()!;
      this.running++;
      void this.process(job.sessionId, job.itemId, job.full).finally(() => {
        this.running--;
        this.pump();
        if (!this.running && !this.waiting.length) this.idleWaiters.splice(0).forEach(resolve => resolve());
      });
    }
  }

  private set(sessionId: string, itemId: string, change: (item: ScanItem) => void): ScanItem | null {
    try {
      // Added or removed while it was being read: what is found now has nowhere to go.
      const now = this.store.get(sessionId).items.find(entry => entry.id === itemId);
      if (!now || now.status === 'filed' || now.status === 'skipped') return null;
      const item = this.store.updateItem(sessionId, itemId, change);
      this.onChange(sessionId, item);
      return item;
    } catch {
      return null; // removed while waiting
    }
  }

  /** Gemini's reading when the batch asks for it and it gives a title or ISBN; otherwise null and local OCR reads. */
  private async readWithVision(sessionId: string, itemId: string, item: ScanItem): Promise<ScanFields | null> {
    if (!this.deps.vision || !this.store.read(sessionId)?.vision) return null;
    try {
      const fields = await this.deps.vision(item.photo.path, item.imprint?.path);
      if (fields.title || fields.isbn) return fields;
      this.set(sessionId, itemId, current => { current.visionError = 'vision-empty'; });
    } catch (error) {
      const code = this.deps.visionErrorCode?.(error) ?? 'provider-error';
      this.set(sessionId, itemId, current => { current.visionError = code; });
    }
    return null;
  }

  private async process(sessionId: string, itemId: string, full: boolean): Promise<void> {
    const start = this.store.read(sessionId)?.items.find(item => item.id === itemId);
    if (!start || start.status === 'filed' || start.status === 'skipped') return;
    try {
      let cover: ScanFields = {};
      let lineCount = start.readLines?.length ?? 0;
      if (full) {
        this.set(sessionId, itemId, item => { item.status = 'reading'; item.error = undefined; item.visionError = undefined; });
        const read = await this.readWithVision(sessionId, itemId, start);
        if (read) {
          cover = read;
          const lines = visionLines(read);
          lineCount = lines.length;
          this.set(sessionId, itemId, item => {
            item.readLines = lines;
            item.engine = 'gemini';
            item.readBy = 'gemini';
            item.fields = mergeFields(cover, {}, item.edited ?? [], item.fields);
          });
        } else {
          // The high-contrast copy reads light-on-dark covers; the photo itself is the fallback.
          let front = await this.deps.ocr(start.ocrPath ?? start.photo.path);
          if (start.ocrPath && readCover(front.lines).lines.length < 2) {
            const original = await this.deps.ocr(start.photo.path);
            if (readCover(original.lines).lines.length > readCover(front.lines).lines.length) front = original;
          }
          const back = start.imprint ? await this.deps.ocr(start.imprint.path) : { lines: [], engine: front.engine };
          const reading = readCover(front.lines, back.lines);
          cover = reading.fields;
          lineCount = reading.lines.length;
          const text = reading.lines.join('\n');
          cover.isbn ??= this.deps.isbnFromText(text);
          const edition = this.deps.editionFromText(back.lines.length ? back.lines.map(line => line.text).join('\n') : text);
          if (edition) {
            cover.edition ??= edition.label;
            cover.editionNumber ??= edition.number;
            cover.publisher ??= edition.publisher;
          }
          this.set(sessionId, itemId, item => {
            item.readLines = reading.lines;
            item.engine = front.engine;
            item.readBy = 'ocr';
            item.fields = mergeFields(cover, {}, item.edited ?? [], item.fields);
          });
        }
      } else {
        cover = { ...start.fields };
      }

      this.set(sessionId, itemId, item => { item.status = 'searching'; });
      const now = this.store.get(sessionId).items.find(item => item.id === itemId)!;
      const fields = now.fields;
      const readTitle = fields.title;
      const readAuthor = fields.authors?.[0];
      let matchedBy: ScanItem['matchedBy'] = 'none';
      let matchTitle: string | undefined;
      let matchAuthor: string | undefined;
      let provider: string | undefined;
      let catalogue: ScanFields = {};
      let coverUrl: string | undefined;

      const ask = (author?: string) => withTimeout(this.deps.lookup({ title: fields.title ? queryTitle(fields.title) : undefined, author, isbn: fields.isbn }), LOOKUP_TIMEOUT_MS).catch(() => null);
      const fits = (match: CatalogueMatch | null) => !!match && (match.byIsbn || sameTitle(readTitle, match.title));
      let found = fields.title || fields.isbn ? await ask(readAuthor) : null;
      // The reader said what the book is called; the author read from the cover may be what the search fails on.
      if (!full && readAuthor && !fits(found) && now.edited?.includes('title') && !now.edited.includes('authors')) { const again = await ask(); if (fits(again)) found = again; }
      if (found && fits(found)) {
        matchedBy = found.byIsbn ? 'isbn' : 'catalogue';
        matchTitle = found.title;
        matchAuthor = uniqueNames(found.authors)?.[0];
        provider = found.provider;
        coverUrl = found.coverUrl;
        catalogue = dropEmpty({
          title: found.title, authors: uniqueNames(found.authors), translators: uniqueNames(found.translators), publisher: found.publisher,
          publicationYear: found.publicationYear, edition: found.edition, language: found.language,
          isbn: found.isbn, description: found.description, pagesCount: found.pagesCount,
        });
      } else if (found) {
        // A catalogue answer that does not look like the cover is not used; the scan asks for a look instead.
        matchedBy = 'catalogue';
        matchTitle = found.title;
        matchAuthor = uniqueNames(found.authors)?.[0];
      }

      const arabic = /[؀-ۿ]/u.test(readTitle ?? '');
      if (arabic && matchedBy !== 'isbn' && !(matchedBy === 'catalogue' && Object.keys(catalogue).length)) {
        const shamela = matchShamela(readTitle, readAuthor, this.deps.shamela());
        if (shamela) {
          matchedBy = 'shamela';
          matchTitle = shamela.book.title;
          matchAuthor = shamela.book.author;
          provider = 'Shamela';
          catalogue = dropEmpty({ title: shamela.book.title, authors: [shamela.book.author], totalVolumes: shamela.book.volumes > 1 ? shamela.book.volumes : undefined });
        }
      }

      const merged = mergeFields(fields, catalogue, now.edited ?? [], now.fields, now.readBy === 'gemini');
      let onlineCover: ScanItem['onlineCover'];
      if (coverUrl || merged.isbn) {
        const file = await withTimeout(this.deps.fetchCover({ coverUrl, isbn: merged.isbn, title: merged.title, author: merged.authors?.[0] }), LOOKUP_TIMEOUT_MS).catch(() => undefined);
        const size = file ? this.deps.imageSize(file) : undefined;
        if (file && usableOnlineCover(size)) onlineCover = { path: file, size, source: provider };
      }

      // Most books carry no ISBN on the cover: then the pictures on the web are compared with the photo.
      const online = (now.coverChoice ?? this.store.get(sessionId).defaultCover) === 'online';
      if (!onlineCover && !now.onlineCover && online && merged.title && this.deps.coverLike) onlineCover = await withTimeout(this.deps.coverLike(now, merged), LOOKUP_TIMEOUT_MS).catch(() => undefined) ?? undefined;

      const duplicate = await this.deps.findDuplicate(merged).catch(() => undefined);
      const sameSession = this.store.get(sessionId).items.find(other => other.id !== itemId && other.status !== 'skipped' && sameBook(other.fields, merged));
      const anyDuplicate = duplicate ?? (sameSession ? { workId: '', title: sameSession.fields.title ?? '', physical: true, how: 'title' as const, volumeNumber: sameSession.fields.volumeNumber } : undefined);
      const volumeIssue = Boolean(bookVolumeIssue({ volumeNumber: merged.volumeNumber, totalVolumes: merged.totalVolumes, seriesTitle: merged.seriesTitle }));

      this.set(sessionId, itemId, item => {
        item.fields = merged;
        item.matchedBy = matchedBy;
        item.matchProvider = provider;
        if (onlineCover) item.onlineCover = onlineCover;
        item.duplicate = anyDuplicate;
        const judgement = judgeScan({ readTitle, readAuthor, lineCount, matchedBy, matchTitle, matchAuthor, duplicate: anyDuplicate, keepDuplicate: item.keepDuplicate, volumeIssue, fields: merged });
        item.status = judgement.status;
        item.reasons = judgement.reasons;
        item.confidence = judgement.confidence;
      });
    } catch (error) {
      console.warn('[book-scanner] scan failed:', error);
      this.set(sessionId, itemId, item => { item.status = 'failed'; item.reasons = ['read-failed']; item.error = error instanceof Error ? error.message : String(error); });
    }
  }
}

/** Two scans of the same book: same ISBN, or same title and author and the same volume. */
export function sameBook(first: ScanFields, second: ScanFields): boolean {
  if (first.isbn && second.isbn) return first.isbn === second.isbn && volumeKey(first.volumeNumber) === volumeKey(second.volumeNumber);
  if (!first.title || !second.title) return false;
  if (titleSimilarity(first.title, second.title) < 0.9) return false;
  if (first.authors?.[0] && second.authors?.[0] && titleSimilarity(first.authors[0], second.authors[0]) < 0.5) return false;
  return volumeKey(first.volumeNumber) === volumeKey(second.volumeNumber);
}
