import { app, BrowserWindow, ipcMain, session, type DownloadItem, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { WebSaved } from '../../shared/add-material';
import { FEED_CLEAN_PARTITION, FEED_PARTITION, type FeedBrowserBounds, type FeedBrowserState } from '../../shared/feed';
import type { DropRequest, PageDownload, SaveAs } from '../../shared/save-drop';
import { getDatabase } from '../database/connection';
import { fileNameFor } from '../services/add-material/web-material';
import { SaveDropView } from '../services/add-material/save-drop-view';
import { DigitalFileValidatorService } from '../services/digital/digital-file-validator.service';
import { getFeedBrowserService } from '../services/feed/feed-browser';
import { getFeedRepository } from '../services/feed/feed-db';
import { copyFeedKnowledgeToWork, findCitationPdfUrl, promoteFeedItemToLibrary } from '../services/feed/knowledge-bridge';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import { justAdded, ownFilesFolder, webMaterial } from './add-material';
import { digitalImports } from './digital';

const PRINT = { printBackground: true, preferCSSPageSize: false, pageSize: 'A4', margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } } as const satisfies Electron.PrintToPDFOptions;
const wayOf = (value: unknown): SaveAs => { if (value !== 'text' && value !== 'pdf') throw new Error('invalid-request'); return value; };
const worksNow = () => new Set((getDatabase().prepare('SELECT id FROM work').all() as { id: string }[]).map(row => row.id));

/** The page as it looks, as a PDF. Pictures that wait to be scrolled to are fetched first. */
async function printed(contents: WebContents): Promise<Buffer> {
  await contents.executeJavaScript(`(async()=>{for(const i of document.querySelectorAll('img[loading=lazy]'))i.loading='eager';const y=scrollY;for(let at=0;at<Math.min(document.body?.scrollHeight??0,60000);at+=innerHeight){scrollTo(0,at);await new Promise(r=>setTimeout(r,30))}scrollTo(0,y);await Promise.race([Promise.all([...document.images].filter(i=>!i.complete).map(i=>new Promise(r=>{i.onload=i.onerror=r}))),new Promise(r=>setTimeout(r,6000))])})()`, true).catch(() => {});
  return Buffer.from(await contents.printToPDF(PRINT));
}

