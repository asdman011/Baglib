import { app, ipcMain } from 'electron';
import path from 'node:path';
import { getDatabase } from '../database';
import { WorkRepository } from '../database/repositories/work.repository';
import { EpubCoverExtractor } from '../services/metadata/epub-cover-extractor.service';
import { ensureFirstBook } from '../services/first-book.service';
import { authorizeAppFrame } from './app-frame';

/** KEY-798: adds the teaching book when a new user starts, or when the guided tour is asked for again. */
export function registerFirstBookIpc(): void {
  ipcMain.handle('first-book:ensure', (event, lang: unknown) => {
    authorizeAppFrame(event);
    if (lang !== 'en' && lang !== 'ar') throw new Error('invalid-request');
    return ensureFirstBook(lang, {
      works: new WorkRepository(getDatabase()),
      source: app.isPackaged ? path.join(process.resourcesPath, 'first-book') : path.join(app.getAppPath(), 'assets', 'first-book'),
      folder: path.join(app.getPath('userData'), 'managed_books'),
      saveCover: image => EpubCoverExtractor.persistCoverBuffer(image, 'image/jpeg'),
    });
  });
}
