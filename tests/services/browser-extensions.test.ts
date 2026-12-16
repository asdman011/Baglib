import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  BROWSER_EXTENSIONS_SETTING,
  extensionPathKey,
  isElectronSessionIsolationPatched,
  isInternalBaglibUrl,
  normalizeExtensionPath,
  parseBrowserExtensionsSetting,
  parseManifestMetadata,
} from '../../src/shared/browser-extensions';
import {
  BrowserExtensionService,
  type ExtensionSessionLike,
} from '../../src/main/services/extensions/browser-extension.service';
import { probeWebContentsReady } from '../../src/main/services/browser/extension-loader';
import { DnrRuleEngine } from '../../src/main/services/browser/dnr-shim';
import type { ISettingsRepository } from '../../src/main/database/repositories/settings.repository';

function createMemorySettingsRepo(): ISettingsRepository {
  const store = new Map<string, unknown>();
  return {
    get<T = unknown>(key: string, defaultValue?: T): T | undefined {
      return store.has(key) ? (store.get(key) as T) : defaultValue;
    },
    set<T = unknown>(key: string, value: T): void {
      store.set(key, JSON.parse(JSON.stringify(value)));
    },
    getAll(): Record<string, unknown> {
      return Object.fromEntries(store.entries());
    },
    delete(key: string): boolean {
      return store.delete(key);
    },
  };
}

function createMockSession(failOnPath?: string): ExtensionSessionLike & { loadedPaths: string[]; removedIds: string[] } {
  const loaded = new Map<string, { id: string; name: string; path: string }>();
  const loadedPaths: string[] = [];
  const removedIds: string[] = [];
  let seq = 0;

  return {
    loadedPaths,
    removedIds,
    async loadExtension(extPath: string) {
      if (failOnPath && extPath === failOnPath) {
        throw new Error('Synthetic load failure');
      }
      loadedPaths.push(extPath);
      const id = `ext-${++seq}`;
      loaded.set(id, { id, name: path.basename(extPath), path: extPath });
      return { id, name: path.basename(extPath) };
    },
    removeExtension(extensionId: string) {
      removedIds.push(extensionId);
      loaded.delete(extensionId);
    },
    getAllExtensions() {
      return Array.from(loaded.values()).map(({ id, name }) => ({ id, name }));
    },
  };
}

function writeManifest(dir: string, manifest: Record<string, unknown>, localeMessages?: Record<string, { message: string }>): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  if (localeMessages) {
    const localeDir = path.join(dir, '_locales', typeof manifest.default_locale === 'string' ? manifest.default_locale : 'en');
    fs.mkdirSync(localeDir, { recursive: true });
    fs.writeFileSync(path.join(localeDir, 'messages.json'), JSON.stringify(localeMessages, null, 2), 'utf8');
  }
}

