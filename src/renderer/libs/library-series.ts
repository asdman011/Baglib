'use client';

import { useCallback, useEffect, useState } from 'react';
import type { LibrarySeries, LibrarySeriesAPI } from '../../shared/library-series';
import type { LectureSeries } from '../../shared/lecture-series';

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

/**
 * `refresh` is read anew whenever it changes, such as the books. `lectures` are the series as Lectures knows them:
 * their playlist, and which of their lectures were heard.
 */
export function useLibrarySeries(refresh?: unknown): { series: LibrarySeries[]; lectures: Map<string, LectureSeries> } {
  const [series, setSeries] = useState<LibrarySeries[]>([]);
  const [lectures, setLectures] = useState<Map<string, LectureSeries>>(new Map());
  const load = useCallback(() => {
    void window.electronAPI?.librarySeries?.list().then(setSeries, () => {});
    void window.electronAPI?.lectures?.series?.list().then(rows => setLectures(new Map(rows.map(row => [row.id, row]))), () => {});
  }, []);
  useEffect(() => {
    load();
    window.addEventListener(LIBRARY_SERIES_CHANGED, load);
    return () => window.removeEventListener(LIBRARY_SERIES_CHANGED, load);
  }, [load, refresh]);
  return { series, lectures };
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
