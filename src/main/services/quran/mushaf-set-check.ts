import type Database from 'better-sqlite3';
import type { QuranPack } from '../../../shared/types/quran';
import type { QuranMushafSet } from '../../../shared/quran-mushaf-sets';

export type MushafSetProblem = 'words' | 'layout' | 'headings' | 'font';

/** Basmalas that stand on their own line: every surah except al-Fatiha (its first ayah) and at-Tawbah (none). */
const BASMALAS = 112;

export const pageFontIndex = (pack: QuranPack, page: number): number => pack.files.findIndex(file => file.type === 'font' && new RegExp(`(?:^|/)(?:QCF\\d*_?)?p0*${page}\\.(?:woff2|woff|ttf|otf)$`, 'iu').test(file.name));

/**
 * Whether an installed layout, script and font really belong together. The canonical Hafs script decides: every word of the
 * set's script must be the same word of the same ayah, and the layout must place each of them once, in order, on pages
 * that also carry the surah headings and basmalas. Null means it fits.
 */
export function setProblem(set: QuranMushafSet, files: { canonical: Database.Database; layout: Database.Database; script: Database.Database; font: QuranPack }): MushafSetProblem | null {
  const all = (db: Database.Database) => db.prepare('SELECT id, surah, ayah, word FROM words ORDER BY id').all() as { id: number; surah: number; ayah: number; word: number }[];
  const canonical = all(files.canonical), script = all(files.script);
  if (!canonical.length || canonical.length !== script.length || script.some((row, index) => { const own = canonical[index]; return row.id !== own.id || row.surah !== own.surah || row.ayah !== own.ayah || row.word !== own.word; })) return 'words';
  const rows = files.layout.prepare('SELECT page_number AS page, line_number AS line, line_type AS type, first_word_id AS first, last_word_id AS last, surah_number AS surah FROM pages ORDER BY page_number, line_number').all() as { page: number; line: number; type: string; first: number | string; last: number | string; surah: number | string }[];
  let expected = canonical[0].id;
  let page = 0;
  for (const row of rows) {
    if (row.page !== page) { if (row.page !== page + 1) return 'layout'; page = row.page; }
    if (row.line < 1 || row.line > set.lines) return 'layout';
    if (row.type !== 'ayah') continue;
    if (Number(row.first) !== expected || Number(row.last) < Number(row.first)) return 'layout';
    expected = Number(row.last) + 1;
  }
  if (page !== set.pages || expected !== canonical[canonical.length - 1].id + 1) return 'layout';
  const headings = rows.filter(row => row.type === 'surah_name').map(row => Number(row.surah));
  if (headings.length !== 114 || headings.some((surah, index) => surah !== index + 1) || rows.filter(row => row.type === 'basmallah').length !== BASMALAS) return 'headings';
  const fonts = files.font.files.filter(file => file.type === 'font').length;
  if (set.kind === 'text' ? fonts !== 1 : Array.from({ length: set.pages }, (_, index) => index + 1).some(number => pageFontIndex(files.font, number) < 0)) return 'font';
  return null;
}
