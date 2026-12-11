import { app, BrowserWindow, dialog, ipcMain, session, shell, type Session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { settingsRepository } from '../database/repositories/settings.repository';
import { authorizeAppFrame } from './app-frame';
import { notificationLanguage, notificationService } from './notifications';
import { translations } from '../../renderer/translations';
import { errorMessage } from '../../shared/errors';
import { BROWSER_CACHE_TRIM_BYTES, GB, STORAGE_LIMIT_SETTING, formatStorageSize, limitState, normalizeLimitGb, type AppStorageReport } from '../../shared/app-storage';
import { checkMoveTarget, freeSpace, measureDataFolder, readDataLocation, writeDataLocation, type StorageTotals } from '../services/app-storage';
import { dataLocation } from '../data-location-boot';

/** KEY-623: Settings > Storage. */

let cached: { at: number; totals: StorageTotals } | null = null;
let measuring: Promise<StorageTotals> | null = null;
async function totals(fresh = false): Promise<StorageTotals> {
  if (!fresh && cached && Date.now() - cached.at < 30_000) return cached.totals;
  measuring ??= measureDataFolder(app.getPath('userData')).then(result => { cached = { at: Date.now(), totals: result }; return result; }).finally(() => { measuring = null; });
  return measuring;
}
const limitGb = () => normalizeLimitGb(settingsRepository.get(STORAGE_LIMIT_SETTING));

async function report(fresh = false): Promise<AppStorageReport & { moveError?: string }> {
  const t = await totals(fresh);
  const location = app.getPath('userData');
  const pointer = readDataLocation(dataLocation.file);
  const result: AppStorageReport & { moveError?: string } = {
    location, moved: !!pointer.path, totalBytes: t.totalBytes, categories: t.categories,
    freeBytes: await freeSpace(location), limitGb: limitGb(), state: limitState(t.totalBytes, limitGb()), measuredAt: new Date(cached?.at ?? Date.now()).toISOString(),
  };
  if (pointer.error) {
    result.moveError = pointer.error;
    writeDataLocation(dataLocation.file, { ...pointer, error: undefined });
  }
  return result;
}

/** Chromium profiles in the data folder: the app's own and each persistent partition. */
function browserSessions(): { session: Session; dir: string }[] {
  const root = app.getPath('userData');
  const list = [{ session: session.defaultSession, dir: root }];
  const partitions = path.join(root, 'Partitions');
  let names: string[] = [];
  try { names = fs.readdirSync(partitions, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => d.name); } catch { /* none yet */ }
  for (const name of names) {
    const dir = path.join(partitions, name);
    // Only folders Chromium made; anything else would get profile files written into it.
    if (!['Cache', 'Code Cache', 'Preferences', 'Network'].some(entry => fs.existsSync(path.join(dir, entry)))) continue;
    list.push({ session: session.fromPartition(`persist:${name}`), dir });
  }
  return list;
}

async function clearSession(ses: Session): Promise<void> {
  await ses.clearCache().catch(() => undefined);
  await ses.clearCodeCaches({}).catch(() => undefined);
}

/** Clears the caches of every browser profile above the trim size (or all of them). */
export async function trimBrowserCaches(all = false): Promise<number> {
  let cleared = 0;
  for (const { session: ses, dir } of browserSessions()) {
    if (!all) {
      const size = (await measureDataFolder(path.join(dir, 'Cache'))).totalBytes + (await measureDataFolder(path.join(dir, 'Code Cache'))).totalBytes;
      if (size < BROWSER_CACHE_TRIM_BYTES) continue;
    }
    await clearSession(ses);
    cleared += 1;
  }
  return cleared;
}

/** Warns through the notification center when usage nears or passes the limit; once a day per level. */
export async function checkStorageLimit(now = new Date()): Promise<void> {
  const limit = limitGb();
  if (!limit) return;
  const t = await totals(true);
  const state = limitState(t.totalBytes, limit);
  if (state !== 'near' && state !== 'over') return;
  const text = translations[notificationLanguage()];
  notificationService.publish({
    key: `storage:${state}:${limit}:${now.toISOString().slice(0, 10)}`, kind: 'storage', target: 'storage',
    title: state === 'over' ? text.storageOverTitle : text.storageNearTitle,
    body: text.storageLimitBody.replace('{used}', formatStorageSize(t.totalBytes, notificationLanguage())).replace('{limit}', formatStorageSize(limit * GB, notificationLanguage())),
  });
}

let timer: NodeJS.Timeout | null = null;
/** First check three minutes after start (after the leftover cleanup), then every six hours. */
export function startStorageWatch(): void {
  if (timer) return;
  const run = () => {
    void trimBrowserCaches().then(n => { if (n) console.info(`[baglib:storage] Cleared ${n} oversized browser caches.`); })
      .then(() => checkStorageLimit()).catch(error => console.warn('[baglib:storage] Check skipped:', errorMessage(error)));
  };
  setTimeout(run, 180_000).unref?.();
  timer = setInterval(run, 6 * 3_600_000);
  timer.unref?.();
}
export function stopStorageWatch(): void { if (timer) clearInterval(timer); timer = null; }

export function registerAppStorageIpc(): void {
  ipcMain.handle('app-storage:report', async (event, fresh: unknown) => { authorizeAppFrame(event); return report(fresh === true); });
  ipcMain.handle('app-storage:set-limit', async (event, gb: unknown) => {
    authorizeAppFrame(event);
    settingsRepository.set(STORAGE_LIMIT_SETTING, normalizeLimitGb(gb));
    void checkStorageLimit().catch(error => console.warn('[baglib:storage] Limit check failed:', errorMessage(error)));
    return report();
  });
  ipcMain.handle('app-storage:clear-caches', async (event) => {
    authorizeAppFrame(event);
    await trimBrowserCaches(true);
    return report(true);
  });
  ipcMain.handle('app-storage:open-folder', async (event) => { authorizeAppFrame(event); return shell.openPath(app.getPath('userData')); });
  ipcMain.handle('app-storage:choose-move', async (event) => {
    authorizeAppFrame(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const text = translations[notificationLanguage()];
    const options = { title: text.storageMoveChoose, properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'> };
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (picked.canceled || !picked.filePaths[0]) return null;
    const t = await totals(true);
    return checkMoveTarget(app.getPath('userData'), dataLocation.standard, picked.filePaths[0], t.totalBytes - t.categories.browserCache);
  });
  ipcMain.handle('app-storage:move-back-check', async (event) => {
    authorizeAppFrame(event);
    const t = await totals(true);
    return checkMoveTarget(app.getPath('userData'), dataLocation.standard, dataLocation.standard, t.totalBytes - t.categories.browserCache);
  });
  ipcMain.handle('app-storage:move', async (event, target: unknown) => {
    authorizeAppFrame(event);
    if (typeof target !== 'string' || !path.isAbsolute(target)) throw new Error('invalid-target');
    const t = await totals(true);
    // Checked again: the renderer only passes back a folder the check above produced.
    const chosen = path.basename(target) === 'BagLib' && !fs.existsSync(target) ? path.dirname(target) : target;
    const check = await checkMoveTarget(app.getPath('userData'), dataLocation.standard, chosen, t.totalBytes - t.categories.browserCache);
    if (!check.ok || path.resolve(check.target).toLowerCase() !== path.resolve(target).toLowerCase()) return check.ok ? { ok: false, reason: 'same' } : check;
    writeDataLocation(dataLocation.file, { ...readDataLocation(dataLocation.file), pending: { to: check.target }, error: undefined });
    setTimeout(() => { app.relaunch(); app.quit(); }, 400);
    return check;
  });
}
