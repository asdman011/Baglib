import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { errorMessage } from '../../../shared/errors';
import { ANNAS_PARTITION, type AnnasDownloadPreference, type AnnasDownloadStatus, type AnnasStatusUpdate } from '../../../shared/annas-download';
import { libgenDownloadService, MIME_EXTENSION_MAP, type LibgenDownloadResult } from './libgen-download.service';

/**
 * Downloads a file from Anna's Archive the way a visitor does in a browser, using only the free routes the site offers:
 * the md5 page lists the partner servers, a "slow partner server" page either shows "Download now" or a wait timer,
 * and the link is followed once the page itself shows it.
 *
 * Deliberately not done: the members-only fast servers, skipping or shortening a wait timer, and solving any check
 * page. A page that only a person can pass is reported as `challenge` so the user can open it in their browser.
 * See docs/features/feature - Anna's Archive Download.md.
 */

export type AnnasServerKind = 'fast' | 'slow-waitlist' | 'slow-no-waitlist';

export interface AnnasServerOption {
  kind: AnnasServerKind;
  /** Site-relative path, e.g. /slow_download/<md5>/0/8 */
  path: string;
  /** The label the page shows, e.g. "Slow Partner Server #9". */
  label: string;
}

export type AnnasSlowPage =
  | { state: 'ready'; url: string; shortUrl?: string }
  | { state: 'wait'; seconds: number }
  | { state: 'challenge' }
  | { state: 'unavailable'; message: string };

const decode = (text: string) => text
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const textOf = (fragment: string) => decode(fragment.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const withoutScripts = (html: string) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, '');

/** The download servers an md5 page offers, in page order. External sites (Z-Library, torrents) are not included. */
export function parseAnnasDownloadOptions(html: string, md5: string): AnnasServerOption[] {
  const clean = md5.toLowerCase();
  const body = withoutScripts(html);
  const options: AnnasServerOption[] = [];
  const seen = new Set<string>();
  const anchor = /<a\b[^>]*href="(\/(fast|slow)_download\/([a-f0-9]{32})\/\d+\/\d+)"[^>]*>([\s\S]*?)<\/a>([\s\S]{0,400}?)(?=<a\b|<\/li>|$)/gi;
  for (const match of body.matchAll(anchor)) {
    const [, href, speed, hash, inner, after] = match;
    if (!href || hash?.toLowerCase() !== clean || seen.has(href)) continue;
    const label = textOf(inner ?? '');
    // The "(open in viewer)", "(ip)" variants carry a query string and are skipped by the href pattern above.
    if (!/partner server/i.test(label)) continue;
    seen.add(href);
    const description = `${label} ${textOf(after ?? '')}`;
    const kind: AnnasServerKind = speed === 'fast' ? 'fast' : /no waitlist/i.test(description) ? 'slow-no-waitlist' : 'slow-waitlist';
    options.push({ kind, path: href, label: label.replace(/\s*[⭐️]+\s*$/u, '').trim() });
  }
  return options;
}

/**
 * Free servers in the order to try them. Fast servers are members-only and never used.
 * `no-wait` tries the servers without a waitlist first (slower transfer, no timer); `waitlist` tries the faster ones first.
 */
export function orderAnnasServers(options: AnnasServerOption[], preference: AnnasDownloadPreference): AnnasServerOption[] {
  const noWait = options.filter(option => option.kind === 'slow-no-waitlist');
  const waitlist = options.filter(option => option.kind === 'slow-waitlist');
  return preference === 'waitlist' ? [...waitlist, ...noWait] : [...noWait, ...waitlist];
}

/** Host of an origin from the source URL file, or '' when unparseable. */
function hostOf(origin: string): string {
  try { return new URL(origin).host; } catch { return ''; }
}

/**
 * What a slow-download page currently shows. A timer always wins over a link, so a wait is never skipped.
 * `siteOrigins` are the Anna's Archive mirrors from the source URL file (sources.annas): links back to the site itself
 * are never taken as the file link, whatever domain the site moves to.
 */
