import { movePin, parsePins, togglePin } from '../../src/shared/nav-pins';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NAV_GROUPS,
  NAV_ITEMS,
  NEW_OBJECT_ACTIONS,
} from '../../src/renderer/components/layout/nav-model';
import { translations } from '../../src/renderer/translations';
import { PANELS } from '../../src/renderer/components/layout/panel-resize-model';

test('Nav Model: Groups Structure & Items', () => {
  // KEY-806: Pathways is under Home, Coursera is inside Pathways and finding books is inside Add books, so there is no Research group.
  const groupIds = NAV_GROUPS.map((g) => g.id);
  assert.deepEqual(groupIds, ['home', 'library', 'notes', 'islamic']);

  // Check each group's constituent items
  const home = NAV_GROUPS.find((g) => g.id === 'home');
  assert.ok(home);
  assert.deepEqual(home.itemIds, ['dashboard', 'planner', 'pathways', 'statistics']);

  const library = NAV_GROUPS.find((g) => g.id === 'library');
  assert.ok(library);
  assert.deepEqual(library.itemIds, ['library', 'feed', 'categories', 'lectures']);

  const notes = NAV_GROUPS.find((g) => g.id === 'notes');
  assert.ok(notes);
  assert.deepEqual(notes.itemIds, ['notes-editor', 'notes', 'notes-boards', 'notes-cards']);

  const listed = NAV_GROUPS.flatMap((g) => g.itemIds);
  assert.ok(!listed.includes('coursera') && !listed.includes('search'));

  const islamic = NAV_GROUPS.find((g) => g.id === 'islamic');
  assert.ok(islamic);
  assert.deepEqual(islamic.itemIds, ['quran', 'sunnah', 'bayan']);
});

test('Nav Model: Bottom Pinned Actions', () => {
  assert.ok(NAV_ITEMS.settings, 'settings must be defined in NAV_ITEMS');
  assert.equal(NAV_ITEMS.settings.viewMode, 'settings');
  assert.equal(NAV_ITEMS.settings.actionType, 'view');

  assert.ok(NAV_ITEMS.support, 'support must be defined in NAV_ITEMS');
  assert.equal(NAV_ITEMS.support.actionType, 'support');
});

test('Nav Model: New Object Menu Actions (D3)', () => {
  const actionIds = NEW_OBJECT_ACTIONS.map((a) => a.id);
  assert.deepEqual(actionIds, [
    'import-book',
    'add-physical-book',
    'new-note',
    'new-card',
    'new-task',
    'new-research',
  ]);

  for (const action of NEW_OBJECT_ACTIONS) {
    assert.ok(action.labelKey in translations.ar, `Missing ar translation for ${action.labelKey}`);
    assert.ok(action.labelKey in translations.en, `Missing en translation for ${action.labelKey}`);
    assert.ok(action.icon, `Missing icon for action ${action.id}`);
  }
});

test('Nav Model: Bilingual Translations Parity for All Keys', () => {
  const allNavKeys = [
    'brandSubtitle',
    'newObjectButton',
    'newObjectMenuTitle',
    'newObjectImportBook',
    'newObjectAddPhysical',
    'newObjectNewNote',
    'newObjectNewCard',
    'newObjectNewTask',
    'newObjectNewResearch',
    'navHomeGroup',
    'navLibraryGroup',
    'navNotesGroup',
    'navIslamicGroup',
    'navNotesLog',
    'navNotesBoards',
    'navNotesCards',
    'navDiscoveryHub',
    'navSupport',
    'supportSheetTitle',
    'supportSheetDesc',
    'supportVersion',
    'supportDataLocation',
    'supportEnvironment',
    'supportLocalFirstPromise',
    'breadcrumbSystem',
    'mobileNavClose',
  ] as const;

  for (const key of allNavKeys) {
    assert.ok(translations.ar[key], `translations.ar must have key ${key}`);
    assert.ok(translations.en[key], `translations.en must have key ${key}`);
    assert.ok(translations.ar[key].length > 0, `translations.ar[${key}] must not be empty`);
    assert.ok(translations.en[key].length > 0, `translations.en[${key}] must not be empty`);
  }
});

test('PanelResizer: Feed sidebar and stream panes are registered with valid constraints', () => {
  const feedSidebar = PANELS.find((p) => p.id === 'feed-sidebar');
  const feedStream = PANELS.find((p) => p.id === 'feed-stream');
  assert.ok(feedSidebar);
  assert.equal(feedSidebar.selector, '[data-feed-sidebar-pane]');
  assert.equal(feedSidebar.edge, 'end');
  assert.ok(feedStream);
  assert.equal(feedStream.selector, '[data-feed-stream-pane]');
  assert.equal(feedStream.edge, 'end');
});

test('Pinned places (KEY-801): the usual five, nothing twice or unknown, seven at most, and an empty list stays empty', () => {
  const known = (id: string) => id in NAV_ITEMS;
  assert.deepEqual(parsePins(undefined, known), ['dashboard', 'library', 'quran', 'notes', 'notes-cards']);
  assert.deepEqual(parsePins([], known), []);
  assert.deepEqual(parsePins(['feed', 'feed', 'gone', 7, 'planner'], known), ['feed', 'planner']);
  const seven = Object.keys(NAV_ITEMS).slice(0, 7);
  assert.deepEqual(togglePin(seven, 'sunnah-extra'), seven);
  assert.deepEqual(togglePin(['feed', 'planner'], 'feed'), ['planner']);
  assert.deepEqual(movePin(['a', 'b', 'c'], 'c', -1), ['a', 'c', 'b']);
  assert.deepEqual(movePin(['a', 'b'], 'a', -1), ['a', 'b']);
});
