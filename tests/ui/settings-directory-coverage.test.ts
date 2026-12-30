import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SETTINGS_DIRECTORY,
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
  SETTINGS_SIDEBAR_GROUPS,
  resolveSettingsTarget,
  searchSettings,
  visibleSettingsSections,
} from '../../src/renderer/components/layout/settings-directory-model';
import { ADDONS, type AddonId } from '../../src/shared/addons';
import { translations } from '../../src/renderer/translations';

// Read registered preference keys from their existing owners. Content records, caches,
// credentials derived by app-lock, and per-document drafts are operational data.
const sources = (directory: string): string[] => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
  const full = path.join(directory, entry.name);
  if (entry.isDirectory()) return ['.next', 'out', 'node_modules'].includes(entry.name) ? [] : sources(full);
  return /\.tsx?$/.test(entry.name) && entry.name !== 'translations.ts' ? [full] : [];
});
const operational = new Set(['baglib.layout.fullScreenHint.v1', 'baglib.statistics.open-place', 'notes.folders.v1', 'srs.customStudyDeck.v1', 'baglib.panel-widths.v1', 
  'quran.bookmarks.v1', // The reader's bookmarks in the Mushaf and the khatmahs' colours, made and changed on the Quran screen (KEY-817).
  'quran.recite.v1', // How recitation was repeated and its speed, chosen in the player (KEY-817).
  'quran.view.v1', // How the Quran screen was left: its side list, page size, themes and book, all chosen on the screen (KEY-814).
  'navigation.pins.v1', // The pinned places, chosen in the menu and moved in the top bar (KEY-801).
  'planner.groups.v1', // User-authored group names and display ordering, managed in Tasks (KEY-341).
  'planner.reminder-delivery.v1', // Durable per-task notification delivery ledger (KEY-341).
  'athan.mawaqit.cache.v1', // Cached mosque response.
  'companion.widget.position.v1', // Where the companion desktop overlay was last dragged (KEY-464).
  'planner.sort.v1', // Each planner list's Sort by choice, chosen in the list menu (KEY-469).
  'planner.completedCollapsed.v1', // Per-list collapsed state of the Completed (N) section (KEY-478).
  'quran.readingMode.v1', // Last reading view (KEY-487), changed by the switch in the Quran reader header.
  'modesty.books.v1', // Per-book picture-filter choice, switched in the reader's menu (KEY-654).
  'modesty.lectures.v1', // Picture filter on lectures, switched in the Lectures ⋯ menu (KEY-732).
  'planner.mini.position.v1', // Where the planner's small window was last dragged (KEY-469).
  'today.bookOrder.v1', // Order of the books on Today, changed with the arrows beside each book (KEY-646).
  'today.courseOrder.v1', // Order of the courses on Today, changed with the arrows in the course list (KEY-720).
  'today.coursePictures.v1', // Pictures chosen for lecture series and pathways, set with Choose picture on their screens (KEY-724).
  'search.window.position.v1', // Last position and size of the standalone global search window (KEY-581).
  'search.indexedIdsCache.v1', // Cached set of indexed FTS book IDs keyed on docsize/structure (KEY-691).
  'settings.window.position.v1', // Last position and size of the standalone Settings window (KEY-679).
  'search.window.alwaysOnTop.v1', // Keep-on-top toggle state of the standalone global search window (KEY-581).
  'baglib:pending-reader-ocr', // One-shot sessionStorage handoff to open the reader OCR panel from the unsearched-books list (KEY-582).
  'baglib-planner-timer-running', // The planner mini window's running timer, kept on this device while it runs (KEY-469).
  'app_lock:pin_hash', 'app_lock:pin_salt', // Derived secrets owned by the lock editor.
  'courses.coursera.notes.v1', // Where each Coursera note came from.
  'courses.coursera.v1', // Catalog snapshot.
  'pathways.templates.v1', // User-authored templates.
  'media.lecture-subtitles.v1', // Per-lecture subtitle paths, selected inside the player (KEY-343).
  'media.lecture-corrections.v1', // Sentences of a lecture's text that were corrected, changed in the lecture itself (KEY-956).
  'media.lecture-durations.v1', // How long each lecture is, read from its file; not a choice (KEY-823).
  'media.lecture-links.v1', // Per-lecture linked book choice, selected inside the player (KEY-502).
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
  'baglib:last-note-id', // Last note a passage was added to, shown first the next time in "Add to a note" (KEY-836).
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
  'study.memorise.v1', // Memorising plans, managed on the Statistics page and in the memorising window (KEY-532).
  'library.shelves.v1', // The library's saved shelves, managed in the library itself (KEY-517).
  'library.importFolderTags.v1', // Last "Add folder names as tags" choice remembered in the import wizard (KEY-694).
  'notes.export.canvas.v1', // Last "Also export the canvas" choice, remembered in the notes export dialogs (KEY-736).
  'boards.migration.v1', // One-time idempotent study-board migration state and prompt dismissal (KEY-454).
  'baglib.statistics.prefs.v1', // The Statistics page's own layout choices, kept in the page's local storage and changed on the page itself.
  'bookScanner.choices', // The choices on the first screen of Physical books, made there and kept for next time (KEY-854).
  'bookScanner.photoSearchKey', // The encrypted key for looking up a cover by its photo, kept in the metadata sources window (KEY-854).
  'baglib.feed.subjectFilter.v1', // Last selected Feed subject chip, remembered on the Feed screen itself (KEY-662).
  'baglib.transcribe-speed.v1', // How fast this computer wrote down the last lecture, only for the time told in the question (LEC-02).
  'baglib.lectures.folded.v1', // Series folded under their title, folded and opened on the lectures page itself (KEY-831).
  'baglib.reader.marker.v1', // The highlighter's opacity, thickness and fitting, changed with the colour button of the dock (KEY-822, KEY-830).
  'baglib.reader.toolDock.v1', // The reader's floating tool dock: its tools, place, fading and hiding, changed on the dock itself (KEY-749).
  'baglib.layout.tabsPinned.v1', // Whether the tabs bar stays shown, changed with the buttons on the tabs bar and the titlebar (KEY-751).
  'pathways.sourcesRead.v1', // Research sources marked read by hand, changed on each source in the pathway itself (KEY-754).
  'baglib:pathway-sources-folded', // Whether a pathway's sources are folded to the strip, chosen with the button on the column itself (KEY-853).
  'online-search.off', // Places left out of the online search, chosen in the search window itself (KEY-852).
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

test('KEY-679: every settings entry maps to exactly one sidebar section and add-on rules hide disabled sections', () => {
  const sidebarGroupIds = new Set(SETTINGS_SIDEBAR_GROUPS.map(g => g.id));
  const sectionIds = new Set(SETTINGS_SECTIONS.map(s => s.id));
  assert.equal(sectionIds.size, SETTINGS_SECTIONS.length, 'section ids must be unique');

  for (const section of SETTINGS_SECTIONS) {
    assert.ok(sidebarGroupIds.has(section.sidebarGroup), `${section.id} must belong to a valid sidebar group`);
    for (const language of ['ar', 'en'] as const) {
      assert.ok(translations[language][section.label].trim(), `${section.id} missing ${language} label`);
    }
    assert.ok(
      SETTINGS_DIRECTORY.some(entry => entry.section === section.id),
      `section ${section.id} must have at least one entry`
    );
  }

  for (const entry of SETTINGS_DIRECTORY) {
    const matches = SETTINGS_SECTIONS.filter(s => s.id === entry.section);
    assert.equal(matches.length, 1, `entry ${entry.id} must appear in exactly one section`);
    assert.ok(searchSettings(translations.en[entry.label]).some(e => e.id === entry.id), `search must find ${entry.id} in en`);
    assert.ok(searchSettings(translations.ar[entry.label]).some(e => e.id === entry.id), `search must find ${entry.id} in ar`);
  }

  // Disabling an add-on hides its sidebar section
  const allOn = Object.fromEntries(ADDONS.map(a => [a.id, true])) as Record<AddonId, boolean>;
  assert.ok(visibleSettingsSections(allOn).some(s => s.id === 'feed'));
  assert.ok(visibleSettingsSections(allOn).some(s => s.id === 'quran'));
  assert.ok(visibleSettingsSections(allOn).some(s => s.id === 'sunnah'));
  assert.ok(visibleSettingsSections(allOn).some(s => s.id === 'prayer'));

  assert.equal(visibleSettingsSections({ ...allOn, feed: false }).some(s => s.id === 'feed'), false);
  assert.equal(visibleSettingsSections({ ...allOn, quran: false }).some(s => s.id === 'quran'), false);
  assert.equal(visibleSettingsSections({ ...allOn, sunnah: false }).some(s => s.id === 'sunnah'), false);
  assert.equal(visibleSettingsSections({ ...allOn, athan: false }).some(s => s.id === 'prayer'), false);

  // Target resolution falls back cleanly when a section's add-on is off
  assert.equal(resolveSettingsTarget({ section: 'feed' }, { ...allOn, feed: false }).section, 'general');
  assert.equal(resolveSettingsTarget({ panel: 'modestyFilter' }, allOn).section, 'general');
  assert.equal(resolveSettingsTarget({ panel: 'saving' }, allOn).section, 'reader');
});
