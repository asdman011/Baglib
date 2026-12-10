import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import {
  ADDONS,
  ADDON_DISABLED_ERROR,
  ADDON_IPC_CHANNEL_PREFIXES,
  NEVER_SWITCHABLE_IDS,
  addonIdForIpcChannel,
  addonIdFromDisabledError,
  formatAddonDisabledToast,
  isAddonDisabledError,
  isAddonId,
  type AddonId,
} from '../../src/shared/addons';
import { AddonStateService } from '../../src/main/services/addons';
import { AddonHost, STATISTICS_RECORDING_CHANNELS, type IpcMainLike } from '../../src/main/services/addon-host';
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

function createFakeIpc() {
  const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
  const listeners = new Map<string, Array<(event: IpcMainEvent, ...args: unknown[]) => void>>();

  const ipc: IpcMainLike = {
    handle(channel: string, listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) {
      handlers.set(channel, listener);
    },
    on(channel: string, listener: (event: IpcMainEvent, ...args: unknown[]) => void) {
      const list = listeners.get(channel) ?? [];
      list.push(listener);
      listeners.set(channel, list);
      return ipc as never;
    },
    removeListener(channel: string, listener: (event: IpcMainEvent, ...args: unknown[]) => void) {
      const list = listeners.get(channel);
      if (list) {
        const idx = list.indexOf(listener);
        if (idx >= 0) list.splice(idx, 1);
      }
      return ipc as never;
    },
  };

  return {
    ipc,
    invoke(channel: string, ...args: unknown[]) {
      const fn = handlers.get(channel);
      if (!fn) throw new Error(`No handler for ${channel}`);
      return fn({} as IpcMainInvokeEvent, ...args);
    },
    emit(channel: string, ...args: unknown[]) {
      for (const fn of [...(listeners.get(channel) ?? [])]) {
        fn({} as IpcMainEvent, ...args);
      }
    },
  };
}

test('KEY-588: AddonHost never starts jobs of disabled add-ons at launch and starts/stops immediately on state changes', async () => {
  const settings = createMemorySettings();
  const state = new AddonStateService(settings);
  state.setEnabled('athan', false); // disabled before launch

  const fake = createFakeIpc();
  const logs: string[] = [];
  const host = new AddonHost({ stateReader: state, ipc: fake.ipc, log: msg => logs.push(msg) });

  let athanRunning = false;
  let athanStarts = 0;
  let athanStops = 0;
  host.registerJob('athan', {
    id: 'athan:scheduler',
    start: () => { athanRunning = true; athanStarts += 1; },
    stop: () => { athanRunning = false; athanStops += 1; },
    isRunning: () => athanRunning,
  });

  let feedTimerRunning = false;
  let feedStarts = 0;
  let feedStops = 0;
  host.registerJob('feed', {
    id: 'feed:rss-watcher',
    start: () => { feedTimerRunning = true; feedStarts += 1; },
    stop: () => { feedTimerRunning = false; feedStops += 1; },
    isRunning: () => feedTimerRunning,
  });

  // Launch: only enabled add-on's job starts; disabled add-on's job never starts
  host.start();
  assert.equal(athanStarts, 0);
  assert.equal(athanRunning, false);
  assert.equal(feedStarts, 1);
  assert.equal(feedTimerRunning, true);
  assert.ok(logs.some(line => line.includes('skipped job "athan:scheduler"')));

  // Turning Feed off stops its job immediately
  state.setEnabled('feed', false);
  host.sync();
  assert.equal(feedTimerRunning, false);
  assert.equal(feedStops, 1);
  assert.equal(athanStarts, 0);

  // Turning Athan on starts its job immediately without restart
  state.setEnabled('athan', true);
  host.sync();
  assert.equal(athanRunning, true);
  assert.equal(athanStarts, 1);

  // Turning Feed back on restarts its job immediately
  state.setEnabled('feed', true);
  host.sync();
  assert.equal(feedTimerRunning, true);
  assert.equal(feedStarts, 2);

  // Shutdown stops all running jobs cleanly
  await host.shutdown();
  assert.equal(athanRunning, false);
  assert.equal(feedTimerRunning, false);
  assert.equal(athanStops, 1);
  assert.equal(feedStops, 2);
});

