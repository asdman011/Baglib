import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { getDatabasePath } from '../database/connection';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import { estimateDataExport } from '../services/data-export.service';
import { runDataExport } from '../services/data-export-process';
import { InsufficientSpaceError } from '../services/data-export-sinks';
import { prepareMarkedPdfCopies, type PreparedBookFiles } from '../services/data-export-prepare';
import { materialSave, runMaterialSaveTask } from './material-save';
import { rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import {
  defaultDataExportZipFilename,
  hasAnySelectedExportPart,
  pickUniqueDataExportFolderName,
  type DataExportErrorCode,
  type DataExportEstimate,
  type DataExportOutputFormat,
  type DataExportParts,
  type DataExportProgress,
  type DataExportResult,
} from '../../shared/data-export';
import { authorizeAppFrame } from './app-frame';

function parseParts(raw: unknown): DataExportParts {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    settings: obj.settings === true,
    writing: obj.writing === true,
    books: obj.books === true,
    highlights: obj.highlights === true,
    bookFiles: obj.bookFiles === true,
  };
}

function parseFormat(raw: unknown): DataExportOutputFormat {
  return raw === 'folder' ? 'folder' : 'zip';
}

function resolveTestPartCap(): number | undefined {
  const raw = process.env.BAGLIB_DATA_EXPORT_TEST_PART_CAP;
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 16 * 1024) return undefined;
  return parsed;
}

/**
 * KEY-600: Core IPC for "Export my data" (human-readable portable export to ZIP or folder).
 * Runs read-only in a background `utilityProcess`, checks free space, throttles progress to
 * ~10 updates/sec, removes partial output on cancel, and cancels cleanly on app quit.
 */
export function registerDataExportIpc(): void {
  let activeController: AbortController | null = null;
  const exportedOutputs = new Set<string>();

  confirmedQuitCleanup.register(() => {
    activeController?.abort();
  });

  ipcMain.handle('data-export:estimate', async (event): Promise<DataExportEstimate> => {
    authorizeAppFrame(event);
    return estimateDataExport(getDatabasePath());
  });

  ipcMain.handle('data-export:cancel', event => {
    authorizeAppFrame(event);
    activeController?.abort();
  });

  ipcMain.handle('data-export:open-output', (event, rawTarget: unknown) => {
    authorizeAppFrame(event);
    if (typeof rawTarget !== 'string' || !exportedOutputs.has(rawTarget)) {
      return;
    }
    shell.showItemInFolder(rawTarget);
  });

  ipcMain.handle(
    'data-export:run',
    async (event, rawRequest: unknown): Promise<DataExportResult> => {
      authorizeAppFrame(event);
      if (activeController) {
        return { ok: false, error: 'busy' };
      }

      const req =
        rawRequest && typeof rawRequest === 'object'
          ? (rawRequest as Record<string, unknown>)
          : {};
      const parts = parseParts(req.parts);
      if (!hasAnySelectedExportPart(parts)) {
        return { ok: false, error: 'empty-selection' };
      }
      const format = parseFormat(req.format);
      const lang: 'ar' | 'en' = req.lang === 'ar' ? 'ar' : 'en';
      const now = new Date();
      const owner = BrowserWindow.fromWebContents(event.sender);

      let targetPath: string;
      if (format === 'zip') {
        const dialogOptions = {
          defaultPath: defaultDataExportZipFilename(now, lang),
          filters: [{ name: 'ZIP', extensions: ['zip'] }],
        };
        const choice = await (owner
          ? dialog.showSaveDialog(owner, dialogOptions)
          : dialog.showSaveDialog(dialogOptions));
        if (choice.canceled || !choice.filePath) {
          return { ok: true, canceled: true };
        }
        targetPath = choice.filePath.toLowerCase().endsWith('.zip')
          ? choice.filePath
          : `${choice.filePath}.zip`;
      } else {
        const dialogOptions: Electron.OpenDialogOptions = {
          properties: ['openDirectory', 'createDirectory'],
        };
        const choice = await (owner
          ? dialog.showOpenDialog(owner, dialogOptions)
          : dialog.showOpenDialog(dialogOptions));
        if (choice.canceled || !choice.filePaths?.[0]) {
          return { ok: true, canceled: true };
        }
        const parentDir = choice.filePaths[0];
        const folderName = pickUniqueDataExportFolderName(now, lang, candidate =>
          existsSync(path.join(parentDir, candidate)),
        );
        targetPath = path.join(parentDir, folderName);
      }

      const controller = new AbortController();
      activeController = controller;
      const prepareFolder = path.join(app.getPath('temp'), `baglib-export-pdf-${randomUUID()}`);
      const { sender } = event;
      let lastSentAt = 0;
      let lastStage = '';

      const sendProgress = (progress: DataExportProgress) => {
        const ts = Date.now();
        const boundary =
          progress.stage !== lastStage ||
          (progress.bytesTotal > 0 && progress.bytesDone >= progress.bytesTotal);
        if (!boundary && ts - lastSentAt < 100) return;
        lastSentAt = ts;
        lastStage = progress.stage;
        if (!sender.isDestroyed()) {
          sender.send('data-export:progress', progress);
        }
      };

      try {
        sendProgress({
          stage: 'preparing',
          bytesDone: 0,
          bytesTotal: 1,
          itemsDone: 0,
          itemsTotal: 1,
        });

        // KEY-605: PDFs whose newest marks are not yet in the file are copied with all their marks first.
        let prepared: PreparedBookFiles = { files: {}, warnings: [] };
        if (parts.bookFiles) {
          prepared = await prepareMarkedPdfCopies({
            service: materialSave(),
            folder: prepareFolder,
            runTask: runMaterialSaveTask,
            signal: controller.signal,
            progress: sendProgress,
          }).catch(error => {
            if (controller.signal.aborted || (error as Error)?.message === 'cancelled') throw error;
            console.error('[baglib/data-export] preparing marked PDF copies failed', error);
            return { files: {}, warnings: [] };
          });
        }

        const summary = await runDataExport(
          {
            database: getDatabasePath(),
            targetPath,
            format,
            parts,
            lang,
            appVersion: typeof app?.getVersion === 'function' ? app.getVersion() : '0.0.0',
            nowIso: now.toISOString(),
            maxZipPartBytes: resolveTestPartCap(),
            preparedBookFiles: prepared.files,
            preparedWarnings: prepared.warnings,
          },
          controller.signal,
          sendProgress,
        );

        for (const p of summary.outputPaths) {
          exportedOutputs.add(p);
        }
        return { ok: true, canceled: false, ...summary };
      } catch (error) {
        if (error instanceof InsufficientSpaceError) {
          return {
            ok: false,
            error: 'insufficient-space',
            requiredBytes: error.requiredBytes,
            availableBytes: error.availableBytes,
          };
        }
        const message = (error as Error)?.message || '';
        if (controller.signal.aborted || message === 'cancelled') {
          return { ok: false, cancelled: true, error: 'cancelled' };
        }
        const code: DataExportErrorCode =
          message === 'empty-selection'
            ? 'empty-selection'
            : message === 'too-large'
              ? 'too-large'
              : 'failed';
        console.error('[baglib/data-export]', code, message);
        return { ok: false, error: code };
      } finally {
        await rm(prepareFolder, { recursive: true, force: true }).catch(() => undefined);
        if (activeController === controller) {
          activeController = null;
        }
      }
    },
  );
}
