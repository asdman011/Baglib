import { useEffect, useRef, type RefObject } from 'react';
import { useTabKeysActive } from '../context/WorkspaceContext';
import { screenKeyAllowed } from '../actions/use-screen-shortcuts';
import { isTextEntry } from '../actions/context-actions';

export type PlayerKeyEvent = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey' | 'target' | 'preventDefault' | 'stopPropagation'>;

/** KEY-952: as on YouTube, the player's keys work anywhere on the page of the lecture. Up and down still move the page there. */
export function usePlayerKeys(player: RefObject<HTMLElement | null>, press: (event: PlayerKeyEvent) => void): void {
  const active = useTabKeysActive();
  const latest = useRef(press);
  useEffect(() => { latest.current = press; });
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!active.current || event.isComposing || isTextEntry(event.target) || player.current?.contains(event.target as Node)) return;
      if (['ArrowUp', 'ArrowDown', 'Escape'].includes(event.key) || !screenKeyAllowed(event)) return;
      latest.current(event);
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [active, player]);
}
