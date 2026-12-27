import { existsSync } from 'node:fs';
import { featureEnabled } from '../../shared/feature-flags';
import { validPhraseQuery } from '../../shared/phrase-search';
import { validRenderingQuery } from '../../shared/renderings';
import { slashLane } from '../services/slash-search-jobs';
import { SunnahSearchProcess } from '../services/sunnah/search-process';
import { cachedChapterSummaries } from '../services/sunnah/chapter-summaries';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import path from 'node:path';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import type { SunnahCollectionId, SunnahResearchQuery, SunnahResult } from '../../shared/types/sunnah';
import { SunnahService } from '../services/sunnah/sunnah.service';
import { shareHadith } from '../services/sunnah/native-share';
import { translations } from '../../renderer/translations';
import { sunnahResearchPaths } from '../services/sunnah/research-paths';

let hadithReader: ((collection: string, chapter: number, id: string) => Promise<{ text: string; number: string } | null>) | null = null;
/** One hadith's full Arabic text from the installed corpus, for other main-process features (the study assistant). */
export const readHadithText = (collection: string, chapter: number, id: string) => hadithReader ? hadithReader(collection, chapter, id) : Promise.resolve(null);
let hadithSharhReader: ((collection: string, chapter: number, id: string) => Promise<{
  text: string;
  number: string;
  englishText?: string;
  commentary?: { text: string; title?: string; author?: string; reference?: string };
} | null>) | null = null;
/** KEY-437: one hadith's text plus its library sharh/commentary when available. */
export const readHadithWithSharh = (collection: string, chapter: number, id: string) => hadithSharhReader ? hadithSharhReader(collection, chapter, id) : Promise.resolve(null);
let chapterReader: ((collection: string, chapter: number) => Promise<{ id: string; number: string; text: string }[]>) | null = null;
/** KEY-319: every hadith of one chapter with its exact Arabic matn (or full text), for memorization decks. */
export const readChapterHadiths = (collection: string, chapter: number) => chapterReader ? chapterReader(collection, chapter) : Promise.resolve([]);

type SyncHadith = { id: string; researchId?: number; number: string; sectionNumber: string; sectionTitle: string; text: string; isnad: string; matn: string; full: string };
let syncChapterReader: ((collection: string, chapter: number) => Promise<{ title: string; hadiths: SyncHadith[] } | null>) | null = null;
let syncChapterNumbers: ((collection: string) => Promise<number[]>) | null = null;
/** KEY-409: one chapter with each hadith's bab and exact Arabic matn (or full text), for live deck sync. */
export const readSunnahChapterForSync = (collection: string, chapter: number) => syncChapterReader ? syncChapterReader(collection, chapter) : Promise.resolve(null);
let syncNarrators: ((hadithIds: number[]) => Promise<string[]>) | null = null;
let syncNarrator: ((id: string) => Promise<import('../../shared/types/sunnah').SunnahNarrator | null>) | null = null;
let syncNarratorSearch: ((query: string, limit?: number) => Promise<Array<{ id: string; name: string; detail?: string }>>) | null = null;
/** KEY-396: narrator ids for hadith research ids; empty without the research corpus. */
export const readNarratorIdsForHadiths = (hadithIds: number[]) => syncNarrators && featureEnabled('narratorInfo') ? syncNarrators(hadithIds) : Promise.resolve([]);
/** KEY-396: one narrator's profile, or null. */
export const readNarrator = (id: string) => syncNarrator && featureEnabled('narratorInfo') ? syncNarrator(id) : Promise.resolve(null);
/** KEY-432: search narrators in the Sunnah research corpus; empty when unavailable. */
export const searchSunnahNarrators = (query: string, limit = 20) => syncNarratorSearch && featureEnabled('narratorInfo') ? syncNarratorSearch(query, limit) : Promise.resolve([]);
/** KEY-409: the chapter numbers of one collection, for following a whole collection. */
export const readSunnahChapterNumbers = (collection: string) => syncChapterNumbers ? syncChapterNumbers(collection) : Promise.resolve([]);

let hadithNumberResolver: ((collection: SunnahCollectionId, hadithNumber: string) => Promise<{ target: string; label: string } | null>) | null = null;
/** KEY-445: resolve a collection + hadith number (e.g. Bukhari 1) to a canonical `sunnah:` target. */
export const resolveHadithByNumber = (collection: SunnahCollectionId, hadithNumber: string) =>
  hadithNumberResolver ? hadithNumberResolver(collection, hadithNumber) : Promise.resolve(null);

