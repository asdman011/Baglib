export type QuranReadingMode = 'verse' | 'arabic';
export const QURAN_READING_MODE_SETTING = 'quran.readingMode.v1';
export function parseQuranReadingMode(value: unknown): QuranReadingMode {
  // "Books" was a view of its own until KEY-817; its book now stands under the ayahs of Verse by verse.
  return value === 'verse' || value === 'translation' ? 'verse' : 'arabic';
}

export type VerseReference = { surah: number; ayah: number };
export type WordReference = VerseReference & { word: number };
export type VerseTab = 'tafsir' | 'translations' | 'meanings' | 'grammar' | 'topics' | 'similar' | 'hadith' | 'online' | 'notes';

/** The verse before or after, crossing surah boundaries; null at either end of the mushaf. */
export function adjacentVerse(reference: VerseReference, delta: 1 | -1, surahs: readonly { number: number; count: number }[]): VerseReference | null {
  const current = surahs.find(surah => surah.number === reference.surah);
  if (!current) return null;
  const ayah = reference.ayah + delta;
  if (ayah >= 1 && ayah <= current.count) return { surah: reference.surah, ayah };
  const neighbour = surahs.find(surah => surah.number === reference.surah + delta);
  return neighbour ? { surah: neighbour.number, ayah: delta === 1 ? 1 : neighbour.count } : null;
}

/** Places a small floating box above its anchor, or below when there is no room, always inside the window. */
export function floatingPosition(anchor: { left: number; top: number; right: number; bottom: number }, size: { width: number; height: number }, viewport: { width: number; height: number }, gap = 4) {
  const margin = 8;
  const above = anchor.top - size.height - gap;
  const below = above < margin;
  const top = below ? Math.min(anchor.bottom + gap, viewport.height - size.height - margin) : above;
  const centre = (anchor.left + anchor.right) / 2 - size.width / 2;
  return { left: Math.max(margin, Math.min(centre, viewport.width - size.width - margin)), top: Math.max(margin, top), below };
}
