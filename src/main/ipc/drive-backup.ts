import { app, ipcMain, safeStorage, shell, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { getDatabase, getDatabasePath } from '../database/connection';
import { migrations } from '../database/migrations';
import { settingsRepository } from '../database/repositories/settings.repository';
import { CloudVault } from '../services/pdf-editor/cloud-vault';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import { backupFailure, GoogleDriveBackup } from '../services/sync/drive-backup';
import { DriveClient } from '../services/sync/drive-client';
import type { DriveBackupProgress, DriveBackupResult } from '../../shared/drive-backup';
import { authorizeAppFrame } from './app-frame';

export function registerDriveBackupIpc(): void {
  let service: GoogleDriveBackup | undefined;
  const drive = () => {
    if (service) return service;
    const vault = new CloudVault(settingsRepository, safeStorage);
    const created = new GoogleDriveBackup({
      vault, client: new DriveClient(vault), database: getDatabase, dataDir: () => path.dirname(getDatabasePath()), tempDir: () => app.getPath('temp'),
      migrations, appVersion: app.getVersion(), openBrowser: url => shell.openExternal(url),
    });
    confirmedQuitCleanup.register(() => created.cancel());
    return service = created;
  };
  const invoke = async <T>(event: IpcMainInvokeEvent, action: (send: (progress: DriveBackupProgress) => void) => Promise<T> | T): Promise<DriveBackupResult<T>> => {
    try {
      authorizeAppFrame(event);
      const { sender } = event;
      let last = 0;
      const send = (progress: DriveBackupProgress) => {
        // A few times a second is enough for a bar; the start and end of a stage always go through.
        if (progress.done && progress.done < progress.total && Date.now() - last < 150) return;
        last = Date.now();
        if (!sender.isDestroyed()) sender.send('drive-backup:progress', progress);
      };
      return { ok: true, data: await action(send) };
    } catch (error) {
      const code = backupFailure(error);
      if (code === 'storage' || code === 'damaged') console.error('[baglib/drive-backup]', code, (error as Error).message);
      return { ok: false, error: code };
    }
  };
  ipcMain.handle('drive-backup:status', event => invoke(event, () => drive().status()));
  ipcMain.handle('drive-backup:set-secret', (event, secret) => invoke(event, () => drive().setSecret(secret)));
  ipcMain.handle('drive-backup:connect', (event, language) => invoke(event, () => drive().connect(language)));
  ipcMain.handle('drive-backup:cancel', event => invoke(event, () => { drive().cancel(); return null; }));
  ipcMain.handle('drive-backup:disconnect', event => invoke(event, () => drive().disconnect()));
  ipcMain.handle('drive-backup:list', event => invoke(event, () => drive().list()));
  ipcMain.handle('drive-backup:backup', event => invoke(event, send => drive().backup(send)));
  ipcMain.handle('drive-backup:restore', (event, id) => invoke(event, send => drive().restore(id, send)));
  ipcMain.handle('drive-backup:cancel-pending', event => invoke(event, () => drive().cancelPending()));
  ipcMain.handle('drive-backup:restart', event => invoke(event, () => {
    if (!drive().status().pending) throw new Error('invalid-request');
    app.relaunch();
    app.quit();
    return null;
  }));
}
