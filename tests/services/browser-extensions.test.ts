import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  BROWSER_EXTENSIONS_SETTING,
  extensionPathKey,
  normalizeExtensionPath,
  parseBrowserExtensionsSetting,
  parseManifestMetadata,
} from '../../src/shared/browser-extensions';
import {
  BrowserExtensionService,
  type ExtensionSessionLike,
} from '../../src/main/services/extensions/browser-extension.service';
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
        permissions: ['storage', 'cookies', 'activeTab'],
        optional_permissions: ['sidePanel'],
      }),
      'perm-test'
    );
    assert.equal(withPerms.ok, true);
    if (withPerms.ok) {
      assert.deepEqual(withPerms.data.unsupportedPermissions, ['cookies', 'sidePanel']);
    }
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
});
