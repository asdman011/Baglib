import { useCallback, useEffect, useRef, useState } from 'react';
import type { QuranMushafPage } from '../../../shared/types/quran';

const KEPT = 14;
const EMPTY_FAILED: ReadonlySet<number> = new Set();
/**
 * The pages around the one being read, fetched before they are needed and kept for a while, so turning a page never waits
 * and never shows a message in place of the page.
 */
export function useMushafPages(layout: string | undefined, script: string, page: number, onError?: (cause: unknown) => void) {
  const key = JSON.stringify([layout, script]);
  const [held, setHeld] = useState<{ key: string; pages: Map<number, QuranMushafPage>; failed: Set<number> }>({ key, pages: new Map(), failed: new Set() });
  const asked = useRef(new Set<string>());
  const failed = useRef(onError);
  useEffect(() => { failed.current = onError; });
  const pages = held.key === key ? held.pages : null;
  const failedPages: ReadonlySet<number> = held.key === key ? held.failed : EMPTY_FAILED;
  const total = pages?.values().next().value?.totalPages ?? 604;
  const want = useCallback((number: number, loud: boolean) => {
    const id = `${key}:${number}`;
    if (!layout || !script || number < 1 || asked.current.has(id)) return;
    asked.current.add(id);
    setHeld(before => {
      if (before.key !== key || !before.failed.has(number)) return before;
      const nextFailed = new Set(before.failed);
      nextFailed.delete(number);
      return { ...before, failed: nextFailed };
    });
    void window.electronAPI?.quran?.mushafPage({ pack: layout, page: number, script }).then(result => {
      if (!result.ok) throw new Error(result.error);
      setHeld(before => {
        const next = new Map(before.key === key ? before.pages : []);
        const nextFailed = new Set(before.key === key ? before.failed : []);
        next.set(number, result.data);
        nextFailed.delete(number);
        for (const old of [...next.keys()].sort((a, b) => Math.abs(b - number) - Math.abs(a - number))) { if (next.size <= KEPT) break; next.delete(old); asked.current.delete(`${key}:${old}`); }
        return { key, pages: next, failed: nextFailed };
      });
    }).catch(cause => {
      asked.current.delete(id);
      setHeld(before => {
        const nextPages = before.key === key ? before.pages : new Map<number, QuranMushafPage>();
        const nextFailed = new Set(before.key === key ? before.failed : []);
        nextFailed.add(number);
        return { key, pages: nextPages, failed: nextFailed };
      });
      if (loud) failed.current?.(cause);
    });
  }, [key, layout, script]);
  const retry = useCallback((number: number) => {
    asked.current.delete(`${key}:${number}`);
    want(number, true);
  }, [key, want]);
  useEffect(() => { want(page, true); for (const step of [1, -1, 2, -2, 3]) if (page + step <= total) want(page + step, false); }, [want, page, total]);
  return { pages: pages ?? new Map<number, QuranMushafPage>(), failedPages, retry, total };
}
