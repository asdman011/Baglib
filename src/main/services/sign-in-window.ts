import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

/**
 * Sign-in in a small window of the user's own default browser (KEY-64), so their saved passwords and
 * autofill work. Never an Electron window: providers refuse those, and saved passwords are not there.
 *
 * A browser that is already running ignores `--window-size` (checked with Edge on 2026-11-29), so the
 * window first opens a page of ours on this computer that makes itself small and then goes on to the provider.
 */
export interface SignInBrowser {
  /** The program of the default browser, when the system tells. */
  defaultBrowser(): Promise<string | null>;
  /** Starts a program without a shell; false when it could not be started. */
  start(file: string, args: string[]): Promise<boolean>;
  openTab(url: string): Promise<void>;
}
export const SIGN_IN_SIZE = { width: 520, height: 720 } as const;
const HOSTS = ['accounts.google.com', 'login.microsoftonline.com', 'www.dropbox.com'];
/** Chromium browsers open a window without tabs for `--app`. Others get a normal tab. */
const APP_WINDOW = /^(?:msedge|chrome|brave|vivaldi|chromium)\.exe$/iu;

export function signInAddress(address: string, serverHost?: string): URL {
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.username || url.password || !HOSTS.includes(url.host) && url.host !== serverHost) throw new Error('invalid-request');
  return url;
}

export async function openSignInWindow(address: string, browser: SignInBrowser, serverHost?: string): Promise<'window' | 'tab'> {
  const url = signInAddress(address, serverHost);
  const program = await browser.defaultBrowser().catch(() => null);
  if (program && path.win32.isAbsolute(program) && APP_WINDOW.test(path.win32.basename(program))) {
    const page = await startPage(url.href).catch(() => null);
    if (page && await browser.start(program, [`--app=${page.address}`, `--window-size=${SIGN_IN_SIZE.width},${SIGN_IN_SIZE.height}`]).catch(() => false)) return 'window';
    page?.close();
  }
  await browser.openTab(url.href);
  return 'tab';
}

/** A page at an address nobody can guess, on this computer only, for half a minute. */
export function startPage(target: string): Promise<{ address: string; close(): void }> {
  return new Promise((resolve, reject) => {
    const key = randomBytes(24).toString('base64url'), nonce = randomBytes(16).toString('base64');
    const script = `try{const w=${SIGN_IN_SIZE.width},h=${SIGN_IN_SIZE.height};resizeTo(w,h);moveTo((screen.availLeft||0)+Math.max(0,(screen.availWidth-w)/2),(screen.availTop||0)+Math.max(0,(screen.availHeight-h)/2))}catch{}setTimeout(()=>location.replace(${JSON.stringify(target).replaceAll('<', '\\u003c')}),250)`;
    let host = '';
    const server = createServer((request, response) => {
      if (request.method !== 'GET' || request.url !== `/${key}` || request.headers.host !== host) { response.writeHead(404).end(); return; }
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; frame-ancestors 'none'` });
      response.end(`<!doctype html><meta charset="utf-8"><title>BagLib</title><script nonce="${nonce}">${script}</script>`);
    });
    const close = () => { clearTimeout(timer); server.close(); server.closeAllConnections(); };
    const timer = setTimeout(close, 30_000);
    timer.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const bound = server.address();
      if (!bound || typeof bound === 'string') { close(); reject(new Error('login-failed')); return; }
      host = `127.0.0.1:${bound.port}`;
      server.unref();
      resolve({ address: `http://${host}/${key}`, close });
    });
  });
}
