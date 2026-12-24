'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

export type AutoScrollState = 'off' | 'running' | 'paused' | 'following';
/**
 * The ayahs move by themselves. A pointer that moves onto an ayah holds them, so the ayah's buttons can be used; a pointer that
 * rests while the text passes under it does not. While something is recited the recitation leads and this waits.
 */
export function useAutoScroll({ root, speed, held, following, end }: {
  root: React.RefObject<HTMLElement | null>; speed: number; /** A menu or a window is open. */ held: boolean; following: boolean;
  /** At the end of the surah: what comes next, null when nothing does, undefined while there is more to load. */
  end: (() => void) | null | undefined;
}) {
  const [on, setOn] = useState(false);
  const [over, setOver] = useState<number | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const state: AutoScrollState = !on ? 'off' : following ? 'following' : held || over !== null ? 'paused' : 'running';
  const pace = useRef(speed), ending = useRef(end);
  useEffect(() => { pace.current = speed; ending.current = end; });
  useEffect(() => {
    if (state !== 'running') return;
    let frame = 0, before = 0, rest = 0, wait = 0;
    const step = (now: number) => {
      const element = root.current;
      frame = requestAnimationFrame(step);
      if (!element) return;
      // After the window was hidden the text goes on from where it was, and does not leap.
      const passed = before ? Math.min(100, now - before) : 0;
      before = now;
      if (wait > now) return;
      rest += pace.current * passed / 1000;
      const whole = Math.floor(rest);
      if (!whole) return;
      rest -= whole;
      element.scrollTop += whole;
      if (element.scrollTop + element.clientHeight >= element.scrollHeight - 1) {
        if (ending.current) { ending.current(); wait = now + 2500; } else if (ending.current === null) setOn(false);
      }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [state, root]);
  const at = (event: React.PointerEvent) => { const verse = (event.target as Element).closest('[data-verse]'); return verse ? Number(verse.getAttribute('data-verse')) : null; };
  const events = {
    onPointerMove: (event: React.PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const moved = !last.current || Math.abs(last.current.x - event.clientX) + Math.abs(last.current.y - event.clientY) > 1;
      last.current = { x: event.clientX, y: event.clientY };
      // While the text moves under a still pointer the browser reports moves that are not the reader's.
      if (moved || state !== 'running') setOver(at(event));
    },
    onPointerLeave: (event: React.PointerEvent) => { if (event.pointerType !== 'touch') { last.current = null; setOver(null); } },
    // A touch shows an ayah's buttons, and a touch on it again or elsewhere hides them.
    onPointerUp: (event: React.PointerEvent) => { if (event.pointerType === 'touch' && !(event.target as Element).closest('button,select')) { const verse = at(event); setOver(before => before === verse ? null : verse); } },
  };
  const toggle = useCallback(() => { setOver(null); setOn(value => !value); }, []);
  return { on, state, over, setOver, events, toggle };
}
