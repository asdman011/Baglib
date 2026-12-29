import type {
  FeedMediaType,
  FeedQueryFilter,
  FeedSource,
  FeedSourceRemovalSummary,
  FeedSubjectFilter,
  FeedSyncResult,
} from '../../../shared/feed';
import type { TranslationKey } from '../../translations';
import { formatLibraryNumber } from '../../utils/book-count';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type PluralForm = Intl.LDMLPluralRule;

function selectPlural(count: number, lang: string): PluralForm {
  if (count === 0) return 'zero';
  return new Intl.PluralRules(lang === 'ar' ? 'ar' : 'en').select(count);
}

const STARRED_KEYS: Record<PluralForm, TranslationKey> = {
  zero: 'feedStarredCountZero',
  one: 'feedStarredCountOne',
  two: 'feedStarredCountTwo',
  few: 'feedStarredCountFew',
  many: 'feedStarredCountMany',
  other: 'feedStarredCountOther',
};

const SAVED_LATER_KEYS: Record<PluralForm, TranslationKey> = {
  zero: 'feedSavedLaterCountZero',
  one: 'feedSavedLaterCountOne',
  two: 'feedSavedLaterCountTwo',
  few: 'feedSavedLaterCountFew',
  many: 'feedSavedLaterCountMany',
  other: 'feedSavedLaterCountOther',
};

const LISTED_KEYS: Record<PluralForm, TranslationKey> = {
  zero: 'feedListedCountZero',
  one: 'feedListedCountOne',
  two: 'feedListedCountTwo',
  few: 'feedListedCountFew',
  many: 'feedListedCountMany',
  other: 'feedListedCountOther',
};

const DELETE_LIST_BODY_KEYS: Record<PluralForm, TranslationKey> = {
  zero: 'feedDeleteListBodyCountZero',
  one: 'feedDeleteListBodyCountOne',
  two: 'feedDeleteListBodyCountTwo',
  few: 'feedDeleteListBodyCountFew',
  many: 'feedDeleteListBodyCountMany',
  other: 'feedDeleteListBodyCountOther',
};

const MARKED_READ_KEYS: Record<PluralForm, TranslationKey> = {
  zero: 'feedMarkedReadZero',
  one: 'feedMarkedReadOne',
  two: 'feedMarkedReadTwo',
  few: 'feedMarkedReadFew',
  many: 'feedMarkedReadMany',
  other: 'feedMarkedReadOther',
};

const SYNC_ALL_FAILED_KEYS: Record<PluralForm, TranslationKey> = {
  zero: 'feedSyncAllFailedZero',
  one: 'feedSyncAllFailedOne',
  two: 'feedSyncAllFailedTwo',
  few: 'feedSyncAllFailedFew',
  many: 'feedSyncAllFailedMany',
  other: 'feedSyncAllFailedOther',
};

const SYNC_SOURCES_KEYS: Record<PluralForm, TranslationKey> = {
  zero: 'feedSyncSourcesZero',
  one: 'feedSyncSourcesOne',
  two: 'feedSyncSourcesTwo',
  few: 'feedSyncSourcesFew',
  many: 'feedSyncSourcesMany',
  other: 'feedSyncSourcesOther',
};

const SYNC_NEW_KEYS: Record<PluralForm, TranslationKey> = {
  zero: 'feedSyncNewZero',
  one: 'feedSyncNewOne',
  two: 'feedSyncNewTwo',
  few: 'feedSyncNewFew',
  many: 'feedSyncNewMany',
  other: 'feedSyncNewOther',
};

const SYNC_FAILED_PART_KEYS: Record<PluralForm, TranslationKey> = {
  zero: 'feedSyncFailedPartZero',
  one: 'feedSyncFailedPartOne',
  two: 'feedSyncFailedPartTwo',
  few: 'feedSyncFailedPartFew',
  many: 'feedSyncFailedPartMany',
  other: 'feedSyncFailedPartOther',
};

