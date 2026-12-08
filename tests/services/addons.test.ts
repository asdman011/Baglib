import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADDON_IDS,
  ADDON_KINDS,
  ADDONS,
  ADDONS_STATE_SETTING,
  NEVER_SWITCHABLE_IDS,
  addonDependents,
  addonForView,
  addonSpec,
  addonsByKind,
  applyAddonEnabled,
  defaultAddonsState,
  isAddonId,
  isCommandEnabledByAddons,
  isNavItemEnabledByAddons,
  isSearchScopeEnabledByAddons,
  isSettingEnabledByAddons,
  isViewEnabledByAddons,
  parseAddonsState,
  toAddonEnabledMap,
  toAddonStatusList,
  type AddonId,
} from '../../src/shared/addons';
import { FEATURES, FEATURE_IDS } from '../../src/shared/features';
import { GLOBAL_SEARCH_BASE_ORDER } from '../../src/shared/global-search';
import { WORKSPACE_VIEWS } from '../../src/shared/workspace-tabs';
import { AddonStateService } from '../../src/main/services/addons';
import {
  NAV_ITEMS,
  NEW_OBJECT_ACTIONS,
  filterNavGroups,
  filterNewObjectActions,
  navItemAvailable,
} from '../../src/renderer/components/layout/nav-model';
import {
  buildAppCommands,
  searchAppCommands,
} from '../../src/renderer/components/layout/command-items';
import {
  SETTINGS_DIRECTORY,
  filterSettingsDirectory,
  searchSettings,
} from '../../src/renderer/components/layout/settings-directory-model';
import { translations, type TranslationKey } from '../../src/renderer/translations';

function createMemorySettings() {
  const store = new Map<string, unknown>();
  return {
    store,
    get<T = unknown>(key: string, defaultValue?: T): T | undefined {
      return store.has(key) ? (store.get(key) as T) : defaultValue;
    },
    set<T = unknown>(key: string, value: T): void {
      store.set(key, value);
    },
  };
}

test('KEY-587: manifest has unique ids, valid kinds, and all 7 FEATURES parts match', () => {
  const ids = ADDONS.map(a => a.id);
  assert.equal(new Set(ids).size, ADDONS.length, 'add-on ids must be unique');
  assert.deepEqual(ids, [...ADDON_IDS], 'ADDONS order matches ADDON_IDS');

  for (const kind of ADDON_KINDS) {
    assert.ok(addonsByKind(kind).length > 0, `kind "${kind}" must have at least one add-on`);
  }

  // Exact mapping of the 7 existing downloadable parts
  const expectedPartKinds: Record<typeof FEATURE_IDS[number], string> = {
    quran: 'data',
    sunnah: 'data',
    poetry: 'data',
    pdfTools: 'engine',
    ocr: 'engine',
    transcription: 'engine',
    researchEditor: 'feature',
  };

  for (const feature of FEATURES) {
    const entry = addonSpec(feature.id);
    assert.ok(entry, `manifest must include feature "${feature.id}"`);
    assert.equal(entry.kind, expectedPartKinds[feature.id]);
    assert.equal(entry.featureId, feature.id);
    assert.deepEqual(entry.parts, feature.parts);
    assert.equal(entry.probe, feature.probe);
    assert.equal(entry.megabytes, feature.megabytes);
    assert.equal(entry.skipKey, feature.skipKey);
  }

  // All entries default to enabled today so nothing changes for existing users
  for (const addon of ADDONS) {
    assert.equal(addon.defaultEnabled, true, `${addon.id} must default to enabled`);
  }

  // Declared dependency check (enforcement is A4; UI shows "Needed by" in A1)
  assert.ok(addonSpec('ocr')!.requires.includes('pdfTools'));
  assert.ok(addonDependents('pdfTools').some(dep => dep.id === 'ocr'));
  for (const addon of ADDONS) {
    for (const req of addon.requires) {
      assert.ok(isAddonId(req), `${addon.id}.requires contains unknown id "${req}"`);
      assert.notEqual(req, addon.id, `${addon.id} must not require itself`);
    }
  }
});

