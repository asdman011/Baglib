import { contextBridge, ipcRenderer } from 'electron';

/**
 * Layer 2 + Layer 3 Pre-Freeze Extension Preload Script (runs BEFORE `crx-mv2-preload` / `crx-mv3-preload`).
 * 1. Preserves native Chromium `chrome.webRequest.onHeadersReceived` in the main world so
 *    `electron-chrome-extensions` does not permanently shadow it with a non-blocking emitter.
 * 2. Installs `chrome.declarativeNetRequest` in the MAIN WORLD before `electron-chrome-extensions`
 *    freezes `globalThis.chrome`, backed by an isolated-world IPC bridge to `DnrRuleEngine`.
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
function mainWorldPre(): void {
  try {
    const g = globalThis as Record<string, unknown>;
    const chromeObj = (g.chrome && typeof g.chrome === 'object'
      ? g.chrome
      : (g.chrome = {})) as Record<string, unknown>;

    // Preserve native Chromium chrome.webRequest.onHeadersReceived before electron-chrome-extensions shadows it
    const webReq = chromeObj.webRequest as Record<string, unknown> | undefined;
    if (
      webReq &&
      typeof webReq === 'object' &&
      webReq.onHeadersReceived &&
      typeof (webReq.onHeadersReceived as { addListener?: unknown }).addListener === 'function'
    ) {
      g.__baglibNativeWebReqOnHeadersReceived = webReq.onHeadersReceived;
    }

    // Install chrome.declarativeNetRequest in the main world before Object.freeze(chrome)
    const bridge = g.__baglibDnrBridge as
      | { invokeDnr?: (channel: string, extId: string, payload?: unknown) => Promise<unknown> }
      | undefined;

    if (!chromeObj.declarativeNetRequest && bridge && typeof bridge.invokeDnr === 'function') {
      const invokeDnr = bridge.invokeDnr.bind(bridge);
      const getExtensionId = (): string => {
        const runtimeObj = chromeObj.runtime as { id?: string } | undefined;
        if (runtimeObj && typeof runtimeObj.id === 'string' && runtimeObj.id) return runtimeObj.id;
        try {
          if (typeof location !== 'undefined' && location.hostname) return location.hostname;
        } catch {
          // Ignore
        }
        return '';
      };

      const callDnr = <T>(channel: string, payload?: unknown): Promise<T> =>
        invokeDnr(channel, getExtensionId(), payload) as Promise<T>;

      chromeObj.declarativeNetRequest = {
        RuleActionType: {
          BLOCK: 'block',
          REDIRECT: 'redirect',
          ALLOW: 'allow',
          UPGRADE_SCHEME: 'upgradeScheme',
          MODIFY_HEADERS: 'modifyHeaders',
          ALLOW_ALL_REQUESTS: 'allowAllRequests',
        },
        ResourceType: {
          MAIN_FRAME: 'main_frame',
          SUB_FRAME: 'sub_frame',
          STYLESHEET: 'stylesheet',
          SCRIPT: 'script',
          IMAGE: 'image',
          FONT: 'font',
          OBJECT: 'object',
          XMLHTTPREQUEST: 'xmlhttprequest',
          PING: 'ping',
          CSP_REPORT: 'csp_report',
          MEDIA: 'media',
          WEBSOCKET: 'websocket',
          OTHER: 'other',
        },
        HeaderOperation: {
          APPEND: 'append',
          SET: 'set',
          REMOVE: 'remove',
        },
        DYNAMIC_RULESET_ID: '_dynamic',
        SESSION_RULESET_ID: '_session',
        MAX_NUMBER_OF_DYNAMIC_AND_SESSION_RULES: 5000,
        MAX_NUMBER_OF_REGEX_RULES: 1000,
        updateDynamicRules(
          options: { removeRuleIds?: number[]; addRules?: unknown[] },
          callback?: () => void,
        ): Promise<void> {
          const promise = callDnr<void>('baglib-dnr:update-dynamic-rules', options);
          if (typeof callback === 'function') {
            promise.then(() => callback(), () => callback());
          }
          return promise;
        },
        getDynamicRules(
          filterOrCallback?: unknown,
          maybeCallback?: (rules: unknown[]) => void,
        ): Promise<unknown[]> {
          const cb = typeof filterOrCallback === 'function' ? filterOrCallback : maybeCallback;
          const filter = typeof filterOrCallback === 'object' ? filterOrCallback : undefined;
          const promise = callDnr<unknown[]>('baglib-dnr:get-dynamic-rules', filter);
          if (typeof cb === 'function') {
            promise.then((rules) => cb(rules), () => cb([]));
          }
          return promise;
        },
        updateSessionRules(
          options: { removeRuleIds?: number[]; addRules?: unknown[] },
          callback?: () => void,
        ): Promise<void> {
          const promise = callDnr<void>('baglib-dnr:update-session-rules', options);
          if (typeof callback === 'function') {
            promise.then(() => callback(), () => callback());
          }
          return promise;
        },
        getSessionRules(
          filterOrCallback?: unknown,
          maybeCallback?: (rules: unknown[]) => void,
        ): Promise<unknown[]> {
          const cb = typeof filterOrCallback === 'function' ? filterOrCallback : maybeCallback;
          const filter = typeof filterOrCallback === 'object' ? filterOrCallback : undefined;
          const promise = callDnr<unknown[]>('baglib-dnr:get-session-rules', filter);
          if (typeof cb === 'function') {
            promise.then((rules) => cb(rules), () => cb([]));
          }
          return promise;
        },
        updateEnabledRulesets(
          options: { disableRulesetIds?: string[]; enableRulesetIds?: string[] },
          callback?: () => void,
        ): Promise<void> {
          const promise = callDnr<void>('baglib-dnr:update-enabled-rulesets', options);
          if (typeof callback === 'function') {
            promise.then(() => callback(), () => callback());
          }
          return promise;
        },
        getEnabledRulesets(callback?: (ids: string[]) => void): Promise<string[]> {
          const promise = callDnr<string[]>('baglib-dnr:get-enabled-rulesets');
          if (typeof callback === 'function') {
            promise.then((ids) => callback(ids), () => callback([]));
          }
          return promise;
        },
      };
    }

    if (!chromeObj.offscreen && bridge && typeof bridge.invokeDnr === 'function') {
      const invokeExt = bridge.invokeDnr.bind(bridge);
      const getExtensionId = (): string => {
        const runtimeObj = chromeObj.runtime as { id?: string } | undefined;
        if (runtimeObj && typeof runtimeObj.id === 'string' && runtimeObj.id) return runtimeObj.id;
        try {
          if (typeof location !== 'undefined' && location.hostname) return location.hostname;
        } catch {
          // Ignore
        }
        return '';
      };

      const callOffscreen = <T>(channel: string, payload?: unknown): Promise<T> =>
        invokeExt(channel, getExtensionId(), payload) as Promise<T>;

      chromeObj.offscreen = {
        Reason: {
          TESTING: 'TESTING',
          AUDIO_PLAYBACK: 'AUDIO_PLAYBACK',
          IFRAME_SCRIPTING: 'IFRAME_SCRIPTING',
          DOM_SCRAPING: 'DOM_SCRAPING',
          BLOBS: 'BLOBS',
          DOM_PARSER: 'DOM_PARSER',
          USER_MEDIA: 'USER_MEDIA',
          DISPLAY_MEDIA: 'DISPLAY_MEDIA',
          WEB_RTC: 'WEB_RTC',
          CLIPBOARD: 'CLIPBOARD',
          LOCAL_STORAGE: 'LOCAL_STORAGE',
          WORKERS: 'WORKERS',
          BATTERY_STATUS: 'BATTERY_STATUS',
          MATCH_MEDIA: 'MATCH_MEDIA',
          GEOLOCATION: 'GEOLOCATION',
        },
        createDocument(
          parameters: { url: string; reasons?: string[]; justification?: string },
          callback?: () => void,
        ): Promise<void> {
          const promise = callOffscreen<void>('baglib-offscreen:create-document', parameters);
          if (typeof callback === 'function') {
            promise.then(() => callback(), () => callback());
          }
          return promise;
        },
        closeDocument(callback?: () => void): Promise<void> {
          const promise = callOffscreen<void>('baglib-offscreen:close-document');
          if (typeof callback === 'function') {
            promise.then(() => callback(), () => callback());
          }
          return promise;
        },
        hasDocument(callback?: (hasDoc: boolean) => void): Promise<boolean> {
          const promise = callOffscreen<boolean>('baglib-offscreen:has-document');
          if (typeof callback === 'function') {
            promise.then((hasDoc) => callback(Boolean(hasDoc)), () => callback(false));
          }
          return promise;
        },
      };
    }
  } catch {
    // Non-fatal in restricted extension contexts
  }
}

if (isExtensionContext()) {
  const invokeDnr = (channel: string, extId: string, payload?: unknown) =>
    ipcRenderer && typeof ipcRenderer.invoke === 'function'
      ? ipcRenderer.invoke(channel, extId, payload)
      : Promise.resolve(undefined);

  if (typeof process !== 'undefined' && process.contextIsolated && contextBridge) {
    try {
      contextBridge.exposeInMainWorld('__baglibDnrBridge', { invokeDnr });
    } catch {
      // May already be exposed
    }
    try {
      if ('executeInMainWorld' in contextBridge) {
        contextBridge.executeInMainWorld({ func: mainWorldPre });
      }
    } catch {
      // Non-fatal
    }
  } else {
    (globalThis as Record<string, unknown>).__baglibDnrBridge = { invokeDnr };
    mainWorldPre();
  }
}
