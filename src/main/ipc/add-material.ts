import { app, BrowserWindow, dialog, ipcMain, net, type IpcMainInvokeEvent } from 'electron';
import { readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { AddPathsRequest, AddPathsResult, UndoAdded } from '../../shared/add-material';
import { ONLINE_PLACES, type OnlinePlaceId } from '../../shared/online-search';
import { SURAH_NAMES_AR } from '../../shared/quran-wird';
import { LECTURE_EXTENSIONS } from '../../shared/lectures';
import { IMPORT_FOLDER_TAGS_SETTING } from '../../shared/folder-tags';
import type { DigitalImportOptions, DigitalImportResult } from '../../shared/types/digital-file';
import { getDatabase } from '../database/connection';
import { SqliteSettingsRepository } from '../database/repositories/settings.repository';
import { JustAdded, listInPathway } from '../services/add-material/just-added';
import { WatchedFolders } from '../services/add-material/watched-folders';
import { WebMaterial } from '../services/add-material/web-material';
import { WebClipperService } from '../services/clipper/web-clipper.service';
import { discoverImportFiles } from '../services/digital/import-files';
import { OnlineSearch } from '../services/add-material/online-search';
import { ShamelaBooksService } from '../services/shamela/shamela-books.service';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import { digitalImports } from './digital';
import { bookFileFilters, dialogWords } from './system';

/** Where BagLib keeps the files it makes itself: saved articles, downloads and scans. */
export const ownFilesFolder = () => path.join(app.getPath('userData'), 'managed_books');
/** What the Feed keeps for the library. */
const feedFilesFolder = () => path.join(app.getPath('userData'), 'partitions', 'feed-promoted');
export const justAdded = new JustAdded(() => [ownFilesFolder(), feedFilesFolder()]);

const text = (value: unknown, max = 2000): string => { if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error('invalid-request'); return value.trim(); };
const address = (value: unknown): string => { const url = new URL(text(value)); if (!/^https?:$/u.test(url.protocol)) throw new Error('invalid-request'); return url.href; };
const ids = (value: unknown): string[] => { if (!Array.isArray(value) || value.length > 5000 || value.some(id => typeof id !== 'string' || !id || id.length > 100)) throw new Error('invalid-request'); return value as string[]; };
const addTags = () => new SqliteSettingsRepository(getDatabase()).get<boolean>(IMPORT_FOLDER_TAGS_SETTING, true) !== false;
const isFresh = (result: DigitalImportResult) => result.success && !result.skipped && !result.cancelled && !!result.workId;

let web: WebMaterial | null = null;
/** How BagLib names itself to a public service: by its kind, with nothing about its user. */
const SEARCH_AGENT = 'desktop-library/1.0';
let onlineSearch: OnlineSearch | null = null;
function online(): OnlineSearch {
  if (onlineSearch) return onlineSearch;
  const shamela = new ShamelaBooksService(app.isPackaged ? path.join(process.resourcesPath, 'shamela', 'catalogue.json') : path.join(app.getAppPath(), 'assets', 'shamela', 'catalogue.json'));
  let books: ReturnType<typeof shamela.catalogue>['books'] | null = null;
  return onlineSearch = new OnlineSearch({
    ask: (url, init) => net.fetch(url, { ...init, credentials: 'omit', headers: { 'User-Agent': SEARCH_AGENT, ...init?.headers } }),
    db: getDatabase, web: webMaterial, folder: ownFilesFolder,
    shamela: { books: () => books ??= shamela.catalogue().books, download: (id, folder) => shamela.download(id, folder) },
    bring: async (filePath, about) => {
      const { pipeline, enqueue } = digitalImports();
      const result = await enqueue(() => pipeline.importFile({ filePath, customTitle: about.title, customAuthor: about.author, sourceUrl: about.page, onlineSource: about.source, duplicateAction: 'skip', skipExactDuplicatesOnly: true, addFolderTags: false }));
      if (!result.success || !result.workId) throw new Error('web-empty');
      return { workId: result.workId, title: about.title, fresh: !result.skipped };
    },
    surah: number => SURAH_NAMES_AR[number - 1] ?? String(number),
  });
}

/** Saves a page or a file of the web as an article; also behind the Save button of the browsers and the Feed. */
export function webMaterial(): WebMaterial {
  web ??= new WebMaterial({
    fetch: (url, init) => net.fetch(url, init),
    folder: ownFilesFolder,
    clip: options => WebClipperService.getInstance().clipArticle(options),
    bring: options => { const { pipeline, enqueue } = digitalImports(); return enqueue(() => pipeline.importFile(options)); },
    readFile: file => readFileSync(file),
  });
  return web;
}

export function registerAddMaterialIpc(): void {
  const jobs = new Map<string, AbortController>();
  const tellAll = (channel: string, value: unknown) => { for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send(channel, value); };

  /** Files one after another, so that each is dealt with before the next and a folder knows how far it came. */
  const bring = async (files: { path: string; name: string; folderRoot?: string }[], how: { anyway?: boolean; signal?: AbortSignal; folders?: string[]; each?: (done: number, file: string) => void }): Promise<DigitalImportResult[]> => {
    const { pipeline, enqueue } = digitalImports(), tags = addTags();
    const options = files.map((file): DigitalImportOptions => ({ filePath: file.path, folderRoot: file.folderRoot, addFolderTags: tags, readingStatus: 'unread', duplicateAction: how.anyway ? 'import_anyway' : 'skip', skipExactDuplicatesOnly: !how.anyway }));
    const { results } = await enqueue(() => pipeline.importFiles(options, progress => {
      if (progress.status === 'completed' || progress.status === 'skipped' || progress.status === 'failed') how.each?.(progress.currentFileIndex, files[progress.currentFileIndex - 1].path);
    }, how.signal, how.folders ?? []));
    justAdded.note({ workIds: results.filter(isFresh).map(result => result.workId!) });
    return results;
  };

  const folders = new WatchedFolders(getDatabase, {
    discover: discoverImportFiles,
    bring: async (files, folder, seen) => {
      const added = (await bring(files, { folders: [folder.path], each: (_done, file) => seen(file) })).filter(isFresh).map(result => result.workId!);
      if (folder.pathwayId && added.length) listInPathway(getDatabase(), { workIds: added, pathwayId: folder.pathwayId });
      return added;
    },
    brought: (folder, added) => tellAll('add-material:folder-brought', { folder, added }),
  });
  confirmedQuitCleanup.registerDrain(async () => folders.close());
  // After the first screen is up; a large folder must not hold back the start.
  void app.whenReady().then(() => setTimeout(() => { try { folders.start(); } catch (error) { console.error('[add-material] folders not started:', error); } }, 8000).unref());

  ipcMain.handle('add-material:choose', async (event, folder: unknown, language: unknown): Promise<string[]> => {
    const words = dialogWords(language), [all, ...rest] = bookFileFilters(words), media = LECTURE_EXTENSIONS.map(extension => extension.slice(1));
    const options: Electron.OpenDialogOptions = folder === true ? { title: words.addFolder, properties: ['openDirectory'] }
      : { title: words.addFiles, properties: ['openFile', 'multiSelections'], filters: [{ name: words.dialogFilterMaterial, extensions: [...all.extensions, ...media] }, ...rest.slice(0, -1), { name: words.dialogFilterMedia, extensions: media }, ...rest.slice(-1)] };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const choice = await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options));
    return choice.canceled ? [] : choice.filePaths;
  });
  ipcMain.handle('add-material:paths', async (event: IpcMainInvokeEvent, request: AddPathsRequest): Promise<AddPathsResult> => {
    const jobId = text(request?.jobId, 128), paths: unknown = request.paths;
    if (!Array.isArray(paths) || !paths.length || !paths.every((value): value is string => typeof value === 'string' && path.isAbsolute(value))) throw new Error('invalid-request');
    if (jobs.has(jobId)) throw new Error('busy');
    const stop = new AbortController();
    jobs.set(jobId, stop);
    try {
      const discovery = await discoverImportFiles(paths), roots: string[] = [];
      for (const value of paths) if ((await stat(value).catch(() => null))?.isDirectory()) roots.push(value);
      const kept = request.keepUpToDate && roots.length ? folders.keep(roots[0], request.pathwayId ?? null) : null;
      if (kept?.fresh) justAdded.note({ folderId: kept.id });
      const files = kept ? folders.unseen(kept.id, discovery.files) : discovery.files;
      const tell = (done: number) => { if (!event.sender.isDestroyed()) event.sender.send('add-material:progress', { jobId, done, total: files.length }); };
      tell(0);
      const results = files.length ? await bring(files, { anyway: request.anyway === true, signal: stop.signal, folders: roots, each: (done, file) => { if (kept) folders.seen(kept.id, file); tell(done); } }) : [];
      const added = results.filter(isFresh).map(result => result.workId!);
      if (request.pathwayId) {
        // What was here already belongs to the pathway just the same.
        const all = results.flatMap(result => result.success && result.workId ? [result.workId] : []);
        if (all.length) listInPathway(getDatabase(), { workIds: all, pathwayId: request.pathwayId, section: request.section });
      }
      if (kept) folders.watch(kept.id);
      const lecture = getDatabase().prepare("SELECT 1 FROM work WHERE id=? AND work_type_id='wt-lecture'");
      const skipped = results.filter(result => result.success && result.skipped && !result.cancelled);
      return {
        added, media: added.filter(id => lecture.get(id)).length, alreadyHere: skipped.map(result => result.filePath),
        alreadyHereWorks: skipped.map(result => ({ path: result.filePath, workId: result.workId, title: result.extractedMetadata?.title || result.fileName.replace(/\.[^/.]+$/u, '') })),
        cancelled: stop.signal.aborted,
        failed: [...results.filter(result => !result.success && !result.cancelled).map(result => ({ name: result.fileName, code: result.errorCode ?? 'IMPORT_ERROR' })), ...discovery.errors.map(error => ({ name: path.basename(error.path), code: 'READ_ERROR' }))],
        folder: kept ? { id: kept.id, path: kept.path, name: kept.name } : null,
      };
    } finally { jobs.delete(jobId); }
  });
  ipcMain.handle('add-material:cancel', (_event, jobId: unknown) => { jobs.get(text(jobId, 128))?.abort(); });

  ipcMain.handle('add-material:look', (_event, url: unknown) => webMaterial().look(address(url)));
  const saved = async (work: ReturnType<WebMaterial['saveText']>) => { const result = await work; if (result.fresh) justAdded.note({ workIds: [result.workId] }); return result; };
  ipcMain.handle('add-material:save-text', (_event, url: unknown) => saved(webMaterial().saveText(address(url))));
  ipcMain.handle('add-material:save-pdf', (_event, url: unknown, pageUrl: unknown, title: unknown) => saved(webMaterial().savePdf(address(url), pageUrl === undefined ? undefined : address(pageUrl), title === undefined ? undefined : text(title, 300))));

  ipcMain.handle('online-search:ask', (_event, place: unknown, words: unknown) => {
    if (!ONLINE_PLACES.some(item => item.id === place)) throw new Error('invalid-request');
    return online().ask(place as OnlinePlaceId, text(words, 300));
  });
  ipcMain.handle('online-search:add', (_event, id: unknown) => saved(online().add(text(id, 600))));

  ipcMain.handle('add-material:undo', (_event, what: UndoAdded) => {
    const count = justAdded.undo(getDatabase(), { workIds: ids(what?.workIds), seriesId: what.seriesId });
    if (justAdded.hasFolder(what.folderId)) folders.letGo(what.folderId);
    return count;
  });
  ipcMain.handle('add-material:to-pathway', (_event, what: { workIds: unknown; seriesId?: string | null; pathwayId: unknown; section?: unknown }) =>
    listInPathway(getDatabase(), { workIds: ids(what?.workIds), seriesId: what.seriesId, pathwayId: text(what.pathwayId, 100), section: typeof what.section === 'string' ? what.section : undefined }));
  ipcMain.handle('add-material:folders', () => folders.list());
  ipcMain.handle('add-material:stop-folder', (_event, id: unknown) => folders.letGo(text(id, 100)));
}