describe('browser-extensions shared helpers', () => {
  it('normalizes paths and computes platform-aware deduplication keys', () => {
    assert.equal(normalizeExtensionPath('  /tmp/my-ext///  '), '/tmp/my-ext');
    assert.equal(normalizeExtensionPath('C:\\Ext\\Demo\\'), 'C:\\Ext\\Demo');
    assert.equal(normalizeExtensionPath('C:\\'), 'C:\\');
    assert.equal(normalizeExtensionPath('/'), '/');
    assert.equal(extensionPathKey('C:\\Ext\\Demo\\', 'win32'), 'c:\\ext\\demo');
    assert.equal(extensionPathKey('/Opt/Ext/', 'linux'), '/Opt/Ext');
  });

  it('parses MV2 and MV3 manifests and resolves __MSG_*__ placeholders', () => {
    const mv3 = parseManifestMetadata(
      JSON.stringify({
        manifest_version: 3,
        name: '__MSG_extName__',
        version: '1.4.2',
        description: '__MSG_extDesc__',
        default_locale: 'en',
      }),
      'fallback',
      { extName: { message: 'Sample Reader Helper' }, extDesc: { message: 'Helps reading' } }
    );
    assert.equal(mv3.ok, true);
    if (mv3.ok) {
      assert.equal(mv3.data.name, 'Sample Reader Helper');
      assert.equal(mv3.data.version, '1.4.2');
      assert.equal(mv3.data.manifestVersion, 3);
      assert.equal(mv3.data.description, 'Helps reading');
    }

    const mv2 = parseManifestMetadata(
      JSON.stringify({ manifest_version: 2, name: '__MSG_missing__', version: '2.0' }),
      'my-ext-folder'
    );
    assert.equal(mv2.ok, true);
    if (mv2.ok) {
      assert.equal(mv2.data.name, 'my-ext-folder');
      assert.equal(mv2.data.manifestVersion, 2);
    }

    assert.equal(parseManifestMetadata('not json', 'x').ok, false);
    assert.equal(parseManifestMetadata(JSON.stringify({ manifest_version: 1, name: 'Old' }), 'x').ok, false);
    assert.equal(parseManifestMetadata(JSON.stringify({ manifest_version: 3, name: '' }), 'x').ok, false);

    const withPerms = parseManifestMetadata(
      JSON.stringify({
        manifest_version: 3,
        name: 'Perm Test',
        version: '1.0',
        permissions: ['storage', 'cookies', 'declarativeNetRequest', 'activeTab', 'identity'],
        optional_permissions: ['sidePanel'],
        options_ui: { page: '/options.html' },
        declarative_net_request: {
          rule_resources: [{ id: 'ruleset_1', enabled: true, path: 'rules.json' }],
        },
      }),
      'perm-test'
    );
    assert.equal(withPerms.ok, true);
    if (withPerms.ok) {
      assert.deepEqual(withPerms.data.unsupportedPermissions, ['identity', 'sidePanel']);
      assert.equal(withPerms.data.optionsPage, 'options.html');
      assert.equal(withPerms.data.hasDeclarativeNetRequest, true);
      assert.equal(withPerms.data.ruleResources?.length, 1);
    }

    assert.equal(isElectronSessionIsolationPatched('32.2.0'), false);
    assert.equal(isElectronSessionIsolationPatched('39.8.8'), true);
    assert.equal(isElectronSessionIsolationPatched('44.1.0'), false);
    assert.equal(isElectronSessionIsolationPatched('44.1.1'), true);
    assert.equal(isElectronSessionIsolationPatched('44.12.1'), true);

    assert.equal(isInternalBaglibUrl('http://127.0.0.1:8080/api/v1/info'), true);
    assert.equal(isInternalBaglibUrl('http://localhost:3000/'), true);
    assert.equal(isInternalBaglibUrl('baglib-asset://library/cover.jpg'), true);
    assert.equal(isInternalBaglibUrl('file:///C:/books/test.pdf'), true);
    assert.equal(isInternalBaglibUrl('https://www.economist.com/latest'), false);
  });

  it('defensively parses persisted records and deduplicates invalid entries', () => {
    const parsed = parseBrowserExtensionsSetting([
      null,
      { id: '', path: '/a', name: 'Bad' },
      { id: '1', path: '/tmp/ext-a/', name: 'Ext A', version: '1.0', enabled: true },
      { id: '2', path: '/tmp/ext-a', name: 'Dup Path', version: '1.0', enabled: true },
      { id: '3', path: '/tmp/ext-b', name: 'Ext B', version: '2.0', enabled: false },
    ]);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].id, '1');
    assert.equal(parsed[0].enabled, true);
    assert.equal(parsed[1].id, '3');
    assert.equal(parsed[1].enabled, false);
  });
});

