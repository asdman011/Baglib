import { app, ipcMain, safeStorage, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { getDatabase, getDatabasePath } from '../database/connection';
import { migrations } from '../database/migrations';
import { settingsRepository } from '../database/repositories/settings.repository';
import { CloudVault } from '../services/pdf-editor/cloud-vault';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import { runBackup } from '../services/sync/backup-process';
import { backupFailure, backupProvider, CloudBackup } from '../services/sync/drive-backup';
import { ADVANCED_USER_SETTING } from '../../shared/catalog-export';
import type { BackupProvider, DriveBackupProgress, DriveBackupResult } from '../../shared/drive-backup';
import { authorizeAppFrame } from './app-frame';
import { bringForward, openProviderSignIn } from './sign-in-browser';

export function registerDriveBackupIpc(): void {
  let service: CloudBackup | undefined;
  const cloud = () => {
    if (service) return service;
    const created = new CloudBackup({
      vault: new CloudVault(settingsRepository, safeStorage), database: getDatabase, dataDir: () => path.dirname(getDatabasePath()), tempDir: () => app.getPath('temp'),
      migrations, appVersion: app.getVersion(),
      createArchive: ({ dataDir, work, target, appVersion, signal, progress }) => runBackup({ kind: 'create', database: getDatabasePath(), dataDir, work, target, appVersion }, signal, progress),
      stageArchive: ({ file, staging, signal, progress }) => runBackup({ kind: 'stage', database: getDatabasePath(), file, staging }, signal, progress),
      openBrowser: openProviderSignIn, advanced: () => settingsRepository.get(ADVANCED_USER_SETTING) === true,
    });
    confirmedQuitCleanup.register(() => created.cancel());
    return service = created;
  };
  const handle = <T>(name: string, action: (provider: BackupProvider, send: (progress: DriveBackupProgress) => void, event: IpcMainInvokeEvent, ...values: unknown[]) => Promise<T> | T) => {
    ipcMain.handle(`drive-backup:${name}`, async (event, provider: unknown, ...values: unknown[]): Promise<DriveBackupResult<T>> => {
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
        return { ok: true, data: await action(backupProvider(provider), send, event, ...values) };
      } catch (error) {
        const code = backupFailure(error);
        if (code === 'storage' || code === 'damaged') console.error('[baglib/drive-backup]', code, (error as Error).message);
        return { ok: false, error: code };
      }
    });
  };
  handle('status', provider => cloud().status(provider));
  handle('set-secret', (provider, _send, _event, secret) => cloud().setSecret(provider, secret));
  handle('set-app-id', (provider, _send, _event, id) => cloud().setAppId(provider, id));
  handle('connect', async (provider, _send, event, language, server) => {
    try { const status = await cloud().connect(provider, language, server); bringForward(event.sender); return status; }
    catch (error) { if (!['cancelled', 'busy', 'not-configured', 'bad-server', 'invalid-request', 'offline'].includes(backupFailure(error))) bringForward(event.sender); throw error; }
  });
  handle('reopen', async provider => { await cloud().reopen(provider); return null; });
  handle('cancel', provider => { cloud().cancel(provider); return null; });
  handle('disconnect', provider => cloud().disconnect(provider));
  handle('list', provider => cloud().list(provider));
  handle('backup', (provider, send) => cloud().backup(provider, send));
  handle('restore', (provider, send, _event, id) => cloud().restore(provider, id, send));
  handle('cancel-pending', provider => cloud().cancelPending(provider));
  handle('restart', provider => {
    if (!cloud().status(provider).pending) throw new Error('invalid-request');
    app.relaunch();
    app.quit();
    return null;
  });
}
