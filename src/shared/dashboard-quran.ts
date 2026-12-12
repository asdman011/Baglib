import type { KhatmahPlan } from './types/khatmah';
import type { QuranReaderSource } from './types/quran';
import {
  STANDARD_JUZ_BOUNDARIES,
  type QuranWirdConfig,
  type QuranWirdProfile,
} from './quran-wird';

export const DEFAULT_MUSHAF_TOTAL_PAGES = 604;

export interface DashboardQuranPageInput {
  /** Active (or paused — paused plans are ignored) Khatmah plan, if any. */
  khatmahPlan?: Pick<KhatmahPlan, 'paused' | 'reads' | 'binding'> | null;
  /** Saved daily Wird plan (pass null/undefined when the user has not configured a wird). */
  wirdConfig?: QuranWirdConfig | null;
  /** Direct last-finished page from a daily reading plan (1..totalPages). */
  planLastFinishedPage?: number | null;
  /** Last page read in the Quran reader (1..totalPages). */
  lastReadPage?: number | null;
  /** Total pages in the Mushaf (default 604). */
  totalPages?: number;
}

export type DashboardQuranPageSource = 'khatmah' | 'wird' | 'last-read' | 'default';

export interface DashboardQuranPageResolution {
  page: number;
  source: DashboardQuranPageSource;
  /** Page finished before the returned page, when resolved from a reading plan. */
  lastFinishedPage?: number;
  /** When an ayah/juz plan has no stored page number, resolve this ayah to its Mushaf page. */
  resolveAyah?: { surah: number; ayah: number; profile: QuranWirdProfile };
}

function sanitizeTotalPages(totalPages?: number): number {
  return typeof totalPages === 'number' && Number.isInteger(totalPages) && totalPages >= 1
    ? totalPages
    : DEFAULT_MUSHAF_TOTAL_PAGES;
}

function validPage(value: unknown, totalPages: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const page = Math.floor(value);
  if (page < 1) return null;
  return Math.min(page, totalPages);
}

/**
 * Returns the page immediately following `finishedPage`, wrapping to page 1 after `totalPages` (604).
 */
export function nextMushafPageAfter(finishedPage: number, totalPages = DEFAULT_MUSHAF_TOTAL_PAGES): number {
  const total = sanitizeTotalPages(totalPages);
  if (typeof finishedPage !== 'number' || !Number.isFinite(finishedPage) || finishedPage < 1) {
    return 1;
  }
  const n = Math.floor(finishedPage);
  return n >= total ? 1 : n + 1;
}

/**
 * Finds the last finished page in a Khatmah plan (latest date, breaking ties by highest page).
 */
export function lastFinishedPageFromKhatmah(
  plan: Pick<KhatmahPlan, 'reads' | 'binding'> | null | undefined,
  totalPages?: number,
): { page: number; date: string } | null {
  if (!plan || !Array.isArray(plan.reads) || plan.reads.length === 0) return null;
  const total = sanitizeTotalPages(totalPages ?? plan.binding?.totalPages);
  let best: { page: number; date: string } | null = null;
  for (const read of plan.reads) {
    if (!read || typeof read.page !== 'number' || !Number.isInteger(read.page) || read.page < 1 || read.page > total) {
      continue;
    }
    const date = typeof read.date === 'string' ? read.date : '';
    if (!best || date > best.date || (date === best.date && read.page > best.page)) {
      best = { page: read.page, date };
    }
  }
  return best;
}

function resolveFromWird(
  wird: QuranWirdConfig,
  total: number,
  fallbackLastRead: number | null,
): DashboardQuranPageResolution {
  const posPage = validPage(wird.currentPosition?.page, total);
  if (wird.unit === 'pages' || posPage !== null) {
    const page = posPage ?? 1;
    return {
      page,
      source: 'wird',
      ...(wird.lastCompletedDate
        ? { lastFinishedPage: page === 1 ? total : page - 1 }
        : {}),
    };
  }
  if (wird.unit === 'juz') {
    const juz = Math.max(1, Math.min(30, Math.round(wird.currentPosition?.juz ?? 1)));
    const boundary = STANDARD_JUZ_BOUNDARIES[juz - 1] ?? STANDARD_JUZ_BOUNDARIES[0];
    return {
      page: fallbackLastRead ?? 1,
      source: 'wird',
      resolveAyah: { surah: boundary.startSurah, ayah: boundary.startAyah, profile: wird.profile },
    };
  }
  const surah = Math.max(1, Math.min(114, Math.round(wird.currentPosition?.surah ?? 1)));
  const ayah = Math.max(1, Math.round(wird.currentPosition?.ayah ?? 1));
  return {
    page: fallbackLastRead ?? 1,
    source: 'wird',
    resolveAyah: { surah, ayah, profile: wird.profile },
  };
}