export function parseAnnasSlowPage(html: string, title = '', siteOrigins: string[] = []): AnnasSlowPage {
  if (/ddos-guard/i.test(title) || /<title>\s*DDoS-Guard/i.test(html) || /cf-turnstile|g-recaptcha|h-captcha/i.test(html)) {
    return { state: 'challenge' };
  }
  const body = withoutScripts(html);
  const siteHosts = siteOrigins.map(hostOf).filter(Boolean);
  const countdown = body.match(/js-partner-countdown[^>]*>\s*(\d{1,5})\s*</i)
    ?? textOf(body).match(/\bwait\s+(\d{1,5})\s+seconds?\b/i);
  if (countdown?.[1]) return { state: 'wait', seconds: Number(countdown[1]) };

  const links = [...body.matchAll(/<a\b[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
    .map(([, href, inner]) => ({ href: decode(href ?? ''), text: textOf(inner ?? '') }))
    .filter(link => {
      const host = hostOf(link.href);
      return !siteHosts.some(site => host === site || host.endsWith(`.${site}`));
    });
  const main = links.find(link => /download now/i.test(link.text));
  if (main) {
    const short = links.find(link => /short filename/i.test(link.text));
    return { state: 'ready', url: main.href, ...(short ? { shortUrl: short.href } : {}) };
  }
  const mainText = textOf(body.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? body).slice(0, 300);
  return { state: 'unavailable', message: mainText };
}

/** "…--  Anna’s Archive.azw3" → ".azw3". */
export function extensionFromUrl(url: string): string {
  try {
    const name = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');
    const ext = path.extname(name).toLowerCase();
    return /^\.[a-z0-9]{2,5}$/.test(ext) ? ext : '';
  } catch { return ''; }
}

/** One browser tab the service drives. The Electron one is below; tests pass a fake. */
export interface AnnasPageDriver {
  load(url: string): Promise<void>;
  read(): Promise<{ html: string; title: string; url: string }>;
  /** Follows a file link in the same browser session and saves it; resolves when the transfer ends. */
  download(url: string, savePath: string, onProgress: (received: number, total: number) => void, signal: AbortSignal): Promise<{ ok: boolean; error?: string }>;
  close(): void;
}

export interface AnnasDownloadOptions {
  md5: string;
  filename: string;
  mirrors: string[];
  preference?: AnnasDownloadPreference;
  targetDirectory?: string;
  onStatus?: (status: AnnasDownloadStatus) => void;
  signal?: AbortSignal;
}

export interface AnnasTimings {
  pageTimeoutMs: number;
  pollMs: number;
  /** Longest single wait the service accepts before trying another server. */
  maxWaitSeconds: number;
  maxServers: number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
}

const DEFAULT_TIMINGS: AnnasTimings = {
  pageTimeoutMs: 30_000,
  pollMs: 1000,
  maxWaitSeconds: 15 * 60,
  maxServers: 6,
  sleep: (ms, signal) => new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('cancelled'));
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
    const stop = () => { clearTimeout(timer); reject(new Error('cancelled')); };
    signal?.addEventListener('abort', stop, { once: true });
  }),
};

export class AnnasDownloadService {
  constructor(
    private readonly openDriver: () => AnnasPageDriver,
    private readonly timings: AnnasTimings = DEFAULT_TIMINGS,
  ) {}

  async download(options: AnnasDownloadOptions): Promise<LibgenDownloadResult & { server?: string }> {
    const md5 = options.md5.trim().toLowerCase();
    if (!/^[a-f0-9]{32}$/.test(md5)) return { success: false, error: 'invalid-md5' };
    const signal = options.signal ?? new AbortController().signal;
    const status = (value: AnnasStatusUpdate) => options.onStatus?.({ md5, ...value } as AnnasDownloadStatus);
    const driver = this.openDriver();
    let lastError = 'no-free-server';
    try {
      status({ phase: 'connecting' });
      const found = await this.findServers(driver, md5, options.mirrors, signal);
      if (!found) return { success: false, error: lastError === 'challenge' ? 'challenge' : 'not-found' };
      const servers = orderAnnasServers(found.options, options.preference ?? 'no-wait').slice(0, this.timings.maxServers);
      if (!servers.length) return { success: false, error: 'no-free-server' };

      for (const server of servers) {
        if (signal.aborted) return { success: false, error: 'cancelled' };
        const link = await this.waitForLink(driver, `${found.mirror}${server.path}`, server, options.mirrors, signal, status).catch((error: unknown) => {
          lastError = errorMessage(error) || 'page-failed';
          return null;
        });
        if (signal.aborted) return { success: false, error: 'cancelled' };
        if (!link) continue;
        const result = await this.fetchFile(driver, link, server, md5, options, signal, status);
        if (result.success) return { ...result, server: server.label };
        lastError = result.error ?? 'download-failed';
        if (lastError === 'cancelled') return result;
        status({ phase: 'retrying', server: server.label, reason: lastError });
      }
      return { success: false, error: lastError };
    } catch (error: unknown) {
      return { success: false, error: signal.aborted ? 'cancelled' : errorMessage(error) || 'download-failed' };
    } finally {
      driver.close();
    }
  }

