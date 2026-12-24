import { useCallback, useEffect, useState } from 'react';

/** How the Quran screen was left: the side list, the size of the page, the ayah themes and the book under the ayahs. */
export interface QuranViewPrefs { side: QuranSide | null; themes: boolean; zoom: number; book: string }
export type QuranSide = 'surahs' | 'juz' | 'saved';
export const QURAN_VIEW_SETTING = 'quran.view.v1';
export const QURAN_ZOOM = { least: 60, most: 180, step: 10 };
const DEFAULTS: QuranViewPrefs = { side: null, themes: false, zoom: 100, book: '' };

export function parseQuranView(value: unknown): QuranViewPrefs {
  const saved = value && typeof value === 'object' ? value as Partial<QuranViewPrefs> : {};
  return {
    side: saved.side === 'surahs' || saved.side === 'juz' || saved.side === 'saved' ? saved.side : null,
    themes: saved.themes === true,
    zoom: typeof saved.zoom === 'number' && Number.isFinite(saved.zoom) ? Math.max(QURAN_ZOOM.least, Math.min(QURAN_ZOOM.most, Math.round(saved.zoom))) : 100,
    book: typeof saved.book === 'string' ? saved.book : '',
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
