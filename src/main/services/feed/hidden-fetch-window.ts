import { app, BrowserWindow, session } from 'electron';
import { FEED_PARTITION, isValidHttpUrl } from '../../../shared/feed';
import { ensureFeedExtensionsReady } from '../browser/extension-loader';

export const FEED_FAST_FETCH_PARTITION = 'persist:baglib-feed-fastfetch';

const DEFAULT_TIMEOUT_MS = 8_000;
const BLOCKED_FETCH_RESOURCE_TYPES = new Set(['image', 'media', 'font', 'stylesheet']);

let sharedFeedWindow: BrowserWindow | null = null;
let sharedBypassWindow: BrowserWindow | null = null;
let fastFilterAttached = false;
let queue: Promise<unknown> = Promise.resolve();
let disposed = false;

function ensureFastFetchFilter(): void {
  if (fastFilterAttached || typeof session?.fromPartition !== 'function') return;
  try {
    const fastSession = session.fromPartition(FEED_FAST_FETCH_PARTITION);
    fastSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      if (BLOCKED_FETCH_RESOURCE_TYPES.has(details.resourceType)) {
        callback({ cancel: true });
        return;
      }
      callback({ cancel: false });
    });
    fastFilterAttached = true;
  } catch {
    // Non-fatal if session filtering unavailable in test harness
  }
}

function getHiddenWindow(bypassExtensions = false): BrowserWindow {
  if (disposed) throw new Error('hidden-fetch-disposed');
  if (bypassExtensions) {
    if (sharedBypassWindow && !sharedBypassWindow.isDestroyed()) return sharedBypassWindow;
    ensureFastFetchFilter();
  } else {
    if (sharedFeedWindow && !sharedFeedWindow.isDestroyed()) return sharedFeedWindow;
  }

  const partition = bypassExtensions ? FEED_FAST_FETCH_PARTITION : FEED_PARTITION;
  const owner = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    parent: owner,
    skipTaskbar: true,
    webPreferences: {
      partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
      images: false,
      webgl: false,
    },
  });
  win.webContents.setAudioMuted(true);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  if (bypassExtensions) sharedBypassWindow = win;
  else sharedFeedWindow = win;
  return win;
}

export function disposeHiddenFetchWindow(): void {
  disposed = true;
  for (const win of [sharedFeedWindow, sharedBypassWindow]) {
    if (win && !win.isDestroyed()) {
      try {
        win.destroy();
      } catch {
        // Safe teardown
      }
    }
  }
  sharedFeedWindow = null;
  sharedBypassWindow = null;
}

export interface HiddenBrowserFetchResult {
  htmlOrXml: string;
  finalUrl: string;
  isXml: boolean;
}

const CHALLENGE_REGEX =
  /(Just a moment\.\.\.|Checking your browser before accessing|cf-browser-verification|g-recaptcha|cf-turnstile|Enable JavaScript and cookies to continue)/i;

/**
 * Fetches rendered HTML or RSS/Atom XML via an isolated hidden Chromium BrowserWindow when bare HTTP fetches
 * fail with 403/406/bot checks. Blocks images/CSS/fonts/media and extracts at dom-ready for sub-2s completion.
 * Never attempts to bypass CAPTCHAs or login paywalls — surfaces those clearly.
 */
export function fetchViaHiddenBrowserWindow(
  targetUrl: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  options?: { bypassExtensions?: boolean },
): Promise<HiddenBrowserFetchResult> {
  if (!isValidHttpUrl(targetUrl)) return Promise.reject(new Error('invalid-url'));
  if (!app?.isReady?.()) return Promise.reject(new Error('app-not-ready'));

  disposed = false;
  const bypassExtensions = Boolean(options?.bypassExtensions);

  const task = queue.then(async () => {
    if (!bypassExtensions) {
      await ensureFeedExtensionsReady();
    }
    return runHiddenFetch(targetUrl, timeoutMs, bypassExtensions);
  });
  queue = task.catch(() => {});
  return task;
}

async function runHiddenFetch(
  targetUrl: string,
  timeoutMs: number,
  bypassExtensions: boolean,
): Promise<HiddenBrowserFetchResult> {
  const win = getHiddenWindow(bypassExtensions);
  const wc = win.webContents;

  return new Promise<HiddenBrowserFetchResult>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('http-403-timeout'));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      wc.removeListener('dom-ready', onDomReady);
      wc.removeListener('did-fail-load', onFail);
    };

    const onFail = (
      _ev: Electron.Event,
      errorCode: number,
      errorDescription: string,
      _validatedUrl: string,
      isMainFrame: boolean,
    ) => {
      if (!isMainFrame || errorCode === -3 || settled) return;
      settled = true;
      cleanup();
      reject(new Error(`hidden-fetch-failed:${errorDescription || errorCode}`));
    };

    const readDomSnapshot = async () =>
      (await wc.executeJavaScript(`(() => {
        const xmlRoot = document.querySelector('#webkit-xml-viewer-source-xml');
        if (xmlRoot) {
          return { isXml: true, ready: true, body: xmlRoot.innerHTML, url: window.location.href };
        }
        const pre = document.body && document.body.children.length === 1 && document.body.firstElementChild?.tagName === 'PRE'
          ? document.body.firstElementChild.textContent || ''
          : '';
        if (pre && /^\\s*(<\\?xml|<rss|<feed|\\{)/i.test(pre)) {
          return { isXml: true, ready: true, body: pre, url: window.location.href };
        }
        const textLen = (document.body?.innerText || '').trim().length;
        return {
          isXml: false,
          ready: textLen >= 200,
          body: document.documentElement ? document.documentElement.outerHTML : '',
          url: window.location.href,
        };
      })()`)) as { isXml: boolean; ready: boolean; body: string; url: string };

    const onDomReady = async () => {
      if (settled) return;
      try {
        let extracted = await readDomSnapshot();
        // Poll up to 1,200ms only when SPA body has not yet hydrated meaningful text
        const settleDeadline = Date.now() + 1200;
        while (!extracted.ready && Date.now() < settleDeadline && !settled) {
          await new Promise((r) => setTimeout(r, 200));
          if (settled || wc.isDestroyed()) return;
          extracted = await readDomSnapshot();
        }

        settled = true;
        cleanup();

        const trimmed = (extracted.body || '').trim();
        if (!trimmed) {
          reject(new Error('http-403-empty'));
          return;
        }
        if (CHALLENGE_REGEX.test(trimmed.slice(0, 16_000))) {
          reject(new Error('http-403-captcha-or-challenge'));
          return;
        }

        resolve({
          htmlOrXml: extracted.body,
          finalUrl: extracted.url && isValidHttpUrl(extracted.url) ? extracted.url : targetUrl,
          isXml: extracted.isXml,
        });
      } catch (err) {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    wc.on('dom-ready', onDomReady);
    wc.on('did-fail-load', onFail);
    void wc.loadURL(targetUrl).catch((err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
    });
  });
}