describe('BrowserExtensionService', () => {
  let tempRoot: string;
  let repo: ISettingsRepository;
  let service: BrowserExtensionService;
  let sessionA: ReturnType<typeof createMockSession>;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-ext-test-'));
    repo = createMemorySettingsRepo();
    service = new BrowserExtensionService(repo);
    sessionA = createMockSession();
    service.attachToSession(sessionA);
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('adds, persists, loads, disables, re-enables, reloads, and removes an unpacked extension', async () => {
    await service.loadAllEnabled();
    const extDir = path.join(tempRoot, 'sample-ext');
    writeManifest(
      extDir,
      {
        manifest_version: 3,
        name: '__MSG_title__',
        version: '1.0.0',
        description: 'Demo extension',
        default_locale: 'en',
      },
      { title: { message: 'Demo Helper' } }
    );

    const added = await service.addFromPath(extDir);
    assert.equal(added.ok, true);
    if (!added.ok) return;
    assert.equal(added.data.name, 'Demo Helper');
    assert.equal(added.data.loaded, true);
    assert.equal(added.data.existsOnDisk, true);
    assert.equal(sessionA.loadedPaths.length, 1);

    // Duplicate path rejected
    const dup = await service.addFromPath(extDir);
    assert.equal(dup.ok, false);
    if (!dup.ok) assert.equal(dup.error, 'already-added');

    // Disable unloads from session
    const disabled = await service.setEnabled(added.data.id, false);
    assert.equal(disabled.ok, true);
    if (disabled.ok) {
      assert.equal(disabled.data.enabled, false);
      assert.equal(disabled.data.loaded, false);
    }
    assert.equal(sessionA.removedIds.length, 1);

    // Re-enable loads again
    const enabled = await service.setEnabled(added.data.id, true);
    assert.equal(enabled.ok, true);
    if (enabled.ok) {
      assert.equal(enabled.data.enabled, true);
      assert.equal(enabled.data.loaded, true);
    }
    assert.equal(sessionA.loadedPaths.length, 2);

    // Update manifest on disk and reload
    writeManifest(extDir, {
      manifest_version: 3,
      name: 'Demo Helper Updated',
      version: '1.1.0',
      description: 'Updated description',
    });
    const reloaded = await service.reload(added.data.id);
    assert.equal(reloaded.ok, true);
    if (reloaded.ok) {
      assert.equal(reloaded.data.name, 'Demo Helper Updated');
      assert.equal(reloaded.data.version, '1.1.0');
      assert.equal(reloaded.data.loaded, true);
    }

    // Remove unloads and deletes from settings
    const removed = await service.remove(added.data.id);
    assert.equal(removed.ok, true);
    assert.equal(service.list().length, 0);
    assert.deepEqual(repo.get(BROWSER_EXTENSIONS_SETTING), []);
  });

  it('rejects missing directories, missing manifests, and invalid manifests', async () => {
    const missing = await service.addFromPath(path.join(tempRoot, 'does-not-exist'));
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.error, 'invalid-path');

    const emptyDir = path.join(tempRoot, 'empty');
    fs.mkdirSync(emptyDir);
    const noManifest = await service.addFromPath(emptyDir);
    assert.equal(noManifest.ok, false);
    if (!noManifest.ok) assert.equal(noManifest.error, 'missing-manifest');

    const badDir = path.join(tempRoot, 'bad');
    fs.mkdirSync(badDir);
    fs.writeFileSync(path.join(badDir, 'manifest.json'), '{bad json', 'utf8');
    const badManifest = await service.addFromPath(badDir);
    assert.equal(badManifest.ok, false);
    if (!badManifest.ok) assert.equal(badManifest.error, 'invalid-manifest');
  });

  it('loads enabled extensions onto newly attached sessions after loadAllEnabled and handles deleted folders safely', async () => {
    const extEnabled = path.join(tempRoot, 'ext-enabled');
    const extDisabled = path.join(tempRoot, 'ext-disabled');
    writeManifest(extEnabled, { manifest_version: 3, name: 'Enabled One', version: '1.0' });
    writeManifest(extDisabled, { manifest_version: 3, name: 'Disabled One', version: '1.0' });

    repo.set(BROWSER_EXTENSIONS_SETTING, [
      { id: 'e1', path: extEnabled, name: 'Enabled One', version: '1.0', enabled: true, addedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'e2', path: extDisabled, name: 'Disabled One', version: '1.0', enabled: false, addedAt: '2026-01-01T00:00:00.000Z' },
    ]);

    await service.loadAllEnabled();
    assert.equal(sessionA.loadedPaths.length, 1);
    assert.equal(sessionA.loadedPaths[0], extEnabled);

    // Late-attached session (e.g. a new partition) automatically receives enabled extensions
    const sessionB = createMockSession();
    service.attachToSession(sessionB);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(sessionB.loadedPaths.length, 1);
    assert.equal(sessionB.loadedPaths[0], extEnabled);

    // Delete folder on disk and inspect list()
    fs.rmSync(extEnabled, { recursive: true, force: true });
    const list = service.list();
    const entry = list.find((x) => x.id === 'e1');
    assert.ok(entry);
    assert.equal(entry.existsOnDisk, false);
  });

  it('defaults new extensions to feed_browser scope and supports switching scope cleanly', async () => {
    const extDir = path.join(tempRoot, 'scoped-ext');
    writeManifest(extDir, {
      manifest_version: 3,
      name: 'Scoped Extension',
      version: '1.0',
      options_page: 'opts.html',
    });

    const added = await service.addFromPath(extDir);
    assert.equal(added.ok, true);
    if (!added.ok) return;
    assert.equal(added.data.scope, 'feed_browser');
    assert.equal(added.data.optionsPage, 'opts.html');

    const promoted = await service.setScope(added.data.id, 'whole_app');
    assert.equal(promoted.ok, true);
    if (promoted.ok) assert.equal(promoted.data.scope, 'whole_app');

    const reverted = await service.setScope(added.data.id, 'feed_browser');
    assert.equal(reverted.ok, true);
    if (reverted.ok) assert.equal(reverted.data.scope, 'feed_browser');
  });
});