let sunnahShutdownHook: (() => void) | null = null;
/** Releases any lazily opened Sunnah corpus handle and search workers when the add-on is turned off. */
export function shutdownSunnahServices(): void {
  sunnahShutdownHook?.();
}

export function registerSunnahIpc(): void {
  let service: SunnahService | undefined;
  let phraseSearch: SunnahSearchProcess | undefined, phraseFile: string | undefined;
  // KEY-595: the people search reads narrator names in a worker of its own; opening the corpus and
  // reading every name on the main process froze the app for about a second on the first search.
  let peopleSearch: SunnahSearchProcess | undefined, peopleFile: string | undefined;
  let peopleQueue: Promise<unknown> = Promise.resolve();
  let peopleLatest = 0;
  confirmedQuitCleanup.register(() => { phraseSearch?.close(); peopleSearch?.close(); });
  const corpusFile = async (): Promise<string | undefined> => {
    let selected: string | undefined;
    try { selected = JSON.parse(await (await import('node:fs/promises')).readFile(path.join(app.getPath('userData'), 'sunnah', 'research-source.json'), 'utf8')).filename; } catch { /* default attached corpus */ }
    return [selected, ...sunnahResearchPaths({ packaged: app.isPackaged, userData: app.getPath('userData'), appPath: app.getAppPath(), resourcesPath: process.resourcesPath })].find(file => file && existsSync(file));
  };
  // KEY-740: hadith workers get the chapter counts the service keeps, instead of counting the whole table again.
  const summariesFor = async (filename: string) => {
    await getService().catalog().catch(() => null);
    return cachedChapterSummaries(filename, path.join(app.getPath('userData'), 'sunnah'));
  };
  const phraseWorker = async (): Promise<SunnahSearchProcess | null> => {
    const filename = await corpusFile();
    if (!filename) return null;
    if (phraseFile !== filename) { phraseSearch?.close(); phraseSearch = new SunnahSearchProcess(filename, await summariesFor(filename)); phraseFile = filename; }
    phraseSearch!.cancel();
    return phraseSearch!;
  };
  let slashSearch: SunnahSearchProcess | undefined;
  let screenSearch: SunnahSearchProcess | undefined, screenFile: string | undefined;
  let screenQueue: Promise<unknown> = Promise.resolve();
  confirmedQuitCleanup.register(() => screenSearch?.close());
  // KEY-602: the Sunnah screen's searches and chapters, one after another in a worker of its own.
  const onScreenWorker = <T>(job: (worker: SunnahSearchProcess) => Promise<T>): Promise<T> => {
    const run = screenQueue.then(async () => {
      const filename = await corpusFile();
      if (!filename) throw new Error('read-failed');
      if (screenFile !== filename) { screenSearch?.close(); screenSearch = new SunnahSearchProcess(filename, await summariesFor(filename)); screenFile = filename; }
      return job(screenSearch!);
    });
    screenQueue = run.catch(() => undefined);
    return run;
  };
  confirmedQuitCleanup.register(() => slashSearch?.close());
  const slashSunnah = slashLane();
  hadithReader = async (collection, chapter, id) => {
    const found = (await getService().chapter(collection as SunnahCollectionId, chapter)).hadiths.find(hadith => hadith.id === id);
    return found ? { text: found.text.ar.full || found.text.ar.matn, number: String(found.number) } : null;
  };
  hadithSharhReader = async (collection, chapter, id) => {
    const found = (await getService().chapter(collection as SunnahCollectionId, chapter)).hadiths.find(hadith => hadith.id === id);
    if (!found) return null;
    const text = found.text.ar.full || found.text.ar.matn;
    const englishText = found.text.en.full || found.text.en.matn || undefined;
    let commentary: { text: string; title?: string; author?: string; reference?: string } | undefined;
    if (found.researchId) {
      const research = await getService().research(found.researchId).catch(() => null);
      if (research?.commentary?.trim()) {
        commentary = { text: research.commentary.trim(), title: research.title || undefined, author: research.author || undefined, reference: research.reference || undefined };
      }
    } else if (found.comment?.trim()) {
      commentary = { text: found.comment.trim() };
    }
    return { text, number: String(found.number), englishText, commentary };
  };
  syncChapterReader = async (collection, chapter) => {
    const found = await getService().chapter(collection as SunnahCollectionId, chapter).catch(() => null);
    if (!found) return null;
    return {
      title: found.title.ar,
      hadiths: found.hadiths.map(hadith => ({
        id: hadith.id,
        researchId: hadith.researchId,
        number: String(hadith.number),
        sectionNumber: String(hadith.section?.number ?? ''),
        sectionTitle: hadith.section?.title?.ar ?? '',
        text: hadith.text.ar.matn || hadith.text.ar.full,
        isnad: hadith.text.ar.isnad,
        matn: hadith.text.ar.matn || hadith.text.ar.full,
        full: hadith.text.ar.full || [hadith.text.ar.isnad, hadith.text.ar.matn].filter(Boolean).join(' '),
      })),
    };
  };
  syncNarrators = async hadithIds => getService().narratorIdsForHadiths(hadithIds).catch(() => []);
  syncNarrator = async id => getService().narrator(id).catch(() => null);
  syncNarratorSearch = (query, limit = 20) => {
    const mine = ++peopleLatest;
    // One at a time; a search overtaken by a newer one is skipped.
    const run = peopleQueue.then(async () => {
      if (mine !== peopleLatest) return [];
      const filename = await corpusFile();
      if (!filename) return [];
      if (peopleFile !== filename) { peopleSearch?.close(); peopleSearch = new SunnahSearchProcess(filename, await summariesFor(filename)); peopleFile = filename; }
      return peopleSearch!.people(query, limit).catch(() => []);
    });
    peopleQueue = run.catch(() => undefined);
    return run;
  };
  syncChapterNumbers = async collection => ((await getService().catalog())?.collections.find(c => c.id === collection)?.chapters ?? []).map(c => c.number);
  chapterReader = async (collection, chapter) => (await getService().chapter(collection as SunnahCollectionId, chapter)).hadiths
    .map(hadith => ({ id: hadith.id, number: String(hadith.number), text: hadith.text.ar.matn || hadith.text.ar.full }));
  hadithNumberResolver = async (collection, hadithNumber) => {
    const found = await getService().findHadithByNumber(collection, hadithNumber).catch(() => null);
    if (!found) return null;
    return {
      target: `sunnah:${collection}:${found.chapter}:${found.hadith.id}`,
      label: `${collection} ${found.hadith.number}`,
    };
  };
  const getService = () => service ??= new SunnahService(path.join(app.getPath('userData'), 'sunnah'), app.isPackaged ? [] : [
    path.join(app.getAppPath(), 'repos', 'Hadith', 'LK-Hadith-Corpus-master.zip'),
    path.join(app.getAppPath(), 'repos', 'LK-Hadith-Corpus-master.zip'),
  ], sunnahResearchPaths({ packaged: app.isPackaged, userData: app.getPath('userData'), appPath: app.getAppPath(), resourcesPath: process.resourcesPath }));
  confirmedQuitCleanup.register(() => service?.close());
  sunnahShutdownHook = () => {
    service?.close();
    service = undefined;
    phraseSearch?.close();
    phraseSearch = undefined;
    phraseFile = undefined;
    slashSearch?.close();
    slashSearch = undefined;
    screenSearch?.close();
    screenSearch = undefined;
    screenFile = undefined;
    peopleSearch?.close();
    peopleSearch = undefined;
    peopleFile = undefined;
  };
  const result = async <Value>(action: () => Promise<Value>, error: 'invalid-corpus' | 'read-failed'): Promise<SunnahResult<Value>> => {
    try { return { ok: true, data: await action() }; } catch (cause) {
      if (!(cause instanceof Error) || cause.message !== 'cancelled') console.error('[baglib:sunnah]', cause);
      return { ok: false, error };
    }
  };
  ipcMain.handle('sunnah:catalog', () => result(() => getService().catalog(), 'read-failed'));
  ipcMain.handle('sunnah:research', (_event, id: number) => result(() => getService().research(id), 'read-failed'));
  ipcMain.handle('sunnah:places', (_event, ids: unknown) => result(async () => {
    if (!Array.isArray(ids) || ids.length > 5000 || !ids.every(id => Number.isSafeInteger(id))) throw new Error('Invalid hadiths');
    return getService().places(ids as number[]);
  }, 'read-failed'));
  ipcMain.handle('sunnah:narrator', (_event, id: string) => result(() => getService().narrator(id), 'read-failed'));
  ipcMain.handle('sunnah:source', (_event, id: number, kind?: 'commentary' | 'matn') => result(async () => {
    const research = await getService().research(id);
    const url = kind === 'matn' ? research.matnUrl : research.sourceUrl;
    if (!/^https:\/\/shamela\.ws\/book\/\d+$/.test(url)) throw new Error('Invalid Shamela source');
    await shell.openExternal(url);
    return null;
  }, 'read-failed'));
  ipcMain.handle('sunnah:search', (_event, query: SunnahResearchQuery) => result(async () => {
    // KEY-602: the Sunnah screen's own search (no requestId) also runs in the worker, one search after
    // another, instead of opening the research corpus and searching it on the main process.
    if (!query?.requestId) return onScreenWorker(worker => worker.search(query));
    if (!slashSearch) {
      const filename = await corpusFile();
      if (!filename) throw new Error('read-failed');
      slashSearch = new SunnahSearchProcess(filename, await summariesFor(filename));
    }
    const searchWorker = slashSearch;
    return slashSunnah(query.requestId, () => searchWorker.search(query));
  }, 'read-failed'));
  // KEY-531: a worker of its own, so a long phrase does not hold up the search. A new phrase ends the one before it.
  ipcMain.handle('sunnah:phrase', (_event, query: unknown) => result(async () => {
    if (!validPhraseQuery(query)) throw new Error('Invalid search text');
    const search = await phraseWorker();
    return search && search.phrase({ text: query.text, language: query.language });
  }, 'read-failed'));
  // KEY-533.
  ipcMain.handle('sunnah:pairs', (_event, query: unknown) => result(async () => {
    if (!validRenderingQuery(query)) throw new Error('Invalid search text');
    const search = await phraseWorker();
    return search && search.pairs({ text: query.text, language: query.language });
  }, 'read-failed'));
  // KEY-536.
  ipcMain.handle('sunnah:narrator-search', (_event, text: unknown) => result(async () => {
    if (typeof text !== 'string' || !text.trim() || text.length > 200) throw new Error('Invalid search text');
    const search = await phraseWorker();
    return search && search.narrators(text);
  }, 'read-failed'));
  ipcMain.handle('sunnah:narrator-connection', (_event, from: unknown, to: unknown) => result(async () => {
    if (![from, to].every(id => typeof id === 'string' && /^\d{1,20}$/.test(id))) throw new Error('Invalid narrator');
    const search = await phraseWorker();
    return search && search.connect(from as string, to as string);
  }, 'read-failed'));
  ipcMain.handle('sunnah:statistics', () => result(() => getService().statistics(), 'read-failed'));
  ipcMain.handle('sunnah:share', (event, text: string) => result(async () => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid share sender');
    await shareHadith(window, text);
    return null;
  }, 'read-failed'));
  // KEY-602: a large chapter (Musnad Ahmad has chapters of ~500 hadiths) took about half a second to read
  // on the main process each time; the Sunnah screen's worker reads it. The main-process reader stays the
  // fallback, and the only reader for a legacy (non-research) corpus.
  ipcMain.handle('sunnah:chapter', (_event, collection: SunnahCollectionId, number: number) => result(async () => {
    if (!(await getService().catalog())?.research) return getService().chapter(collection, number);
    return onScreenWorker(worker => worker.chapter(collection, number)).catch(() => getService().chapter(collection, number));
  }, 'read-failed'));
  ipcMain.handle('sunnah:import', (_event, language?: string) => result(async () => {
    const selection = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: translations[language === 'ar' ? 'ar' : 'en'].sunnahSourceFiles, extensions: ['zip', 'sqlite', 'db'] }] });
    if (selection.canceled || !selection.filePaths[0]) return null;
    return /\.(sqlite|db)$/i.test(selection.filePaths[0]) ? getService().attachResearch(selection.filePaths[0]) : getService().importArchive(selection.filePaths[0]);
  }, 'invalid-corpus'));
}
