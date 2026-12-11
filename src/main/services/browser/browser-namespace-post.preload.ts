import { contextBridge } from 'electron';

/**
 * Layer 2 Post-Init Extension Preload Script (runs AFTER `crx-mv2-preload` / `crx-mv3-preload`).
 * 1. Restores native Chromium `chrome.webRequest.onHeadersReceived` so MV2 blockers keep full filtering.
 * 2. Resolves Electron `WebContentsView` `details.tabId === -1` in `chrome.webRequest` listeners to the
 *    matching `electron-chrome-extensions` tab ID so extensions like uBlock Origin do not treat integrated
 *    browser tabs as behind-the-scene traffic.
 * 3. Aliases `globalThis.browser = globalThis.chrome` inside the MAIN WORLD after all APIs are installed.
 * 4. Cleans up temporary BagLib bootstrap properties.
 */

function isExtensionContext(): boolean {
  if (typeof process !== 'undefined' && process.type === 'service-worker') {
    return true;
  }
  try {
    return typeof location !== 'undefined' && location.protocol === 'chrome-extension:';
  } catch {
    return false;
  }
}

/**
 * Self-contained function executed inside the MAIN WORLD via `contextBridge.executeInMainWorld`
 * (or directly in service workers / non-isolated contexts). Must NOT reference outer module scope.
 */
