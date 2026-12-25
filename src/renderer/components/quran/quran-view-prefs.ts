import { useCallback, useEffect, useState } from 'react';

/** How the Quran screen was left: the side list, the size of the page, what is shown on it, and the book under the ayahs. */
export interface QuranViewPrefs {
  side: QuranSide | null; themes: boolean; /** The language of the ayah themes; `ui` follows the interface. */ themesIn: 'ui' | 'ar' | 'en'; zoom: number; book: string;
  /** The pages before and after stand beside the page, greyed. */
  floating: boolean;
  /** What a word means, beside its button. */
  meaning: 'off' | 'en' | 'ar';
  /** The book under the ayahs is shown whole. */
  expand: boolean;
  /** How fast Verse by verse scrolls by itself, in pixels a second. */
  scroll: number;
  /** Where the bar of marks stands: a side of the window (null while it was never moved) and how far down, from 0 to 1. */
  barSide: 'left' | 'right' | null; barAt: number;
  scope: QuranScope;
}
export type QuranSide = 'surahs' | 'juz';
/** What the lists show: the page being read, its surah, or all of the Quran. */
export type QuranScope = 'page' | 'surah' | 'quran';
export const QURAN_VIEW_SETTING = 'quran.view.v1';
export const QURAN_ZOOM = { least: 60, most: 180, step: 10 };
export const QURAN_SCROLL = { least: 10, most: 150, step: 10 };
const DEFAULTS: QuranViewPrefs = { side: null, themes: false, themesIn: 'ui', zoom: 100, book: '', floating: true, meaning: 'off', expand: false, scroll: 40, barSide: null, barAt: .12, scope: 'page' };

export function parseQuranView(value: unknown): QuranViewPrefs {
  const saved = value && typeof value === 'object' ? value as Partial<QuranViewPrefs> : {};
  const one = <Value>(all: readonly Value[], chosen: unknown, other: Value) => all.includes(chosen as Value) ? chosen as Value : other;
  const within = (number: unknown, least: number, most: number, other: number) => typeof number === 'number' && Number.isFinite(number) ? Math.max(least, Math.min(most, number)) : other;
  return {
    side: one(['surahs', 'juz', null] as const, saved.side, null),
    themes: saved.themes === true,
    themesIn: one(['ui', 'ar', 'en'] as const, saved.themesIn, 'ui'),
    zoom: Math.round(within(saved.zoom, QURAN_ZOOM.least, QURAN_ZOOM.most, 100)),
    book: typeof saved.book === 'string' ? saved.book : '',
    floating: saved.floating !== false,
    meaning: one(['off', 'en', 'ar'] as const, saved.meaning, 'off'),
    expand: saved.expand === true,
    scroll: Math.round(within(saved.scroll, QURAN_SCROLL.least, QURAN_SCROLL.most, DEFAULTS.scroll)),
    barSide: one(['left', 'right', null] as const, saved.barSide, null),
    barAt: within(saved.barAt, 0, 1, DEFAULTS.barAt),
    scope: one(['page', 'surah', 'quran'] as const, saved.scope, 'page'),
  };
}

export function useQuranViewPrefs(): [QuranViewPrefs, (change: Partial<QuranViewPrefs>) => void] {
  const [prefs, setPrefs] = useState(DEFAULTS);
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.settings?.get(QURAN_VIEW_SETTING).then(value => { if (alive && value) setPrefs(parseQuranView(value)); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const change = useCallback((part: Partial<QuranViewPrefs>) => setPrefs(before => {
    const next = parseQuranView({ ...before, ...part });
    queueMicrotask(() => { void window.electronAPI?.settings?.set(QURAN_VIEW_SETTING, next).catch(() => {}); });
    return next;
  }), []);
  return [prefs, change];
}

/** The recitation the reader reads in. Hafs unless another was chosen in the options; opening a Warsh link does not change it. */
export const QURAN_PROFILE_SETTING = 'quran.reading.profile.v1';
export async function mainQuranProfile(): Promise<'hafs' | 'warsh'> {
  try { return await window.electronAPI?.settings?.get(QURAN_PROFILE_SETTING) === 'warsh' ? 'warsh' : 'hafs'; } catch { return 'hafs'; }
}
