import fs from 'node:fs';
import path from 'node:path';

/**
 * Sample datasets committed under `samples/` (2026-12-03), so a run from a fresh clone shows real content: the Quran
 * for Hafs (no Warsh, no recitations), an-Nawawi's Forty, the ten Mu'allaqat and a few public-domain books.
 * Built by scripts/samples/build.mjs. Installed builds never use them.
 *
 * A development run uses the full local copy when it exists and the sample otherwise. BAGLIB_SAMPLES_ONLY=1 uses the
 * samples even when the full copy is there, to see what a fresh clone sees.
 */
export const SAMPLES_FOLDER = 'samples';

export function samplesOnly(packaged: boolean): boolean {
  return !packaged && process.env.BAGLIB_SAMPLES_ONLY === '1';
}

/** The full development copy (relative to the app folder), or its sample in `samples/`, whichever a run should use. */
export function developmentData(appPath: string, full: string, sample: string, packaged = false): string {
  const own = path.join(appPath, full);
  if (!samplesOnly(packaged) && fs.existsSync(own)) return own;
  const fallback = path.join(appPath, SAMPLES_FOLDER, sample);
  return fs.existsSync(fallback) ? fallback : own;
}
