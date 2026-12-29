/** Where the hadith screen keeps its place and how it is read. */
export const SUNNAH_POSITION_KEY = 'baglib:sunnah:position:v1';
export interface SunnahReading { mode: 'single' | 'chapter'; english: boolean }

function stored(): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SUNNAH_POSITION_KEY) || 'null');
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { return {}; }
}

export function readSunnahReading(): SunnahReading {
  const saved = stored();
  return { mode: saved.mode === 'chapter' ? 'chapter' : 'single', english: saved.english !== false };
}

/** Changes only these choices; the place in the book stays. */
export function saveSunnahReading(next: Partial<SunnahReading>): void {
  try { localStorage.setItem(SUNNAH_POSITION_KEY, JSON.stringify({ ...stored(), ...next })); } catch { /* a full store changes nothing */ }
}