function formatLocalizedList(parts: string[], lang: string): string {
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0]!;
  try {
    return new Intl.ListFormat(lang === 'ar' ? 'ar' : 'en', { style: 'long', type: 'conjunction' }).format(parts);
  } catch {
    return parts.join(lang === 'ar' ? '، و' : ', ');
  }
}

export function formatSourceRemovalKeptNotice(
  summary: FeedSourceRemovalSummary,
  lang: string,
  t: Translate,
): string {
  const parts: string[] = [];
  if (summary.starredCount > 0) {
    parts.push(
      t(STARRED_KEYS[selectPlural(summary.starredCount, lang)], {
        count: formatLibraryNumber(summary.starredCount, lang),
      }),
    );
  }
  if (summary.savedLaterCount > 0) {
    parts.push(
      t(SAVED_LATER_KEYS[selectPlural(summary.savedLaterCount, lang)], {
        count: formatLibraryNumber(summary.savedLaterCount, lang),
      }),
    );
  }
  if (summary.listedCount > 0) {
    parts.push(
      t(LISTED_KEYS[selectPlural(summary.listedCount, lang)], {
        count: formatLibraryNumber(summary.listedCount, lang),
      }),
    );
  }
  if (parts.length === 0) {
    return t('feedRemoveSourceKeptNone');
  }
  return t('feedRemoveSourceKeptSummary', {
    details: formatLocalizedList(parts, lang),
  });
}

export function formatDeleteListBody(itemCount: number, lang: string, t: Translate): string {
  const count = Math.max(0, Math.floor(itemCount));
  return t(DELETE_LIST_BODY_KEYS[selectPlural(count, lang)], {
    count: formatLibraryNumber(count, lang),
  });
}

export function formatMarkedReadMessage(count: number, lang: string, t: Translate): string {
  const safeCount = Math.max(0, Math.floor(count));
  return t(MARKED_READ_KEYS[selectPlural(safeCount, lang)], {
    count: formatLibraryNumber(safeCount, lang),
  });
}

export interface FeedSyncBannerState {
  tone: 'info' | 'warning' | 'error';
  text: string;
  retry?: { scope: 'all' | 'pillar' | 'source'; value?: string };
}

export function formatFeedSyncBanner(
  res: FeedSyncResult,
  retry: { scope: 'all' | 'pillar' | 'source'; value?: string },
  lang: string,
  t: Translate,
): FeedSyncBannerState {
  const failed = res.failedSources?.length ?? 0;
  const synced = res.syncedCount ?? 0;
  const added = res.newItemsCount ?? 0;

  if (failed > 0 && synced === 0) {
    return {
      tone: 'error',
      text: t(SYNC_ALL_FAILED_KEYS[selectPlural(failed, lang)], {
        count: formatLibraryNumber(failed, lang),
      }),
      retry,
    };
  }

  if (failed > 0 && synced > 0) {
    const syncedText = t(SYNC_SOURCES_KEYS[selectPlural(synced, lang)], {
      count: formatLibraryNumber(synced, lang),
    });
    const addedText = t(SYNC_NEW_KEYS[selectPlural(added, lang)], {
      count: formatLibraryNumber(added, lang),
    });
    const failedText = t(SYNC_FAILED_PART_KEYS[selectPlural(failed, lang)], {
      count: formatLibraryNumber(failed, lang),
    });
    return {
      tone: 'warning',
      text: t('feedSyncPartial', {
        synced: syncedText,
        added: addedText,
        failed: failedText,
      }),
      retry,
    };
  }

  if (synced === 0) {
    return {
      tone: 'info',
      text: t('feedSyncNoSources'),
    };
  }

  const syncedText = t(SYNC_SOURCES_KEYS[selectPlural(synced, lang)], {
    count: formatLibraryNumber(synced, lang),
  });
  const addedText = t(SYNC_NEW_KEYS[selectPlural(added, lang)], {
    count: formatLibraryNumber(added, lang),
  });
  return {
    tone: 'info',
    text: t('feedSyncDone', {
      synced: syncedText,
      added: addedText,
    }),
  };
}

