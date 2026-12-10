import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  ADDONS,
  ADDON_REQUIRED_BY_ERROR,
  FEATURE_REQUIRED_BY_ERROR,
  UNKNOWN_ADDON_ERROR,
  AddonRequiredByError,
  FeatureRequiredByError,
  UnknownAddonError,
  enabledDependents,
  enabledFeatureDependents,
  missingRequirements,
  parseAddonRequiredByError,
  parseFeatureRequiredByError,
  planDisable,
  planEnable,
  type AddonDependencyNode,
  type AddonId,
} from '../../src/shared/addons';
import { AddonStateService } from '../../src/main/services/addons';
import { FeatureService, featuresDirectory, unpackZip } from '../../src/main/services/features';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { SqliteSettingsRepository } from '../../src/main/database/repositories/settings.repository';
import { StudyPlannerRepository } from '../../src/main/database/repositories/study-planner.repository';
import { KhatmahService } from '../../src/main/services/quran/khatmah';
import { FeedRepository, initFeedSchema } from '../../src/main/services/feed/feed-db';
import type { KhatmahBinding, KhatmahConfig } from '../../src/shared/types/khatmah';
import { translations, type TranslationKey } from '../../src/renderer/translations';

function createTrackedSettings() {
  const store = new Map<string, unknown>();
  let writes = 0;
  return {
    store,
    get writes() {
      return writes;
    },
    get<T = unknown>(key: string, defaultValue?: T): T | undefined {
      return store.has(key) ? (store.get(key) as T) : defaultValue;
    },
    set<T = unknown>(key: string, value: T): void {
      writes += 1;
      store.set(key, value);
    },
  };
}