describe('DnrRuleEngine (Layer 3)', () => {
  it('evaluates block, redirect, upgradeScheme, modifyHeaders, allow, and skips internal BagLib URLs', () => {
    const engine = new DnrRuleEngine();
    engine.updateSessionRules('ext-1', {
      addRules: [
        {
          id: 1,
          priority: 1,
          action: { type: 'block' },
          condition: { urlFilter: '||ads.example.com^', resourceTypes: ['script', 'xmlhttprequest'] },
        },
        {
          id: 2,
          priority: 2,
          action: { type: 'allow' },
          condition: { urlFilter: '||ads.example.com/allowed.js', resourceTypes: ['script'] },
        },
        {
          id: 3,
          priority: 1,
          action: { type: 'upgradeScheme' },
          condition: { urlFilter: '|http://secure-me.example.org/' },
        },
        {
          id: 4,
          priority: 1,
          action: {
            type: 'modifyHeaders',
            requestHeaders: [{ header: 'X-Custom-Ext', operation: 'set', value: 'active' }],
          },
          condition: { requestDomains: ['headers.example.net'] },
        },
        {
          id: 5,
          priority: 10,
          action: { type: 'block' },
          condition: { urlFilter: '127.0.0.1' },
        },
      ],
    });

    assert.deepEqual(engine.evaluateBeforeRequest('https://ads.example.com/tracker.js', 'script'), { cancel: true });
    assert.equal(engine.evaluateBeforeRequest('https://ads.example.com/allowed.js', 'script'), null);
    assert.deepEqual(engine.evaluateBeforeRequest('http://secure-me.example.org/page', 'main_frame'), {
      redirectURL: 'https://secure-me.example.org/page',
    });

    // Internal BagLib / Stirling-PDF loopback must NEVER be blocked or modified
    assert.equal(engine.evaluateBeforeRequest('http://127.0.0.1:8080/api/v1/info', 'xmlhttprequest'), null);
    assert.equal(engine.evaluateBeforeRequest('baglib-asset://library/doc.pdf', 'other'), null);

    const modified = engine.evaluateBeforeSendHeaders('https://headers.example.net/article', 'main_frame', {
      Accept: 'text/html',
    });
    assert.equal(modified['X-Custom-Ext'], 'active');
  });
});

