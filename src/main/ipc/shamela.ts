import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { ShamelaBooksService } from '../services/shamela/shamela-books.service';
import type { ShamelaDownloadResult } from '../../shared/shamela-books';

/** KEY-495: the Shamela books of the Online Library. */
export function setupShamelaIPC(): void {
  const service = new ShamelaBooksService(app.isPackaged ? path.join(process.resourcesPath, 'shamela', 'catalogue.json.gz') : path.join(app.getAppPath(), 'assets', 'shamela', 'catalogue.json.gz'));
  ipcMain.handle('shamela:catalogue', () => {
    try { return service.catalogue(); } catch (error) { console.error('[shamela] catalogue unavailable:', error); return null; }
  });
  ipcMain.handle('shamela:download', async (event, id: unknown): Promise<ShamelaDownloadResult> => {
    if (typeof id !== 'number' || !Number.isSafeInteger(id)) return { success: false, error: 'not-found' };
    return service.download(id, app.getPath('downloads'), status => { if (!event.sender.isDestroyed()) event.sender.send('shamela:status', status); });
  });
  ipcMain.handle('shamela:cancel', (_event, id: unknown) => typeof id === 'number' && service.cancel(id));
  ipcMain.handle('shamela:export', async event => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const options = { defaultPath: path.join(app.getPath('documents'), 'shamela-books.csv'), filters: [{ name: 'CSV', extensions: ['csv'] }] };
    const choice = await (owner ? dialog.showSaveDialog(owner, options) : dialog.showSaveDialog(options));
    if (choice.canceled || !choice.filePath) return { saved: false };
    try { fs.writeFileSync(choice.filePath, service.csv(), 'utf8'); return { saved: true, filePath: choice.filePath }; }
    catch (error) { console.error('[shamela] table export failed:', error); return { saved: false, error: true }; }
  });
  app.on('before-quit', () => service.cancelAll());
}
