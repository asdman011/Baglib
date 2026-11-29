import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import { getDatabase, getDatabasePath } from '../database/connection';
import { migrations } from '../database/migrations';
import { settingsRepository } from '../database/repositories/settings.repository';
import { createStagingFolder, keptDatabasePath, keptDatabases, publishPendingDatabase } from '../database/pending-database';
import { rehearseDatabase } from '../services/sync/backup-archive';
import { backupFailure } from '../services/sync/drive-backup';
import { cancelSqlQuery, runSqlQuery } from '../services/sql-console-process';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import type { DriveBackupResult, PendingDatabase } from '../../shared/drive-backup';
import { authorizeAppFrame } from './app-frame';
import { readCatalog, databaseHealth, rebuildCatalogSearch } from '../services/catalog-maintenance';
import { ADVANCED_USER_SETTING, catalogToCsv, SQL_CONSOLE_LIMITS, type RebuildProgress } from '../../shared/catalog-export';
import { translations } from '../../renderer/translations';

const authorize = authorizeAppFrame;
/** The console and the reset answer only while the user has the advanced-user option on. */
function authorizeAdvanced(event: IpcMainInvokeEvent): void {
  authorize(event);
  if (settingsRepository.get(ADVANCED_USER_SETTING) !== true) throw new Error('invalid-request');
}
const dataDir = () => path.dirname(getDatabasePath());

export function setupAdvancedIPC(): void {
  let rebuilding: Promise<RebuildProgress> | null = null;
  ipcMain.handle('advanced:export', async (event, format: unknown, language: unknown) => {
    authorize(event);
    if ((format !== 'json' && format !== 'csv') || (language !== 'ar' && language !== 'en')) throw new Error('invalid-request');
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) throw new Error('invalid-request');
    const choice = await dialog.showSaveDialog(owner, {
      title: translations[language].advancedExport,
      defaultPath: 'baglib-catalog.' + format,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (choice.canceled || !choice.filePath) return null;
    const catalog = readCatalog(getDatabase());
    const temporary = choice.filePath + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temporary, format === 'json' ? JSON.stringify(catalog, null, 2) : catalogToCsv(catalog), { encoding: 'utf8', flag: 'wx' });
      await rename(temporary, choice.filePath);
    } finally { await rm(temporary, { force: true }); }
    return { path: choice.filePath };
  });
  ipcMain.handle('advanced:health', event => { authorize(event); return databaseHealth(getDatabase()); });
  ipcMain.handle('advanced:rebuild', event => {
    authorize(event);
    if (rebuilding) return rebuilding;
    rebuilding = rebuildCatalogSearch(getDatabase(), progress => {
      for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('advanced:rebuild-progress', progress);
    }).finally(() => { rebuilding = null; });
    return rebuilding;
  });

  ipcMain.handle('advanced:query', (event, sql: unknown) => {
    authorizeAdvanced(event);
    if (typeof sql !== 'string' || sql.length > SQL_CONSOLE_LIMITS.sql) throw new Error('invalid-request');
    return runSqlQuery(getDatabasePath(), sql);
  });
  ipcMain.handle('advanced:query-cancel', event => { authorize(event); cancelSqlQuery(); });
  confirmedQuitCleanup.register(cancelSqlQuery);

  const prepare = async (event: IpcMainInvokeEvent, action: (staging: string) => Promise<PendingDatabase> | PendingDatabase): Promise<DriveBackupResult<PendingDatabase>> => {
    let staging = '';
    try { authorizeAdvanced(event); staging = createStagingFolder(dataDir()); return { ok: true, data: await action(staging) }; }
    catch (error) { return { ok: false, error: backupFailure(error) }; }
    finally { if (staging) await rm(staging, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); }
  };
  ipcMain.handle('advanced:prepare-reset', (event, phrase: unknown, language: unknown) => prepare(event, staging => {
    if ((language !== 'ar' && language !== 'en') || typeof phrase !== 'string' || phrase.trim() !== translations[language].advancedResetPhrase) throw new Error('invalid-request');
    return publishPendingDatabase(dataDir(), staging, 'reset', '');
  }));
  ipcMain.handle('advanced:kept', event => { authorizeAdvanced(event); return keptDatabases(dataDir()); });
  ipcMain.handle('advanced:prepare-put-back', (event, name: unknown) => prepare(event, async staging => {
    const file = path.join(staging, 'baglib.db');
    const kept = new Database(keptDatabasePath(dataDir(), name), { readonly: true, fileMustExist: true });
    try { await kept.backup(file); } finally { kept.close(); }
    await rehearseDatabase(file, migrations);
    return publishPendingDatabase(dataDir(), staging, 'restore', String(name));
  }));
}
