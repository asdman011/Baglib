'use client';
import { useEffect, useRef } from 'react';
import { useTabKeysActive } from '../context/WorkspaceContext';
import { shortcutForEvent } from './shortcuts';

/** Parts that use the arrows themselves: a screen's own arrow keys leave them alone. */
const OWN_ARROWS = '[role=tablist],[role=radiogroup],[role=menu],[role=listbox],[role=slider],[role=separator],[role=tree],[role=toolbar],input,select,audio,video,[data-lecture-controls]';

/** A window over the page keeps the keys for itself. */
export const windowOpen = (root: ParentNode = document): boolean =>
  [...root.querySelectorAll<HTMLElement>('[aria-modal="true"],[data-baglib-menu]')].some(element => element.getClientRects().length > 0);

/** The screen's keys must not act on a press meant for a button, a list or a window in front of the page. */
export function screenKeyAllowed(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || windowOpen()) return false;
  const target = event.target instanceof Element ? event.target : null;
  if (/^Arrow|^Home$|^End$/u.test(event.key) && target?.closest(OWN_ARROWS)) return false;
  return !((event.key === ' ' || event.key === 'Enter') && target?.closest('button,a,summary,[role=button],[tabindex="0"]'));
}

/** KEY-952: the keys of one screen, by their id in the list of shortcuts. Only the tab in front hears them. */
export function useScreenShortcuts(scope: string, actions: Record<string, () => void>): void {
  const active = useTabKeysActive();
  const latest = useRef(actions);
  useEffect(() => { latest.current = actions; });
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!active.current || !screenKeyAllowed(event)) return;
      const run = latest.current[shortcutForEvent(event, scope)?.id ?? ''];
      if (run) { event.preventDefault(); run(); }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [active, scope]);
}
