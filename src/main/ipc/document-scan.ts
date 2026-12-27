import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { DocumentScan, MadePage, PageChange, ScanPage, ScanSaved } from '../../shared/document-scan';
import type { BookItemInput } from '../../shared/types/work';
import { getDatabase } from '../database/connection';
import { BookTextStatusRepository } from '../database/repositories/book-text-status.repository';
import { ContentFtsRepository } from '../database/repositories/content-fts.repository';
import { SqliteSettingsRepository } from '../database/repositories/settings.repository';
import { SqliteWorkRepository } from '../database/repositories/work.repository';
import { writePicturePdf } from '../services/document-scan/pdf';
import { ScanStore, type SavedAs } from '../services/document-scan/scan-store';
import { readPreferredEngine } from '../services/ocr/ocr-preference';
import { ocrService } from '../services/ocr/ocr.service';
import { startPhoneCamera, stopPhoneCamera } from '../services/phone-camera/phone-camera';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import { justAdded, ownFilesFolder } from './add-material';
import { digitalImports } from './digital';

/** KEY-787: scanning a paper document. The window makes the pages; files, the phone, the PDF and the library are here. */
const text = (value: unknown, max = 300): string => { if (typeof value !== 'string' || value.length > max) throw new Error('invalid-request'); return value.replace(/[\p{Cc}]/gu, ' ').trim(); };
const number = (value: unknown, least: number, most: number): number => { if (typeof value !== 'number' || !Number.isFinite(value) || value < least || value > most) throw new Error('invalid-request'); return value; };
const bytesOf = (value: unknown, most: number): ArrayBuffer => { if (!(value instanceof ArrayBuffer) || !value.byteLength || value.byteLength > most) throw new Error('invalid-request'); return value; };
const quadOf = (value: unknown): number[] => { if (!Array.isArray(value) || value.length !== 8) throw new Error('invalid-request'); /* A tilted outline may reach outside the photo. */ return value.map(part => number(part, -1, 2)); };
const MB = 1024 * 1024;

