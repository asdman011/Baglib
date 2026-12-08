/**
 * BagLib — Source search query handoff (KEY-581)
 *
 * Allows "Show all in this source" from grouped search to open a destination
 * view (Library, Notes, Poetry, Feed, Settings, Quran, Sunnah) with the
 * active search query already populated.
 */

import type { GlobalSearchSourceId } from '../../shared/global-search';

export const SOURCE_SEARCH_EVENT = 'baglib:source-search-query';

const pending = new Map<GlobalSearchSourceId, string>();

export function queueSourceSearch(source: GlobalSearchSourceId, query: string): void {
  const trimmed = query.trim();
  if (!trimmed) return;
  pending.set(source, trimmed);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<{ source: GlobalSearchSourceId; query: string }>(SOURCE_SEARCH_EVENT, {
        detail: { source, query: trimmed },
      })
    );
  }
}

export function consumeSourceSearch(source: GlobalSearchSourceId): string | null {
  const value = pending.get(source);
  if (value === undefined) return null;
  pending.delete(source);
  return value;
}