/**
 * KEY-644: Determines which Mushaf page the fixed Dashboard Quran card opens on.
 *
 * Priority:
 * 1. Explicit `planLastFinishedPage` (page N finished -> N+1, wrapping 604 -> 1).
 * 2. Active daily reading plan (Khatmah or saved daily Wird):
 *    - If both exist with progress, uses whichever was completed more recently.
 *    - Khatmah finished up to page N -> N+1 (wrapping 604 -> 1); active Khatmah with 0 reads -> 1.
 *    - Saved Wird -> `currentPosition.page` (already advanced to N+1 with 604 -> 1 wrap on completion),
 *      or ayah/juz position to be mapped to its Mushaf page.
 * 3. No active plan -> last page read in the Quran reader.
 * 4. Nothing recorded -> page 1.
 */
export function resolveDashboardQuranPage(input: DashboardQuranPageInput): DashboardQuranPageResolution {
  const total = sanitizeTotalPages(input.totalPages ?? input.khatmahPlan?.binding?.totalPages);
  const lastRead = validPage(input.lastReadPage, total);

  if (typeof input.planLastFinishedPage === 'number' && Number.isFinite(input.planLastFinishedPage) && input.planLastFinishedPage >= 1) {
    const finished = Math.min(Math.floor(input.planLastFinishedPage), total);
    return {
      page: nextMushafPageAfter(finished, total),
      source: 'wird',
      lastFinishedPage: finished,
    };
  }

  const activeKhatmah = input.khatmahPlan && !input.khatmahPlan.paused ? input.khatmahPlan : null;
  const khatmahLast = activeKhatmah ? lastFinishedPageFromKhatmah(activeKhatmah, total) : null;
  const wird = input.wirdConfig ?? null;

  if (activeKhatmah && wird) {
    if (khatmahLast && wird.lastCompletedDate) {
      if (wird.lastCompletedDate > khatmahLast.date) {
        return resolveFromWird(wird, total, lastRead);
      }
      return {
        page: nextMushafPageAfter(khatmahLast.page, total),
        source: 'khatmah',
        lastFinishedPage: khatmahLast.page,
      };
    }
    if (khatmahLast) {
      return {
        page: nextMushafPageAfter(khatmahLast.page, total),
        source: 'khatmah',
        lastFinishedPage: khatmahLast.page,
      };
    }
    if (wird.lastCompletedDate || (wird.currentPosition?.page ?? 1) > 1) {
      return resolveFromWird(wird, total, lastRead);
    }
    return { page: 1, source: 'khatmah' };
  }

  if (activeKhatmah) {
    if (khatmahLast) {
      return {
        page: nextMushafPageAfter(khatmahLast.page, total),
        source: 'khatmah',
        lastFinishedPage: khatmahLast.page,
      };
    }
    return { page: 1, source: 'khatmah' };
  }

  if (wird) {
    return resolveFromWird(wird, total, lastRead);
  }

  if (lastRead !== null) {
    return { page: lastRead, source: 'last-read' };
  }

  return { page: 1, source: 'default' };
}

/**
 * Picks a compatible (script, layout) pair from the Quran reader catalog for rendering the dashboard Mushaf page.
 */
export function selectDashboardMushafSource(
  sources: readonly QuranReaderSource[],
  preferred?: { script?: string; layout?: string; profile?: QuranWirdProfile },
): { script: string; layout: string; profile: QuranWirdProfile } | null {
  if (!Array.isArray(sources) || sources.length === 0) return null;

  if (preferred?.script && preferred?.layout) {
    const exactScript = sources.find((s) => s.id === preferred.script && s.kind === 'script');
    const exactLayout = sources.find(
      (s) => s.id === preferred.layout && (s.kind === 'mushaf-layout' || s.kind === 'glyph-layout'),
    );
    if (exactScript && exactLayout) {
      return {
        script: exactScript.id,
        layout: exactLayout.id,
        profile: exactScript.profile === 'warsh' ? 'warsh' : 'hafs',
      };
    }
  }

  const desiredProfile: QuranWirdProfile = preferred?.profile === 'warsh' ? 'warsh' : 'hafs';
  const script =
    sources.find((s) => s.kind === 'script' && s.profile === desiredProfile) ||
    sources.find((s) => s.kind === 'script');
  if (!script) return null;

  const profile: QuranWirdProfile = script.profile === 'warsh' ? 'warsh' : 'hafs';
  const layouts = sources.filter(
    (s) => s.kind === 'mushaf-layout' || (s.kind === 'glyph-layout' && s.profile === profile && profile === 'hafs'),
  );
  const layout =
    layouts.find((s) => s.kind === 'mushaf-layout' && s.profile === profile) ||
    layouts.find((s) => s.kind === 'mushaf-layout') ||
    layouts[0];
  if (!layout) return null;

  return { script: script.id, layout: layout.id, profile };
}
