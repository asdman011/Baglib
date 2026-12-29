/** TOP-04, TOP-05: the last places the user was at, newest first: one for each book or note, one for each other screen. */
import { WORKSPACE_RECENT_SETTING, parseRecent, type RecentItem } from '../../../shared/workspace-tabs';
import { parseBookTarget } from '../../../shared/study-notes';
import { loadContinues, mergeRecents } from './workspace-usage';

const placeOf = (item: RecentItem): string => {
  const book = item.target ? parseBookTarget(item.target)?.id : undefined;
  if (book) return `book:${book}`;
  return item.view === 'notes' ? `note:${item.target}` : item.view;
};

export function onePerPlace(items: readonly RecentItem[]): RecentItem[] {
  const seen = new Set<string>();
  return items.filter(item => item.target && !seen.has(placeOf(item)) && seen.add(placeOf(item)));
}

export async function loadRecentPlaces(): Promise<RecentItem[]> {
  const settings = window.electronAPI?.settings;
  if (!settings) return [];
  const [saved, places] = await Promise.all([settings.get(WORKSPACE_RECENT_SETTING).catch(() => null), loadContinues().catch(() => [])]);
  return onePerPlace(mergeRecents(parseRecent(saved), places, 60));
}
