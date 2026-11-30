'use client';

import { useCallback, useEffect, useState } from 'react';
import type { LibrarySeries, LibrarySeriesAPI } from '../../shared/library-series';
import { SERIES_TOTALS_SETTING, readSeriesTotals } from '../../shared/series-parts';

/** The library's series (KEY-529), in step in every tab after any change. */
export const LIBRARY_SERIES_CHANGED = 'baglib:library-series-changed';
const changed = () => window.dispatchEvent(new Event(LIBRARY_SERIES_CHANGED));
const after = async <T>(work: Promise<T>): Promise<T> => { const value = await work; changed(); return value; };
const api = () => window.electronAPI.librarySeries;

export const librarySeries: LibrarySeriesAPI = {
  list: () => api().list(),
  create: (name, workIds, id) => after(api().create(name, workIds, id)),
  rename: (id, name) => after(api().rename(id, name)),
  remove: id => after(api().remove(id)),
  add: (id, workIds) => after(api().add(id, workIds)),
  take: (id, workId) => after(api().take(id, workId)),
  reorder: (id, workIds) => after(api().reorder(id, workIds)),
};

export async function setSeriesTotal(id: string, total: number | undefined): Promise<void> {
  const totals = readSeriesTotals(await window.electronAPI.settings.get(SERIES_TOTALS_SETTING));
  if (total) totals[id] = total; else delete totals[id];
  await after(window.electronAPI.settings.set(SERIES_TOTALS_SETTING, totals));
}

/** `refresh` is read anew whenever it changes, such as the books. */
export function useLibrarySeries(refresh?: unknown): { series: LibrarySeries[]; totals: Record<string, number> } {
  const [series, setSeries] = useState<LibrarySeries[]>([]);
  const [totals, setTotals] = useState<Record<string, number>>({});
  const load = useCallback(() => {
    void window.electronAPI?.librarySeries?.list().then(setSeries, () => {});
    void window.electronAPI?.settings?.get(SERIES_TOTALS_SETTING).then((value: unknown) => setTotals(readSeriesTotals(value)), () => {});
  }, []);
  useEffect(() => {
    load();
    window.addEventListener(LIBRARY_SERIES_CHANGED, load);
    return () => window.removeEventListener(LIBRARY_SERIES_CHANGED, load);
  }, [load, refresh]);
  return { series, totals };
}

/** Opening a series from a list or a link. */
export const LIBRARY_SERIES_OPEN = 'baglib:library-series-open';
let pending: { id: string; tabId?: string } | null = null;
export function openLibrarySeries(id: string, tabId?: string): void {
  pending = { id, ...(tabId ? { tabId } : {}) };
  window.dispatchEvent(new CustomEvent(LIBRARY_SERIES_OPEN, { detail: { tabId } }));
}
export function consumeLibrarySeries(tab?: { id: string; isFocused: boolean } | null): string | null {
  if (!pending || (tab && (pending.tabId ? pending.tabId !== tab.id : !tab.isFocused))) return null;
  const { id } = pending; pending = null; return id;
}