describe('KEY-702 blocker readiness & webRequest ownership guards', () => {
  it('probeWebContentsReady times out cleanly on a hanging executeJavaScript and aborts on destroyed', async () => {
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const makeWc = (opts: { destroyed?: boolean; exec: () => Promise<unknown> }) => ({
      isDestroyed: () => Boolean(opts.destroyed),
      executeJavaScript: () => opts.exec(),
      once(ev: string, fn: (...args: unknown[]) => void) {
        const set = listeners.get(ev) ?? new Set();
        set.add(fn);
        listeners.set(ev, set);
      },
      removeListener(ev: string, fn: (...args: unknown[]) => void) {
        listeners.get(ev)?.delete(fn);
      },
    });

    // 1. Resolves true when background page reports ready
    assert.equal(
      await probeWebContentsReady(makeWc({ exec: () => Promise.resolve(true) }), 'probe', 500),
      true,
    );
    assert.equal(listeners.get('destroyed')?.size ?? 0, 0);

    // 2. Hanging executeJavaScript (simulating uBlock first-install reload) settles false at timeout
    const t0 = Date.now();
    const hung = await probeWebContentsReady(
      makeWc({ exec: () => new Promise(() => {}) }),
      'probe',
      40,
    );
    assert.equal(hung, false);
    assert.ok(Date.now() - t0 < 500, 'must not hang past timeout');
    assert.equal(listeners.get('destroyed')?.size ?? 0, 0);

    // 3. Emitting destroyed aborts immediately instead of waiting for timeout
    const t1 = Date.now();
    const abortedPromise = probeWebContentsReady(
      makeWc({ exec: () => new Promise(() => {}) }),
      'probe',
      2000,
    );
    setTimeout(() => {
      for (const fn of [...(listeners.get('destroyed') ?? [])]) fn();
    }, 15);
    assert.equal(await abortedPromise, false);
    assert.ok(Date.now() - t1 < 500, 'must abort promptly when destroyed');
    assert.equal(listeners.get('destroyed')?.size ?? 0, 0);

    // 4. Already-destroyed WebContents returns false immediately
    assert.equal(
      await probeWebContentsReady(makeWc({ destroyed: true, exec: () => Promise.resolve(true) }), 'probe', 500),
      false,
    );
  });

  it('pre-reserves session.webRequest for MV2 blockers during parallel MV2+MV3 loading and falls back if MV2 fails', async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-ext-race-'));
    try {
      const mv2Dir = path.join(tempRoot, 'mv2-blocker');
      const mv3Dir = path.join(tempRoot, 'mv3-dnr');
      writeManifest(mv2Dir, {
        manifest_version: 2,
        name: 'Slow MV2 Blocker',
        version: '1.0.0',
        permissions: ['webRequest', 'webRequestBlocking', '<all_urls>'],
      });
      writeManifest(mv3Dir, {
        manifest_version: 3,
        name: 'Fast MV3 DNR',
        version: '1.0.0',
        permissions: ['declarativeNetRequest'],
        declarative_net_request: {
          rule_resources: [{ id: 'r1', enabled: true, path: 'rules.json' }],
        },
      });
      fs.writeFileSync(
        path.join(mv3Dir, 'rules.json'),
        JSON.stringify([{ id: 1, action: { type: 'block' }, condition: { urlFilter: '||ads.test^' } }]),
        'utf8',
      );

      const makeSessionWithWebRequest = (failMv2: boolean) => {
        const loaded = new Map<string, { id: string; name: string }>();
        const wrCalls: Array<'attach' | 'detach'> = [];
        let seq = 0;
        return {
          wrCalls,
          webRequest: {
            onBeforeRequest: (filterOrNull: unknown) => {
              wrCalls.push(filterOrNull === null ? 'detach' : 'attach');
            },
            onBeforeSendHeaders: () => {},
            onHeadersReceived: () => {},
          },
          async loadExtension(extPath: string) {
            if (extPath === mv2Dir) {
              await new Promise((r) => setTimeout(r, 40));
              if (failMv2) throw new Error('MV2 failed');
            }
            const id = `ext-${++seq}`;
            loaded.set(id, { id, name: path.basename(extPath) });
            return { id, name: path.basename(extPath) };
          },
          removeExtension(id: string) {
            loaded.delete(id);
          },
          getAllExtensions() {
            return Array.from(loaded.values());
          },
        };
      };

      // Case 1: MV2 succeeds after fast MV3 -> DNR must NEVER transiently attach session.webRequest
      const repo1 = createMemorySettingsRepo();
      repo1.set(BROWSER_EXTENSIONS_SETTING, [
        { id: 'mv2', path: mv2Dir, name: 'Slow MV2 Blocker', version: '1.0.0', manifestVersion: 2, hasWebRequest: true, enabled: true, addedAt: '2026-01-01T00:00:00.000Z' },
        { id: 'mv3', path: mv3Dir, name: 'Fast MV3 DNR', version: '1.0.0', manifestVersion: 3, hasDeclarativeNetRequest: true, enabled: true, addedAt: '2026-01-01T00:00:00.000Z' },
      ]);
      const ses1 = makeSessionWithWebRequest(false);
      const loader1 = new BrowserExtensionService(repo1);
      loader1.attachToSession(ses1);
      await loader1.ensureFeedExtensionsReady();
      assert.deepEqual(ses1.wrCalls, [], 'DNR must not transiently attach webRequest while MV2 blocker is loading');

      // Case 2: MV2 fails -> DNR cleanly attaches after load completes
      const repo2 = createMemorySettingsRepo();
      repo2.set(BROWSER_EXTENSIONS_SETTING, [
        { id: 'mv2', path: mv2Dir, name: 'Slow MV2 Blocker', version: '1.0.0', manifestVersion: 2, hasWebRequest: true, enabled: true, addedAt: '2026-01-01T00:00:00.000Z' },
        { id: 'mv3', path: mv3Dir, name: 'Fast MV3 DNR', version: '1.0.0', manifestVersion: 3, hasDeclarativeNetRequest: true, enabled: true, addedAt: '2026-01-01T00:00:00.000Z' },
      ]);
      const ses2 = makeSessionWithWebRequest(true);
      const loader2 = new BrowserExtensionService(repo2);
      loader2.attachToSession(ses2);
      await loader2.ensureFeedExtensionsReady();
      assert.deepEqual(ses2.wrCalls, ['attach'], 'DNR must attach once MV2 blocker fails to load');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