test('KEY-588: withAddon guards handle/on IPCs when off, restores when on, and leaves core channels untouched', () => {
  const settings = createMemorySettings();
  const state = new AddonStateService(settings);
  const fake = createFakeIpc();
  const host = new AddonHost({ stateReader: state, ipc: fake.ipc, log: () => {} });

  let coreCalls = 0;
  let feedCalls = 0;
  let feedEvents = 0;

  // Core handler before withAddon
  fake.ipc.handle('library:get-works', () => {
    coreCalls += 1;
    return ['book-1'];
  });

  const feedEventListener = () => {
    feedEvents += 1;
  };

  host.withAddon('feed', () => {
    fake.ipc.handle('feed:get-counts', () => {
      feedCalls += 1;
      return { unread: 3 };
    });
    fake.ipc.on('feed:ping', feedEventListener);
  });

  // Core handler after withAddon
  fake.ipc.handle('settings:get', () => ({ ok: true }));

  host.start();

  // Enabled: both core and feed work
  assert.deepEqual(fake.invoke('library:get-works'), ['book-1']);
  assert.deepEqual(fake.invoke('feed:get-counts'), { unread: 3 });
  assert.deepEqual(fake.invoke('settings:get'), { ok: true });
  fake.emit('feed:ping');
  assert.equal(feedCalls, 1);
  assert.equal(feedEvents, 1);

  // Turn Feed off: guarded feed handler throws exact 'addon-disabled'; core stays working
  state.setEnabled('feed', false);
  host.sync();

  assert.throws(
    () => fake.invoke('feed:get-counts'),
    (error: unknown) => error instanceof Error && error.message === ADDON_DISABLED_ERROR
  );
  assert.equal(feedCalls, 1, 'disabled handler must not execute');
  fake.emit('feed:ping');
  assert.equal(feedEvents, 1, 'disabled ipc.on listener must not execute');

  assert.deepEqual(fake.invoke('library:get-works'), ['book-1']);
  assert.deepEqual(fake.invoke('settings:get'), { ok: true });
  assert.equal(coreCalls, 2);

  // Turn Feed back on: same handler works again with no restart
  state.setEnabled('feed', true);
  host.sync();
  assert.deepEqual(fake.invoke('feed:get-counts'), { unread: 3 });
  assert.equal(feedCalls, 2);
  fake.emit('feed:ping');
  assert.equal(feedEvents, 2);

  // removeListener still removes the wrapped ipc.on listener
  fake.ipc.removeListener('feed:ping', feedEventListener);
  fake.emit('feed:ping');
  assert.equal(feedEvents, 2);
});

test('KEY-588: withAddon and registerJob reject core/unknown ids and restore ipc hooks on throw', () => {
  const settings = createMemorySettings();
  const state = new AddonStateService(settings);
  const fake = createFakeIpc();
  const host = new AddonHost({ stateReader: state, ipc: fake.ipc, log: () => {} });

  for (const coreId of NEVER_SWITCHABLE_IDS) {
    assert.throws(() => host.withAddon(coreId as AddonId, () => {}));
    assert.throws(() =>
      host.registerJob(coreId as AddonId, { id: `bad:${coreId}`, start: () => {}, stop: () => {} })
    );
  }
  assert.throws(() => host.withAddon('nonexistent' as AddonId, () => {}));

  const originalHandle = fake.ipc.handle;
  assert.throws(() => {
    host.withAddon('feed', () => {
      throw new Error('boom');
    });
  }, /boom/);
  assert.equal(fake.ipc.handle, originalHandle, 'ipc.handle must be restored after registration throw');
});

