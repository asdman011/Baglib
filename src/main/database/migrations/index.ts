/**
 * Baglib — Migration Registry
 *
 * Central list of all migrations, imported and re-exported
 * as an ordered array for the migrator to consume.
 *
 * To add a new migration:
 *   1. Create `src/main/database/migrations/NNN_description.ts`
 *   2. Import it here and append it to the `migrations` array.
 */

import type { Migration } from '../migrator';
import migration001 from './001_initial_schema';
import migration002 from './002_add_categories';
import migration003 from './003_add_reading_status';
import migration004 from './004_extended_metadata';
import migration005 from './005_lending_records';
import migration006 from './006_api_quota_logs';
import migration007 from './007_app_settings';
import migration008 from './008_file_path_index_and_storage';
import migration009 from './009_storage_management';
import migration010 from './010_annotations';
import migration011 from './011_book_content_fts';
import migration012 from './012_dictionaries_and_headwords';
import migration013 from './013_audiobook_pairing';
import migration014 from './014_reading_statistics';
import migration015 from './015_reading_location_and_knowledge_enhancements';
import migration016 from './016_soft_delete_and_trash';
import migration017 from './017_poetry_narration';
import migration018 from './018_knowledge_cards';
import migration019 from './019_knowledge_preservation';
import migration020 from './020_study_planner';
import migration021 from './021_knowledge_history';
import migration022 from './022_pathways';
import migration023 from './023_comment_threads';
import migration024 from './024_question_investigating';
import migration025 from './025_material_save_state';
import migration026 from './026_practice_attempts';
import migration027 from './027_task_lists';
import migration028 from './028_lecture_series';
import migration029 from './029_manuscripts';
import migration030 from './030_card_notes';
import migration031 from './031_decks_and_scheduler';
import migration032 from './032_stock_card_theme';
import migration033 from './033_image_occlusion_note_type';
import migration034 from './034_sunnah_deck_note_types';
import migration035 from './035_poem_deck_note_types';
import migration036 from './036_person_note_type';
import migration037 from './037_anki_orphan_revlog';
import migration038 from './038_personal_lists';
import migration039 from './039_personal_list_kinds';
import migration040 from './040_planner_todo';
import migration041 from './041_language_names';
import migration042 from './042_book_text_status';
import migration043 from './043_study_note_canvas';
import migration044 from './044_online_lectures';
import migration045 from './045_watched_folders';
import migration046 from './046_shelf_number';
import migration047 from './047_step_parts';
import migration048 from './048_basic_typing_back';


/** All migrations in chronological order. */
export const migrations: Migration[] = [
  migration001,
  migration002,
  migration003,
  migration004,
  migration005,
  migration006,
  migration007,
  migration008,
  migration009,
  migration010,
  migration011,
  migration012,
  migration013,
  migration014,
  migration015,
  migration016,
  migration017,
  migration018,
  migration019,
  migration020,
  migration021,
  migration022,
  migration023,
  migration024,
  migration025,
  migration026,
  migration027,
  migration028,
  migration029,
  migration030,
  migration031,
  migration032,
  migration033,
  migration034,
  migration035,
  migration036,
  migration037,
  migration038,
  migration039,
  migration040,
  migration041,
  migration042,
  migration043,
  migration044,
  migration045,
  migration046,
  migration047,
  migration048,
];