test('KEY-590: pure dependency rules handle real manifest, transitive chains, diamonds, cycles, and unknown ids', () => {
  // Real manifest: ocr requires pdfTools
  assert.deepEqual(missingRequirements('ocr', { pdfTools: false, ocr: false }), ['pdfTools']);
  assert.deepEqual(missingRequirements('ocr', { pdfTools: true, ocr: false }), []);
  assert.deepEqual(planEnable('ocr', { pdfTools: false, ocr: false }), ['pdfTools', 'ocr']);
  assert.deepEqual(enabledDependents('pdfTools', { pdfTools: true, ocr: true }), ['ocr']);
  assert.deepEqual(enabledDependents('pdfTools', { pdfTools: true, ocr: false }), []);
  assert.deepEqual(planDisable('pdfTools', { pdfTools: true, ocr: true }), ['ocr', 'pdfTools']);

  // Accepts AddonsResolvedState and AddonStatus[] forms
  assert.deepEqual(
    missingRequirements('ocr', { pdfTools: { enabled: false }, ocr: { enabled: false } }),
    ['pdfTools']
  );
  assert.deepEqual(
    enabledDependents('pdfTools', [
      { id: 'pdfTools', enabled: true },
      { id: 'ocr', enabled: true },
    ]),
    ['ocr']
  );

  // Transitive chain: scanner -> ocr -> pdfTools -> coreLib
  const chain: AddonDependencyNode[] = [
    { id: 'coreLib', requires: [], defaultEnabled: true },
    { id: 'pdfTools', requires: ['coreLib'], defaultEnabled: true },
    { id: 'ocr', requires: ['pdfTools'], defaultEnabled: true },
    { id: 'scanner', requires: ['ocr'], defaultEnabled: true },
  ];
  const allOff = { coreLib: false, pdfTools: false, ocr: false, scanner: false };
  assert.deepEqual(missingRequirements('scanner', allOff, chain), ['coreLib', 'pdfTools', 'ocr']);
  assert.deepEqual(planEnable('scanner', allOff, chain), ['coreLib', 'pdfTools', 'ocr', 'scanner']);

  // Transitive gap when middle node is already on
  const partialState = { coreLib: false, pdfTools: true, ocr: false, scanner: false };
  assert.deepEqual(missingRequirements('scanner', partialState, chain), ['coreLib', 'ocr']);
  assert.deepEqual(planEnable('scanner', partialState, chain), ['coreLib', 'ocr', 'scanner']);

  // Transitive dependents when disabling root
  const allOn = { coreLib: true, pdfTools: true, ocr: true, scanner: true };
  assert.deepEqual(enabledDependents('coreLib', allOn, chain), ['scanner', 'ocr', 'pdfTools']);
  assert.deepEqual(planDisable('coreLib', allOn, chain), ['scanner', 'ocr', 'pdfTools', 'coreLib']);

  // Partial enabled dependents (scanner off, ocr on)
  assert.deepEqual(
    enabledDependents('coreLib', { coreLib: true, pdfTools: true, ocr: true, scanner: false }, chain),
    ['ocr', 'pdfTools']
  );

  // Diamond graph: d -> [b, c], b -> [a], c -> [a] (no duplicates)
  const diamond: AddonDependencyNode[] = [
    { id: 'a', requires: [] },
    { id: 'b', requires: ['a'] },
    { id: 'c', requires: ['a'] },
    { id: 'd', requires: ['b', 'c'] },
  ];
  assert.deepEqual(missingRequirements('d', { a: false, b: false, c: false, d: false }, diamond), ['a', 'b', 'c']);
  assert.deepEqual(enabledDependents('a', { a: true, b: true, c: true, d: true }, diamond), ['d', 'b', 'c']);

  // Cycle safety: 2-cycle, 3-cycle, self-loop
  const cyclic: AddonDependencyNode[] = [
    { id: 'x', requires: ['y'] },
    { id: 'y', requires: ['z'] },
    { id: 'z', requires: ['x'] },
    { id: 'self', requires: ['self'] },
  ];
  assert.deepEqual(
    new Set(missingRequirements('x', { x: false, y: false, z: false, self: false }, cyclic)),
    new Set(['y', 'z'])
  );
  assert.deepEqual(
    new Set(planEnable('x', { x: false, y: false, z: false, self: false }, cyclic)),
    new Set(['x', 'y', 'z'])
  );
  assert.deepEqual(
    new Set(enabledDependents('x', { x: true, y: true, z: true, self: true }, cyclic)),
    new Set(['y', 'z'])
  );
  assert.deepEqual(
    new Set(planDisable('x', { x: true, y: true, z: true, self: true }, cyclic)),
    new Set(['x', 'y', 'z'])
  );
  assert.deepEqual(missingRequirements('self', { self: false }, cyclic), []);
  assert.deepEqual(enabledDependents('self', { self: true }, cyclic), []);

  // Unknown and core ids rejected
  for (const badId of ['library', 'reader', 'notes', 'settings', 'not-an-addon', ''] as unknown as AddonId[]) {
    assert.throws(
      () => missingRequirements(badId, {}),
      (error: unknown) => error instanceof UnknownAddonError && error.code === UNKNOWN_ADDON_ERROR
    );
    assert.throws(
      () => enabledDependents(badId, {}),
      (error: unknown) => error instanceof UnknownAddonError && error.code === UNKNOWN_ADDON_ERROR
    );
    assert.throws(
      () => planEnable(badId, {}),
      (error: unknown) => error instanceof UnknownAddonError && error.code === UNKNOWN_ADDON_ERROR
    );
    assert.throws(
      () => planDisable(badId, {}),
      (error: unknown) => error instanceof UnknownAddonError && error.code === UNKNOWN_ADDON_ERROR
    );
  }
});

