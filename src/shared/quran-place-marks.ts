import type { KhatmahPlan } from './types/khatmah';

/** Bookmarks in the Mushaf: the reader's own, with a name and a colour, and one for each khatmah that follows its progress. */
export const PLACE_COLORS = ['red', 'green', 'blue', 'gold', 'violet', 'teal'] as const;
export type PlaceColor = typeof PLACE_COLORS[number];
export interface OwnPlace { id: string; name: string; color: PlaceColor; profile: 'hafs' | 'warsh'; surah: number; ayah: number; updatedAt: string }
export interface PlaceMarks { own: OwnPlace[]; /** A khatmah's colour, by the plan's id. */ khatmah: Record<string, PlaceColor> }
export const QURAN_PLACES_SETTING = 'quran.bookmarks.v1';
export const MOST_PLACES = 60;
export const MOST_PLACE_NAME = 60;

const isColor = (value: unknown): value is PlaceColor => PLACE_COLORS.includes(value as PlaceColor);
export const cleanPlaceName = (name: unknown) => typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, MOST_PLACE_NAME) : '';

export function parsePlaces(value: unknown): PlaceMarks {
  const saved = value && typeof value === 'object' ? value as Partial<PlaceMarks> : {};
  const seen = new Set<string>(), whole = (number: unknown, least: number, most: number) => Number.isInteger(number) && (number as number) >= least && (number as number) <= most;
  const own = (Array.isArray(saved.own) ? saved.own : []).filter(item => {
    if (!item || typeof item.id !== 'string' || !item.id || seen.has(item.id) || !whole(item.surah, 1, 114) || !whole(item.ayah, 1, 300)) return false;
    seen.add(item.id);
    return true;
  }).slice(0, MOST_PLACES).map(item => ({ id: item.id, name: cleanPlaceName(item.name), color: isColor(item.color) ? item.color : PLACE_COLORS[0], profile: item.profile === 'warsh' ? 'warsh' as const : 'hafs' as const, surah: item.surah, ayah: item.ayah, updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '' }));
  const khatmah = Object.fromEntries(Object.entries(saved.khatmah && typeof saved.khatmah === 'object' ? saved.khatmah : {}).filter((entry): entry is [string, PlaceColor] => isColor(entry[1])));
  return { own, khatmah };
}

/** The colour used least, so a new bookmark is told apart from the others. */
export function freeColor(used: readonly PlaceColor[]): PlaceColor {
  return [...PLACE_COLORS].sort((a, b) => used.filter(color => color === a).length - used.filter(color => color === b).length)[0];
}
/** Each khatmah has a colour of its own even before one is chosen. */
export function khatmahColors(plans: readonly { id: string }[], marks: PlaceMarks): Map<string, PlaceColor> {
  const colors = new Map<string, PlaceColor>();
  for (const plan of plans) if (marks.khatmah[plan.id]) colors.set(plan.id, marks.khatmah[plan.id]);
  for (const plan of plans) if (!colors.has(plan.id)) colors.set(plan.id, freeColor([...colors.values()]));
  return colors;
}
/** Where a khatmah goes on: the first page after its start that was not read yet; null when all of it was read. */
export function khatmahPage(plan: Pick<KhatmahPlan, 'reads' | 'startPage'> & { binding: { totalPages: number } }): number | null {
  const read = new Set(plan.reads.map(item => item.page)), total = plan.binding.totalPages, start = plan.startPage ?? 1;
  for (let step = 0; step < total; step++) { const page = (start - 1 + step) % total + 1; if (!read.has(page)) return page; }
  return null;
}
