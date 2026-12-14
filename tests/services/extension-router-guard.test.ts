import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import {
  patchExtensionRouterHostObservation,
  type ExtensionRouterLike,
  type ListenerHostLike,
  type RouterListenerLike,
} from '../../src/main/services/browser/extension-router-guard';

class FakeWebContents extends EventEmitter implements ListenerHostLike {
  private destroyed = false;

  isDestroyed(): boolean {
    return this.destroyed;
  }

  destroy(): void {
    this.destroyed = true;
    this.emit('destroyed');
  }
}

class FakeExtensionRouter implements ExtensionRouterLike {
  public listeners = new Map<string, RouterListenerLike[]>();

  observeListenerHost(host: ListenerHostLike): void {
    // Mirrors the buggy upstream electron-chrome-extensions behaviour: attaches once per call.
    host.once('destroyed', () => {
      this.filterListeners((listener) => listener.type !== 'frame' || listener.host !== host);
    });
  }

  addListener(listener: RouterListenerLike, _extensionId: string, eventName: string): void {
    const list = this.listeners.get(eventName) ?? [];
    list.push(listener);
    this.listeners.set(eventName, list);
    if (listener.type === 'frame' && listener.host) {
      this.observeListenerHost(listener.host);
    }
  }

  removeListener(listener: RouterListenerLike, _extensionId: string, eventName: string): void {
    const list = this.listeners.get(eventName);
    if (!list) return;
    const idx = list.indexOf(listener);
    if (idx >= 0) list.splice(idx, 1);
    if (list.length === 0) this.listeners.delete(eventName);
  }

  filterListeners(predicate: (listener: RouterListenerLike) => boolean): void {
    for (const [eventName, list] of this.listeners) {
      const next = list.filter(predicate);
      if (next.length > 0) this.listeners.set(eventName, next);
      else this.listeners.delete(eventName);
    }
  }
}

describe('ExtensionRouter host observation guard (KEY-684)', () => {
  it('registers at most one destroyed listener per WebContents across many extension listeners', () => {
    const router = new FakeExtensionRouter();
    assert.equal(patchExtensionRouterHostObservation({ ctx: { router } }), true);
    // Calling a second time is a no-op.
    assert.equal(patchExtensionRouterHostObservation({ ctx: { router } }), true);

    const wc = new FakeWebContents();
    const warnings: string[] = [];
    const onWarning = (w: Error) => warnings.push(`${w.name}: ${w.message}`);
    process.on('warning', onWarning);

    try {
      for (let i = 0; i < 25; i++) {
        router.addListener({ type: 'frame', host: wc }, 'ext-1', `tabs.onEvent${i}`);
      }
      assert.equal(wc.listenerCount('destroyed'), 1);
      assert.deepEqual(warnings, []);
    } finally {
      process.off('warning', onWarning);
    }
  });

  it('removes the destroyed listener when all frame listeners for a host are removed, and re-attaches later', () => {
    const router = new FakeExtensionRouter();
    patchExtensionRouterHostObservation(router);

    const wc1 = new FakeWebContents();
    const wc2 = new FakeWebContents();
    const l1: RouterListenerLike = { type: 'frame', host: wc1 };
    const l2: RouterListenerLike = { type: 'frame', host: wc1 };
    const l3: RouterListenerLike = { type: 'frame', host: wc2 };

    router.addListener(l1, 'ext-1', 'tabs.onUpdated');
    router.addListener(l2, 'ext-1', 'tabs.onRemoved');
    router.addListener(l3, 'ext-2', 'tabs.onUpdated');

    assert.equal(wc1.listenerCount('destroyed'), 1);
    assert.equal(wc2.listenerCount('destroyed'), 1);

    // Removing one of two listeners keeps wc1 observed.
    router.removeListener(l1, 'ext-1', 'tabs.onUpdated');
    assert.equal(wc1.listenerCount('destroyed'), 1);

    // Removing the last listener for wc1 detaches its destroyed listener, leaving wc2 intact.
    router.removeListener(l2, 'ext-1', 'tabs.onRemoved');
    assert.equal(wc1.listenerCount('destroyed'), 0);
    assert.equal(wc2.listenerCount('destroyed'), 1);

    // Re-adding a listener for wc1 re-attaches exactly one destroyed listener.
    router.addListener(l1, 'ext-1', 'tabs.onUpdated');
    assert.equal(wc1.listenerCount('destroyed'), 1);
  });

  it('cleans up frame listeners and observer tracking when WebContents is destroyed', () => {
    const router = new FakeExtensionRouter();
    patchExtensionRouterHostObservation(router);

    const wc = new FakeWebContents();
    router.addListener({ type: 'frame', host: wc }, 'ext-1', 'tabs.onUpdated');
    router.addListener({ type: 'frame', host: wc }, 'ext-1', 'runtime.onMessage');
    assert.equal(router.listeners.size, 2);

    wc.destroy();
    assert.equal(router.listeners.size, 0);
    assert.equal(wc.listenerCount('destroyed'), 0);
  });
});
