import type {
  FeedMediaType,
  FeedQueryFilter,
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