function mainWorldPost(): void {
  try {
    const g = globalThis as Record<string, unknown>;
    const chromeObj = (g.chrome && typeof g.chrome === 'object' ? g.chrome : null) as Record<
      string,
      unknown
    > | null;

    const nativeOnHeadersReceived = g.__baglibNativeWebReqOnHeadersReceived;
    if (nativeOnHeadersReceived && chromeObj && chromeObj.webRequest && typeof chromeObj.webRequest === 'object') {
      try {
        (chromeObj.webRequest as Record<string, unknown>).onHeadersReceived = nativeOnHeadersReceived;
      } catch {
        // Ignore if webRequest is non-writable in this context
      }
    }

    const webReq = chromeObj?.webRequest as Record<string, unknown> | undefined;
    const tabsApi = chromeObj?.tabs as
      | {
          query?: (q: Record<string, unknown>, cb: (tabs: Array<{ id?: number; url?: string; active?: boolean }>) => void) => void;
          onCreated?: { addListener?: (cb: (tab: { id?: number; url?: string; active?: boolean }) => void) => void };
          onUpdated?: { addListener?: (cb: (tabId: number, changeInfo: { url?: string }, tab?: { id?: number; url?: string; active?: boolean }) => void) => void };
          onActivated?: { addListener?: (cb: (info: { tabId?: number }) => void) => void };
          onRemoved?: { addListener?: (cb: (tabId: number) => void) => void };
        }
      | undefined;

    if (
      webReq &&
      typeof webReq === 'object' &&
      tabsApi &&
      typeof tabsApi === 'object' &&
      webReq.onBeforeRequest
    ) {
      const tabOrigins = new Map<number, string>();
      let activeTabId = -1;

      const originOf = (rawUrl: unknown): string => {
        if (typeof rawUrl !== 'string' || !/^https?:\/\//i.test(rawUrl)) return '';
        try {
          return new URL(rawUrl).origin;
        } catch {
          return '';
        }
      };

      const firstTabId = (): number => {
        const next = tabOrigins.keys().next();
        return !next.done && typeof next.value === 'number' ? next.value : -1;
      };

      const recordTab = (tab: { id?: number; url?: string; active?: boolean } | undefined): void => {
        if (!tab || typeof tab.id !== 'number' || tab.id < 0) return;
        const prev = tabOrigins.get(tab.id) ?? '';
        const nextOrigin = originOf(tab.url) || prev;
        tabOrigins.set(tab.id, nextOrigin);
        if (tab.active || activeTabId < 0) {
          activeTabId = tab.id;
        }
      };

      try {
        if (typeof tabsApi.query === 'function') {
          tabsApi.query({}, (tabs) => {
            if (!Array.isArray(tabs)) return;
            for (const tab of tabs) recordTab(tab);
          });
        }
        tabsApi.onCreated?.addListener?.((tab) => recordTab(tab));
        tabsApi.onUpdated?.addListener?.((tabId, changeInfo, tab) => {
          if (typeof tabId !== 'number' || tabId < 0) return;
          const orig = originOf(changeInfo?.url || tab?.url);
          if (orig) {
            tabOrigins.set(tabId, orig);
          } else if (!tabOrigins.has(tabId)) {
            tabOrigins.set(tabId, '');
          }
          if (tab?.active || activeTabId < 0) {
            activeTabId = tabId;
          }
        });
        tabsApi.onActivated?.addListener?.((info) => {
          if (info && typeof info.tabId === 'number' && info.tabId >= 0) {
            activeTabId = info.tabId;
            if (!tabOrigins.has(activeTabId)) tabOrigins.set(activeTabId, '');
          }
        });
        tabsApi.onRemoved?.addListener?.((tabId) => {
          tabOrigins.delete(tabId);
          if (activeTabId === tabId) {
            activeTabId = firstTabId();
          }
        });
      } catch {
        // Ignore if tabs API is restricted in this context
      }

      const resolveTabId = (details: Record<string, unknown> | null | undefined): number => {
        if (!details || typeof details.tabId !== 'number' || details.tabId >= 0) return -1;
        const url = details.url;
        if (typeof url !== 'string' || !/^(?:https?|wss?):\/\//i.test(url)) return -1;
        const initiator = details.initiator;
        if (typeof initiator === 'string' && initiator.startsWith('chrome-extension://')) {
          return -1;
        }

        if (details.type === 'main_frame') {
          const resolved = activeTabId >= 0 ? activeTabId : firstTabId();
          if (resolved >= 0) {
            const orig = originOf(url);
            if (orig) tabOrigins.set(resolved, orig);
          }
          return resolved;
        }

        const sourceOrigin = originOf(initiator || details.documentUrl);
        if (sourceOrigin) {
          for (const [id, orig] of tabOrigins.entries()) {
            if (orig === sourceOrigin) return id;
          }
        }
        if (activeTabId >= 0) return activeTabId;
        return tabOrigins.size === 1 ? firstTabId() : -1;
      };

      const stageNames = [
        'onBeforeRequest',
        'onBeforeSendHeaders',
        'onSendHeaders',
        'onHeadersReceived',
        'onBeforeRedirect',
        'onResponseStarted',
        'onCompleted',
        'onErrorOccurred',
      ];

      for (const stage of stageNames) {
        const origEvent = webReq[stage] as
          | {
              addListener?: (cb: (...args: unknown[]) => unknown, ...rest: unknown[]) => unknown;
              removeListener?: (cb: (...args: unknown[]) => unknown) => unknown;
              hasListener?: (cb: (...args: unknown[]) => unknown) => boolean;
            }
          | undefined;
        if (!origEvent || typeof origEvent.addListener !== 'function') continue;

        const listenerMap = new WeakMap<(...args: unknown[]) => unknown, (...args: unknown[]) => unknown>();
        const wrappedEvent = Object.create(origEvent) as Record<string, unknown>;

        wrappedEvent.addListener = (
          cb: (...args: unknown[]) => unknown,
          ...rest: unknown[]
        ): unknown => {
          if (typeof cb !== 'function') {
            return origEvent.addListener!(cb, ...rest);
          }
          let proxy = listenerMap.get(cb);
          if (!proxy) {
            proxy = (details: unknown, ...extraArgs: unknown[]) => {
              if (details && typeof details === 'object') {
                const det = details as Record<string, unknown>;
                if (det.tabId === -1) {
                  const resolved = resolveTabId(det);
                  if (resolved >= 0) {
                    return cb(Object.assign({}, det, { tabId: resolved }), ...extraArgs);
                  }
                }
              }
              return cb(details, ...extraArgs);
            };
            listenerMap.set(cb, proxy);
          }
          return origEvent.addListener!(proxy, ...rest);
        };

        if (typeof origEvent.removeListener === 'function') {
          wrappedEvent.removeListener = (cb: (...args: unknown[]) => unknown): unknown => {
            const proxy = typeof cb === 'function' ? listenerMap.get(cb) : undefined;
            return origEvent.removeListener!(proxy ?? cb);
          };
        }

        if (typeof origEvent.hasListener === 'function') {
          wrappedEvent.hasListener = (cb: (...args: unknown[]) => unknown): boolean => {
            const proxy = typeof cb === 'function' ? listenerMap.get(cb) : undefined;
            return origEvent.hasListener!(proxy ?? cb);
          };
        }

        try {
          webReq[stage] = wrappedEvent;
        } catch {
          // Ignore if stage property is non-writable
        }
      }
    }

    if (chromeObj && chromeObj.runtime && typeof chromeObj.runtime === 'object') {
      const runtimeObj = chromeObj.runtime as Record<string, unknown>;
      if (typeof runtimeObj.setUninstallURL !== 'function') {
        try {
          runtimeObj.setUninstallURL = (_url: string, cb?: () => void) => {
            if (typeof cb === 'function') cb();
            return Promise.resolve();
          };
        } catch {
          // Ignore if runtime is frozen/non-writable
        }
      }
    }

    // 5. Electron only implements chrome.storage.local; chrome.storage.sync answers with nothing. Extensions that
    //    keep their settings in sync storage (HaramBlur, 2026-12-07) then never read them back, so sync is local here.
    const storageObj = chromeObj?.storage as Record<string, unknown> | undefined;
    if (storageObj && typeof storageObj === 'object' && storageObj.local && storageObj.sync !== storageObj.local) {
      try {
        Object.defineProperty(storageObj, 'sync', { value: storageObj.local, configurable: true, writable: true, enumerable: true });
      } catch {
        try { storageObj.sync = storageObj.local; } catch { /* storage is frozen in this context */ }
      }
    }

    // 5b. electron-chrome-extensions answers chrome.storage.managed (settings an administrator pushes) with the
    //     extension's own local storage. uBlock copies managed storage into local storage on every start
    //     ("cachedManagedStorage"), so each start saved a copy of everything inside itself: by 2026-12-11 the feed
    //     browser's uBlock storage had grown to 3.7 GB, and reading it back froze BagLib and left pages blank while
    //     uBlock's blocking request listener waited. BagLib has no administrator policies: managed storage is empty.
    if (storageObj && typeof storageObj === 'object' && (!storageObj.managed || storageObj.managed === storageObj.local)) {
      const answer = <T,>(value: T, cb?: unknown): Promise<T> | undefined => {
        if (typeof cb === 'function') {
          (cb as (v: T) => void)(value);
          return undefined;
        }
        return Promise.resolve(value);
      };
      const readOnly = (...args: unknown[]) => answer(undefined, args.find((a) => typeof a === 'function'));
      const emptyManaged = {
        get: (keys?: unknown, cb?: unknown) => answer({}, typeof keys === 'function' ? keys : cb),
        getBytesInUse: (keys?: unknown, cb?: unknown) => answer(0, typeof keys === 'function' ? keys : cb),
        set: readOnly,
        remove: readOnly,
        clear: readOnly,
        onChanged: { addListener: () => undefined, removeListener: () => undefined, hasListener: () => false },
      };
      try {
        Object.defineProperty(storageObj, 'managed', { value: emptyManaged, configurable: true, writable: true, enumerable: true });
      } catch {
        try { storageObj.managed = emptyManaged; } catch { /* storage is frozen in this context */ }
      }
    }

    // 6. Electron never fires chrome.runtime.onInstalled, yet many extensions write their default settings there.
    //    In the extension's background context, call those listeners once per installed version.
    const runtimeApi = chromeObj?.runtime as
      | {
          getManifest?: () => { version?: string; background?: { page?: string; service_worker?: string } };
          onInstalled?: { addListener?: (cb: (details: Record<string, unknown>) => void) => void };
        }
      | undefined;
    const localArea = storageObj?.local as
      | { get?: (key: string, cb: (items: Record<string, unknown> | null) => void) => void; set?: (items: Record<string, unknown>, cb?: () => void) => void }
      | undefined;
    const isBackground = (() => {
      try {
        if (typeof (g as { ServiceWorkerGlobalScope?: unknown }).ServiceWorkerGlobalScope === 'function') return true;
        const page = runtimeApi?.getManifest?.().background?.page;
        const where = typeof location !== 'undefined' ? location.pathname.replace(/^\/+/, '') : '';
        return where === '_generated_background_page.html' || (Boolean(page) && where === page);
      } catch {
        return false;
      }
    })();
    const onInstalled = runtimeApi?.onInstalled;
    if (isBackground && onInstalled && typeof onInstalled.addListener === 'function' && localArea?.get && localArea.set) {
      const MARK = '__baglib_installed_version';
      const nativeAdd = onInstalled.addListener.bind(onInstalled);
      const listeners: Array<(details: Record<string, unknown>) => void> = [];
      let nativeFired = false;
      let scheduled = false;
      const version = String(runtimeApi?.getManifest?.().version ?? '');
      nativeAdd(() => {
        nativeFired = true;
        localArea.set?.({ [MARK]: version });
      });
      const dispatch = () => {
        localArea.get?.(MARK, (items) => {
          const previous = items && typeof items[MARK] === 'string' ? (items[MARK] as string) : '';
          if (nativeFired || previous === version) return;
          localArea.set?.({ [MARK]: version }, () => {
            const details = previous ? { reason: 'update', previousVersion: previous } : { reason: 'install' };
            for (const listener of listeners) {
              try { listener(details); } catch { /* the extension's own error */ }
            }
          });
        });
      };
      try {
        onInstalled.addListener = (cb: (details: Record<string, unknown>) => void) => {
          nativeAdd(cb);
          listeners.push(cb);
          if (!scheduled) {
            scheduled = true;
            setTimeout(dispatch, 0);
          }
        };
      } catch {
        // onInstalled is frozen in this context
      }
    }

    if (chromeObj && g.browser !== chromeObj) {
      try {
        Object.defineProperty(g, 'browser', {
          value: chromeObj,
          configurable: true,
          writable: true,
          enumerable: true,
        });
      } catch {
        g.browser = chromeObj;
      }
    }

    try {
      delete g.__baglibNativeWebReqOnHeadersReceived;
      delete g.__baglibDnrBridge;
    } catch {
      // Non-fatal
    }
  } catch {
    // Non-fatal in restricted extension contexts
  }
}

if (isExtensionContext()) {
  if (typeof process !== 'undefined' && process.contextIsolated && contextBridge) {
    try {
      if ('executeInMainWorld' in contextBridge) {
        contextBridge.executeInMainWorld({ func: mainWorldPost });
      }
    } catch {
      // Non-fatal
    }
  } else {
    mainWorldPost();
  }
}
