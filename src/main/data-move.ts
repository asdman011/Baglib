import { app, BrowserWindow, dialog } from 'electron';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { translations } from '../renderer/translations';
import { errorMessage } from '../shared/errors';
import { dataLocation } from './data-location-boot';
import { copyDataFolder, readDataLocation, removeOldDataFolder, writeDataLocation } from './services/app-storage';

const both = (key: 'storageMoveProgress' | 'storageMoveMissing' | 'storageMoveRetry' | 'storageMoveQuit') => `${translations.ar[key]} — ${translations.en[key]}`;
const sameFolder = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/**
 * KEY-623: runs first after ready, before the database opens. Returns false when BagLib must not
 * go on starting (it relaunched or quit).
 */
export async function settleDataLocationAtStart(): Promise<boolean> {
  if (dataLocation.missing) {
    const { response } = await dialog.showMessageBox({
      type: 'error', title: 'BagLib', message: both('storageMoveMissing'), detail: dataLocation.missing,
      buttons: [both('storageMoveRetry'), both('storageMoveQuit')], defaultId: 0, cancelId: 1, noLink: true,
    });
    if (response === 0) app.relaunch();
    app.exit(0);
    return false;
  }
  const location = readDataLocation(dataLocation.file);
  if (!location.pending) return true;
  const from = app.getPath('userData'), to = location.pending.to;
  const win = new BrowserWindow({ width: 460, height: 170, resizable: false, minimizable: false, maximizable: false, title: 'BagLib', autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const page = `<!doctype html><meta charset="utf-8"><body style="font:15px system-ui;margin:24px;line-height:1.8"><div dir="rtl">${translations.ar.storageMoveProgress}</div><div dir="ltr">${translations.en.storageMoveProgress}</div><progress id="p" max="1000" value="0" style="width:100%"></progress></body>`;
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`).catch(() => undefined);
  let last = 0;
  try {
    const result = await copyDataFolder(from, to, ({ copiedBytes, totalBytes }) => {
      const now = Date.now();
      if (now - last < 250 || win.isDestroyed()) return;
      last = now;
      void win.webContents.executeJavaScript(`document.getElementById('p').value=${Math.round(totalBytes ? copiedBytes / totalBytes * 1000 : 0)}`).catch(() => undefined);
    });
    writeDataLocation(dataLocation.file, { path: sameFolder(to, dataLocation.standard) ? undefined : to, previous: from });
    console.info(`[baglib:storage] Moved ${result.files} files (${Math.round(result.copiedBytes / 1048576)} MB) to ${to}; ${result.skipped.length} browser files skipped.`);
  } catch (error) {
    console.warn('[baglib:storage] Move failed:', errorMessage(error));
    // The target was empty or missing when the user chose it, so what is there now is only this copy.
    await rm(to, { recursive: true, force: true, maxRetries: 2 }).catch(() => undefined);
    writeDataLocation(dataLocation.file, { ...location, pending: undefined, error: errorMessage(error) });
  }
  if (!win.isDestroyed()) win.destroy();
  app.relaunch();
  app.exit(0);
  return false;
}

/** After a successful start from the new folder, the old one is removed in the background. */
export async function removeFolderLeftByMove(): Promise<void> {
  const location = readDataLocation(dataLocation.file);
  if (!location.previous) return;
  const leftover = await removeOldDataFolder(location.previous, app.getPath('userData'));
  const now = readDataLocation(dataLocation.file);
  writeDataLocation(dataLocation.file, { ...now, previous: leftover ?? undefined });
  console.info(leftover ? `[baglib:storage] Old data folder still in use; will retry: ${leftover}` : '[baglib:storage] Old data folder removed.');
}
