import { pageWord } from '../services/dialog-words';
import { validPhraseQuery } from '../../shared/phrase-search';
import { slashLane } from '../services/slash-search-jobs';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { addedResource } from '../services/added-resources';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { confirmedQuitCleanup } from '../services/quit-cleanup';
import { PoetryQueryProcess } from '../services/poetry/process';
import { keptVariants } from '../services/poetry/kept-values';
import { PoetryProvisioner } from '../services/poetry/provision';
import { getDatabase as getMainDatabase } from '../database/connection';
import { PoetryKnowledgeService, validatePoetrySave } from '../services/poetry/knowledge';
import type { PoetryDetail } from '../../shared/types/poetry';
import { poetryOriginAllowed } from '../services/poetry/access';
import { PoetryNarrationService } from '../services/poetry/narration';
import { POETRY_NARRATION_AUDIO_EXTENSIONS } from '../../shared/poetry-narration';
import { translations } from '../../renderer/translations';
import { developmentData } from '../services/samples';

let poetryQuery: ((operation: 'detail' | 'search', input: unknown) => Promise<unknown>) | null = null;
/** KEY-409: one poem's title, poet and verses, for live deck sync. */
export async function readPoemForSync(id: number): Promise<{ id: number; title: string; poetName: string; verses: string[]; paired: boolean } | null> {
  if (!poetryQuery) return null;
  const poem = (await poetryQuery('detail', id)) as PoetryDetail | null;
  if (!poem) return null;
  const verses: unknown = JSON.parse(poem.verses_json);
  return { id: poem.id, title: poem.title, poetName: poem.poet_name, verses: Array.isArray(verses) ? verses.filter((v): v is string => typeof v === 'string') : [], paired: poem.language === 'ar' && poem.layout_type === 'bayt' };
}
/** KEY-409: the ids of every poem by one poet (Arabic and English), for live deck sync. */
export async function readPoetPoemIds(poetId: number): Promise<number[]> {
  if (!poetryQuery) return [];
  const ids: number[] = [];
  for (const language of ['ar', 'en'] as const) {
    let after = 0;
    for (let guard = 0; guard < 500; guard++) {
      const page = (await poetryQuery('search', { poetId, language, limit: 100, after })) as { items: Array<{ id: number }>; next: number | null };
      ids.push(...page.items.map(item => item.id));
      if (!page.next) break;
      after = page.next;
    }
  }
  return ids;
}

let poetryShutdownHook: (() => void) | null = null;
/** Terminates any lazily spawned poetry query workers when the add-on is turned off. */
export function shutdownPoetryServices(): void {
  poetryShutdownHook?.();
}

