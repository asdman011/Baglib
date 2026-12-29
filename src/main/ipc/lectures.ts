import { pageWord } from '../services/dialog-words';
import { app, BrowserWindow, dialog, ipcMain, net, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { stat } from 'node:fs/promises';
import { getDatabase } from '../database/connection';
import { MediaCoverService } from '../services/lectures/media-cover';
import { LectureLibrary } from '../services/lectures/lecture-library';
import { LECTURE_EXTENSIONS, validProgress, validSections, type Lecture } from '../../shared/lectures';
import { LectureSeriesRepository } from '../database/repositories/lecture-series.repository';
import { LectureSubtitles } from '../services/lectures/subtitles';
import { justAdded } from './add-material';
import { OnlineLectures } from '../services/lectures/online-lectures';
import type { OnlineAddress, OnlineProgress } from '../../shared/online-lectures';

const shots = () => path.join(app.getPath('userData'), 'lecture-shots');
const library = (event: IpcMainInvokeEvent) => {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000')) throw new Error('invalid-request');
  return new LectureLibrary(getDatabase());
};
const lectureId = (id: unknown) => {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/u.test(id)) throw new Error('invalid-request');
  return id;
};

/** Without the cookies of anyone who is signed in to YouTube in BagLib. */
const online = () => new OnlineLectures(getDatabase(), (address, init) => net.fetch(address, { ...init, credentials: 'omit' }));
let renewing = false;
/** Once in a run, what YouTube said more than thirty days ago is asked again; the lists show it the next time they are read (KEY-835). */
function renewOnline(): void {
  if (renewing || !net.isOnline()) return;
  renewing = true;
  void online().renewOld().catch(error => console.warn('[lectures] Online lectures were not renewed:', error));
}

/** A text file that came with a new lecture can be searched at once, before the lecture is first opened (KEY-823). */
function indexNew(added: Lecture[]): Lecture[] {
  void (async () => {
    const subtitles = new LectureSubtitles(getDatabase());
    for (const lecture of added) await subtitles.load(lecture.id, lecture.path);
  })().catch(error => console.warn('[lectures] The text of new lectures was not indexed:', error));
  return added;
}