test('KEY-590: AddonStateService enforces requirements on enable, refuses unsafe disable, and cascades in one write', () => {
  const settings = createTrackedSettings();
  let notifications = 0;
  const service = new AddonStateService(settings, () => {
    notifications += 1;
  });

  // Default: both pdfTools and ocr are enabled. Disabling pdfTools without cascade is refused.
  assert.throws(
    () => service.setEnabled('pdfTools', false),
    (error: unknown) =>
      error instanceof AddonRequiredByError &&
      error.code === ADDON_REQUIRED_BY_ERROR &&
      error.addonId === 'pdfTools' &&
      error.dependents.length === 1 &&
      error.dependents[0] === 'ocr'
  );
  assert.equal(settings.writes, 0, 'refused disable must not write settings');
  assert.equal(notifications, 0, 'refused disable must not notify');
  assert.equal(service.isEnabled('pdfTools'), true);
  assert.equal(service.isEnabled('ocr'), true);

  // Cascade disable turns both off in ONE write and ONE notification
  const afterCascade = service.setEnabled('pdfTools', false, { cascade: true });
  assert.equal(settings.writes, 1, 'cascade disable must be a single write');
  assert.equal(notifications, 1, 'cascade disable must fire onChanged once');
  assert.equal(afterCascade.length, ADDONS.length);
  assert.equal(afterCascade.find(s => s.id === 'pdfTools')?.enabled, false);
  assert.equal(afterCascade.find(s => s.id === 'ocr')?.enabled, false);

  // Turning ocr back on automatically turns pdfTools on in ONE write
  const afterEnable = service.setEnabled('ocr', true);
  assert.equal(settings.writes, 2, 'enable with missing requirement must be a single write');
  assert.equal(notifications, 2, 'enable with missing requirement must fire onChanged once');
  assert.equal(afterEnable.find(s => s.id === 'pdfTools')?.enabled, true);
  assert.equal(afterEnable.find(s => s.id === 'ocr')?.enabled, true);

  // Turning ocr off first allows turning pdfTools off without cascade
  service.setEnabled('ocr', false);
  const afterSeparateDisable = service.setEnabled('pdfTools', false);
  assert.equal(afterSeparateDisable.find(s => s.id === 'pdfTools')?.enabled, false);
  assert.equal(afterSeparateDisable.find(s => s.id === 'ocr')?.enabled, false);

  // Error parsers decode both class instances and Electron IPC wrapped strings
  const addonErr = new AddonRequiredByError('pdfTools', ['ocr']);
  assert.deepEqual(parseAddonRequiredByError(addonErr), {
    code: ADDON_REQUIRED_BY_ERROR,
    addonId: 'pdfTools',
    dependents: ['ocr'],
  });
  assert.deepEqual(
    parseAddonRequiredByError(
      new Error("Error invoking remote method 'addons:set-enabled': AddonRequiredByError: addon-required-by:pdfTools:ocr")
    ),
    {
      code: ADDON_REQUIRED_BY_ERROR,
      addonId: 'pdfTools',
      dependents: ['ocr'],
    }
  );
  const featErr = new FeatureRequiredByError('pdfTools', ['ocr']);
  assert.deepEqual(parseFeatureRequiredByError(featErr), {
    code: FEATURE_REQUIRED_BY_ERROR,
    featureId: 'pdfTools',
    dependents: ['ocr'],
  });
  assert.deepEqual(
    parseFeatureRequiredByError(
      new Error("Error invoking remote method 'features:remove': FeatureRequiredByError: feature-required-by:pdfTools:ocr")
    ),
    {
      code: FEATURE_REQUIRED_BY_ERROR,
      featureId: 'pdfTools',
      dependents: ['ocr'],
    }
  );
  assert.equal(parseAddonRequiredByError(new Error('unrelated')), null);
  assert.equal(parseFeatureRequiredByError(new Error('unrelated')), null);
});

