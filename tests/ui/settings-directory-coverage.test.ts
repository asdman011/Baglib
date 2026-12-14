import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SETTINGS_DIRECTORY, SETTINGS_GROUPS } from '../../src/renderer/components/layout/settings-directory-model';
import { translations } from '../../src/renderer/translations';

// Read registered preference keys from their existing owners. Content records, caches,
// credentials derived by app-lock, and per-document drafts are operational data.
const sources = (directory: string): string[] => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
  const full = path.join(directory, entry.name);
  if (entry.isDirectory()) return ['.next', 'out', 'node_modules'].includes(entry.name) ? [] : sources(full);
  return /\.tsx?$/.test(entry.name) && entry.name !== 'translations.ts' ? [full] : [];
});
const operational = new Set(['notes.folders.v1', 'baglib.panel-widths.v1', 
  'planner.groups.v1', // User-authored group names and display ordering, managed in Tasks (KEY-341).
  'planner.reminder-delivery.v1', // Durable per-task notification delivery ledger (KEY-341).
  'athan.mawaqit.cache.v1', // Cached mosque response.
  'companion.widget.position.v1', // Where the companion desktop overlay was last dragged (KEY-464).
  'planner.sort.v1', // Each planner list's Sort by choice, chosen in the list menu (KEY-469).
  'planner.completedCollapsed.v1', // Per-list collapsed state of the Completed (N) section (KEY-478).
  'planner.prefs.v1', // Planner behaviour switches, managed in the Planner settings popover (KEY-480).
  'quran.readingMode.v1', // Last reading view (KEY-487), changed by the switch in the Quran reader header.
  'modesty.books.v1', // Per-book picture-filter choice, switched in the reader's menu (KEY-654).
  'planner.mini.position.v1', // Where the planner's small window was last dragged (KEY-469).
  'today.bookOrder.v1', // Order of the books on Today, changed with the arrows beside each book (KEY-646).
  'search.window.position.v1', // Last position and size of the standalone global search window (KEY-581).
  'search.window.alwaysOnTop.v1', // Keep-on-top toggle state of the standalone global search window (KEY-581).
  'baglib:pending-reader-ocr', // One-shot sessionStorage handoff to open the reader OCR panel from the unsearched-books list (KEY-582).
  'baglib-planner-timer-running', // The planner mini window's running timer, kept on this device while it runs (KEY-469).
  'app_lock:pin_hash', 'app_lock:pin_salt', // Derived secrets owned by the lock editor.
  'courses.coursera.notes.v1', // Where each Coursera note came from.
  'courses.coursera.v1', // Catalog snapshot.
  'pathways.templates.v1', // User-authored templates.
  'media.lecture-subtitles.v1', // Per-lecture subtitle paths, selected inside the player (KEY-343).
  'media.lecture-links.v1', // Per-lecture linked book choice, selected inside the player (KEY-502).
  'transcription.settings.v1', // Last Whisper model and spoken language chosen in the auto-transcription dialog (KEY-377).
  'media.lectures-works.v1', // Idempotent conversion marker from legacy lecture settings (KEY-342).
  'media.lectures.v1', // Lecture content records.
  'dashboard.scratchpad.draft.v1', // Unsaved note content.
  'islamic.continue.v1', // Last reading positions.
  'notifications.history.v1', // Delivered notification records (KEY-312).
  'notifications.seen-at.v1', // When the notification center was last opened; drives the unread badge (KEY-599).
  'rss.feeds.v1', // Registered feed addresses, managed in the online hub's RSS tab (KEY-50).
  'rss.seen.v1', // Feed items already reported, so notifications only cover newer ones.
  'baglib.notes.folder', // The Notes tab's last open folder, so a return visit opens where the user left (KEY-338).
  'baglib:last-manuscript-id', 'baglib:last-chapter-id', // Last manuscript and chapter used by "Send to manuscript", preselected in its picker (KEY-370).
  'revision.recommendations.dismissed', // "Revise next" items the user hid; each entry expires after 7 days (KEY-412).
  'revision.savedSearches.v1', // Saved revision browser searches, managed in the Revision Browser (KEY-395).
  'anki.collection.v1', // the imported Anki collection's crt and config, kept so .apkg export writes them back (KEY-392).
  'dictionary.lexiconPack.v1', // Whether the supplied lexicons were installed or removed, managed in the Dictionaries panel (KEY-494).
  'dictionary.history.v1', // The last 100 lookups, shown in the lookup window when its search is empty (KEY-414).
  'revision.quickAdd.lastDeckId', // Last deck chosen in the lookup "Add to revision" quick-add action (KEY-400).
  'workspace.tabs.v1', 'workspace.tabs.v1.windows', 'workspace.usage.v1', 'workspace.recent.v1', 'workspace.closed.v1', // Open tabs with history and snapshots, secondary windows, "most used" counts, recents and closed tabs (KEY-417, KEY-427, ADR-018).
  'baglib.poetry.size', // Verse size, changed inside the poem's reading options or with Ctrl+wheel, like the Sunnah text size kept with its reading position (KEY-339).
  'baglib-voice-cleanup-level', // Last transcript cleanup level chosen on voice note blocks (KEY-452).
  'search.bookIndex.v1', 'search.foldVersion', // Which books were read for the text search, and how (KEY-504).
  'search.indexAll', // Reading all books, chosen in the search hub's text search (KEY-504).
  'baglib.comment-color.v1', // Colour of new comments, made the default in a comment's own menu (KEY-514).
  'baglib.assistant-button.v1', // Whether the assistant's button is shown, in the AI settings and its own menu (KEY-516).
  'study.pace.v1', // Books, pathways and courses with an end date, managed on the Statistics page (KEY-528).
  'library.seriesParts.v1', // How many parts each series has, said in the series itself (KEY-529).
  'study.memorise.v1', // Memorising plans, managed on the Statistics page and in the memorising window (KEY-532).
  'library.shelves.v1', // The library's saved shelves, managed in the library itself (KEY-517).
  'boards.migration.v1', // One-time idempotent study-board migration state and prompt dismissal (KEY-454).
  'baglib.statistics.prefs.v1', // The Statistics page's own layout choices, kept in the page's local storage and changed on the page itself.
  'baglib.bookScanner.vision', // The scanner's last "Read covers with Gemini" choice, made on the scanner screen itself (KEY-629).
  'baglib.feed.subjectFilter.v1', // Last selected Feed subject chip, remembered on the Feed screen itself (KEY-662).
  '__baglib_workspace_contexts__', // Not a setting: the global slot that keeps the workspace React contexts across hot reloads.
]);

