/**
 * Baglib — Migration 041: one name per language (2026-12-04, user request).
 *
 * Books imported over time hold the same language under several spellings (AR, ara, Arabic, العربية; EN, ENG,
 * English), so sorting the library by language showed several groups for one language. This rewrites each stored
 * value to the language's own name ("العربية", "English", "Français"…) from src/shared/language-names.ts.
 * Data only: no table or column changes. Values that are not a recognised language are left as they are.
 */

import type { Migration } from '../migrator';
import { languageName } from '../../../shared/language-names';

const migration: Migration = {
  id: 41,
  name: 'language_names',
  up(db) {
    for (const [table, column] of [['edition', 'language'], ['work', 'original_language']] as const) {
      const rows = db.prepare(`SELECT DISTINCT ${column} AS value FROM ${table} WHERE ${column} IS NOT NULL AND ${column} != ''`).all() as { value: string }[];
      const update = db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`);
      for (const { value } of rows) {
        const name = languageName(value);
        if (name && name !== value) update.run(name, value);
      }
    }
  },
};
export default migration;