test('KEY-590: FeatureService.remove refuses needed parts, turning off never deletes files, and removing allowed parts only touches <profile>/features', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-key590-features-'));
  try {
    const profileDir = path.join(root, 'profile');
    const featuresRoot = featuresDirectory(profileDir);
    const pdfPythonFile = path.join(featuresRoot, 'pdf-engine', 'python', 'python.exe');
    const ocrBinFile = path.join(featuresRoot, 'pdf-engine', 'tesseract', 'tesseract.exe');
    fs.mkdirSync(path.dirname(pdfPythonFile), { recursive: true });
    fs.mkdirSync(path.dirname(ocrBinFile), { recursive: true });
    fs.writeFileSync(pdfPythonFile, 'python-binary');
    fs.writeFileSync(ocrBinFile, 'tesseract-binary');

    const settings = createTrackedSettings();
    const addonState = new AddonStateService(settings);
    let featureChangedCount = 0;

    const features = new FeatureService(
      { packaged: true, resourcesPath: path.join(root, 'resources'), userData: profileDir, appPath: root },
      {
        offer: () => undefined,
        video: () => null,
        inUse: () => false,
        requiredBy: id => enabledFeatureDependents(id, addonState.getState()),
        fetch,
        changed: () => {
          featureChangedCount += 1;
        },
        unpack: unpackZip,
        freeBytes: async () => 1e12,
      }
    );

    // 1. Both pdfTools and ocr are enabled -> removing pdfTools is refused!
    await assert.rejects(
      features.remove('pdfTools'),
      (error: unknown) =>
        error instanceof FeatureRequiredByError &&
        error.code === FEATURE_REQUIRED_BY_ERROR &&
        error.featureId === 'pdfTools' &&
        error.dependents.length === 1 &&
        error.dependents[0] === 'ocr'
    );
    assert.equal(fs.existsSync(pdfPythonFile), true, 'refused removal must keep pdfTools files');
    assert.equal(fs.existsSync(ocrBinFile), true, 'refused removal must keep ocr files');
    assert.equal(fs.existsSync(path.join(featuresRoot, '.remove.json')), false, 'must not schedule deferred removal');
    assert.equal(featureChangedCount, 0, 'refused removal must not emit features:changed');

    // 2. Turning off ocr (or cascading pdfTools off) NEVER removes files on disk
    addonState.setEnabled('ocr', false);
    assert.equal(fs.existsSync(ocrBinFile), true, 'turning off ocr must not delete ocr files');
    assert.equal(fs.existsSync(pdfPythonFile), true, 'turning off ocr must not delete pdfTools files');

    // 3. Now that ocr is off, removing pdfTools succeeds and leaves ocr's own folder untouched
    await features.remove('pdfTools');
    assert.equal(fs.existsSync(pdfPythonFile), false, 'allowed removal deletes pdfTools part under features/');
    assert.equal(fs.existsSync(ocrBinFile), true, 'removing pdfTools must not delete ocr tesseract part');
    assert.equal(featureChangedCount, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('KEY-590: data-kept guarantee — turning add-ons off/on and removing parts preserves Quran khatmah plans, feed subscriptions, and study-planner items', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-key590-data-kept-'));
  const profileDir = path.join(root, 'profile');
  const partitionsDir = path.join(profileDir, 'partitions');
  fs.mkdirSync(partitionsDir, { recursive: true });

  const mainDbPath = path.join(profileDir, 'baglib.sqlite');
  const feedDbPath = path.join(partitionsDir, 'baglib_feed.sqlite');
  const mainDb = new Database(mainDbPath);
  const feedDb = new Database(feedDbPath);

  try {
    mainDb.pragma('foreign_keys = ON');
    runMigrations(mainDb, migrations);
    initFeedSchema(feedDb);

    const settings = new SqliteSettingsRepository(mainDb);
    const addonState = new AddonStateService(settings);
    const khatmah = new KhatmahService(settings, () => new Date('2026-12-10T08:00:00'));
    const planner = new StudyPlannerRepository(mainDb);
    const feedRepo = new FeedRepository(feedDb);

    // Seed user data across Quran khatmah, Feed subscriptions + items, and Study Planner
    const binding: KhatmahBinding = {
      script: 'uthmani',
      layout: 'qpc-v1',
      profile: 'hafs',
      adapted: false,
      totalPages: 604,
      juzPages: Array.from({ length: 30 }, (_, index) => (index ? index * 20 + 2 : 1)),
      juzEndPages: Array.from({ length: 30 }, (_, index) => (index === 29 ? 604 : (index + 1) * 20 + 1)),
    };
    const khatmahConfig: KhatmahConfig = {
      title: 'ختمة المراجعة — Review Khatmah',
      script: 'uthmani',
      layout: 'qpc-v1',
      startDate: '2026-12-01',
      mode: 'duration',
      durationDays: 30,
      targetDate: '2026-12-30',
      pagesPerSession: 4,
      sessionsPerDay: 5,
      juzPerDay: 1,
      automatic: false,
      reminder: { enabled: true, time: '07:00', language: 'ar' },
    };
    const createdPlans = khatmah.create(khatmahConfig, binding);
    assert.equal(createdPlans.length, 1);
    const planId = createdPlans[0].id;
    khatmah.mutate({
      action: 'mark',
      id: planId,
      script: 'uthmani',
      layout: 'qpc-v1',
      pages: [1, 2, 3],
      read: true,
    });

    const source = feedRepo.upsertSource({
      title: 'مجلة البحوث الإسلامية — Research Feed',
      url: 'https://example.org/journal',
      feedUrl: 'https://example.org/journal/rss.xml',
      sourceType: 'rss',
      domainPillar: 'islamic',
    });
    feedRepo.upsertItems(source.id, [
      {
        guid: 'entry-1',
        title: 'مقالة محفوظة — Saved Article',
        url: 'https://example.org/journal/1',
        summary: 'ملخص محفوظ لا يُحذف عند إيقاف الإضافة.',
      },
    ]);

    const task = planner.save({
      title: 'مراجعة أصول الفقه — Review Usul',
      description: 'مهمة دراسية محفوظة',
      status: 'open',
      startDate: '2026-12-10',
      dueDate: '2026-12-12',
      priority: 1,
      sortOrder: 0,
      references: [],
    });

    // Seed downloadable feature part files under <profile>/features/
    const quranProbe = path.join(featuresDirectory(profileDir), 'quran', 'QUL Developer Resources', 'pack.json');
    fs.mkdirSync(path.dirname(quranProbe), { recursive: true });
    fs.writeFileSync(quranProbe, '{"pack":"test"}');

    const features = new FeatureService(
      { packaged: true, resourcesPath: path.join(root, 'resources'), userData: profileDir, appPath: root },
      {
        offer: () => undefined,
        video: () => null,
        inUse: () => false,
        requiredBy: id => enabledFeatureDependents(id, addonState.getState()),
        fetch,
        changed: () => {},
        unpack: unpackZip,
        freeBytes: async () => 1e12,
      }
    );

    const beforeKhatmah = khatmah.list();
    const beforeFeedSources = feedRepo.listSources();
    const beforeFeedItems = feedRepo.listItems({ sourceId: source.id, limit: 20 });
    const beforeTasks = planner.list();

    // Turn off quran, feed, statistics, and pdfTools+ocr (cascade)
    addonState.setEnabled('quran', false);
    addonState.setEnabled('feed', false);
    addonState.setEnabled('statistics', false);
    addonState.setEnabled('pdfTools', false, { cascade: true });

    // Files under <profile>/features/ remain untouched on turn-off
    assert.equal(fs.existsSync(quranProbe), true, 'turning off quran must not delete its feature files');

    // Database rows remain untouched while add-ons are off
    assert.deepEqual(khatmah.list(), beforeKhatmah);
    assert.deepEqual(feedRepo.listSources(), beforeFeedSources);
    assert.deepEqual(feedRepo.listItems({ sourceId: source.id, limit: 20 }), beforeFeedItems);
    assert.deepEqual(planner.list(), beforeTasks);

    // Turn all of them back on (enabling ocr restores pdfTools too)
    addonState.setEnabled('quran', true);
    addonState.setEnabled('feed', true);
    addonState.setEnabled('statistics', true);
    addonState.setEnabled('ocr', true);
    assert.equal(addonState.isEnabled('pdfTools'), true);
    assert.equal(addonState.isEnabled('ocr'), true);

    assert.deepEqual(khatmah.list(), beforeKhatmah);
    assert.deepEqual(feedRepo.listSources(), beforeFeedSources);
    assert.deepEqual(feedRepo.listItems({ sourceId: source.id, limit: 20 }), beforeFeedItems);
    assert.deepEqual(planner.list(), beforeTasks);

    // Removing the Quran optional part deletes ONLY files under <profile>/features/quran, never DB rows
    await features.remove('quran');
    assert.equal(fs.existsSync(quranProbe), false, 'feature files under <profile>/features/quran are deleted');
    assert.equal(fs.existsSync(mainDbPath), true, 'main SQLite DB must never be deleted');
    assert.equal(fs.existsSync(feedDbPath), true, 'feed SQLite partition must never be deleted');
    assert.deepEqual(khatmah.list(), beforeKhatmah, 'Quran khatmah plans stay untouched after part removal');
    assert.deepEqual(feedRepo.listSources(), beforeFeedSources, 'Feed subscriptions stay untouched after part removal');
    assert.deepEqual(feedRepo.listItems({ sourceId: source.id, limit: 20 }), beforeFeedItems);
    assert.deepEqual(planner.list(), beforeTasks, 'Study-planner items stay untouched after part removal');
    assert.equal(planner.list().find(item => item.id === task.id)?.title, task.title);
  } finally {
    mainDb.close();
    feedDb.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('KEY-590: dependency confirmation and removal-refusal translations exist in Arabic and English', () => {
  const keys: TranslationKey[] = [
    'addonRequires',
    'addonNeededBy',
    'addonEnableDepsTitle',
    'addonEnableDepsBody',
    'addonEnableDepsConfirm',
    'addonDisableDepsTitle',
    'addonDisableDepsSingle',
    'addonDisableDepsMultiple',
    'addonDisableDepsConfirmBoth',
    'addonDisableDepsConfirmAll',
    'addonDataKeptNote',
    'featureRemoveTitle',
    'featureRemoveConfirm',
    'featureRemoveRefused',
    'featureRemoveRefusedMultiple',
    'featureRemoveError',
  ];

  for (const key of keys) {
    assert.ok(translations.en[key]?.trim(), `missing en.${key}`);
    assert.ok(translations.ar[key]?.trim(), `missing ar.${key}`);
    assert.match(translations.ar[key], /[\u0600-\u06ff]/u, `ar.${key} must contain Arabic text`);
  }
  assert.ok(translations.en.addonRequires.startsWith('Needs:'), 'en.addonRequires uses plain "Needs:" label');
  assert.ok(translations.en.addonNeededBy.startsWith('Needed by:'), 'en.addonNeededBy uses plain "Needed by:" label');
});
