/**
 * Baglib — Cloud Backup & Snapshots IPC Handlers
 *
 * Registers IPC handlers connecting Electron renderer to:
 *   - Unified Multi-Cloud Storage (WebDAV, Nextcloud, S3, Dropbox, etc.)
 *   - Version snapshot engine with atomic rollback guarantee
 */

import path from 'node:path';
import { ipcMain } from 'electron';
import { storageManagerService } from '../services/sync/storage-manager.service';
import { librarySnapshotService } from '../services/sync/library-snapshot.service';
import type { CloudConfig } from '../../shared/types/cloud-sync';

export function registerCloudSyncIpc(): void {
  // --- Multi-Cloud Storage & Backup ---
  ipcMain.handle('sync:cloud-get-config', async () => {
    return storageManagerService.getConfig();
  });

  ipcMain.handle('sync:cloud-save-config', async (_, config: Partial<CloudConfig>) => {
    return storageManagerService.saveConfig(config);
  });

  ipcMain.handle('sync:cloud-test', async (_, customConfig?: CloudConfig) => {
    return await storageManagerService.testConnection(customConfig);
  });

  ipcMain.handle('sync:cloud-list-files', async (_, remotePath?: string) => {
    return await storageManagerService.listFiles(remotePath);
  });

  ipcMain.handle('sync:cloud-backup', async (_, targetFileName?: string) => {
    return await storageManagerService.backupToCloud(targetFileName);
  });

  ipcMain.handle('sync:cloud-restore', async (_, remoteFileName: string) => {
    return await storageManagerService.restoreFromCloud(remoteFileName);
  });

  ipcMain.handle('sync:cloud-import-book', async (_, remotePath: string) => {
    return await storageManagerService.importBookFromCloud(remotePath);
  });

  // --- Snapshots & Rollback Guarantee ---
  ipcMain.handle('sync:snapshot-create', async (_, description?: string) => {
    return await librarySnapshotService.createSnapshot(description);
  });

  ipcMain.handle('sync:snapshot-list', async () => {
    return librarySnapshotService.listSnapshots();
  });

  ipcMain.handle('sync:snapshot-restore', async (_, snapshotFileName: string) => {
    if (typeof snapshotFileName !== 'string' || path.basename(snapshotFileName) !== snapshotFileName) return { success: false, error: 'not-found' };
    return await librarySnapshotService.restoreSnapshot(snapshotFileName);
  });

  ipcMain.handle('sync:snapshot-delete', async (_, snapshotFileName: string) => {
    return librarySnapshotService.deleteSnapshot(snapshotFileName);
  });

  ipcMain.handle('sync:snapshot-export', async (_, snapshotFileName: string, destinationDir: string) => {
    return librarySnapshotService.exportSnapshot(snapshotFileName, destinationDir);
  });

  console.log('[baglib/ipc] Registered Cloud Sync and Snapshot IPC handlers.');
}