/** KEY-858: the one Save button of every open page: a site, the Feed's browser and the Feed's reader. */
export function registerPageSaveIpc(): void {
  const browser = getFeedBrowserService;
  const drop = new SaveDropView((act, host) => { if (!host.webContents.isDestroyed()) host.webContents.send('page-save:act', act); });
  confirmedQuitCleanup.registerDrain(async () => drop.close());
  const windowOf = (event: IpcMainInvokeEvent) => { const window = BrowserWindow.fromWebContents(event.sender); if (!window) throw new Error('invalid-request'); return window; };
  const done = (saved: WebSaved) => { if (saved.fresh) justAdded.note({ workIds: [saved.workId] }); return saved; };

  ipcMain.handle('page-save:page', async (_event, as: unknown): Promise<WebSaved> => {
    const how = wayOf(as), page = await browser().captureCurrentPage();
    if (!page || !/^https?:/u.test(page.url)) throw new Error('web-empty');
    // An open PDF is not a page: the file itself is what there is to save.
    if (page.contentType === 'application/pdf') return done({ ...await webMaterial().savePdf(page.url, page.url, page.title.replace(/\.pdf$/iu, '') || undefined), pdf: true });
    if (how === 'text') return done(await webMaterial().saveText(page.url, page.html || undefined));
    // A paper whose page names its own PDF is saved as that PDF.
    const paper = findCitationPdfUrl(page.html, page.url);
    if (paper) { try { return done(await webMaterial().savePdf(paper, page.url, page.title || undefined)); } catch { /* it asks for a sign-in: the page itself is printed */ } }
    return done(await webMaterial().keepPdf(await printed(page.contents), page.title || new URL(page.url).hostname, page.url));
  });

  ipcMain.handle('page-save:feed-item', async (_event, itemId: unknown, as: unknown): Promise<WebSaved> => {
    const how = wayOf(as), repo = getFeedRepository(), item = typeof itemId === 'string' ? repo.getItem(itemId) : null;
    if (!item) throw new Error('invalid-request');
    const before = worksNow();
    if (how === 'pdf') {
      const saved = await printedItem(item.url, item.title);
      copyFeedKnowledgeToWork(item.id, saved.workId);
      return done(saved);
    }
    // A paper is saved as its PDF; an article as clean text.
    const paper = item.mediaType === 'pdf_paper' || !!item.mediaUrl && (/\.pdf($|\?)/iu.test(item.mediaUrl) || /\/article\/download\//iu.test(item.mediaUrl));
    const result = await promoteFeedItemToLibrary(repo, item, { preferPdf: paper });
    if (!result.success || !result.workId) throw new Error('web-empty');
    return done({ workId: result.workId, title: item.title, fresh: !before.has(result.workId), pdf: result.format === 'PDF' });
  });

  /** An article of the Feed as its page looks. A paper whose page names its own PDF is saved as that PDF. */
  const printedItem = async (url: string, title: string): Promise<WebSaved> => {
    const web = webMaterial();
    const look = await web.look(url).catch(() => null);
    if (look?.pdfUrl) { try { return await web.savePdf(look.pdfUrl, url, title); } catch { /* it asks for a sign-in: the page itself is printed */ } }
    const hidden = new BrowserWindow({ show: false, width: 1100, height: 1400, webPreferences: { partition: FEED_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      hidden.webContents.setAudioMuted(true);
      hidden.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      await Promise.race([hidden.loadURL(url), new Promise((_resolve, reject) => { setTimeout(() => reject(new Error('slow')), 25_000).unref(); })]).catch(error => { if (!hidden.webContents.getURL().startsWith('http')) throw new Error('web-unreachable', { cause: error }); });
      return await web.keepPdf(await printed(hidden.webContents), title, url);
    } finally { hidden.destroy(); }
  };

  ipcMain.handle('page-save:drop', (event, request: DropRequest) => {
    if (request?.state && (typeof request.top !== 'number' || typeof request.end !== 'number')) throw new Error('invalid-request');
    return drop.show(windowOf(event), request);
  });

  // A site that was opened from "Add material", in the same browser as the Feed's.
  let hooked = false;
  const hook = () => { if (!hooked) { hooked = true; for (const partition of [FEED_PARTITION, FEED_CLEAN_PARTITION]) session.fromPartition(partition).on('will-download', (_event, item, contents) => take(item, contents)); } };
  ipcMain.handle('site:open', (event, url: unknown, bounds: FeedBrowserBounds): Promise<FeedBrowserState> => {
    if (typeof url !== 'string' || !/^https?:\/\//u.test(url)) throw new Error('invalid-request');
    hook();
    browser().useHostWindow(windowOf(event));
    return browser().openSite(url, bounds);
  });
  ipcMain.handle('site:bounds', (_event, bounds: FeedBrowserBounds | null) => browser().setSiteBounds(bounds));
  ipcMain.handle('site:go', (_event, where: unknown) => where === 'back' ? browser().goBack() : where === 'forward' ? browser().goForward() : browser().reload());
  ipcMain.handle('site:leave', () => { drop.hide(); browser().leaveSite(); });

  // What is downloaded from an open page goes into the library, and its message shows how far it is.
  const going = new Map<string, DownloadItem>();
  const take = (item: DownloadItem, contents: WebContents | undefined) => {
    const host = contents ? browser().hostOf(contents) : null, name = item.getFilename(), extension = path.extname(name).toLowerCase();
    // Something that is not a book, a recording or a film is saved where the user chooses, as in any browser.
    if (!host || !DigitalFileValidatorService.getInstance().isFormatSupported(extension)) return;
    const id = randomUUID(), folder = ownFilesFolder(), page = contents!.getURL(), stem = name.slice(0, -extension.length || undefined);
    mkdirSync(folder, { recursive: true });
    const file = path.join(folder, `${fileNameFor(stem)}-${Date.now().toString(36)}${extension}`);
    item.setSavePath(file);
    going.set(id, item);
    const tell = (state: PageDownload['state'], saved?: WebSaved) => { if (!host.isDestroyed()) host.webContents.send('page-save:download', { id, name, state, progress: state === 'adding' || state === 'done' ? 1 : item.getTotalBytes() > 0 ? item.getReceivedBytes() / item.getTotalBytes() : -1, saved } satisfies PageDownload); };
    let told = 0;
    tell('going');
    item.on('updated', () => { if (Date.now() - told > 200) { told = Date.now(); tell('going'); } });
    item.once('done', (_event, state) => {
      going.delete(id);
      const drop = () => { if (existsSync(file)) try { rmSync(file); } catch { /* still held; it harms nothing */ } };
      if (state !== 'completed') { drop(); tell(state === 'cancelled' ? 'cancelled' : 'failed'); return; }
      tell('adding');
      const { pipeline, enqueue } = digitalImports(), from = /^https?:/u.test(page) ? page : item.getURL();
      void enqueue(() => pipeline.importFile({ filePath: file, sourceUrl: from, onlineSource: new URL(from).hostname.replace(/^www\./u, ''), duplicateAction: 'skip', skipExactDuplicatesOnly: true, addFolderTags: false })).then(result => {
        if (!result.success || !result.workId) throw new Error(result.error);
        if (result.skipped) drop();
        tell('done', done({ workId: result.workId, title: result.extractedMetadata?.title || stem, fresh: !result.skipped }));
      }).catch(error => { console.error('[page-save] The download was not added:', error); drop(); tell('failed'); });
    });
  };
  ipcMain.handle('page-save:cancel-download', (_event, id: unknown) => { if (typeof id === 'string') going.get(id)?.cancel(); });
  // The Feed's own browser downloads the same way.
  void app.whenReady().then(hook);
}
