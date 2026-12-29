import { exportableStudyNotes } from '../../shared/study-note-export';
import { SqliteKnowledgeRepository } from '../database/repositories/knowledge.repository';
import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { settingsRepository } from '../database/repositories/settings.repository';
import { StudyNotesService, isCanvas } from '../services/study-notes';
import type { StudyNoteInput } from '../../shared/study-notes';
import { exportFolderName, exportNotesAsMarkdown } from '../../shared/markdown-export';
import { getDatabase, getDatabasePath } from '../database/connection';
import { researchEditorAssets } from '../services/research-editor-assets';
import { MAX_PICTURE_BYTES, pictureText, pictureTypeOf } from '../../shared/note-pictures';
import { filedShots, shotsAsPictures } from '../../shared/lecture-note';
import { LocalPictures, keepPictures, pictureIdOf, pictureSize, picturesOfNotes, type PictureFile } from '../services/note-pictures';
import { pageMargin, wordLayout } from '../../shared/word-export';
import { translations } from '../../renderer/translations';
import { exportNotesAsCsv, exportNotesAsLatex, importNotesFromMarkdown } from '../../shared/note-open-formats';
import { importDocxXml, importNotesCsv, importPlainMarkdown, safeFolderName, type ImportedNote } from '../../shared/note-import';
import { studyLinkText, validStudyTarget } from '../../shared/study-notes';
import { readdir } from 'node:fs/promises';
import { MAX_NOTE_HTML, noteHtmlDocument } from '../../shared/note-export-html';
import { randomUUID } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';
import { extractVoiceIdsFromMarkdown } from '../../shared/voice-notes';
import { getVoiceNotesService } from './transcription';
import { CanvasPrinter, freeFileName } from '../services/note-canvas-pdf';
import type { StudyNote } from '../../shared/study-notes';

/** KEY-736: the export language when the canvases are wanted too, from untrusted input; null when they are not. */
const canvasLanguage = (value: unknown): 'ar' | 'en' | null => value === 'ar' || value === 'en' ? value : null;

/** Only the app's own top-level page may write files to disk. */
const authorize = (event: IpcMainInvokeEvent) => {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000')) throw new Error('invalid-request');
};

/** Library titles of the books the notes belong to. */
const workTitles = (notes: { workId?: string }[]) => {
  const db = getDatabase();
  const books = new Map<string, string>();
  for (const workId of new Set(notes.map(note => note.workId).filter((id): id is string => Boolean(id)))) {
    const row = db.prepare('SELECT title FROM work WHERE id=?').get(workId) as { title: string } | undefined;
    if (row) books.set(workId, row.title);
  }
  return books;
};