export type FeedEmptyStateKind =
  | 'search'
  | 'filters'
  | 'no_sources'
  | 'all_read'
  | 'empty_favorites'
  | 'empty_saved'
  | 'empty_list'
  | 'empty';

export interface FeedEmptyStateInput {
  searchQuery: string;
  mediaFilter: FeedMediaType | 'all';
  subjectFilter: FeedSubjectFilter;
  unreadOnly: boolean;
  smartView?: FeedQueryFilter['smartView'];
  listId?: string;
  activeSourceCount: number;
  hasAnyItemsInScope: boolean;
}

/**
 * KEY-932: pick an accurate empty-list state so search, filter, all-read, and no-source views
 * each explain why the list is empty and offer a matching action.
 */
export function classifyFeedEmptyState(input: FeedEmptyStateInput): FeedEmptyStateKind {
  if (input.searchQuery.trim().length > 0) return 'search';
  if (input.mediaFilter !== 'all' || input.subjectFilter !== 'all') return 'filters';

  const isKeptCollectionView =
    input.smartView === 'favorites' || input.smartView === 'saved_later' || Boolean(input.listId);

  if (!isKeptCollectionView && input.activeSourceCount === 0) {
    return 'no_sources';
  }

  if ((input.unreadOnly || input.smartView === 'all_unread') && input.hasAnyItemsInScope) {
    return 'all_read';
  }

  if (input.smartView === 'favorites') return 'empty_favorites';
  if (input.smartView === 'saved_later') return 'empty_saved';
  if (input.listId) return 'empty_list';
  return 'empty';
}

const rtfCache = new Map<string, Intl.RelativeTimeFormat>();
const shortDateCache = new Map<string, Intl.DateTimeFormat>();
const yearDateCache = new Map<string, Intl.DateTimeFormat>();
const fullDateTimeCache = new Map<string, Intl.DateTimeFormat>();

function getFeedRtf(lang: string): Intl.RelativeTimeFormat {
  const key = lang === 'ar' ? 'ar' : 'en';
  let fmt = rtfCache.get(key);
  if (!fmt) {
    fmt = new Intl.RelativeTimeFormat(key === 'ar' ? 'ar-EG' : 'en', {
      numeric: 'auto',
      style: 'long',
      ...(key === 'ar' ? { numberingSystem: 'arab' } : {}),
    });
    rtfCache.set(key, fmt);
  }
  return fmt;
}

function getFeedDateFormat(lang: string, withYear: boolean): Intl.DateTimeFormat {
  const key = lang === 'ar' ? 'ar' : 'en';
  const cache = withYear ? yearDateCache : shortDateCache;
  let fmt = cache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(key === 'ar' ? 'ar-EG' : 'en-US', {
      month: 'short',
      day: 'numeric',
      ...(withYear ? { year: 'numeric' } : {}),
      ...(key === 'ar' ? { numberingSystem: 'arab' } : {}),
    });
    cache.set(key, fmt);
  }
  return fmt;
}

/**
 * FED-10: relative time for recent articles ("2 hours ago", "Yesterday", "قبل ساعتين", "أمس")
 * and localized short date for older ones, with Arabic-Indic digits in Arabic.
 */
export function formatFeedItemTime(iso: string | null | undefined, lang: string, nowMs = Date.now()): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso.slice(0, 10);
  const diffMs = nowMs - ts;
  const rtf = getFeedRtf(lang);

  if (diffMs >= -5 * 60_000 && diffMs < 60_000) {
    return rtf.format(0, 'second');
  }
  if (diffMs >= 60_000 && diffMs < 3_600_000) {
    return rtf.format(-Math.floor(diffMs / 60_000), 'minute');
  }
  if (diffMs >= 3_600_000 && diffMs < 24 * 3_600_000) {
    return rtf.format(-Math.floor(diffMs / 3_600_000), 'hour');
  }

  const now = new Date(nowMs);
  const date = new Date(ts);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfDate) / 86_400_000);

  if (dayDiff === 1) {
    const label = rtf.format(-1, 'day');
    return lang === 'ar' ? label : label.charAt(0).toUpperCase() + label.slice(1);
  }
  if (dayDiff >= 2 && dayDiff <= 6) {
    return rtf.format(-dayDiff, 'day');
  }
  return getFeedDateFormat(lang, date.getFullYear() !== now.getFullYear()).format(date);
}

