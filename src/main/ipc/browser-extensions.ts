/**
 * Baglib — User Browser Extension Loader IPC Handlers
 */

import fs from 'fs';
import { BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { FEED_PARTITION } from '../../shared/feed';
import { BrowserExtensionLoader } from '../services/browser/extension-loader';
import { authorizeAppFrame } from './app-frame';

const service = () => BrowserExtensionLoader.getInstance();

export function registerBrowserExtensionsIpc(): void {
  const handle = <T>(channel: string, action: (event: IpcMainInvokeEvent, ...values: never[]) => T) =>
    ipcMain.handle(channel, async (event, ...values) => {
      authorizeAppFrame(event);
      return action(event, ...(values as never[]));
    });

  handle('browser-extensions:list', () => service().list());

  handle('browser-extensions:system-info', () => service().getSystemInfo());

  handle('browser-extensions:wait-until-ready', async () => {
    await service().ensureFeedExtensionsReady();
    return true;
  });

  handle('browser-extensions:dismiss-safe-mode', () => {
    service().dismissSafeModeNotice();
    return true;
  });

  handle('browser-extensions:pick-and-add', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = { properties: ['openDirectory'] };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: true as const, data: null };
    }
    return service().addFromPath(result.filePaths[0]);
  });

  handle('browser-extensions:pick-and-install-archive', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      filters: [{ name: 'Chrome Extension Archive', extensions: ['zip', 'crx'] }],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: true as const, data: null };
    }
    return service().installFromArchive(result.filePaths[0]);
  });

  handle('browser-extensions:add-path', (_event, dirPath: unknown) => {
    if (typeof dirPath !== 'string') {
      return { ok: false as const, error: 'invalid-path' as const };
    }
    return service().addFromPath(dirPath);
  });

  handle('browser-extensions:set-enabled', (_event, id: unknown, enabled: unknown) => {
    if (typeof id !== 'string' || typeof enabled !== 'boolean') {
      return { ok: false as const, error: 'not-found' as const };
    }
    return service().setEnabled(id, enabled);
  });

  handle('browser-extensions:set-scope', (_event, id: unknown, scope: unknown) => {
    if (typeof id !== 'string' || (scope !== 'feed_browser' && scope !== 'whole_app')) {
      return { ok: false as const, error: 'not-found' as const };
    }
    return service().setScope(id, scope);
  });

  handle('browser-extensions:reload', (_event, id: unknown) => {
    if (typeof id !== 'string') {
      return { ok: false as const, error: 'not-found' as const };
    }
    return service().reload(id);
  });

  handle('browser-extensions:remove', (_event, id: unknown) => {
    if (typeof id !== 'string') {
      return { ok: false as const, error: 'not-found' as const };
    }
    return service().remove(id);
  });

  handle('browser-extensions:open-folder', async (_event, id: unknown) => {
    if (typeof id !== 'string') return false;
    const record = service().getRecordById(id);
    if (!record || !fs.existsSync(record.path)) return false;
    const err = await shell.openPath(record.path);
    return err === '';
  });

  handle('browser-extensions:open-options', async (event, id: unknown) => {
    if (typeof id !== 'string') return false;
    await service().ensureFeedExtensionsReady();
    const url = service().getOptionsUrl(id);
    if (!url) return false;
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const record = service().getRecordById(id);
    const optWin = new BrowserWindow({
      width: 820,
      height: 640,
      parent,
      title: record?.name || 'Extension Options',
      autoHideMenuBar: true,
      webPreferences: {
        partition: FEED_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    const optWc = optWin.webContents;
    service().registerBrowserTab(optWc, optWin);
    optWin.once('closed', () => {
      service().unregisterBrowserTab(optWc);
    });
    await optWin.loadURL(url);
    return true;
  });
}
