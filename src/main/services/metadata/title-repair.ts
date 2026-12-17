import path from 'node:path';
import type { Database } from 'better-sqlite3';
import { SqliteSettingsRepository } from '../../database/repositories/settings.repository';
import { FilenameParser } from './filename-parser';

export const OVER_TRIMMED_TITLE_REPAIR_FLAG = 'library.repairOverTrimmedTitles.v1';

const LEGACY_CUT_WORD = /^(?:ط|لل|by$|edited$|translated$|تحقيق$|تأليف$|بقلم$|شرح$|ترجمة$|إعداد$)/iu;

function normalizeSpaces(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function countWords(value: string): number {
  const normalized = normalizeSpaces(value);
  return normalized ? normalized.split(' ').length : 0;
}

/**
 * KEY-714: Checks whether a stored title looks like an over-trimmed prefix of its
 * cleaned filename (1-2 words that form a word-boundary prefix of a longer cleaned title).
 * Returns the restored cleaned title when matched, or null when untouched.
 */
export function matchOverTrimmedTitle(storedTitle: string, filePath: string): string | null {
  if (!storedTitle || !filePath) return null;
  const stored = normalizeSpaces(storedTitle);
  const storedWords = countWords(stored);
  if (storedWords < 1 || storedWords > 2) return null;

  const baseName = path.basename(filePath);
  const parsed = FilenameParser.parse(baseName);
  const cleaned = normalizeSpaces(parsed.title ?? '');
  if (!cleaned || countWords(cleaned) < 3 || cleaned.length <= stored.length) return null;

  const storedLower = stored.toLowerCase();
  const cleanedLower = cleaned.toLowerCase();
  if (!cleanedLower.startsWith(storedLower)) return null;

  const boundaryChar = cleanedLower.charAt(storedLower.length);
  // Require a word boundary (space or punctuation) right after the stored prefix
  if (!/[\s.,:;!?،؛\-–—()[\]]/.test(boundaryChar)) return null;

  // Only where the old rules cut (review of KEY-714): a word starting with ط (read as a publisher mark), or a role
  // word such as "by" / تحقيق / لل… taken for an author. A short title the user chose stays as it is.
  const nextWord = cleaned.slice(stored.length).replace(/^[\s.,:;!?،؛\-–—()[\]]+/u, '').split(/\s+/u)[0] ?? '';
  if (!LEGACY_CUT_WORD.test(nextWord)) return null;

  return cleaned;
}

/**
 * One-off start-up repair (KEY-714) guarded by a settings flag.
 * Restores over-trimmed Work titles from their original file names.
 * Changes ONLY `work.title`, never any other column or related record.
 */
export function repairOverTrimmedTitles(db: Database): { skipped: boolean; repaired: number } {
  const settings = new SqliteSettingsRepository(db);
  if (settings.get<boolean>(OVER_TRIMMED_TITLE_REPAIR_FLAG) === true) {
    return { skipped: true, repaired: 0 };
  }

  let repaired = 0;
  db.transaction(() => {
    const rows = db.prepare(`
      SELECT w.id, w.title, f.file_path AS filePath
      FROM work w
      JOIN edition e ON e.work_id = w.id
      JOIN source s ON s.edition_id = e.id
      JOIN file_source_detail f ON f.source_id = s.id
      WHERE w.deleted_at IS NULL AND w.title IS NOT NULL AND f.file_path IS NOT NULL
      ORDER BY w.rowid, e.rowid, s.rowid
    `).all() as { id: string; title: string; filePath: string }[];

    const seen = new Set<string>();
    const updateStmt = db.prepare('UPDATE work SET title = ? WHERE id = ?');

    for (const row of rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      const restored = matchOverTrimmedTitle(row.title, row.filePath);
      if (restored && restored !== row.title) {
        updateStmt.run(restored, row.id);
        repaired++;
      }
    }

    settings.set(OVER_TRIMMED_TITLE_REPAIR_FLAG, true);
  })();

  return { skipped: false, repaired };
}
