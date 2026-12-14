// KEY-646 / KEY-645 / KEY-671: pure helpers for the calm Today focus area on the dashboard.
// Research: docs/features/research - Gemini 2026-12-14 v1 plan and Today screen.md (section B).

import type { SunnahCatalog, SunnahCollectionId } from './types/sunnah';

/** Settings-store key holding the user's own order of today's books (book ids, top first). */
export const TODAY_BOOK_ORDER_KEY = 'today.bookOrder.v1';
/** How many books the Today stack shows before "+N more". */
export const TODAY_STACK_VISIBLE = 3;
/** The hadith of the day comes from one authenticated collection, first one available. */
export const HADITH_OF_DAY_COLLECTIONS: readonly SunnahCollectionId[] = ['Bukhari', 'Muslim'];

/** Stable 32-bit hash (FNV-1a) of a civil date string, so every device shows the same hadith that day. */
export function dayHash(civilDate: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < civilDate.length; i++) {
    h ^= civilDate.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export interface HadithOfDayPick {
  collection: SunnahCollectionId;
  chapter: number;
  /** 0-based position of the hadith inside the chapter. */
  offset: number;
}

/** Picks today's hadith position from the catalog, or null when no authenticated collection is installed. */
export function pickHadithOfDay(catalog: SunnahCatalog | null | undefined, civilDate: string): HadithOfDayPick | null {
  if (!catalog) return null;
  for (const id of HADITH_OF_DAY_COLLECTIONS) {
    const collection = catalog.collections.find(c => c.id === id);
    if (!collection) continue;
    const chapters = collection.chapters.filter(ch => ch.hadithCount > 0);
    const total = chapters.reduce((sum, ch) => sum + ch.hadithCount, 0);
    if (total <= 0) continue;
    let index = dayHash(civilDate) % total;
    for (const ch of chapters) {
      if (index < ch.hadithCount) return { collection: id, chapter: ch.number, offset: index };
      index -= ch.hadithCount;
    }
  }
  return null;
}

export interface TodayBookCandidate {
  id: string;
  /** Book is marked as being read, or has progress or a saved place. */
  active: boolean;
  /** Last time it was opened, in ms; 0 when unknown. */
  lastOpenMs: number;
}

/**
 * Orders today's books: the user's own order first (ids saved in TODAY_BOOK_ORDER_KEY),
 * then the other books being read, most recently opened first. Books not being read are left out.
 */
export function orderTodayBooks(candidates: TodayBookCandidate[], savedOrder: readonly string[]): string[] {
  const active = candidates.filter(c => c.active);
  const byId = new Map(active.map(c => [c.id, c]));
  const ordered: string[] = [];
  for (const id of savedOrder) {
    if (byId.has(id) && !ordered.includes(id)) ordered.push(id);
  }
  const rest = active
    .filter(c => !ordered.includes(c.id))
    .sort((a, b) => b.lastOpenMs - a.lastOpenMs);
  return [...ordered, ...rest.map(c => c.id)];
}

/** Moves one id up (delta -1) or down (+1) in a list; returns a new list. */
export function moveInOrder(ids: readonly string[], id: string, delta: -1 | 1): string[] {
  const list = [...ids];
  const from = list.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return list;
  [list[from], list[to]] = [list[to], list[from]];
  return list;
}

export interface DueSummary {
  /** Cards to review today, already capped by the deck's daily limits. */
  total: number;
  newCount: number;
  reviewCount: number;
  /** Rough minutes, at about 10 seconds a card, never below 1 when there is work. */
  minutes: number;
  /** True when the user has never had any card (hide the panel on day one). */
  noCardsYet: boolean;
  nextDue: string | null;
}

/** Turns a review queue into the calm one-line summary shown on Today. */
export function summarizeDue(queue: { due: number; newCount?: number; nextDue: string | null; reviewedToday: number; cards?: unknown[] } | null | undefined): DueSummary {
  if (!queue) return { total: 0, newCount: 0, reviewCount: 0, minutes: 0, noCardsYet: true, nextDue: null };
  const total = Math.max(0, queue.due || 0);
  const newCount = Math.min(total, Math.max(0, queue.newCount || 0));
  const minutes = total > 0 ? Math.max(1, Math.round((total * 10) / 60)) : 0;
  const noCardsYet = total === 0 && !queue.nextDue && !(queue.reviewedToday > 0);
  return { total, newCount, reviewCount: total - newCount, minutes, noCardsYet, nextDue: queue.nextDue ?? null };
}