export function formatFeedFullDateTime(iso: string | null | undefined, lang: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const key = lang === 'ar' ? 'ar' : 'en';
  let fmt = fullDateTimeCache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(key === 'ar' ? 'ar-EG' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...(key === 'ar' ? { numberingSystem: 'arab' } : {}),
    });
    fullDateTimeCache.set(key, fmt);
  }
  return fmt.format(new Date(ts));
}

const HEALTH_TITLE_KEYS: Record<Exclude<PluralForm, 'zero'>, TranslationKey> = {
  one: 'feedHealthTitleOne',
  two: 'feedHealthTitleTwo',
  few: 'feedHealthTitleFew',
  many: 'feedHealthTitleMany',
  other: 'feedHealthTitleOther',
};

export function formatFeedHealthTitle(problemCount: number, lang: string, t: Translate): string {
  const safe = Math.max(0, Math.floor(problemCount));
  if (safe === 0) return t('feedHealthTitle');
  const rule = selectPlural(safe, lang);
  const key = rule === 'zero' ? 'feedHealthTitleOther' : HEALTH_TITLE_KEYS[rule];
  return t(key, { count: formatLibraryNumber(safe, lang) });
}

export interface FeedSourceProblemInfo {
  reason: string;
  transient: boolean;
  action: 'retry' | 'edit';
}

/**
 * FED-11: turn technical fetch errors into plain everyday language explaining what happened,
 * whether it usually passes on its own, and the one action that helps.
 */
export function describeFeedSourceProblem(
  source: Pick<FeedSource, 'lastError' | 'healthStatus' | 'consecutiveFailures'>,
  t: Translate,
): FeedSourceProblemInfo {
  const raw = (source.lastError ?? '').trim();

  if (/\b(404|410)\b|not\s*found|\bgone\b/i.test(raw)) {
    return { reason: t('feedHealthReasonNotFound'), transient: false, action: 'edit' };
  }
  if (/\b(401|403)\b|forbidden|unauthorized|access\s*denied|blocked|captcha|cloudflare/i.test(raw)) {
    return { reason: t('feedHealthReasonBlocked'), transient: false, action: 'edit' };
  }
  if (/\b429\b|too\s*many\s*requests|rate[\s-]*limit/i.test(raw)) {
    return { reason: t('feedHealthReasonRateLimited'), transient: true, action: 'retry' };
  }
  if (/\b5\d\d\b|internal\s*server|bad\s*gateway|service\s*unavailable|gateway\s*timeout/i.test(raw)) {
    return { reason: t('feedHealthReasonServer'), transient: true, action: 'retry' };
  }
  if (
    /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION|ERR_TIMED_OUT|ERR_NETWORK|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|timed?\s*out|abort|network|fetch\s*failed|offline|socket/i.test(
      raw,
    )
  ) {
    return { reason: t('feedHealthReasonUnreachable'), transient: true, action: 'retry' };
  }
  if (/\bxml\b|parse|invalid\s*feed|selector|malformed|unexpected\s*token|not\s*a\s*feed|syntax/i.test(raw)) {
    return { reason: t('feedHealthReasonFormat'), transient: false, action: 'edit' };
  }
  if (source.healthStatus === 'error' || source.consecutiveFailures >= 3) {
    return { reason: t('feedHealthReasonRepeated'), transient: false, action: 'edit' };
  }
  return { reason: t('feedHealthReasonTemporary'), transient: true, action: 'retry' };
}
