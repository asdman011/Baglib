import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import { AddonStateService } from '../../src/main/services/addons';
import { AddonHost, type IpcMainLike } from '../../src/main/services/addon-host';

function walkRenderer(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['.next', 'node_modules', 'public', 'locales', 'out'].includes(entry.name)) continue;
      out.push(...walkRenderer(full));
    } else if (/\.(ts|tsx)$/u.test(entry.name) && entry.name !== 'translations.ts') {
      out.push(full);
    }
  }
  return out;
}

describe('KEY-763 startup performance (per-language locales + deferred disabled add-ons)', () => {
  it('no renderer file statically value-imports translations.ts (ensures ar and en stay in separate async chunks)', () => {
    const offenders: string[] = [];
    for (const file of walkRenderer(path.resolve('src/renderer'))) {
      const src = fs.readFileSync(file, 'utf8');
      if (/^\s*import\s+(?!type\b)[^;]*from\s+['"][^'"]*translations['"]/mu.test(src)) {
        offenders.push(path.relative(process.cwd(), file));
      }
    }
    assert.deepEqual(offenders, [], `Renderer files must use locales/loader instead of value-importing translations.ts: ${offenders.join(', ')}`);
  });

  it('AddonHost defers registration of disabled add-ons at launch and activates them immediately when enabled via sync()', () => {
    const store = new Map<string, unknown>();
    const settings = {
      get<T = unknown>(key: string, defaultValue?: T): T | undefined {
        return store.has(key) ? (store.get(key) as T) : defaultValue;
      },
      set<T = unknown>(key: string, value: T): void {
        store.set(key, value);
      },
    };
    const state = new AddonStateService(settings);
    state.setEnabled('athan', false);
    state.setEnabled('poetry', false);

    const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
    const ipc: IpcMainLike = {
      handle(channel, listener) {
        handlers.set(channel, listener);
      },
      on() {
        return ipc as never;
      },
      removeListener() {
        return ipc as never;
      },
    };

    const host = new AddonHost({ stateReader: state, ipc, log: () => {} });
    let athanRegistered = 0;
    let poetryRegistered = 0;
    let feedRegistered = 0;

    host.withAddon('athan', () => {
      athanRegistered += 1;
      ipc.handle('athan:get-state', () => ({ ok: true }));
    }, { deferWhenDisabled: true });

    host.withAddon('poetry', () => {
      poetryRegistered += 1;
      ipc.handle('poetry:list', () => []);
    }, { deferWhenDisabled: true });

    host.withAddon('feed', () => {
      feedRegistered += 1;
      ipc.handle('feed:get-counts', () => ({ totalUnread: 0 }));
    }, { deferWhenDisabled: true });

    // Before start(), nothing deferred has executed yet.
    assert.equal(athanRegistered, 0);
    assert.equal(poetryRegistered, 0);
    assert.equal(feedRegistered, 0);

    // At launch: only enabled add-on (feed) registers; disabled add-ons (athan, poetry) stay deferred.
    host.start();
    assert.equal(feedRegistered, 1);
    assert.equal(athanRegistered, 0);
    assert.equal(poetryRegistered, 0);
    assert.deepEqual([...host.getDeferredAddonIds()].sort(), ['athan', 'poetry']);
    assert.deepEqual([...host.getRegisteredAddonIds()], ['feed']);
    assert.equal(handlers.has('feed:get-counts'), true);
    assert.equal(handlers.has('athan:get-state'), false);

    // Turning athan on later activates its deferred registration immediately with no restart.
    state.setEnabled('athan', true);
    host.sync();
    assert.equal(athanRegistered, 1);
    assert.equal(poetryRegistered, 0);
    assert.deepEqual([...host.getDeferredAddonIds()], ['poetry']);
    assert.equal(handlers.has('athan:get-state'), true);
    const res = handlers.get('athan:get-state')!({} as IpcMainInvokeEvent);
    assert.deepEqual(res, { ok: true });
  });
});
