import { app, ipcMain, session, type IpcMainEvent, type IpcMainInvokeEvent, type Session } from 'electron';
import { isPartitionSession } from '../services/browser/partition-session';
import fs from 'node:fs';
import path from 'node:path';
import { allowPageChannels } from '../ipc-guard';
import { FEED_CLEAN_PARTITION, FEED_PARTITION } from '../../shared/feed';
import { isPrivateOrLocalHostname } from '../../shared/link-preview';
import { COURSERA_PARTITION } from '../services/courses/coursera-personal';
import { BrowserExtensionLoader } from '../services/browser/extension-loader';
import { isBlurExtensionName } from '../../shared/feed';
import { settingsRepository } from '../database/repositories/settings.repository';
import { authorizeAppFrame } from './app-frame';
import { MODESTY_SETTING, normalizeModestySettings, type ModestyResult, type ModestySettings } from '../../shared/modesty';
import { modestyEngine, modestyModelsPresent } from '../services/modesty/engine-host';
import { installFrameFilter } from '../services/modesty/frame-filter';
import { recallDocument, rememberPage } from '../services/modesty/pdf-memory';

/** BagLib's modesty filter (KEY-624): settings, availability and "check this picture" for BagLib's own pages. */
export const modestySettings = (): ModestySettings => normalizeModestySettings(settingsRepository.get(MODESTY_SETTING));
export const modestyStatus = () => {
  const settings = modestySettings();
  const available = modestyModelsPresent();
  return { settings, available, active: available && settings.enabled };
};

export function registerModestyIpc(): void {
  ipcMain.handle('modesty:status', (event) => {
    authorizeAppFrame(event);
    // KEY-684: keep status read-only; never spawn the hidden WebGPU/LiteRT engine window when
    // reading a PDF with modesty off (KEY-685) or viewing Settings. Callers that actually turn
    // the filter on use `modesty:warm` or `modesty:check-*`.
    return modestyStatus();
  });
  ipcMain.handle('modesty:warm', (event) => {
    authorizeAppFrame(event);
    const status = modestyStatus();
    if (status.active) void modestyEngine.warm(status.settings);
    return status.active;
  });
  ipcMain.handle('modesty:set-settings', (event, patch: unknown) => {
    authorizeAppFrame(event);
    const next = normalizeModestySettings({ ...modestySettings(), ...(patch && typeof patch === 'object' ? patch : {}) });
    settingsRepository.set(MODESTY_SETTING, next);
    return modestyStatus();
  });
  // KEY-638: what was found on the pages of a PDF, kept for the next time it is opened.
  ipcMain.handle('modesty:pdf-recall', (event, address: unknown, settingsKey: unknown) => {
    authorizeAppFrame(event);
    return typeof address === 'string' && typeof settingsKey === 'string' ? recallDocument(address, settingsKey) : {};
  });
  ipcMain.handle('modesty:pdf-remember', (event, address: unknown, settingsKey: unknown, page: unknown, record: unknown) => {
    authorizeAppFrame(event);
    return typeof address === 'string' && typeof settingsKey === 'string' && typeof page === 'number' ? rememberPage(address, settingsKey, page, record) : false;
  });
  ipcMain.handle('modesty:check-bytes', async (event, bytes: unknown, video: unknown): Promise<ModestyResult> => {
    authorizeAppFrame(event);
    if (!(bytes instanceof Uint8Array) || !bytes.length) return { verdict: 'error', width: 0, height: 0, boxes: [], error: 'bytes' };
    const { settings, available } = modestyStatus();
    if (!available) return { verdict: 'error', width: 0, height: 0, boxes: [], error: 'models-missing' };
    return modestyEngine.check(Buffer.from(bytes), settings, video === true);
  });
  ipcMain.handle('modesty:check-url', async (event, url: unknown): Promise<ModestyResult> => {
    authorizeAppFrame(event);
    if (typeof url !== 'string' || url.length > 8_000_000) return { verdict: 'error', width: 0, height: 0, boxes: [], error: 'address' };
    const { settings, available } = modestyStatus();
    if (!available) return { verdict: 'error', width: 0, height: 0, boxes: [], error: 'models-missing' };
    return modestyEngine.checkUrl(url, settings, session.defaultSession);
  });
}

