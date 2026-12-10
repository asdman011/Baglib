import { BrowserWindow, dialog, ipcMain } from 'electron';
import { getDatabasePath } from '../database/connection';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import { runWritingExport } from '../services/writing-export-process';
import {
  defaultWritingExportFilename,
  type WritingExportErrorCode,
  type WritingExportProgress,
  type WritingExportResult,
} from '../../shared/writing-export';
import { authorizeAppFrame } from './app-frame';

/**
 * KEY-598: Core IPC for exporting all non-deleted study notes and research documents
 * into a single Markdown ZIP archive (works even when the Research Editor add-on is off).
 */
export function registerWritingExportIpc(): void {
  let activeController: AbortController | null = null;

  confirmedQuitCleanup.register(() => {
    activeController?.abort();
  });

  ipcMain.handle('writing-export:cancel', event => {
    authorizeAppFrame(event);
    activeController?.abort();
  });

  ipcMain.handle(
    'writing-export:export-zip',
    async (event, rawLang?: unknown): Promise<WritingExportResult> => {
      authorizeAppFrame(event);
      if (activeController) {
        return { ok: false, error: 'busy' };
      }

      const lang: 'ar' | 'en' = rawLang === 'ar' ? 'ar' : 'en';
      const now = new Date();
      const defaultPath = defaultWritingExportFilename(now, lang);
      const owner = BrowserWindow.fromWebContents(event.sender);
      const dialogOptions = {
        defaultPath,
        filters: [{ name: 'ZIP', extensions: ['zip'] }],
      };
      const choice = await (owner
        ? dialog.showSaveDialog(owner, dialogOptions)
        : dialog.showSaveDialog(dialogOptions));

      if (choice.canceled || !choice.filePath) {
        return { ok: true, canceled: true };
      }

      const targetPath = choice.filePath.toLowerCase().endsWith('.zip')
        ? choice.filePath
        : `${choice.filePath}.zip`;

      const controller = new AbortController();
      activeController = controller;
      const { sender } = event;
      let lastSentAt = 0;
      let lastStage = '';

      const sendProgress = (progress: WritingExportProgress) => {
        const ts = Date.now();
        const boundary = progress.stage !== lastStage || progress.done >= progress.total;
        if (!boundary && ts - lastSentAt < 120) return;
        lastSentAt = ts;
        lastStage = progress.stage;
        if (!sender.isDestroyed()) {
          sender.send('writing-export:progress', progress);
        }
      };

      try {
        sendProgress({ stage: 'preparing', done: 0, total: 1 });
        const summary = await runWritingExport(
          {
            database: getDatabasePath(),
            targetPath,
            lang,
            nowIso: now.toISOString(),
          },
          controller.signal,
          sendProgress,
        );
        return { ok: true, canceled: false, ...summary };
      } catch (error) {
        const message = (error as Error)?.message || '';
        if (controller.signal.aborted || message === 'cancelled') {
          return { ok: false, cancelled: true, error: 'cancelled' };
        }
        const code: WritingExportErrorCode = message === 'too-large' ? 'too-large' : 'failed';
        console.error('[baglib/writing-export]', code, message);
        return { ok: false, error: code };
      } finally {
        if (activeController === controller) {
          activeController = null;
        }
      }
    },
  );
}
