/**
 * Baglib — Migration 048: built-in "Basic (type in the answer)" back template compares typed input (KEY-918).
 *
 * Migration 030 seeded `stock-basic-typing` with `{{Back}}` on the back instead of `{{type:nc:Back}}`,
 * so typed answers disappeared on reveal and were never compared. This updates only that built-in
 * template and only while its back text is still exactly the original seeded value; customized or
 * copied note types are left untouched. Using `type:nc:` ignores combining marks (Arabic tashkeel,
 * Latin accents) in both BagLib and Anki.
 */

import type { Migration } from '../migrator';

export const BASIC_TYPING_NOTE_TYPE_ID = 'stock-basic-typing';
export const OLD_BASIC_TYPING_BACK = '{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}';
export const NEW_BASIC_TYPING_BACK = '{{FrontSide}}\n\n<hr id=answer>\n\n{{type:nc:Back}}';

const migration: Migration = {
  id: 48,
  name: 'basic_typing_back',
  up(db) {
    db.prepare(
      `UPDATE card_note_template
       SET back = ?
       WHERE note_type_id = ? AND ord = 0 AND back = ?`
    ).run(NEW_BASIC_TYPING_BACK, BASIC_TYPING_NOTE_TYPE_ID, OLD_BASIC_TYPING_BACK);
  },
  down(db) {
    db.prepare(
      `UPDATE card_note_template
       SET back = ?
       WHERE note_type_id = ? AND ord = 0 AND back = ?`
    ).run(OLD_BASIC_TYPING_BACK, BASIC_TYPING_NOTE_TYPE_ID, NEW_BASIC_TYPING_BACK);
  },
};

export default migration;
