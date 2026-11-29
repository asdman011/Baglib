import { useEffect, useRef, type RefObject } from 'react';
import { ReadingSegments } from '../../shared/reading-segments';

/**
 * Records when a book is really being read. Several books can stay open in tabs, so signs only count while this one
 * is on screen. `steady` is reading without touching anything (narration, automatic scrolling).
 */
export function useReadingSessions(workId: string | null, page: number, root: RefObject<HTMLElement | null>, steady: boolean): void {
  const now = useRef({ page, steady });
  const segments = useRef<ReadingSegments | null>(null);
  useEffect(() => { now.current = { page, steady }; }, [page, steady]);

  useEffect(() => {
    if (!workId) return;
    const current = new ReadingSegments(segment => {
      void Promise.resolve(window.electronAPI?.reader?.recordSession?.({
        workId, startedAt: new Date(segment.startedAt).toISOString(), endedAt: new Date(segment.endedAt).toISOString(), pagesRead: segment.pages,
      })).catch(error => console.warn('[baglib:reader] The reading session could not be saved:', error));
    });
    segments.current = current;
    const onScreen = () => document.visibilityState === 'visible' && (root.current?.checkVisibility?.() ?? false);
    let last = 0;
    const sign = () => {
      const at = Date.now();
      // A moving pointer says the same thing many times a second.
      if (at - last < 1000 || !onScreen()) return;
      last = at;
      current.sign(at, now.current.page);
    };
    const look = () => {
      if (!onScreen()) current.end();
      else if (now.current.steady) sign();
      current.check(Date.now());
    };
    const timer = setInterval(look, 5000);
    const events = ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchmove'] as const;
    for (const name of events) window.addEventListener(name, sign, { passive: true, capture: true });
    document.addEventListener('visibilitychange', look);
    sign();
    return () => {
      clearInterval(timer);
      for (const name of events) window.removeEventListener(name, sign, { capture: true });
      document.removeEventListener('visibilitychange', look);
      segments.current = null;
      current.end();
    };
  }, [workId, root]);

  // A page turn is a sign of its own, and it must be counted even within the same second.
  useEffect(() => {
    if (document.visibilityState === 'visible' && root.current?.checkVisibility?.()) segments.current?.sign(Date.now(), page);
  }, [page, root]);
}
