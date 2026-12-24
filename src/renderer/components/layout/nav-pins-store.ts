import { useEffect, useSyncExternalStore } from 'react';
import { NAV_PINS_KEY, parsePins } from '../../../shared/nav-pins';
import { NAV_ITEMS } from './nav-model';

/** What can be pinned: every place of the menu, and the dictionary, which is a window and not a place of the model. */
export const canPin = (id: string) => id === 'dictionary' || (id in NAV_ITEMS && !['reader', 'coursera', 'settings', 'support'].includes(id));
let pins: string[] = parsePins(undefined, canPin);
let asked = false;
const listeners = new Set<() => void>();
const publish = (next: string[]) => { pins = next; for (const listener of listeners) listener(); };

/** The pinned places, one copy for the top bar and the menu. */
export function useNavPins(): [string[], (next: string[]) => void] {
  const now = useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => pins, () => pins);
  useEffect(() => {
    if (asked) return;
    asked = true;
    void window.electronAPI?.settings?.get?.(NAV_PINS_KEY, null).then((saved: unknown) => { if (saved) publish(parsePins(saved, canPin)); }).catch(() => {});
  }, []);
  return [now, next => { publish(next); void window.electronAPI?.settings?.set?.(NAV_PINS_KEY, next).catch(() => {}); }];
}