test('KEY-587: every contributes id exists in nav/command/settings/search/view models and translations exist', () => {
  const validNavIds = new Set(Object.keys(NAV_ITEMS));
  const validNewObjectIds = new Set(NEW_OBJECT_ACTIONS.map(a => a.id));
  const validCommandIds = new Set(buildAppCommands(true).map(c => c.id));
  const validSettingIds = new Set(SETTINGS_DIRECTORY.map(s => s.id));
  const validSearchScopes = new Set<string>(GLOBAL_SEARCH_BASE_ORDER);
  const validViews = new Set<string>(WORKSPACE_VIEWS);

  for (const addon of ADDONS) {
    for (const navId of addon.contributes.navItems ?? []) {
      assert.ok(validNavIds.has(navId), `${addon.id} contributes unknown navItem "${navId}"`);
    }
    for (const actionId of addon.contributes.newObjectActions ?? []) {
      assert.ok(validNewObjectIds.has(actionId), `${addon.id} contributes unknown newObjectAction "${actionId}"`);
    }
    for (const cmdId of addon.contributes.commands ?? []) {
      assert.ok(validCommandIds.has(cmdId), `${addon.id} contributes unknown command "${cmdId}"`);
    }
    for (const settingId of addon.contributes.settings ?? []) {
      assert.ok(validSettingIds.has(settingId), `${addon.id} contributes unknown setting "${settingId}"`);
    }
    for (const scope of addon.contributes.searchScopes ?? []) {
      assert.ok(validSearchScopes.has(scope), `${addon.id} contributes unknown searchScope "${scope}"`);
    }
    for (const view of addon.contributes.views ?? []) {
      assert.ok(validViews.has(view), `${addon.id} contributes unknown view "${view}"`);
    }
    for (const view of addon.rendererScreens ?? []) {
      assert.ok(validViews.has(view), `${addon.id} declares unknown rendererScreen "${view}"`);
    }

    const nameKey = addon.nameKey as TranslationKey;
    const descKey = addon.descriptionKey as TranslationKey;
    for (const lang of ['ar', 'en'] as const) {
      assert.ok(translations[lang][nameKey]?.trim(), `missing ${lang}.${nameKey}`);
      assert.ok(translations[lang][descKey]?.trim(), `missing ${lang}.${descKey}`);
    }
    assert.match(translations.ar[nameKey], /[\u0600-\u06ff]/u, `ar.${nameKey} must have Arabic text`);
    assert.match(translations.ar[descKey], /[\u0600-\u06ff]/u, `ar.${descKey} must have Arabic text`);
  }
});

test('KEY-587: never-switchable core ids are absent from manifest and contributions', () => {
  const addonIdSet = new Set<string>(ADDONS.map(a => a.id));
  const contributedViews = new Set<string>(ADDONS.flatMap(a => a.contributes.views ?? []));
  const contributedNav = new Set<string>(ADDONS.flatMap(a => a.contributes.navItems ?? []));
  const contributedSettings = new Set<string>(ADDONS.flatMap(a => a.contributes.settings ?? []));
  const contributedCommands = new Set<string>(ADDONS.flatMap(a => a.contributes.commands ?? []));
  const contributedScopes = new Set<string>(ADDONS.flatMap(a => a.contributes.searchScopes ?? []));

  for (const coreId of NEVER_SWITCHABLE_IDS) {
    assert.equal(addonIdSet.has(coreId), false, `core id "${coreId}" must not be in ADDONS`);
    assert.equal(contributedViews.has(coreId), false, `core view "${coreId}" must not be switchable`);
    assert.equal(contributedNav.has(coreId), false, `core nav "${coreId}" must not be switchable`);
    assert.equal(contributedSettings.has(coreId), false, `core setting "${coreId}" must not be switchable`);
    assert.equal(contributedCommands.has(`ws:${coreId}`), false, `core command "ws:${coreId}" must not be switchable`);
  }

  for (const coreScope of ['library', 'insideBooks', 'notes', 'settings', 'commands'] as const) {
    assert.equal(contributedScopes.has(coreScope), false, `core search scope "${coreScope}" must not be switchable`);
  }
});

test('KEY-587: state read, merge, defaults, unknown ids, and persistence service', () => {
  // Missing / invalid values resolve to defaults
  for (const raw of [undefined, null, 'bad', 42, [], { feed: 'bad', ghost: { enabled: false } }]) {
    const parsed = parseAddonsState(raw);
    for (const addon of ADDONS) {
      assert.equal(parsed[addon.id].enabled, addon.defaultEnabled);
    }
    assert.equal('ghost' in parsed, false);
  }

  // Partial state merges missing keys with defaults and ignores unknown ids
  const merged = parseAddonsState({
    feed: { enabled: false },
    ai: { enabled: false },
    library: { enabled: false },
    unknownAddon: { enabled: false },
  });
  assert.equal(merged.feed.enabled, false);
  assert.equal(merged.ai.enabled, false);
  assert.equal(merged.quran.enabled, true);
  assert.equal('library' in merged, false);
  assert.equal('unknownAddon' in merged, false);

  // applyAddonEnabled ignores unknown / core ids and non-boolean enabled values
  assert.equal(applyAddonEnabled(undefined, 'library', false).changed, false);
  assert.equal(applyAddonEnabled(undefined, 'unknown-xyz', false).changed, false);
  assert.equal(applyAddonEnabled(undefined, 'feed', 'false').changed, false);
  assert.equal(applyAddonEnabled(undefined, 'feed', true).changed, false);

  // AddonStateService persists under addons.state.v1 and notifies on real changes
  const repo = createMemorySettings();
  let notifications = 0;
  const service = new AddonStateService(repo, () => { notifications += 1; });

  assert.equal(service.list().length, ADDONS.length);
  assert.equal(service.isEnabled('feed'), true);

  // Turning off unknown or core id does nothing
  service.setEnabled('library', false);
  service.setEnabled('reader', false);
  service.setEnabled('notes', false);
  service.setEnabled('settings', false);
  service.setEnabled('features', false);
  service.setEnabled('not-real', false);
  assert.equal(notifications, 0);
  assert.equal(repo.store.has(ADDONS_STATE_SETTING), false);

  // Turning off Feed persists and fires onChanged
  const afterDisable = service.setEnabled('feed', false);
  assert.equal(notifications, 1);
  assert.equal(afterDisable.find(s => s.id === 'feed')?.enabled, false);
  assert.equal(service.isEnabled('feed'), false);

  // Setting same value again does not fire onChanged
  service.setEnabled('feed', false);
  assert.equal(notifications, 1);

  // Fresh service instance reads persisted state (simulates app restart)
  const restarted = new AddonStateService(repo);
  assert.equal(restarted.isEnabled('feed'), false);
  assert.equal(restarted.isEnabled('quran'), true);

  // Turning Feed back on works and notifies
  service.setEnabled('feed', true);
  assert.equal(notifications, 2);
  assert.equal(restarted.isEnabled('feed'), true);
});

