// KEY-646 / KEY-645 / KEY-671: pure helpers for the calm Today focus area on the dashboard.
// Research: docs/features/research - Gemini 2026-12-14 v1 plan and Today screen.md (section B).

import type { SunnahCatalog, SunnahCollectionId, SunnahHadith } from './types/sunnah';

/** Settings-store key holding the user's own order of today's books (book ids, top first). */
export const TODAY_BOOK_ORDER_KEY = 'today.bookOrder.v1';
/** Settings-store key: the user's own order of Today's courses (KEY-720), ids as in TodayCourseRow.id. */
export const TODAY_COURSE_ORDER_KEY = 'today.courseOrder.v1';
/** Settings-store key: show the Arabic sharh on Today's hadith card (default true). */
export const TODAY_HADITH_SHARH_KEY = 'today.hadith.sharh.v1';
/** Settings-store key: when today's hadith has no sharh of its own, borrow the grouped earlier hadith's sharh (default false). */
export const TODAY_HADITH_SHARH_GROUPED_KEY = 'today.hadith.sharhGrouped.v1';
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

const TASHKEEL = /[\u064B-\u065F\u0670\u0640]/gu;
/** "قوله" with or without tashkeel, the word that opens each explained phrase in a sharh. */
const QAWLUHU = /ق[\u064B-\u065F]*و[\u064B-\u065F]*ل[\u064B-\u065F]*ه[\u064B-\u065F]*\s*:?\s*[({«"]/gu;
/** Phrases about the chain or the chapter heading, not the words of the hadith. */
const CHAIN_PHRASE = /^\s*(?:حدثنا|حدثني|حدثه|أخبرنا|أخبرني|اخبرنا|انبانا|أنبأنا|عن\s|باب|بسم|كتاب|وقال|قال\s+حدثنا|تابعه|رواه)/u;

/**
 * The explanation part of a sharh entry, for the hadith card on Today.
 * Sharh books such as Fath al-Bari open each entry by quoting the hadith again with its chain
 * ("2340 - حدثنا …"), then explain it phrase by phrase, each phrase opened by "قوله: (…)". The first
 * phrases usually discuss the narrators or the chapter heading, so the text starts at the first
 * "قوله" that explains the hadith's own words (or the first "قوله" when there is none).
 * An entry that is only the quoted hadith gives "" and the card shows no sharh. Text that does not
 * start with a quoted hadith (a short comment) is kept as it is.
 */
export function sharhExplanation(text: string): string {
  const source = text.trim();
  if (!source) return '';
  const quotesHadith = /^[\d٠-٩]+\s*[-–]\s*/u.test(source);
  if (!quotesHadith) return source;
  let first = -1;
  let start = -1;
  QAWLUHU.lastIndex = 0;
  for (let match = QAWLUHU.exec(source); match; match = QAWLUHU.exec(source)) {
    if (first < 0) first = match.index;
    const phrase = source.slice(match.index + match[0].length, match.index + match[0].length + 40).replace(TASHKEEL, '');
    if (!CHAIN_PHRASE.test(phrase)) {
      start = match.index;
      break;
    }
    if (match.index > 20000) break;
  }
  if (start < 0) start = first;
  if (start < 0) return '';
  const rest = source.slice(start).trim();
  return rest.length >= 40 ? rest : '';
}

export interface ResolvedSharh {
  text: string;
  title: string;
  /** Set when the explanation was borrowed from an earlier hadith in the same chapter (Fath al-Bari grouped entries). */
  sharedFromNumber?: string;
}

export interface SharhResearchLoader {
  research?: (id: number) => Promise<{
    ok: boolean;
    data?: { commentary?: string; title?: string; author?: string };
  }>;
}

/** The sharh for one hadith: the linked commentary book first, then the corpus' own comment. */
export async function loadSharh(
  hadith: SunnahHadith | null | undefined,
  api?: SharhResearchLoader
): Promise<ResolvedSharh | null> {
  if (!hadith) return null;
  if (hadith.researchId && api?.research) {
    try {
      const research = await api.research(hadith.researchId);
      const text = research?.ok ? sharhExplanation(research.data?.commentary || '') : '';
      if (text) {
        const title = [research.data?.title || '', research.data?.author || ''].filter(Boolean).join(' · ');
        return { text, title };
      }
    } catch {
      // Fall through to the corpus comment.
    }
  }
  const comment = sharhExplanation(hadith.comment || '');
  return comment ? { text: comment, title: '' } : null;
}

/**
 * Loads the sharh for today's hadith respecting both Today settings switches:
 * - `showSharh` (default true): when false, hides the sharh box.
 * - `fallbackGrouped` (default false): when true and today's hadith has no sharh of its own,
 *   walks back through earlier hadiths of the same chapter and returns the first non-empty sharh
 *   tagged with that hadith's number (`sharedFromNumber`).
 */
export async function loadSharhWithFallback(
  hadiths: readonly SunnahHadith[],
  index: number,
  options: { showSharh: boolean; fallbackGrouped: boolean },
  api?: SharhResearchLoader
): Promise<ResolvedSharh | null> {
  if (!options.showSharh) return null;
  const current = hadiths[index];
  if (!current) return null;
  const own = await loadSharh(current, api);
  if (own) return own;
  if (!options.fallbackGrouped) return null;
  for (let i = index - 1; i >= 0; i--) {
    const earlier = hadiths[i];
    if (!earlier) continue;
    const candidate = await loadSharh(earlier, api);
    if (candidate) {
      return {
        ...candidate,
        sharedFromNumber: earlier.number || String(i + 1),
      };
    }
  }
  return null;
}
