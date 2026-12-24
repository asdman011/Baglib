/** KEY-801: the places the person keeps at the top of the window, by their id in the menu. */
export const NAV_PINS_KEY = 'navigation.pins.v1';
export const DEFAULT_PINS: readonly string[] = ['dashboard', 'library', 'quran', 'notes', 'notes-cards'];
/** More than this would leave no room for the search. */
export const MOST_PINS = 7;

/** What is saved, without doubles or places that no longer exist. Never saved means the usual five; an empty list stays empty. */
export function parsePins(value: unknown, known: (id: string) => boolean): string[] {
  if (!Array.isArray(value)) return DEFAULT_PINS.filter(known);
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && known(id)))].slice(0, MOST_PINS);
}
export function togglePin(pins: readonly string[], id: string): string[] {
  if (pins.includes(id)) return pins.filter(pin => pin !== id);
  return pins.length >= MOST_PINS ? [...pins] : [...pins, id];
}
export function movePin(pins: readonly string[], id: string, by: -1 | 1): string[] {
  const from = pins.indexOf(id), to = from + by, next = [...pins];
  if (from < 0 || to < 0 || to >= pins.length) return next;
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