export function registerStudyNotesIpc(): void {
  const assets = () => researchEditorAssets(getDatabasePath());
  const service = () => new StudyNotesService(settingsRepository,getDatabase());
  const exportNotes = () => exportableStudyNotes(
    service().list(),
    new SqliteKnowledgeRepository(getDatabase()).getAllKnowledge(['note', 'study_note', 'reading_reflection']),
  );
  const changed = (payload?: { action: 'save'; note: StudyNote } | { action: 'remove'; id: string }) => {
    for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send('study-notes:changed', payload);
  };
  /** KEY-831: once, the pictures of lectures that notes name by their file become pictures of the note. The files stay. */
  let shotsKept: Promise<void> | undefined;
  const keepLectureShots = async () => {
    for (const note of service().list()) {
      const shots = filedShots(note.content);
      if (!shots.length) continue;
      const found = new Map<string, PictureFile>();
      for (const shot of shots) {
        const bytes = await readFile(path.join(app.getPath('userData'), 'lecture-shots', `${shot}.png`)).catch(() => null);
        if (bytes) found.set(shot, { id: pictureIdOf(bytes), name: `${shot}.png`, type: 'image/png', bytes, ...pictureSize(bytes) });
      }
      if (!found.size) continue;
      await keepPictures(found.values(), assets());
      service().save({ ...note, content: shotsAsPictures(note.content, shot => found.get(shot)), expectedRevision: note.revision });
    }
  };
  ipcMain.handle('study-notes:list', async () => {
    await (shotsKept ??= keepLectureShots().catch(error => { console.warn('Lecture pictures were not brought into their notes:', error); }));
    return service().list();
  });
  ipcMain.handle('study-notes:save', (_, input: StudyNoteInput) => {
    const note = service().save(input);
    const voiceIds = extractVoiceIdsFromMarkdown(note.content);
    const ownerRef = `note:${note.id}`;
    void getVoiceNotesService()
      .attachOwner(voiceIds, ownerRef)
      .then(() => getVoiceNotesService().cleanupRemovedForOwner(ownerRef, voiceIds))
      .catch(() => {});
    changed({ action: 'save', note });
    return note;
  });
  // KEY-715: a note's canvas, kept beside its Markdown. No 'changed' event: the text did not change.
  ipcMain.handle('study-notes:canvas-get', (event, id: unknown) => {
    authorize(event);
    return service().getCanvas(id as string);
  });
  ipcMain.handle('study-notes:canvas-save', (event, id: unknown, value: unknown) => {
    authorize(event);
    service().saveCanvas(id as string, value as { snapshot: string; markdownHash: string; mode: 'page' | 'edgeless' });
  });
  ipcMain.handle('study-notes:canvas-ids', event => {
    authorize(event);
    return service().canvasIds();
  });
  /**
   * KEY-736: each note that has a canvas, also as one PDF page, at the file `place` names for it. A canvas that cannot
   * be printed is counted and left out; the rest of the export is kept.
   */
  const writeCanvases = async (event: IpcMainInvokeEvent, notes: StudyNote[], lang: 'ar' | 'en', place: (note: StudyNote, index: number) => string) => {
    const wanted = notes.map((note, index) => ({ note, index, canvas: service().getCanvas(note.id) })).filter(row => row.canvas && isCanvas(row.canvas));
    if (!wanted.length) return { canvases: 0, canvasesFailed: 0 };
    const url = new URL(`/research-editor/index.html?mode=quicknote&print=canvas&lang=${lang}`, event.senderFrame!.url).toString();
    const printer = new CanvasPrinter(url, assets());
    let canvases = 0, canvasesFailed = 0;
    try {
      for (const { note, index, canvas } of wanted) {
        try {
          const pdf = await printer.print(note.content, canvas!);
          if (!pdf) continue;
          await writeFile(freeFileName(place(note, index)), pdf, { flag: 'wx' });
          canvases++;
        } catch (error) {
          canvasesFailed++;
          console.error('[baglib/canvas-pdf]', error);
        }
      }
    } finally { printer.close(); }
    return { canvases, canvasesFailed };
  };
  ipcMain.handle('study-notes:remove', (_, id: string) => {
    // Recordings stay: the note can be restored from the trash.
    service().remove(id);
    changed({ action: 'remove', id });
  });
  // Every export uses a fresh folder, preserving the user's existing files.
  const exportOpenFormat = async (event: IpcMainInvokeEvent, ids: unknown, format: unknown = 'markdown', folders?: unknown, canvas?: unknown) => {
    authorize(event);
    if (!['markdown', 'csv', 'latex'].includes(format as string)) throw new Error('invalid-request');
    // KEY-345: Markdown can be written as a folder tree mirroring the Notes tab: { noteId: [folder names] }.
    if (folders === null) folders = undefined;
    if (folders !== undefined && (format !== 'markdown' || !folders || typeof folders !== 'object' || Array.isArray(folders)
      || Object.values(folders as Record<string, unknown>).some(value => !Array.isArray(value) || value.length > 6 || value.some(part => typeof part !== 'string' || part.length > 200)))) throw new Error('invalid-request');
    if (ids !== undefined && (!Array.isArray(ids) || ids.length > 100_000 || ids.some(id => typeof id !== 'string'))) throw new Error('invalid-request');
    const wanted = ids ? new Set(ids as string[]) : null;
    const notes = exportNotes().filter(note => !wanted || wanted.has(note.id));
    if (!notes.length) return null;
    const owner = BrowserWindow.fromWebContents(event.sender);
    const options = { properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
    const choice = await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options));
    if (choice.canceled || !choice.filePaths[0]) return null;
    const parent = choice.filePaths[0];
    const folder = path.join(parent, exportFolderName(new Date(), name => existsSync(path.join(parent, name))));
    const books = workTitles(notes);
    await mkdir(folder, { recursive: false });
    const tree = folders as Record<string, string[]> | undefined;
    // KEY-506: pictures go into one folder, `images`; TeX reads only some kinds of them.
    const pictures = await picturesOfNotes(notes, assets());
    const pictureName = (id: string) => pictures.has(id) ? `images/${pictures.get(id)!.name}` : undefined;
    const files = format === 'markdown' ? exportNotesAsMarkdown(notes, books, (id, note) => { const name = pictureName(id); return name && '../'.repeat(tree?.[note.id]?.length ?? 0) + name; })
      : [{ name: format === 'csv' ? 'notes.csv' : 'notes.tex', text: format === 'csv' ? exportNotesAsCsv(notes) : exportNotesAsLatex(notes, id => /\.(?:png|jpg)$/u.test(pictureName(id) ?? '') ? pictureName(id) : undefined) }];
    if (pictures.size) {
      await mkdir(path.join(folder, 'images'));
      for (const picture of pictures.values()) await writeFile(path.join(folder, 'images', picture.name), picture.bytes, { flag: 'wx' });
    }
    for (const [index, file] of files.entries()) {
      const parts = tree?.[notes[index]?.id]?.map(safeFolderName) ?? [];
      const target = path.join(folder, ...parts);
      if (path.relative(folder, target).startsWith('..')) throw new Error('invalid-request');
      if (parts.length) await mkdir(target, { recursive: true });
      await writeFile(path.join(target, file.name), file.text, { encoding: 'utf8', flag: 'wx' });
    }
    // KEY-736: a Markdown note's canvas lies beside it under the same name; with one file, beside that file.
    const lang = canvasLanguage(canvas);
    const pages = lang ? await writeCanvases(event, notes, lang, (note, index) => format === 'markdown'
      ? path.join(folder, ...(tree?.[note.id]?.map(safeFolderName) ?? []), files[index].name.replace(/\.md$/u, '') + '.pdf')
      : path.join(folder, `${safeFolderName(note.title || note.id)}.pdf`)) : null;
    return { folder, count: notes.length, ...pages };
  };
  ipcMain.handle('study-notes:export-markdown', (event, ids: unknown) => exportOpenFormat(event, ids));
  ipcMain.handle('study-notes:export-open-format', exportOpenFormat);
  ipcMain.handle('study-notes:import-markdown', async event => {
    authorize(event);
    const owner = BrowserWindow.fromWebContents(event.sender);
    const options = { properties: ['openFile', 'multiSelections'] as ('openFile' | 'multiSelections')[], filters: [{ name: 'Markdown', extensions: ['md'] }] };
    const choice = await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options));
    if (choice.canceled || !choice.filePaths.length) return null;
    if (choice.filePaths.length > 1000) throw new Error('invalid-request');
    const files = [];
    let bytes = 0;
    for (const file of choice.filePaths) {
      const info = await stat(file);
      bytes += info.size;
      if (!info.isFile() || info.size > 2_000_000 || bytes > 20_000_000) throw new Error('invalid-request');
      files.push({ name: path.basename(file), text: await readFile(file, 'utf8') });
    }
    // Pictures exported with the notes come back under the names the notes give them.
    const notes = importNotesFromMarkdown(files);
    const found: PictureFile[] = [];
    for (const directory of new Set(choice.filePaths.map(file => path.dirname(file)))) {
      // A folder tree keeps its pictures at the top.
      let root = directory;
      for (let up = 0; up < 6 && !existsSync(path.join(root, 'images')); up++) root = path.dirname(root);
      if (!existsSync(path.join(root, 'images'))) root = directory;
      const local = new LocalPictures(root, false);
      for (const file of files) await local.rename(file.text, directory);
      for (const note of notes) note.content = await local.rename(note.content, directory);
      found.push(...local.files());
    }
    await keepPictures(found, assets());
    const result = service().importMarkdown(files, notes);
    changed();
    return result;
  });
  // KEY-345: import notes from any Markdown file, an Obsidian vault (a folder), a Word document or BagLib's CSV.
  // Step 1 parses and returns a count to confirm; step 2 saves, attaching each note to the open Notes folder.
  const pending = new Map<string, { notes: ImportedNote[]; pictures: PictureFile[] }>();
  ipcMain.handle('study-notes:import-prepare', async (event, kind: unknown) => {
    authorize(event);
    if (!['markdown', 'folder', 'docx', 'csv'].includes(kind as string)) throw new Error('invalid-request');
    const owner = BrowserWindow.fromWebContents(event.sender);
    const filters = kind === 'docx' ? [{ name: 'Word', extensions: ['docx'] }] : kind === 'csv' ? [{ name: 'CSV', extensions: ['csv'] }] : [{ name: 'Markdown', extensions: ['md', 'markdown'] }];
    const options = kind === 'folder' ? { properties: ['openDirectory'] as ('openDirectory')[] } : { properties: ['openFile', 'multiSelections'] as ('openFile' | 'multiSelections')[], filters };
    const choice = await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options));
    if (choice.canceled || !choice.filePaths.length) return null;
    let paths = choice.filePaths;
    if (kind === 'folder') {
      const root = paths[0];
      const found: string[] = [];
      const walk = async (directory: string, depth: number) => {
        if (depth > 8 || found.length > 5000) return;
        for (const entry of await readdir(directory, { withFileTypes: true })) {
          if (entry.name.startsWith('.')) continue; // .obsidian, .trash, hidden files
          const full = path.join(directory, entry.name);
          if (path.relative(root, full).startsWith('..')) continue;
          if (entry.isDirectory()) await walk(full, depth + 1);
          else if (entry.isFile() && /\.(md|markdown)$/iu.test(entry.name)) found.push(full);
        }
      };
      await walk(root, 0);
      paths = found;
    }
    if (paths.length > 5000) throw new Error('invalid-request');
    let bytes = 0;
    const read = async (file: string, limit: number) => {
      const info = await stat(file);
      bytes += info.size;
      if (!info.isFile() || info.size > limit || bytes > 60_000_000) throw new Error('invalid-request');
      return readFile(file);
    };
    let notes: ImportedNote[] = [], pictures: PictureFile[] = [];
    if (kind === 'docx') {
      for (const file of paths) {
        // Only the document body and its pictures are unpacked, with a size cap (zip-bomb guard).
        let unpacked = 0;
        const entries = unzipSync(await read(file, 30_000_000), { filter: entry => {
          if (['word/document.xml', 'word/_rels/document.xml.rels'].includes(entry.name)) return entry.originalSize <= 40_000_000;
          if (!/^word\/media\/[^/]+$/u.test(entry.name) || !pictureTypeOf(entry.name) || entry.originalSize > MAX_PICTURE_BYTES) return false;
          unpacked += entry.originalSize;
          return unpacked <= 100_000_000;
        } });
        const xml = entries['word/document.xml'];
        if (!xml) throw new Error('invalid-docx');
        const relations = entries['word/_rels/document.xml.rels'];
        const targets = new Map([...(relations ? strFromU8(relations) : '').matchAll(/<Relationship\b[^>]*>/gu)].map(([tag]) => [/\bId="([^"]+)"/u.exec(tag)?.[1] ?? '', /\bTarget="([^"]+)"/u.exec(tag)?.[1] ?? ''] as const));
        notes.push(...importDocxXml(strFromU8(xml), path.basename(file).replace(/\.docx$/iu, ''), randomUUID, relation => {
          const name = targets.get(relation)?.replace(/^\/?(?:word\/)?/u, 'word/') ?? '';
          const type = pictureTypeOf(name), data = entries[name];
          if (!type || !data?.length) return null;
          const bytes = Buffer.from(data), picture = { id: pictureIdOf(bytes), name, type, bytes, ...pictureSize(bytes) };
          pictures.push(picture);
          return pictureText({ ...picture, caption: '' });
        }));
      }
    } else if (kind === 'csv') {
      for (const file of paths) notes.push(...importNotesCsv((await read(file, 20_000_000)).toString('utf8'), randomUUID));
    } else {
      const files = [];
      // KEY-506: the pictures a note names come with it; from a folder they may be anywhere in it, as Obsidian has them.
      const vault = kind === 'folder' ? new LocalPictures(choice.filePaths[0], true) : null;
      const beside = new Map<string, LocalPictures>();
      for (const file of paths) {
        const directory = path.dirname(file);
        let local = vault ?? beside.get(directory);
        if (!local) beside.set(directory, local = new LocalPictures(directory, false));
        files.push({ path: path.relative(kind === 'folder' ? choice.filePaths[0] : directory, file), text: await local.rename((await read(file, 2_000_000)).toString('utf8'), directory) });
      }
      pictures = [...vault ? [vault] : beside.values()].flatMap(local => local.files());
      notes = importPlainMarkdown(files, randomUUID);
    }
    if (notes.length > 5000) throw new Error('invalid-request');
    const token = randomUUID();
    pending.clear();
    pending.set(token, { notes, pictures });
    return { token, count: notes.length, titles: notes.slice(0, 5).map(note => note.title) };
  });
  ipcMain.handle('study-notes:import-commit', async (event, token: unknown, attach: unknown) => {
    authorize(event);
    const prepared = typeof token === 'string' ? pending.get(token) : undefined;
    if (!prepared) throw new Error('invalid-request');
    const { notes } = prepared;
    const target = attach && typeof attach === 'object' ? String((attach as { target?: unknown }).target ?? '') : '';
    const label = attach && typeof attach === 'object' ? String((attach as { label?: unknown }).label ?? '').slice(0, 200) : '';
    const link = target && validStudyTarget(target) ? studyLinkText(target, label || target) : '';
    const notesService = service();
    pending.delete(token as string);
    await keepPictures(prepared.pictures, assets());
    // All of them or none: a note that cannot be saved must not leave half an import behind.
    getDatabase().transaction(() => {
      for (const note of notes) notesService.save({ id: note.id, title: note.title, content: link ? `${link}\n\n${note.content}` : note.content, tags: note.tags, aliases: note.aliases });
    })();
    changed();
    return { count: notes.length };
  });
  // KEY-776: one note as a PDF, as the Editor exports a manuscript. The block editor's HTML is printed in a hidden
  // window that runs no script and has no bridge, at a path the user picks.
  ipcMain.handle('study-notes:export-pdf', async (event, title: unknown, html: unknown, language: unknown, layout?: unknown) => {
    authorize(event);
    if (typeof title !== 'string' || title.length > 1000 || typeof html !== 'string' || html.length > MAX_NOTE_HTML) throw new Error('invalid-request');
    const lang = language === 'ar' ? 'ar' : 'en';
    const owner = BrowserWindow.fromWebContents(event.sender);
    const name = safeFolderName(title.trim() || translations[lang].dashScratchpadGeneralNote);
    const options = { defaultPath: `${name}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] };
    const choice = await (owner ? dialog.showSaveDialog(owner, options) : dialog.showSaveDialog(options));
    if (choice.canceled || !choice.filePath) return null;
    const win = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', navigation => navigation.preventDefault());
      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(noteHtmlDocument(title, html, lang, layout === undefined ? undefined : pageMargin(wordLayout(layout).margins)))}`);
      const pdf = await win.webContents.printToPDF({ printBackground: true, pageSize: ({ a4: 'A4', letter: 'Letter', a5: 'A5' } as const)[wordLayout(layout).pageSize] });
      const file = choice.filePath.toLowerCase().endsWith('.pdf') ? choice.filePath : `${choice.filePath}.pdf`;
      await writeFile(file, pdf);
      return { file };
    } finally {
      if (!win.isDestroyed()) win.destroy();
    }
  });
  // Word export (S8): the chosen notes as one .docx at a path the user picks; headings in the interface language.
  ipcMain.handle('study-notes:export-word', async (event, ids: unknown, language: unknown, layout: unknown, canvas?: unknown) => {
    authorize(event);
    if (!Array.isArray(ids) || ids.length > 100_000 || ids.some(id => typeof id !== 'string')) throw new Error('invalid-request');
    const wanted = new Set(ids as string[]);
    const notes = exportNotes().filter(note => wanted.has(note.id));
    if (!notes.length) return null;
    const lang = language === 'ar' ? 'ar' : 'en';
    const text = translations[lang];
    const owner = BrowserWindow.fromWebContents(event.sender);
    const today = new Date();
    const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const options = { defaultPath: `${text.docxTitle} ${day}.docx`, filters: [{ name: 'Word', extensions: ['docx'] }] };
    const choice = await (owner ? dialog.showSaveDialog(owner, options) : dialog.showSaveDialog(options));
    if (choice.canceled || !choice.filePath) return null;
    const books = workTitles(notes);
    const { notesToDocx } = await import('../services/notes-docx'); // KEY-740: Word library on first export
    const buffer = await notesToDocx(notes, books, {
      title: text.docxTitle, contents: text.docxContents, exported: text.docxExported, book: text.docxBook, tags: text.docxTags, aliases: text.docxAliases, updated: text.docxUpdated,
      lang: lang === 'ar' ? 'ar' : 'en',
      relations: { supports: text.relationSupports, refutes: text.relationRefutes, explains: text.relationExplains, answers: text.relationAnswers, example: text.relationExample, contrasts: text.relationContrasts, questions: text.relationQuestions },
    }, lang === 'ar', today, wordLayout(layout), await picturesOfNotes(notes, assets()));
    const file = choice.filePath.toLowerCase().endsWith('.docx') ? choice.filePath : `${choice.filePath}.docx`;
    await writeFile(file, buffer);
    // KEY-736: the canvases beside the Word file: "<file> - <note>.pdf".
    const canvasLang = canvasLanguage(canvas);
    const pages = canvasLang ? await writeCanvases(event, notes, canvasLang, note => path.join(path.dirname(file), `${path.basename(file, '.docx')} - ${safeFolderName(note.title || note.id)}.pdf`)) : null;
    return { file, count: notes.length, ...pages };
  });
}