  private async settle(driver: AnnasPageDriver, signal: AbortSignal, ready: (page: { html: string; title: string }) => boolean) {
    const start = Date.now();
    let page = await driver.read();
    // The site's own browser check runs in the page; wait for it like a visitor would.
    while (!ready(page) && Date.now() - start < this.timings.pageTimeoutMs) {
      await this.timings.sleep(this.timings.pollMs, signal);
      page = await driver.read();
    }
    return page;
  }

  private async findServers(driver: AnnasPageDriver, md5: string, mirrors: string[], signal: AbortSignal) {
    for (const mirror of mirrors) {
      try {
        await driver.load(`${mirror}/md5/${md5}`);
        const page = await this.settle(driver, signal, p => /(slow|fast)_download\//.test(p.html) && !/ddos-guard/i.test(p.title));
        const options = parseAnnasDownloadOptions(page.html, md5);
        if (options.length) return { mirror, options };
      } catch (error: unknown) {
        if (signal.aborted) throw error;
      }
    }
    return null;
  }

  private async waitForLink(
    driver: AnnasPageDriver,
    pageUrl: string,
    server: AnnasServerOption,
    siteOrigins: string[],
    signal: AbortSignal,
    status: (value: AnnasStatusUpdate) => void,
  ): Promise<{ url: string } | null> {
    await driver.load(pageUrl);
    let waited = 0;
    for (;;) {
      const page = await this.settle(driver, signal, p => parseAnnasSlowPage(p.html, p.title, siteOrigins).state !== 'challenge');
      const parsed = parseAnnasSlowPage(page.html, page.title, siteOrigins);
      if (parsed.state === 'ready') return { url: parsed.url };
      if (parsed.state === 'challenge') throw new Error('challenge');
      if (parsed.state === 'unavailable') { status({ phase: 'retrying', server: server.label, reason: 'unavailable' }); return null; }
      // A wait timer: show it, wait the full time, then read the page again (it reloads itself when the time is up).
      if (waited + parsed.seconds > this.timings.maxWaitSeconds) { status({ phase: 'retrying', server: server.label, reason: 'wait-too-long' }); return null; }
      status({ phase: 'waiting', server: server.label, seconds: parsed.seconds, until: Date.now() + parsed.seconds * 1000 });
      await this.timings.sleep(parsed.seconds * 1000, signal);
      waited += parsed.seconds;
      await this.timings.sleep(1500, signal);
      const after = await driver.read();
      if (parseAnnasSlowPage(after.html, after.title, siteOrigins).state === 'wait' && after.url === pageUrl) await driver.load(pageUrl);
    }
  }

  private async fetchFile(
    driver: AnnasPageDriver,
    link: { url: string },
    server: AnnasServerOption,
    md5: string,
    options: AnnasDownloadOptions,
    signal: AbortSignal,
    status: (value: AnnasStatusUpdate) => void,
  ): Promise<LibgenDownloadResult> {
    const targetDir = options.targetDirectory ?? defaultDownloadsDir();
    fs.mkdirSync(targetDir, { recursive: true });
    const tempPath = path.join(targetDir, `.tmp_annas_${md5}_${Date.now()}`);
    const started = Date.now();
    status({ phase: 'downloading', server: server.label, received: 0, total: 0, percent: 0, bytesPerSecond: 0 });
    let lastEmit = 0;
    const outcome = await driver.download(link.url, tempPath, (received, total) => {
      const now = Date.now();
      if (now - lastEmit < 400 && received < total) return;
      lastEmit = now;
      const seconds = Math.max(0.001, (now - started) / 1000);
      status({ phase: 'downloading', server: server.label, received, total, percent: total > 0 ? Math.min(100, Math.round(received / total * 100)) : 0, bytesPerSecond: Math.round(received / seconds) });
    }, signal);
    if (!outcome.ok) { removeQuietly(tempPath); return { success: false, error: signal.aborted ? 'cancelled' : outcome.error ?? 'download-failed' }; }

    status({ phase: 'verifying', server: server.label });
    try {
      const buffer = fs.readFileSync(tempPath);
      const fileMd5 = crypto.createHash('md5').update(buffer).digest('hex');
      if (fileMd5 !== md5) { removeQuietly(tempPath); return { success: false, error: 'checksum-mismatch' }; }
      const urlExt = extensionFromUrl(link.url);
      const magic = libgenDownloadService.validateMagicBytes(buffer.subarray(0, 1024), urlExt.slice(1));
      if (!magic.isValid) { removeQuietly(tempPath); return { success: false, error: 'not-a-book-file' }; }
      const ext = urlExt || MIME_EXTENSION_MAP[magic.detectedMime] || '';
      const base = safeName(options.filename.replace(/\.[a-z0-9]{2,5}$/i, '')) || md5;
      const finalPath = uniquePath(targetDir, `${base}${ext}`);
      fs.renameSync(tempPath, finalPath);
      return {
        success: true,
        filePath: finalPath,
        filename: path.basename(finalPath),
        byteSize: buffer.length,
        md5: fileMd5,
        sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
        mimeType: magic.detectedMime,
      };
    } catch (error: unknown) {
      removeQuietly(tempPath);
      return { success: false, error: errorMessage(error) || 'verify-failed' };
    }
  }
}

function defaultDownloadsDir(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { app } = require('electron') as typeof import('electron');
    if (app?.getPath) return app.getPath('downloads');
  } catch { /* not in Electron */ }
  return path.join(os.tmpdir(), 'baglib-downloads');
}

