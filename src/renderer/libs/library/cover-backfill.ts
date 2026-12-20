import type { BookItem } from '../../types/library';
import { isLectureFormat, type LecturesAPI } from '../../../shared/lectures';
import { resolveMediaCover } from '../../utils/media-cover';

export function isPageCoverBackfillCandidate(book: {
  coverImage?: string;
  filePath?: string;
  digitalFormat?: string;
  metadataProvenance?: { fieldSources?: { coverImage?: { status?: string } } };
}): boolean {
  if (book.coverImage && book.coverImage.trim().length > 0) return false;
  if (!book.filePath) return false;
  if (book.metadataProvenance?.fieldSources?.coverImage?.status === 'user_override') return false;
  const lower = book.filePath.toLowerCase();
  return lower.endsWith('.docx') || lower.endsWith('.pdf') || book.digitalFormat === 'DOCX' || book.digitalFormat === 'PDF';
}

export interface CoverBackfillDeps {
  lecturesApi?: Pick<LecturesAPI, 'embeddedCover' | 'saveCoverFrame'> | null;
  extractPdfCover?: (filePath: string, pageIndex?: number) => Promise<{ success?: boolean; coverUrl?: string } | null | undefined>;
  persistBook?: (book: BookItem) => Promise<unknown>;
  patchBookInPlace: (bookId: string, patch: Partial<BookItem>) => void;
  getLatestBook: (bookId: string) => BookItem | undefined;
  isAlive?: () => boolean;
  resolveMedia?: typeof resolveMediaCover;
}

/**
 * Queues missing cover generation (lecture media frames and PDF/DOCX first-page covers) one book at a time.
 * Each completed cover updates only that book in place via `patchBookInPlace` instead of reloading the entire library.
 */
export function enqueueMissingCoverBackfill(
  books: readonly BookItem[],
  attempted: Set<string>,
  queueRef: { current: Promise<void> },
  deps: CoverBackfillDeps,
): number {
  const {
    lecturesApi,
    extractPdfCover,
    persistBook,
    patchBookInPlace,
    getLatestBook,
    isAlive = () => true,
    resolveMedia = resolveMediaCover,
  } = deps;

  let queued = 0;

  for (const book of books) {
    const key = `${book.id}:${book.filePath}`;
    if (book.coverImage || !book.filePath || attempted.has(key)) continue;

    if (
      lecturesApi &&
      typeof lecturesApi.embeddedCover === 'function' &&
      typeof lecturesApi.saveCoverFrame === 'function' &&
      isLectureFormat(book.digitalFormat)
    ) {
      attempted.add(key);
      queued += 1;
      const bookId = book.id;
      queueRef.current = queueRef.current
        .then(async () => {
          if (!isAlive()) return;
          const latest = getLatestBook(bookId);
          if (!latest || latest.coverImage || !latest.filePath) return;
          const cover = await resolveMedia(latest, lecturesApi);
          if (!cover || !isAlive()) return;
          const current = getLatestBook(bookId);
          if (!current || current.coverImage) return;
          patchBookInPlace(bookId, { coverImage: cover });
        })
        .catch(() => {});
      continue;
    }

    // KEY-747: backfill first-page covers for existing Word (.docx) and PDF materials without one.
    if (typeof extractPdfCover === 'function' && typeof persistBook === 'function' && isPageCoverBackfillCandidate(book)) {
      attempted.add(key);
      queued += 1;
      const bookId = book.id;
      queueRef.current = queueRef.current
        .then(async () => {
          if (!isAlive()) return;
          const latestBefore = getLatestBook(bookId);
          if (!latestBefore || !isPageCoverBackfillCandidate(latestBefore)) return;
          const res = await extractPdfCover(latestBefore.filePath!, 1);
          if (!res?.success || !res.coverUrl || !isAlive()) return;
          const latestAfter = getLatestBook(bookId);
          if (!latestAfter || !isPageCoverBackfillCandidate(latestAfter)) return;
          await persistBook({ ...latestAfter, coverImage: res.coverUrl });
          if (!isAlive()) return;
          patchBookInPlace(bookId, { coverImage: res.coverUrl });
        })
        .catch(() => {});
    }
  }

  return queued;
}