test('KEY-587: nav, new-object, command palette, settings directory, search, and view filtering', () => {
  // Turn off Feed
  const feedOff = { feed: false } as const;

  // Nav model
  assert.equal(navItemAvailable('feed', true, feedOff), false);
  assert.equal(navItemAvailable('library', true, feedOff), true);
  assert.equal(isNavItemEnabledByAddons('feed', feedOff), false);
  const libGroup = filterNavGroups(true, feedOff).find(g => g.id === 'library');
  assert.ok(libGroup);
  assert.equal(libGroup.itemIds.includes('feed'), false);
  assert.equal(libGroup.itemIds.includes('library'), true);

  // Command palette
  assert.equal(isCommandEnabledByAddons('ws:feed', feedOff), false);
  assert.equal(buildAppCommands(true, feedOff).some(c => c.id === 'ws:feed'), false);
  assert.equal(searchAppCommands('Feed', true, 'en', feedOff).some(m => m.def.id === 'ws:feed'), false);
  assert.equal(searchAppCommands('الرافد', true, 'ar', feedOff).some(m => m.def.id === 'ws:feed'), false);
  assert.equal(buildAppCommands(true, feedOff).some(c => c.id === 'ws:library'), true);

  // Settings directory
  assert.equal(isSettingEnabledByAddons('rss', feedOff), false);
  assert.equal(filterSettingsDirectory(feedOff).some(s => s.id === 'rss'), false);
  assert.equal(searchSettings('rss', feedOff).some(s => s.id === 'rss'), false);
  assert.equal(filterSettingsDirectory(feedOff).some(s => s.id === 'features'), true);

  // Search scope & view guard
  assert.equal(isSearchScopeEnabledByAddons('feed', feedOff), false);
  assert.equal(addonForView('feed')?.id, 'feed');
  assert.equal(isViewEnabledByAddons('feed', feedOff), false);

  // Turn off EVERY switchable add-on: core surfaces must remain visible
  const allOff = Object.fromEntries(ADDONS.map(a => [a.id, false])) as Record<AddonId, boolean>;
  assert.equal(navItemAvailable('library', true, allOff), true);
  assert.equal(navItemAvailable('notes', true, allOff), true);
  assert.equal(navItemAvailable('settings', true, allOff), true);
  assert.equal(isViewEnabledByAddons('library', allOff), true);
  assert.equal(isViewEnabledByAddons('reader', allOff), true);
  assert.equal(isViewEnabledByAddons('notes', allOff), true);
  assert.equal(isViewEnabledByAddons('settings', allOff), true);
  assert.equal(filterSettingsDirectory(allOff).some(s => s.id === 'features'), true);
  assert.equal(filterSettingsDirectory(allOff).some(s => s.id === 'ai'), false);
  assert.equal(filterSettingsDirectory(allOff).some(s => s.id === 'prayer'), false);
  assert.equal(filterSettingsDirectory(allOff).some(s => s.id === 'sync'), false);
  assert.equal(filterSettingsDirectory(allOff).some(s => s.id === 'browserExtensions'), false);
  assert.equal(filterNewObjectActions(allOff).length, NEW_OBJECT_ACTIONS.length);

  // Status list <-> enabled map roundtrip
  const statuses = toAddonStatusList(defaultAddonsState());
  const map = toAddonEnabledMap(statuses);
  assert.equal(map.feed, true);
  assert.equal(map.quran, true);
});