function safeName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 120);
}

function uniquePath(dir: string, name: string): string {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let candidate = path.join(dir, name);
  for (let n = 2; fs.existsSync(candidate); n++) candidate = path.join(dir, `${stem} (${n})${ext}`);
  return candidate;
}

function removeQuietly(file: string) {
  try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch { /* ignore */ }
}

/** A hidden browser tab in its own session, so the site's cookies stay apart from the rest of BagLib. */
export function electronAnnasDriver(): AnnasPageDriver {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { BrowserWindow } = require('electron') as typeof import('electron');
  const win = new BrowserWindow({
    show: false,
    width: 1100,
    height: 850,
    webPreferences: { partition: ANNAS_PARTITION, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.setAudioMuted(true);
  const live = () => !win.isDestroyed();
  return {
    async load(url) {
      if (!live()) throw new Error('closed');
      await win.loadURL(url).catch((error: unknown) => {
        // A check page redirects mid-load; the polling in the service waits for the final page.
        if (!/ERR_ABORTED/.test(errorMessage(error) ?? '')) throw error;
      });
    },
    async read() {
      if (!live()) throw new Error('closed');
      const html = await win.webContents.executeJavaScript('document.documentElement ? document.documentElement.outerHTML : ""', true).catch(() => '');
      return { html: String(html), title: win.webContents.getTitle(), url: win.webContents.getURL() };
    },
    download(url, savePath, onProgress, signal) {
      return new Promise(resolve => {
        if (!live()) return resolve({ ok: false, error: 'closed' });
        const session = win.webContents.session;
        let stallTimer: NodeJS.Timeout | null = null;
        let finished = false;
        const done = (result: { ok: boolean; error?: string }) => {
          if (finished) return;
          finished = true;
          if (stallTimer) clearTimeout(stallTimer);
          session.removeListener('will-download', onWill);
          resolve(result);
        };
        const startTimer = setTimeout(() => done({ ok: false, error: 'no-response' }), 90_000);
        const onWill = (_event: Electron.Event, item: Electron.DownloadItem) => {
          clearTimeout(startTimer);
          item.setSavePath(savePath);
          // The slow servers can be very slow, so only a stall (no bytes for two minutes) counts as failure.
          const arm = () => { if (stallTimer) clearTimeout(stallTimer); stallTimer = setTimeout(() => { item.cancel(); done({ ok: false, error: 'stalled' }); }, 120_000); };
          arm();
          const abort = () => { item.cancel(); done({ ok: false, error: 'cancelled' }); };
          signal.addEventListener('abort', abort, { once: true });
          item.on('updated', () => { arm(); onProgress(item.getReceivedBytes(), item.getTotalBytes()); });
          item.once('done', (_e, state) => {
            signal.removeEventListener('abort', abort);
            onProgress(item.getReceivedBytes(), item.getTotalBytes());
            done(state === 'completed' ? { ok: true } : { ok: false, error: state === 'cancelled' && signal.aborted ? 'cancelled' : `download-${state}` });
          });
        };
        session.on('will-download', onWill);
        if (signal.aborted) { clearTimeout(startTimer); return done({ ok: false, error: 'cancelled' }); }
        win.webContents.downloadURL(url, { headers: { Referer: win.webContents.getURL() } });
      });
    },
    close() { if (live()) win.destroy(); },
  };
}

export const annasDownloadService = new AnnasDownloadService(electronAnnasDriver);
