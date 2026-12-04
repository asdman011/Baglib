import { app, BrowserWindow } from 'electron';
import { FEED_PARTITION, isValidHttpUrl } from '../../../shared/feed';
import { COOKIE_AUTOCONSENT_SCRIPT } from './cookie-autoconsent';

const DEFAULT_TIMEOUT_MS = 15_000;

let sharedWindow: BrowserWindow | null = null;
let queue: Promise<unknown> = Promise.resolve();
let disposed = false;

function getHiddenWindow(): BrowserWindow {
  if (disposed) throw new Error('hidden-fetch-disposed');
  if (sharedWindow && !sharedWindow.isDestroyed()) return sharedWindow;

  const owner = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    parent: owner,
    skipTaskbar: true,
    webPreferences: {
      partition: FEED_PARTITION,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
      webgl: false,
    },
  });
  win.webContents.setAudioMuted(true);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  sharedWindow = win;
  return win;
}

export function disposeHiddenFetchWindow(): void {
  disposed = true;
  if (sharedWindow && !sharedWindow.isDestroyed()) {
    try {
      sharedWindow.destroy();
    } catch {
      // Safe teardown
    }
  }
  sharedWindow = null;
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
 * fail with 403/bot checks. Never attempts to bypass CAPTCHAs or login paywalls — surfaces those clearly.
 */
export function fetchViaHiddenBrowserWindow(
  targetUrl: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<HiddenBrowserFetchResult> {
  if (!isValidHttpUrl(targetUrl)) return Promise.reject(new Error('invalid-url'));
  if (!app?.isReady?.()) return Promise.reject(new Error('app-not-ready'));

  // Reset disposed flag if app restarted in tests
  disposed = false;

  const task = queue.then(() => runHiddenFetch(targetUrl, timeoutMs));
  queue = task.catch(() => {});
  return task;
}

async function runHiddenFetch(
  targetUrl: string,
  timeoutMs: number,
): Promise<HiddenBrowserFetchResult> {
  const win = getHiddenWindow();
  const wc = win.webContents;

  return new Promise<HiddenBrowserFetchResult>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('http-403-timeout'));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      wc.removeListener('did-finish-load', onFinish);
      wc.removeListener('did-fail-load', onFail);
    };

    const onFail = (_ev: Electron.Event, errorCode: number, errorDescription: string, _validatedUrl: string, isMainFrame: boolean) => {
      if (!isMainFrame || errorCode === -3 || settled) return;
      settled = true;
      cleanup();
      reject(new Error(`hidden-fetch-failed:${errorDescription || errorCode}`));
    };

    const onFinish = async () => {
      if (settled) return;
      try {
        await wc.executeJavaScript(COOKIE_AUTOCONSENT_SCRIPT).catch(() => {});
        // Allow short settle for dynamic JS article hydration / CMP dismissal
        await new Promise((r) => setTimeout(r, 450));

        const extracted = (await wc.executeJavaScript(`(() => {
          const xmlRoot = document.querySelector('#webkit-xml-viewer-source-xml');
          if (xmlRoot) {
            return { isXml: true, body: xmlRoot.innerHTML, url: window.location.href };
          }
          const pre = document.body && document.body.children.length === 1 && document.body.firstElementChild?.tagName === 'PRE'
            ? document.body.firstElementChild.textContent || ''
            : '';
          if (pre && /^\\s*(<\\?xml|<rss|<feed|\\{)/i.test(pre)) {
            return { isXml: true, body: pre, url: window.location.href };
          }
          return {
            isXml: false,
            body: document.documentElement ? document.documentElement.outerHTML : '',
            url: window.location.href,
          };
        })()`)) as { isXml: boolean; body: string; url: string };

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
        settled = true;
        cleanup();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    wc.on('did-finish-load', onFinish);
    wc.on('did-fail-load', onFail);
    void wc.loadURL(targetUrl).catch((err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
    });
  });
}
