import { allowedExternalUrl } from './external-url';
import { SPEECH_SETTINGS_URL } from '../../shared/utils/tts-text';
import * as ipcModule0 from 'electron';
import * as ipcModule1 from '../services/shield/content-shield.service';
import { errorMessage } from '../../shared/errors';
import { ipcMain, app, dialog, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import { translations } from '../../renderer/translations';

/** Native dialogs follow the interface language the page reports; anything else falls back to English. */
export const dialogWords = (language: unknown) => translations[language === 'ar' ? 'ar' : 'en'];
export const bookFileFilters = (words: ReturnType<typeof dialogWords>, formatHint?: unknown) => {
  const normalized = typeof formatHint === 'string' ? formatHint.trim().toUpperCase() : '';
  const allBooks = { name: words.dialogFilterAllBooks, extensions: ['pdf', 'epub', 'mobi', 'azw3', 'fb2', 'cbz', 'txt', 'html', 'djvu', 'docx'] };
  const pdf = { name: words.dialogFilterPdf, extensions: ['pdf'] };
  const ebooks = { name: words.dialogFilterEbooks, extensions: ['epub', 'mobi', 'azw3', 'fb2', 'cbz'] };
  const text = { name: words.dialogFilterText, extensions: ['txt', 'html', 'docx'] };
  const all = { name: words.dialogFilterAll, extensions: ['*'] };
  if (normalized === 'PDF') return [pdf, allBooks, all];
  if (normalized === 'EPUB') return [{ name: 'EPUB', extensions: ['epub'] }, ebooks, allBooks, all];
  return [allBooks, pdf, ebooks, text, all];
};

import { extractPdfText } from '../services/pdf-text';
import { isPdfPasswordError } from '../../shared/pdf-password';
import { renderDocxToViewPdf } from '../services/digital/docx-view.service';
import { getDatabase } from '../database/connection';
import { BookTextStatusRepository } from '../database/repositories/book-text-status.repository';
import { getLogsDirectory } from '../crash-log-host';

export function setupSystemIPC() {
  ipcMain.handle('system:get-info', () => {
    return {
      platform: process.platform,
      arch: process.arch,
      version: app.getVersion(),
      dataLocation: app.getPath('userData'),
      logsLocation: getLogsDirectory(),
    };
  });

  ipcMain.handle('system:open-logs', async () => {
    const folder = getLogsDirectory();
    await fs.promises.mkdir(folder, { recursive: true });
    return shell.openPath(folder);
  });

  // Native Electron OS File Picker Dialog
  ipcMain.handle('system:open-file-dialog', async (_event, language?: unknown) => {
    try {
      const words = dialogWords(language);
      const result = await dialog.showOpenDialog({
        properties: ['openFile'],
        title: words.dialogPickBook,
        filters: bookFileFilters(words)
      });

      if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths[0];
      }
      return null;
    } catch (err) {
      console.error('Error in open-file-dialog:', err);
      return null;
    }
  });

  // Native Electron OS File Picker Dialog with format-specific filter (PDF or EPUB first)
  ipcMain.handle('system:locate-book-file', async (_event, language?: unknown, formatHint?: unknown) => {
    try {
      const words = dialogWords(language);
      const result = await dialog.showOpenDialog({
        properties: ['openFile'],
        title: words.dialogPickBook,
        filters: bookFileFilters(words, formatHint),
      });

      if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths[0];
      }
      return null;
    } catch (err) {
      console.error('Error in locate-book-file:', err);
      return null;
    }
  });

  // Native Electron OS Multi-File Picker Dialog
  ipcMain.handle('system:open-files-dialog', async (_event, language?: unknown) => {
    try {
      const words = dialogWords(language);
      const result = await dialog.showOpenDialog({
        properties: ['openFile', 'multiSelections'],
        title: words.dialogPickBooks,
        filters: bookFileFilters(words)
      });

      if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths;
      }
      return [];
    } catch (err) {
      console.error('Error in open-files-dialog:', err);
      return [];
    }
  });

  // Native Electron OS Directory Picker Dialog
  ipcMain.handle('system:open-directory-dialog', async (_event, language?: unknown) => {
    try {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory'],
        title: dialogWords(language).dialogPickScanFolder,
      });

      if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths[0];
      }
      return null;
    } catch (err) {
      console.error('Error in open-directory-dialog:', err);
      return null;
    }
  });

  // Save dropped in-memory file buffer to persistent local imports folder
  ipcMain.handle('system:save-file-buffer', async (_, { name, buffer }: { name: string; buffer: Uint8Array | number[] }) => {
    try {
      const importDir = path.join(app.getPath('userData'), 'imports');
      await fs.promises.mkdir(importDir, { recursive: true });
      const safeName = path.basename(name).replace(/[^a-zA-Z0-9.\-_ \u0600-\u06FF]/g, '_');
      const targetPath = path.join(importDir, `${Date.now()}-${safeName}`);
      await fs.promises.writeFile(targetPath, Buffer.from(buffer));
      return targetPath;
    } catch (err) {
      console.error('[baglib/system-ipc] save-file-buffer error:', err);
      return null;
    }
  });

  const resolveReadableFile = async (filePath: string): Promise<string | null> => {
    const candidates = [
      filePath,
      path.resolve(process.cwd(), '..', filePath),
      path.resolve(process.cwd(), filePath),
      path.join(app.getPath('userData'), 'imports', path.basename(filePath)),
    ];
    for (const candidate of candidates) {
      if (!candidate) continue;
      try {
        await fs.promises.access(candidate, fs.constants.R_OK);
        return candidate;
      } catch {
        /* try next */
      }
    }
    return null;
  };

  ipcMain.handle('system:file-exists', async (_event, filePath: unknown) => {
    if (typeof filePath !== 'string' || !filePath.trim()) return false;
    return Boolean(await resolveReadableFile(filePath));
  });

  // Safe PDF Base64 Streamer (async, non-blocking)
  ipcMain.handle('system:read-pdf-base64', async (_, filePath: string) => {
    try {
      const resolvedPath = await resolveReadableFile(filePath);
      if (resolvedPath) {
        const buffer = await fs.promises.readFile(resolvedPath);
        return buffer.toString('base64');
      }
      return null;
    } catch (err) {
      console.error('Error reading file in IPC:', err);
      return null;
    }
  });

  ipcMain.handle('system:render-docx-view-pdf', async (_, filePath: string) => {
    try {
      const resolvedPath = await resolveReadableFile(filePath);
      if (!resolvedPath) return null;
      return await renderDocxToViewPdf(resolvedPath);
    } catch (err) {
      console.error('[baglib/system-ipc] render-docx-view-pdf error:', err);
      return null;
    }
  });

  // Smart PDF Text Extractor with Scanned / Watermark Detection
  ipcMain.handle('system:extract-pdf-text', async (_, filePath: string, password?: unknown) => {
    const safePassword = typeof password === 'string' && password.length > 0 && password.length <= 2048 ? password : undefined;
    try {
      const resolvedPath = await resolveReadableFile(filePath);
      if (resolvedPath) {
        let extracted: import('../services/pdf-text').PdfText | null = null;
        let extractionError: unknown = undefined;
        try {
          extracted = await extractPdfText(resolvedPath, safePassword ? { password: safePassword } : undefined);
        } catch (err) {
          extractionError = err;
        }
        try {
          const repo = new BookTextStatusRepository(getDatabase());
          const work = repo.findWorkByFilePath(resolvedPath) ?? repo.findWorkByFilePath(filePath);
          // KEY-898: a book opened with its password stays "protected" here, because its words are not in the search index.
          if (work && !safePassword) {
            const currentFingerprint = repo.fingerprintForFile(resolvedPath, work.fileHash);
            const existingStatus = repo.get(work.workId);
            if (!existingStatus || existingStatus.fileFingerprint !== currentFingerprint || extractionError !== undefined) {
              repo.recordPdfExtraction({
                workId: work.workId,
                filePath: resolvedPath,
                pdfText: extracted,
                error: extractionError,
                bookTitle: work.title,
                bookLanguage: work.language,
                fileHash: work.fileHash,
              });
              for (const win of ipcModule0.BrowserWindow.getAllWindows()) {
                if (!win.isDestroyed()) win.webContents.send('search:index-changed');
              }
            }
          }
        } catch { /* best-effort status recording */ }
        if (extractionError !== undefined) throw extractionError;
        return extracted;
      }
      return null;
    } catch (err: unknown) {
      if (isPdfPasswordError(err)) {
        console.warn('[baglib:pdf-text] PDF is password-protected.');
      } else {
        console.warn('[baglib:pdf-text] Could not extract text from PDF:', errorMessage(err) || err);
      }
      return null;
    }
  });

  /**
   * Safely opens an external URL in the OS default web browser
   */
  ipcMain.handle('system:open-external', async (_, url: string) => {
    try {
      const target = url === SPEECH_SETTINGS_URL ? url : allowedExternalUrl(url);
      if (!target) return false;
      const { shell } = ipcModule0;
      await shell.openExternal(target);
      return true;
    } catch (err) {
      console.error('[baglib:system] open-external error:', err);
      return false;
    }
  });

  /**
   * Returns active status of uBlock-inspired content shield
   */
  ipcMain.handle('system:get-shield-status', async () => {
    try {
      const { ContentShieldService } = ipcModule1;
      return ContentShieldService.getInstance().getActiveShieldStatus();
    } catch (err) {
      console.error('[baglib:system] get-shield-status error:', err);
      return null;
    }
  });
}