test('KEY-588: mapping integrity — every mapped add-on in index.ts and error prefix table exists in ADDONS and core IPCs are unguarded', () => {
  // 1. Every prefix entry points to a valid AddonId in ADDONS
  for (const entry of ADDON_IPC_CHANNEL_PREFIXES) {
    assert.ok(isAddonId(entry.addonId), `Prefix "${entry.prefix}" maps to unknown add-on "${entry.addonId}"`);
  }

  // 2. Parse src/main/index.ts to verify every withAddon/registerJob id is in ADDONS and all 18 add-ons are mapped
  const indexSource = fs.readFileSync(path.resolve('src/main/index.ts'), 'utf8');
  const withAddonIds = [...indexSource.matchAll(/addonHost\.withAddon\(\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
  const jobAddonIds = [...indexSource.matchAll(/addonHost\.registerJob\(\s*['"]([^'"]+)['"]/g)].map(m => m[1]);

  assert.ok(withAddonIds.length >= ADDONS.length, 'Expected all add-ons to be mapped with withAddon()');
  for (const id of [...withAddonIds, ...jobAddonIds]) {
    assert.ok(isAddonId(id), `src/main/index.ts maps unknown or core id "${id}"`);
  }

  const mappedSet = new Set(withAddonIds);
  for (const addon of ADDONS) {
    assert.ok(mappedSet.has(addon.id), `Add-on "${addon.id}" from ADDONS is missing a withAddon() guard in src/main/index.ts`);
  }

  // 3. Ensure core registrations are never placed inside a withAddon block
  const withAddonBlocks = [...indexSource.matchAll(/addonHost\.withAddon\([^)]+,\s*\(\)\s*=>\s*\{([\s\S]*?)\}\);/g)]
    .map(m => m[1])
    .join('\n');
  const coreRegistrars = [
    'setupSystemIPC',
    'setupDatabaseIPC',
    'setupLibraryViewsIPC',
    'setupSearchIPC',
    'registerSearchWindowIpc',
    'registerDictionaryIpc',
    'registerNotificationIpc',
    'registerStudyNotesIpc',
    'registerWritingExportIpc',
    'registerStudyPlannerIpc',
    'registerFeatureIpc',
    'registerAddonsIpc',
  ];
  for (const fn of coreRegistrars) {
    assert.ok(indexSource.includes(`${fn}(`), `Core registrar ${fn} must be called in src/main/index.ts`);
    assert.ok(!withAddonBlocks.includes(`${fn}(`), `Core registrar ${fn} must NEVER be inside withAddon()`);
  }
});

test('KEY-588: renderer addon-disabled error mapping translates to add-on name in AR and EN without raw codes', () => {
  assert.equal(addonIdForIpcChannel('feed:list-items'), 'feed');
  assert.equal(addonIdForIpcChannel('rss:list'), 'feed');
  assert.equal(addonIdForIpcChannel('athan:get-state'), 'athan');
  assert.equal(addonIdForIpcChannel('pkm:anki-connect'), 'anki');
  assert.equal(addonIdForIpcChannel('drive-backup:status'), 'cloudSync');
  assert.equal(addonIdForIpcChannel('ocr:is-supported'), 'ocr');
  assert.equal(addonIdForIpcChannel('researchEditor.available'), 'researchEditor');
  assert.equal(addonIdForIpcChannel('library:get-works'), null);

  const invokeError = new Error("Error invoking remote method 'feed:get-counts': Error: addon-disabled");
  assert.equal(isAddonDisabledError(invokeError), true);
  assert.equal(addonIdFromDisabledError(invokeError), 'feed');
  assert.equal(isAddonDisabledError(new Error('network-offline')), false);

  for (const lang of ['ar', 'en'] as const) {
    const t = (key: string, params?: Record<string, string>) => {
      let text = String(translations[lang][key as TranslationKey] ?? key);
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          text = text.replace(`{${k}}`, v);
        }
      }
      return text;
    };

    const named = formatAddonDisabledToast(invokeError, t);
    assert.ok(named, `${lang}: expected formatted toast for feed error`);
    assert.ok(!named!.includes('addon-disabled'), `${lang}: raw error code must not appear in toast`);
    assert.ok(named!.includes(translations[lang].addonFeedName), `${lang}: toast must include localized Feed name`);

    const generic = formatAddonDisabledToast(new Error('addon-disabled'), t);
    assert.ok(generic, `${lang}: expected generic toast for bare addon-disabled`);
    assert.ok(!generic!.includes('addon-disabled'), `${lang}: raw error code must not appear in generic toast`);

    assert.equal(formatAddonDisabledToast(new Error('something-else'), t), null);
  }
});

test('KEY-588: withAddon alwaysOn channels stay unguarded while the rest of the same add-on is guarded', () => {
  const settings = createMemorySettings();
  const state = new AddonStateService(settings);
  state.setEnabled('statistics', false); // disabled before registration
  const fake = createFakeIpc();
  const host = new AddonHost({ stateReader: state, ipc: fake.ipc, log: () => {} });

  host.withAddon(
    'statistics',
    () => {
      fake.ipc.handle('statistics:record-progress', () => 'recorded');
      fake.ipc.handle('statistics:get-daily-heatmap', () => ['day-1']);
      fake.ipc.on('statistics:start-session', () => {});
    },
    { alwaysOn: STATISTICS_RECORDING_CHANNELS }
  );

  host.start();

  // Always-on recording channel still runs while statistics is off.
  assert.equal(fake.invoke('statistics:record-progress'), 'recorded');

  // A read-only query registered in the same call is guarded.
  assert.throws(
    () => fake.invoke('statistics:get-daily-heatmap'),
    (error: unknown) => error instanceof Error && error.message === ADDON_DISABLED_ERROR
  );

  // Always-on channels are tracked separately from guarded channels.
  assert.equal(host.getAlwaysOnChannels().get('statistics:record-progress'), 'statistics');
  assert.equal(host.getAlwaysOnChannels().get('statistics:start-session'), 'statistics');
  assert.equal(host.getGuardedChannels().has('statistics:record-progress'), false);
  assert.equal(host.getGuardedChannels().has('statistics:start-session'), false);
  assert.equal(host.getGuardedChannels().get('statistics:get-daily-heatmap'), 'statistics');
});
