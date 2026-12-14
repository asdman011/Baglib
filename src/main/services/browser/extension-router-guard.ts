/**
 * Guards `electron-chrome-extensions`'s `ExtensionRouter` against attaching one
 * `WebContents.once('destroyed', ...)` listener per registered extension event listener
 * (KEY-684). Instead, at most one `'destroyed'` listener is attached per `WebContents`,
 * and it is removed automatically once that host has no remaining frame listeners.
 */

export interface ListenerHostLike {
  once(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(event: string, listener: (...args: unknown[]) => void): unknown;
  off?(event: string, listener: (...args: unknown[]) => void): unknown;
  isDestroyed?(): boolean;
}

export interface RouterListenerLike {
  type?: string;
  host?: ListenerHostLike;
}

export interface ExtensionRouterLike {
  listeners: Map<string, RouterListenerLike[]>;
  observeListenerHost(host: ListenerHostLike): void;
  filterListeners(predicate: (listener: RouterListenerLike) => boolean): void;
  removeListener?(listener: RouterListenerLike, extensionId: string, eventName: string): void;
}

const PATCHED = Symbol('baglib.extensionRouterHostGuard');

function isRouter(value: unknown): value is ExtensionRouterLike {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<ExtensionRouterLike>;
  return (
    candidate.listeners instanceof Map &&
    typeof candidate.observeListenerHost === 'function' &&
    typeof candidate.filterListeners === 'function'
  );
}

function extractRouter(hostOrRouter: unknown): ExtensionRouterLike | null {
  if (isRouter(hostOrRouter)) return hostOrRouter;
  if (hostOrRouter && typeof hostOrRouter === 'object') {
    const ctx = (hostOrRouter as { ctx?: { router?: unknown } }).ctx;
    if (ctx && isRouter(ctx.router)) return ctx.router;
  }
  return null;
}

function detachDestroyedListener(host: ListenerHostLike, onDestroyed: () => void): void {
  try {
    if (typeof host.isDestroyed === 'function' && host.isDestroyed()) return;
    if (typeof host.removeListener === 'function') {
      host.removeListener('destroyed', onDestroyed);
    } else if (typeof host.off === 'function') {
      host.off('destroyed', onDestroyed);
    }
  } catch {
    // Ignore errors on hosts that are already torn down.
  }
}

export function patchExtensionRouterHostObservation(hostOrRouter: unknown): boolean {
  const router = extractRouter(hostOrRouter);
  if (!router) return false;
  if ((router as unknown as Record<symbol, boolean>)[PATCHED]) return true;
  (router as unknown as Record<symbol, boolean>)[PATCHED] = true;

  const observedHosts = new Map<ListenerHostLike, () => void>();
  const originalFilterListeners = router.filterListeners.bind(router);
  const originalRemoveListener =
    typeof router.removeListener === 'function' ? router.removeListener.bind(router) : null;

  const pruneUnusedHostObservers = (): void => {
    if (observedHosts.size === 0) return;
    const activeHosts = new Set<ListenerHostLike>();
    for (const listeners of router.listeners.values()) {
      for (const listener of listeners) {
        if (listener?.type === 'frame' && listener.host) {
          activeHosts.add(listener.host);
        }
      }
    }
    for (const [host, onDestroyed] of Array.from(observedHosts.entries())) {
      if (!activeHosts.has(host)) {
        observedHosts.delete(host);
        detachDestroyedListener(host, onDestroyed);
      }
    }
  };

  router.observeListenerHost = (host: ListenerHostLike): void => {
    if (!host || typeof host.once !== 'function') return;
    if (typeof host.isDestroyed === 'function' && host.isDestroyed()) return;
    if (observedHosts.has(host)) return;

    const onDestroyed = () => {
      observedHosts.delete(host);
      originalFilterListeners((listener) => listener.type !== 'frame' || listener.host !== host);
    };
    observedHosts.set(host, onDestroyed);
    host.once('destroyed', onDestroyed);
  };

  router.filterListeners = (predicate: (listener: RouterListenerLike) => boolean): void => {
    originalFilterListeners(predicate);
    pruneUnusedHostObservers();
  };

  if (originalRemoveListener) {
    router.removeListener = (
      listener: RouterListenerLike,
      extensionId: string,
      eventName: string,
    ): void => {
      originalRemoveListener(listener, extensionId, eventName);
      pruneUnusedHostObservers();
    };
  }

  return true;
}