export function registerDocumentScanIpc(): void {
  let kept: ScanStore | null = null;
  const store = () => kept ??= new ScanStore(path.join(app.getPath('userData'), 'document-scans'));
  const listeners = new Set<() => void>();
  const tellAll = (channel: string, value: unknown) => { for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send(channel, value); };
  const tell = (scan: DocumentScan) => { tellAll('document-scan:changed', scan); for (const listener of listeners) listener(); };
  const handle = (name: string, work: (event: IpcMainInvokeEvent, ...input: unknown[]) => unknown) => ipcMain.handle(`document-scan:${name}`, (event, ...input: unknown[]) => {
    const frame = event.senderFrame, url = frame && frame === event.sender.mainFrame ? new URL(frame.url) : null;
    if (!url || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000')) throw new Error('invalid-request');
    return work(event, ...input);
  });

  handle('list', () => store().list());
  handle('open', (_event, id, name, forWork) => {
    if (id !== null) return store().get(text(id));
    const work = forWork as { id?: unknown; title?: unknown } | null | undefined;
    return store().begin(text(name), work ? { id: text(work.id, 100), title: text(work.title, 1000) } : null);
  });
  handle('rename', (_event, id, name) => { store().rename(text(id), text(name)); });
  handle('discard', async (_event, id) => { await stopPhoneCamera(text(id)); store().close(text(id), 'gone'); });
  handle('restore', (_event, id) => { store().reopen(text(id)); });

  handle('phone-start', (_event, raw, address, lang) => {
    const id = text(raw), gone = new Map<string, { page: ScanPage; at: number }>();
    store().get(id);
    return startPhoneCamera(id, 'pages', path.join(app.getPath('userData'), 'phone-camera'), {
      state: () => { const { pages, again } = store().get(id), at = pages.findIndex(page => page.id === again); return { count: pages.length, again: at < 0 ? null : { id: pages[at].id, number: at + 1 }, shots: pages.map((page, i) => ({ id: page.id, n: i + 1, v: `${page.version}`, ready: page.ready && !page.failed, quad: page.quad })) }; },
      picture: (pageId, which) => readFile(store().file(id, pageId, which === 'title' ? 'photo' : which)),
      alter: change => {
        const { pages } = store().get(id), at = pages.findIndex(page => page.id === change.id), page = pages[at];
        if (change.do === 'restore') { const back = gone.get(change.id); if (back && !page) { gone.delete(change.id); tell(store().putBack(id, back.page, back.at)); } return; }
        if (!page) return;
        if (change.do === 'remove') { gone.set(page.id, { page, at }); tell(store().remove(id, page.id)); }
        else if (change.do === 'turn') tell(store().alter(id, page.id, { trim: page.trim, quad: page.quad, tilt: page.tilt, turn: page.turn + 1 }));
        else if (change.do === 'trim') tell(store().alter(id, page.id, { trim: 'hand', quad: change.quad, tilt: 0, turn: page.turn }));
      },
      addPhoto: (bytes, about) => { const page = store().addPhoto(id, bytes, about); tell(store().get(id)); return page; },
      onChange: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
      onConnected: connected => tellAll('document-scan:phone', { id, connected }),
      onStopped: () => tellAll('document-scan:phone', { id, connected: false, stopped: true }),
    }, typeof address === 'string' ? address : undefined, lang === 'ar' ? 'ar' : 'en');
  });
  handle('phone-stop', () => stopPhoneCamera());

  handle('add-photos', (_event, raw, photos) => {
    const id = text(raw), batch = `files-${Date.now().toString(36)}`;
    if (!Array.isArray(photos) || !photos.length || photos.length > 500) throw new Error('invalid-request');
    photos.forEach((photo: { name?: unknown; modified?: unknown; bytes?: unknown }, index) => store().addPhoto(id, Buffer.from(bytesOf(photo?.bytes, 40 * MB)), { name: text(photo.name, 400), modified: number(photo.modified, 0, 8e15), index, batch }));
    tell(store().get(id));
  });
  handle('picture', async (_event, id, pageId, which) => {
    if (which !== 'photo' && which !== 'page' && which !== 'thumb') throw new Error('invalid-request');
    const bytes = await readFile(store().file(text(id), pageId, which));
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  });
  handle('made', (_event, id, pageId, version, raw) => {
    const made = raw as MadePage | null;
    tell(store().made(text(id), text(pageId), number(version, 1, 1e9), made && {
      quad: made.quad === null ? null : quadOf(made.quad), blurred: made.blurred === true, width: number(made.width, 1, 20_000), height: number(made.height, 1, 20_000), page: bytesOf(made.page, 40 * MB), thumb: bytesOf(made.thumb, 2 * MB),
    }));
  });
  handle('change', (_event, id, pageId, raw) => {
    const change = raw as PageChange;
    if (!['auto', 'hand', 'whole'].includes(change?.trim)) throw new Error('invalid-request');
    tell(store().alter(text(id), text(pageId), { trim: change.trim, quad: change.trim === 'hand' ? quadOf(change.quad) : null, tilt: number(change.tilt, -45, 45), turn: Math.round(number(change.turn, -8, 8)) }));
  });
  handle('order', (_event, id, pageIds) => { if (!Array.isArray(pageIds)) throw new Error('invalid-request'); tell(store().order(text(id), pageIds.map(value => text(value)))); });
  handle('split', (_event, id, pageId, rightFirst) => tell(store().split(text(id), text(pageId), rightFirst === true)));
  handle('remove', (_event, id, pageId) => tell(store().remove(text(id), text(pageId))));
  handle('put-back', (_event, id, page, at) => tell(store().putBack(text(id), page as ScanPage, number(at, 0, 5000))));
  handle('again', (_event, id, pageId) => tell(store().again(text(id), pageId === null ? null : text(pageId))));

  /** The text is read after the document is in the library, one document after another; a search finds it from then on. */
  let reading: Promise<unknown> = Promise.resolve(), closing = false;
  const readText = (id: string, saved: SavedAs) => {
    reading = reading.then(async () => {
      if (closing || store().savedAs(id)?.workId !== saved.workId || !existsSync(saved.file)) return;
      const engine = readPreferredEngine(new SqliteSettingsRepository(getDatabase()));
      const result = await ocrService.recognizeDocument({ bookId: saved.workId, filePath: saved.file, startPage: 1, endPage: saved.pages, language: 'auto', engine }, progress => tellAll('ocr:progress', progress));
      if (!closing && store().savedAs(id)?.workId === saved.workId) store().noteRead(id, result.recognizedPages > 0);
    }).catch(error => console.warn('[document-scan] text not read:', error));
  };
  confirmedQuitCleanup.registerDrain(async () => { closing = true; await stopPhoneCamera(); });
  void app.whenReady().then(() => setTimeout(() => { try { for (const { id, saved } of store().unread()) readText(id, saved); } catch (error) { console.warn('[document-scan]', error); } }, 30_000).unref());

  handle('save', async (_event, raw, rawName): Promise<ScanSaved> => {
    const id = text(raw), scan = store().get(id), title = text(rawName) || scan.name, pages = scan.pages.filter(page => !page.failed);
    if (!title || !pages.length || pages.some(page => !page.ready || !page.width || !page.height)) throw new Error('not-ready');
    store().rename(id, title);
    const folder = ownFilesFolder(), base = title.replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').replace(/\s+/gu, ' ').trim().slice(0, 80) || 'scan';
    mkdirSync(folder, { recursive: true });
    let file = path.join(folder, `${base}.pdf`);
    for (let copy = 2; existsSync(file); copy++) file = path.join(folder, `${base} ${copy}.pdf`);
    try {
      await writePicturePdf(file, pages.map(page => ({ width: page.width!, height: page.height!, read: () => readFile(store().file(id, page.id, 'page')) })), title);
      const works = new SqliteWorkRepository(getDatabase());
      let workId: string, attached = false;
      const paper = scan.forWork ? await works.getById(scan.forWork.id) : null;
      if (paper && !paper.filePath) {
        await works.updateBook({ ...paper, filePath: file, digitalFormat: 'PDF', bookType: 'hybrid' } as BookItemInput);
        workId = paper.id; attached = true;
      } else {
        const { pipeline, enqueue } = digitalImports();
        const result = await enqueue(() => pipeline.importFile({ filePath: file, customTitle: title, readingStatus: 'unread', addFolderTags: false, duplicateAction: 'import_anyway' }));
        if (!result.success || !result.workId) throw new Error(result.errorCode ?? 'import-failed');
        workId = result.workId;
        justAdded.note({ workIds: [workId] });
      }
      const saved: SavedAs = { workId, file, pages: pages.length, attached };
      await stopPhoneCamera(id);
      store().close(id, 'saved', saved);
      readText(id, saved);
      return { workId, title, pages: pages.length, attached };
    } catch (error) { rmSync(file, { force: true }); throw error; }
  });
  handle('undo', (_event, raw) => {
    const id = text(raw), saved = store().savedAs(id), db = getDatabase();
    if (!saved) throw new Error('invalid-request');
    ocrService.cancelDocument(saved.workId);
    if (saved.attached) {
      // The paper book is as it was; only the scanned copy leaves it.
      db.transaction(() => {
        const source = db.prepare('SELECT f.source_id AS id FROM file_source_detail f JOIN source s ON s.id=f.source_id JOIN edition e ON e.id=s.edition_id WHERE e.work_id=? AND f.file_path=?').get(saved.workId, saved.file) as { id: string } | undefined;
        if (!source) return;
        db.prepare('DELETE FROM file_source_detail WHERE source_id=?').run(source.id);
        db.prepare("UPDATE source SET source_type='physical' WHERE id=?").run(source.id);
        new ContentFtsRepository(db).deleteBookIndex(saved.workId);
        new BookTextStatusRepository(db).delete(saved.workId);
      })();
      if (!db.prepare('SELECT 1 FROM file_source_detail WHERE file_path=?').get(saved.file)) rmSync(saved.file, { force: true });
    } else justAdded.undo(db, { workIds: [saved.workId] });
    store().reopen(id);
  });
}