test('every registered setting key appears in the settings directory', () => {
  const registered = new Set<string>();
  for (const owner of sources(path.resolve('src'))) {
    const code = fs.readFileSync(path.resolve(owner), 'utf8');
    for (const match of code.matchAll(/\b([A-Z][A-Z_]*(?:KEY|SETTING|STATE|CONFIG|SALT|HASH)|SETTING_[A-Z_]+)\s*=\s*['"]([^'"]+)['"]/g)) {
      if (!match[1].startsWith('DEFAULT_') && !operational.has(match[2])) registered.add(match[2]);
    }
  }
  // Preferences registered as literal keys rather than constants.
  for (const key of ['baglib-lang', 'baglib-theme', 'library_view_preferences', 'undo.scope.v1', 'knowledge.questions.enabled', 'dashboard.study.preferences.v1', 'onboarding.v1']) registered.add(key);
  assert.ok(registered.size >= 25, 'owner scan must enumerate actual registrations');
  const directory = new Set(SETTINGS_DIRECTORY.flatMap(entry => [...entry.keys]));
  assert.deepEqual([...registered].filter(key => !directory.has(key)), []);
});
test('all ten groups have reachable entries and localized descriptions', () => {
  assert.equal(SETTINGS_GROUPS.length, 10);
  for (const group of SETTINGS_GROUPS) assert.ok(SETTINGS_DIRECTORY.some(entry => entry.group === group.id));
  for (const entry of SETTINGS_DIRECTORY) for (const language of ['ar', 'en'] as const) {
    assert.ok(translations[language][entry.label].trim());
    assert.ok(translations[language][entry.description].length > 20);
    assert.ok(entry.action);
  }
});