/** The browsing sessions BagLib's page filter runs in (KEY-635): the integrated browser and Coursera. */
const PAGE_PARTITIONS = [FEED_PARTITION, FEED_CLEAN_PARTITION, COURSERA_PARTITION];
// KEY-740: these sessions are recognised by their folder, not opened, so BagLib's start doesn't create them.
const isPageSession = (ses: Session | null | undefined) => PAGE_PARTITIONS.some(name => isPartitionSession(ses, name));
const fromFilteredPage = (event: IpcMainInvokeEvent | IpcMainEvent): boolean => {
  try {
    const url = new URL(event.senderFrame?.url || '');
    return (url.protocol === 'https:' || url.protocol === 'http:') && isPageSession(event.sender.session);
  } catch { return false; }
};
const failed = (error: string): ModestyResult => ({ verdict: 'error', width: 0, height: 0, boxes: [], error });

/** A picture address a page may ask BagLib to check: a public web address or a data: picture. */
export function pagePictureAddress(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4_000_000) return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'data:') return /^data:image\//i.test(value) ? value : null;
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password || isPrivateOrLocalHostname(url.hostname)) return null;
    return url.href;
  } catch { return null; }
}

function findPreload(): string | null {
  const name = 'page-filter.preload.js';
  return [path.join(__dirname, name), path.join(__dirname, 'services', 'modesty', name), path.resolve(process.cwd(), 'dist', 'main', 'services', 'modesty', name)]
    .find(file => fs.existsSync(file)) ?? null;
}

/**
 * Load the page filter into the integrated browser and Coursera (only answers when the filter is on). KEY-740: the
 * filter is added when each of those sessions is first created, so start-up no longer opens them. Call this before
 * anything can open them (it is cheap: it only listens).
 */
export function installPageFilter(): void {
  const preload = findPreload();
  if (!preload) { console.warn('[baglib:modesty] Page filter script not found; web pages are not filtered.'); return; }
  const done = new WeakSet<Session>();
  const addTo = (ses: Session) => {
    if (done.has(ses) || !isPageSession(ses)) return;
    done.add(ses);
    try {
      (ses as Session & { registerPreloadScript?: (s: { id: string; type: 'frame'; filePath: string }) => void })
        .registerPreloadScript?.({ id: 'baglib-modesty-page', type: 'frame', filePath: preload });
    } catch (error) { console.warn('[baglib:modesty] Page filter not loaded:', error); }
  };
  app.on('session-created', addTo);
  // A safety net for a session opened before this ran: every page is created before it loads, so its session still
  // gets the filter in time.
  app.on('web-contents-created', (_event, contents) => addTo(contents.session));
  // Embedded frames (YouTube in the Feed reader, players framed by web pages) are filtered by BagLib itself.
  installFrameFilter(isPageSession, modestyStatus, pagePictureAddress);
}

export function registerModestyPageIpc(): void {
  // HaramBlur is not loaded while BagLib's own filter, built on its models, does the same job.
  BrowserExtensionLoader.setReplacedExtensions(record => isBlurExtensionName(record.name) && modestyStatus().active);
  allowPageChannels('baglib-modesty-page:', fromFilteredPage);
  ipcMain.handle('baglib-modesty-page:status', (event) => {
    if (!fromFilteredPage(event)) throw Error('invalid-request');
    const { settings, active } = modestyStatus();
    return { active, facesOnly: settings.facesOnly, blurPx: settings.blurAmount };
  });
  ipcMain.handle('baglib-modesty-page:check', async (event, request: unknown): Promise<ModestyResult> => {
    if (!fromFilteredPage(event)) throw Error('invalid-request');
    const { settings, active } = modestyStatus();
    if (!active) return failed('off');
    const body = request && typeof request === 'object' ? request as { url?: unknown; bytes?: unknown; video?: unknown } : {};
    if (body.bytes instanceof Uint8Array) return body.bytes.length ? modestyEngine.check(Buffer.from(body.bytes), settings, body.video === true) : failed('empty');
    const url = pagePictureAddress(body.url);
    return url ? modestyEngine.checkUrl(url, settings, event.sender.session) : failed('address');
  });
}