export function registerPoetryIpc(): void {
  let provisioner: PoetryProvisioner | undefined;
  // The installer ships a verified poetry pack in resources/poetry-pack (development builds have none).
  const provisioning = () => provisioner ??= new PoetryProvisioner(app.getAppPath(), app.getPath('userData'), app.isPackaged ? path.join(process.resourcesPath, 'poetry/parquet_rows.py') : path.join(app.getAppPath(), 'assets/poetry/parquet_rows.py'), () => [app.isPackaged ? path.join(process.resourcesPath, 'poetry-pack', 'bayan_poetry-v1.pack.json') : null, addedResource('poetry-pack/bayan_poetry-v1.pack.json'), app.isPackaged ? null : developmentData(app.getAppPath(), path.join('.baglib-data', 'poetry-pack', 'bayan_poetry-v1.pack.json'), path.join('poetry-pack', 'bayan_poetry-v1.pack.json'))].find(file => file && existsSync(file)) ?? null);
  let database: PoetryQueryProcess | undefined;
  const phraseFile = path.join(app.getPath('userData'), 'partitions', 'bayan_poetry.sqlite');
  const slashDatabase = new PoetryQueryProcess(path.join(__dirname, 'poetry-worker.js'), path.join(app.getPath('userData'), 'partitions', 'bayan_poetry.sqlite'));
  confirmedQuitCleanup.register(() => slashDatabase.close());
  const slashPoetry = slashLane();
  const getDatabase = () => {
    if (!database) {
      database = new PoetryQueryProcess(path.join(__dirname, 'poetry-worker.js'), path.join(app.getPath('userData'), 'partitions', 'bayan_poetry.sqlite'));
    }
    return database;
  };
  poetryQuery = (operation, input) => getDatabase().query(operation, input);
  const register = (channel: string, action: (input: unknown, event: Electron.IpcMainInvokeEvent) => unknown) => ipcMain.handle(channel, async (event, input: unknown) => {
    if (!poetryOriginAllowed(event.sender.getURL(), event.senderFrame === event.sender.mainFrame)) return { ok: false, error: 'permission-denied' };
    try { return { ok: true, data: await action(input, event) }; }
    catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (code === 'unsupported-poetry-narration' || code === 'invalid-poetry-narration') return { ok: false, error: code };
      // KEY-910: a slow or failed question is not a missing library: the screen offers another try.
      return { ok: false, error: !existsSync(phraseFile) ? 'poetry-unavailable' : code === 'poetry-slow' || code === 'poetry-busy' ? 'poetry-slow' : code === 'poetry-query-failed' ? 'poetry-failed' : 'poetry-unavailable' };
    }
  });
  register('poetry:search', async input => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('invalid-poetry-query');
    const requestId = (input as { requestId?: string }).requestId;
    if (!requestId) return getDatabase().query('search', input);
    return slashPoetry(requestId, () => slashDatabase.query('search', input));
  });
  // KEY-531: a worker of its own; a new phrase ends the one before it.
  const phraseDatabase = new PoetryQueryProcess(path.join(__dirname, 'poetry-worker.js'), phraseFile);
  confirmedQuitCleanup.register(() => phraseDatabase.close());
  poetryShutdownHook = () => {
    database?.close();
    database = undefined;
    slashDatabase.close();
    phraseDatabase.close();
    valuesDatabase.close();
  };
  let phrases = 0;
  // KEY-910: the values of the filters have a worker of their own, so that the poems never wait for them.
  const valuesDatabase = new PoetryQueryProcess(path.join(__dirname, 'poetry-worker.js'), phraseFile, 120_000);
  confirmedQuitCleanup.register(() => valuesDatabase.close());
  const readValues = async (operation: 'facets' | 'variants', input?: unknown) => {
    try { return await valuesDatabase.query(operation, input); } finally { if (valuesDatabase.idle) valuesDatabase.close(); }
  };
  register('poetry:phrase', async input => {
    if (!validPhraseQuery(input)) throw new Error('invalid-poetry-query');
    if (!existsSync(phraseFile)) return null;
    if (phrases) phraseDatabase.close();
    phrases++;
    try { return await phraseDatabase.query('phrase', { text: input.text, language: input.language }); } finally { phrases--; }
  });
  // KEY-534.
  register('poetry:word', async input => existsSync(phraseFile) ? phraseDatabase.query('word', input) : null);
  register('poetry:detail', input => getDatabase().query('detail', input));
  register('poetry:facets', input => readValues('facets', input));
  register('poetry:variants', () => keptVariants(phraseFile, () => readValues('variants') as Promise<string[]>));
  register('poetry:poets', input => getDatabase().query('poets', input));
  register('poetry:provision', () => provisioning().start());
  register('poetry:status', () => provisioning().getStatus());
  register('poetry:import-pack', async (input, event) => {
    const options: Electron.OpenDialogOptions = { properties: ['openFile'], filters: [{ name: translations[input === 'ar' ? 'ar' : 'en'].bayanPackFiles, extensions: ['json'] }] };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0] || !/\.pack\.json$/iu.test(result.filePaths[0])) return null;
    return provisioning().importPack(result.filePaths[0]);
  });
  register('poetry:import-cancel', () => provisioning().cancelImport());
  register('poetry:import-bundled', () => provisioning().importBundled());
  register('poetry:save-knowledge', async input => {
    validatePoetrySave(input);
    const poem = await getDatabase().query('detail', input.poemId) as PoetryDetail | null;
    if (!poem) throw new Error('poetry-not-found');
    return new PoetryKnowledgeService(getMainDatabase()).save(input, poem);
  });
  register('poetry:saved', input => new PoetryKnowledgeService(getMainDatabase()).list(input === undefined ? 0 : input as number));
  const narrations = () => new PoetryNarrationService(getMainDatabase(), path.join(app.getPath('userData'), 'poetry-narrations'));
  register('poetry:narrations', input => narrations().list(input));
  register('poetry:narration-import-file', async (input, event) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('invalid-poetry-narration');
    const value = input as { poemId: unknown; label?: unknown };
    const options: Electron.OpenDialogOptions = { properties: ['openFile'], filters: [{ name: await pageWord(event as never, 'dialogFilterAudio'), extensions: POETRY_NARRATION_AUDIO_EXTENSIONS.map(extension => extension.slice(1)) }] };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) return null;
    return narrations().addFile(value.poemId, result.filePaths[0], value.label);
  });
  register('poetry:narration-save-recording', input => narrations().addRecording(input));
  register('poetry:narration-add-link', input => narrations().addLink(input));
  register('poetry:narration-delete', input => narrations().delete(input));
  confirmedQuitCleanup.register(() => provisioner?.close());
  app.once('will-quit', () => { database?.close(); database = undefined; });
}
