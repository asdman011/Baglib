import type { StatisticsSnapshot } from '../../../shared/statistics-workspace';
import type { ReadingBookStat } from '../../../shared/types/reading-statistics';
import type { BookItem } from '../../../shared/types/work';

/**
 * STA-07: true only when at least one reading session, card review, note/card,
 * book completion, pathway, khatmah plan, or completed wird has been recorded.
 */
export function hasRecordedStatisticsActivity(
  snapshot: StatisticsSnapshot,
  extras?: { pathways?: number; khatmahPlans?: number; hasWird?: boolean },
): boolean {
  const hasReading = snapshot.reading.some(day => day.seconds > 0 || day.pages > 0);
  const hasKnowledge = snapshot.knowledge.some(day => day.notes > 0 || day.cards > 0);
  const hasReviews = snapshot.reviews.some(day => day.total > 0);
  const hasTrueRetention = (snapshot.trueRetention ?? []).some(day => day.young > 0 || day.mature > 0);
  const hasCompletions = snapshot.completions.some(point => point.value > 0);
  const hasStudy = Boolean((extras?.pathways ?? 0) > 0 || (extras?.khatmahPlans ?? 0) > 0 || extras?.hasWird);
  return hasReading || hasKnowledge || hasReviews || hasTrueRetention || hasCompletions || hasStudy;
}

/**
 * STA-07: pick the book read most recently (by reader open timestamp, lastReadLocation,
 * reading status, or progress). Returns null when no book has been started yet.
 */
export function findLastReadBook(
  books: readonly BookItem[],
  bookStats: readonly ReadingBookStat[] = [],
): BookItem | null {
  const byId = new Map<string, ReadingBookStat>();
  for (const row of bookStats) {
    if (row?.bookId) byId.set(row.bookId, row);
  }

  const candidates = books.filter(book => {
    if (book.deletedAt) return false;
    const stat = byId.get(book.id);
    return (
      Boolean(stat && stat.lastOpen > 0) ||
      Boolean(book.lastReadLocation?.trim()) ||
      book.readingStatus === 'reading' ||
      ((book.readingProgress ?? 0) > 0 && (book.readingProgress ?? 0) < 100)
    );
  });

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aOpen = byId.get(a.id)?.lastOpen ?? 0;
    const bOpen = byId.get(b.id)?.lastOpen ?? 0;
    if (aOpen !== bOpen) return bOpen - aOpen;

    const aLoc = a.lastReadLocation?.trim() ? 1 : 0;
    const bLoc = b.lastReadLocation?.trim() ? 1 : 0;
    if (aLoc !== bLoc) return bLoc - aLoc;

    const aReading = a.readingStatus === 'reading' ? 1 : 0;
    const bReading = b.readingStatus === 'reading' ? 1 : 0;
    if (aReading !== bReading) return bReading - aReading;

    const aProg = a.readingProgress ?? 0;
    const bProg = b.readingProgress ?? 0;
    if (aProg !== bProg) return bProg - aProg;

    const aCreated = Date.parse(a.createdAt || '') || 0;
    const bCreated = Date.parse(b.createdAt || '') || 0;
    return bCreated - aCreated;
  });

  return candidates[0] ?? null;
}

/** Extract a 1-based page number from a book's saved lastReadLocation when available. */
export function savedResumePage(loc: string | undefined): number {
  if (!loc) return 0;
  const trimmed = loc.trim();
  if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10);
  try {
    const parsed = JSON.parse(trimmed) as { page?: unknown };
    return typeof parsed?.page === 'number' && parsed.page > 0 ? parsed.page : 0;
  } catch {
    return 0;
  }
}