export function registerLectureIpc(): void {
  ipcMain.handle('lectures:embedded-cover', (event, id: unknown) => {
    library(event);
    if (typeof id !== 'string' || id.length > 200) throw new Error('invalid-request');
    return new MediaCoverService(getDatabase()).embedded(id);
  });
  ipcMain.handle('lectures:save-cover-frame', (event, id: unknown, png: unknown) => {
    library(event);
    if (typeof id !== 'string' || id.length > 200) throw new Error('invalid-request');
    return new MediaCoverService(getDatabase()).saveFrame(id, png);
  });
  const series = (event: IpcMainInvokeEvent) => { library(event); return new LectureSeriesRepository(getDatabase()); };
  ipcMain.handle('lectures:series-list', event => series(event).list());
  ipcMain.handle('lectures:series-create', (event, name: unknown) => series(event).create(typeof name === 'string' ? name : ''));
  ipcMain.handle('lectures:series-update', (event, id: unknown, changes: { name?: unknown; autoplayNext?: unknown }) => series(event).update(lectureId(id), changes));
  ipcMain.handle('lectures:series-remove', (event, id: unknown) => series(event).remove(lectureId(id)));
  ipcMain.handle('lectures:series-assign', (event, workId: unknown, seriesId: unknown) => series(event).assign(lectureId(workId), seriesId === null ? null : lectureId(seriesId)));
  ipcMain.handle('lectures:series-reorder', (event, id: unknown, workIds: unknown) => series(event).reorder(lectureId(id), workIds));
  ipcMain.handle('lectures:correct', (event, id: unknown, cue: unknown, text: unknown) => {
    const lecture = library(event).list().find(item => item.id === lectureId(id)), { start, end } = (cue ?? {}) as { start?: unknown; end?: unknown };
    if (!lecture || typeof start !== 'number' || typeof end !== 'number' || typeof text !== 'string') throw new Error('invalid-request');
    return new LectureSubtitles(getDatabase()).correct(lecture.id, lecture.path, { start, end, text: '' }, text);
  });
  ipcMain.handle('lectures:subtitles', async (event, id: unknown, choose: unknown) => {
    const service = library(event);
    const lecture = service.list().find(item => item.id === lectureId(id));
    if (!lecture || (choose !== undefined && typeof choose !== 'boolean')) throw new Error('invalid-request');
    let selected: string | undefined;
    if (choose) {
      const options = { properties: ['openFile'] as 'openFile'[], filters: [{ name: 'SRT / WebVTT', extensions: ['srt', 'vtt'] }] };
      const owner = BrowserWindow.fromWebContents(event.sender);
      const choice = await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options));
      if (choice.canceled) return null;
      selected = choice.filePaths[0];
      if (!selected) throw new Error('invalid-request');
    }
    return new LectureSubtitles(getDatabase()).load(lecture.id, lecture.path, selected);
  });
  ipcMain.handle('lectures:add-paths', async (event, paths: unknown) => {
    const service = library(event);
    if (!Array.isArray(paths) || paths.length > 500) throw new Error('invalid-request');
    for (const file of paths) {
      if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('unsupported-media');
      const info = await stat(file);
      if (!info.isDirectory() && !(info.isFile() && (LECTURE_EXTENSIONS as readonly string[]).includes(path.extname(file).toLowerCase()))) throw new Error('unsupported-media');
    }
    return indexNew(await service.add(paths));
  });
  ipcMain.handle('lectures:list', event => { const lectures = library(event).list(); if (lectures.some(lecture => lecture.online)) renewOnline(); return lectures; });
  const tell = (event: IpcMainInvokeEvent) => (progress: OnlineProgress) => { if (!event.sender.isDestroyed()) event.sender.send('lectures:online-progress', progress); };
  ipcMain.handle('lectures:online-find', (event, address: OnlineAddress) => { library(event); return online().find(address); });
  ipcMain.handle('lectures:online-add', async (event, request: { playlistId?: unknown; videoIds?: unknown; videoId?: unknown }) => {
    library(event);
    const before = new Set((getDatabase().prepare("SELECT id FROM work WHERE work_type_id='wt-lecture'").all() as { id: string }[]).map(row => row.id));
    const series = new Set((getDatabase().prepare('SELECT id FROM lecture_series').all() as { id: string }[]).map(row => row.id));
    const added = await (request?.playlistId === undefined ? online().addVideo(request?.videoId) : online().addPlaylist(request.playlistId, request.videoIds, tell(event)));
    // Only what was not here before can be taken back.
    justAdded.note({ workIds: added.lectureIds.filter(id => !before.has(id)), seriesId: added.seriesId && !series.has(added.seriesId) ? added.seriesId : null });
    return added;
  });
  ipcMain.handle('lectures:online-refresh', (event, seriesId: unknown, videoIds: unknown) => { library(event); return online().refresh(lectureId(seriesId), videoIds, tell(event)); });
  ipcMain.handle('lectures:online-check', (event, id: unknown) => { library(event); return online().check(lectureId(id)); });
  ipcMain.handle('lectures:add', async (event, folder: unknown) => {
    const service = library(event);
    if (folder !== undefined && typeof folder !== 'boolean') throw new Error('invalid-request');
    const options = { properties: (folder ? ['openDirectory'] : ['openFile', 'multiSelections']) as ('openFile' | 'multiSelections' | 'openDirectory')[], filters: [{ name: await pageWord(event, 'dialogFilterMedia'), extensions: LECTURE_EXTENSIONS.map(extension => extension.slice(1)) }] };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const choice = await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options));
    if (choice.canceled) return [];
    if (!folder && choice.filePaths.some(file => !(LECTURE_EXTENSIONS as readonly string[]).includes(path.extname(file).toLowerCase()))) throw new Error('unsupported-media');
    return indexNew(await service.add(choice.filePaths));
  });
  ipcMain.handle('lectures:remove', (event, id: unknown) => library(event).remove(lectureId(id)));
  ipcMain.handle('lectures:relink', async (event, id: unknown, newPath?: unknown) => {
    const service = library(event);
    const targetId = lectureId(id);
    let selected = typeof newPath === 'string' && newPath ? newPath : undefined;
    if (!selected) {
      const options = { properties: ['openFile'] as 'openFile'[], filters: [{ name: await pageWord(event, 'dialogFilterMedia'), extensions: LECTURE_EXTENSIONS.map(extension => extension.slice(1)) }] };
      const owner = BrowserWindow.fromWebContents(event.sender);
      const choice = await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options));
      if (choice.canceled || !choice.filePaths[0]) return null;
      selected = choice.filePaths[0];
    }
    return service.relink(targetId, selected);
  });
  ipcMain.handle('lectures:update', (event, id: unknown, changes: { title?: unknown; sections?: unknown }) => {
    if (changes?.title !== undefined && (typeof changes.title !== 'string' || !changes.title.trim() || changes.title.length > 300)) {
      throw new Error('invalid-request');
    }
    const title = typeof changes?.title === 'string' ? changes.title.trim() : undefined;
    return library(event).update(lectureId(id), { title, sections: changes?.sections === undefined ? undefined : validSections(changes.sections) });
  });
  ipcMain.handle('lectures:progress', (event, id: unknown) => library(event).progress(lectureId(id)));
  ipcMain.handle('lectures:save-progress', (event, id: unknown, progress: unknown) => library(event).saveProgress(lectureId(id), validProgress(progress)));
  ipcMain.handle('lectures:save-duration', (event, id: unknown, seconds: unknown) => library(event).saveDuration(lectureId(id), seconds));
  ipcMain.handle('lectures:shots-directory', event => { library(event); return shots(); });
}
