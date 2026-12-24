import { app, ipcMain, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { getDatabase } from '../database';
import { WorkRepository } from '../database/repositories/work.repository';
import { EpubCoverExtractor } from '../services/metadata/epub-cover-extractor.service';
import { ensureTeachingBook } from '../services/first-book.service';
import { DEMO_BOOKS, type DemoBook } from '../../shared/first-book';
import { authorizeAppFrame } from './app-frame';

function ensure(event: IpcMainInvokeEvent, lang: unknown, books: readonly ('first' | DemoBook)[]) {
  authorizeAppFrame(event);
  if (lang !== 'en' && lang !== 'ar') throw new Error('invalid-request');
  const options = {
    works: new WorkRepository(getDatabase()),
    source: app.isPackaged ? path.join(process.resourcesPath, 'first-book') : path.join(app.getAppPath(), 'assets', 'first-book'),
    folder: path.join(app.getPath('userData'), 'managed_books'),
    saveCover: (image: Buffer) => EpubCoverExtractor.persistCoverBuffer(image, 'image/jpeg'),
  };
  return books.map(book => ensureTeachingBook(book, lang, options));
}

/** The books that come with Baglib: "Your first book" (KEY-798) and the two demo books (KEY-803). */
export function registerFirstBookIpc(): void {
  ipcMain.handle('first-book:ensure', (event, lang: unknown) => ensure(event, lang, ['first'])[0]);
  ipcMain.handle('first-book:ensure-demo', (event, lang: unknown) => ensure(event, lang, DEMO_BOOKS));
}
