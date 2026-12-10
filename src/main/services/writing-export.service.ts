import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import type { ISettingsRepository } from '../database/repositories/settings.repository';
import { SqliteKnowledgeRepository } from '../database/repositories/knowledge.repository';
import { LectureSeriesRepository } from '../database/repositories/lecture-series.repository';
import { ManuscriptRepository } from '../database/repositories/manuscript.repository';
import { StudyNotesService } from './study-notes';
import { researchEditorAssets } from './research-editor-assets';
import { picturesOfNotes } from './note-pictures';
import { extractManuscriptImageIds, renderManuscriptDocumentsMarkdown } from './manuscript-markdown';
import { writeZip, type ZipSource } from './sync/zip-file';
import { exportNotesAsMarkdown } from '../../shared/markdown-export';
import { exportableStudyNotes } from '../../shared/study-note-export';
import { safeFolderName } from '../../shared/note-import';
import { PICTURE_TYPES } from '../../shared/note-pictures';
import { COURSE_NOTES_SETTING, type CourseNotesState } from '../../shared/course-notes';
import type { LectureSeries } from '../../shared/lecture-series';
import { NOTE_FOLDERS_SETTING, notesFiling, readNoteFolders } from '../../shared/notes-filing';
import { folderLabels, noteFolders, type NotesRoot } from '../../shared/notes-tree';
import { SURAH_NAMES_AR, SURAH_NAMES_EN } from '../../shared/quran-wird';
import type { ResearchEditorAssets } from '../../shared/research-editor';
import type { SunnahCollectionId } from '../../shared/types/sunnah';
import {
  buildManuscriptDocumentPaths,
  buildWritingExportReadme,
  ensureUniqueZipEntryPath,
  uniqueSafeFolderSegment,
  type WritingExportProgress,
  type WritingExportSummary,
} from '../../shared/writing-export';
import { translations, type TranslationKey } from '../../renderer/translations';
import { collectionKeys } from '../../renderer/utils/sunnah-collections';

export interface WritingExportJob {
  database: string;
  targetPath: string;
  lang: 'ar' | 'en';
  nowIso?: string;
}

export type WritingExportWorkerMessage =
  | { progress: WritingExportProgress }
  | { summary: WritingExportSummary }
  | { error: string; code?: string };

const ROOT_LABELS: Record<NotesRoot, TranslationKey> = {
  my: 'notesFolderMine',
  courses: 'notesFolderCourses',
  quran: 'notesFolderQuran',
  sunnah: 'notesFolderSunnah',
  library: 'notesFolderLibrary',
  poetry: 'notesFolderPoetry',
  lectures: 'notesFolderLectures',
  other: 'notesFolderOther',
};

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('cancelled');
  }
}

function createReadOnlySettings(db: Database.Database): ISettingsRepository {
  const readValue = <T = unknown>(key: string, defaultValue?: T): T | undefined => {
    try {
      const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
        | { value: string }
        | undefined;
      if (!row) return defaultValue;
      try {
        return JSON.parse(row.value) as T;
      } catch {
        return row.value as unknown as T;
      }
    } catch {
      return defaultValue;
    }
  };

  return {
    get: readValue,
    set() {
      throw new Error('readonly-export');
    },
    delete() {
      throw new Error('readonly-export');
    },
    getAll() {
      const out: Record<string, unknown> = {};
      try {
        const rows = db.prepare('SELECT key, value FROM app_settings').all() as {
          key: string;
          value: string;
        }[];
        for (const row of rows) {
          try {
            out[row.key] = JSON.parse(row.value);
          } catch {
            out[row.key] = row.value;
          }
        }
      } catch {
        // Ignore if app_settings is absent in a minimal test database.
      }
      return out;
    },
  };
}

function formatText(
  lang: 'ar' | 'en',
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  let value = String(translations[lang][key] ?? key);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      value = value.replaceAll(`{${k}}`, String(v));
    }
  }
  return value;
}

/** Matches `folderName` in NotesFolderTree.tsx so exported folders mirror the Notes tab. */
function resolveNoteFolderDisplayName(
  folderPath: string,
  lang: 'ar' | 'en',
  labels: Map<string, string>,
  books: Map<string, string>,
): string {
  const parts = folderPath.split('/');
  const root = parts[0] as NotesRoot;
  if (parts.length === 1) {
    return formatText(lang, ROOT_LABELS[root] ?? 'notesFolderOther');
  }
  if (root === 'quran') {
    const surah = Number(parts[1]);
    const ar = SURAH_NAMES_AR[surah - 1] ?? '';
    const en = SURAH_NAMES_EN[surah - 1] ?? '';
    return lang === 'ar'
      ? `${surah.toLocaleString('ar-EG')}. ${ar}`
      : `${surah}. ${en}${ar ? ` (${ar})` : ''}`;
  }
  if (root === 'sunnah') {
    const key = collectionKeys[parts[1] as SunnahCollectionId];
    if (parts.length === 2) return key ? formatText(lang, key) : parts[1];
    return (
      labels.get(folderPath) ||
      formatText(lang, 'notesChapter', {
        number: Number(parts[2]).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US'),
      })
    );
  }
  if (root === 'library') {
    return books.get(parts[1]) || labels.get(folderPath) || formatText(lang, 'notesFolderLibrary');
  }
  return labels.get(folderPath) || parts[parts.length - 1];
}

function readWorkTitles(db: Database.Database): Map<string, string> {
  const titles = new Map<string, string>();
  try {
    const rows = db.prepare('SELECT id, title FROM work WHERE deleted_at IS NULL').all() as {
      id: string;
      title: string;
    }[];
    for (const row of rows) {
      if (row.id && row.title) titles.set(row.id, row.title);
    }
  } catch {
    // Ignore in minimal test DBs without a work table.
  }
  return titles;
}

function readLectureSeries(db: Database.Database): LectureSeries[] {
  try {
    return new LectureSeriesRepository(db).list();
  } catch {
    return [];
  }
}

function pictureExtensionForMime(mimeType: string): string {
  const known = PICTURE_TYPES[mimeType];
  if (known) return known;
  const lower = mimeType.toLowerCase().trim();
  if (lower === 'image/jpg' || lower === 'image/jpeg') return 'jpg';
  if (lower === 'image/svg+xml') return 'svg';
  if (lower === 'image/avif') return 'avif';
  if (lower === 'image/bmp') return 'bmp';
  if (lower === 'image/tiff') return 'tiff';
  const subtype = /^image\/([a-z0-9]{1,10})$/u.exec(lower)?.[1];
  return subtype || 'png';
}

function safeImageFileName(blobId: string, mimeType: string, usedLower: Set<string>): string {
  const ext = pictureExtensionForMime(mimeType);
  const rawStem = blobId.replace(/=+$/u, '').replace(/[^a-zA-Z0-9_-]/gu, '_').slice(0, 80) || 'image';
  let name = `${rawStem}.${ext}`;
  for (let index = 2; usedLower.has(name.toLowerCase()); index += 1) {
    name = `${rawStem}-${index}.${ext}`;
  }
  usedLower.add(name.toLowerCase());
  return name;
}

async function moveFileAtomic(fromPath: string, toPath: string): Promise<void> {
  try {
    await rename(fromPath, toPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'EXDEV') {
      await copyFile(fromPath, toPath);
      await rm(fromPath, { force: true });
      return;
    }
    throw error;
  }
}

export interface WritingExportCollectedEntry {
  path: string;
  data: Buffer;
  store: boolean;
}

export interface WritingExportCollectionResult {
  entries: WritingExportCollectedEntry[];
  notesCount: number;
  manuscriptsCount: number;
  documentsCount: number;
  notesPicturesCount: number;
  documentsPicturesCount: number;
}

export interface CollectWritingExportInput {
  db: Database.Database;
  assets: ResearchEditorAssets;
  lang?: 'ar' | 'en';
  signal?: AbortSignal;
  progress?: (progress: WritingExportProgress) => void;
}

/**
 * Collects all non-deleted study notes and non-deleted research documents as Markdown
 * plus their referenced pictures into a flat list of normalized entries.
 * Reused by both KEY-598 (`exportWritingToZip`) and KEY-600 ("Export my data").
 */
export async function collectWritingExportEntries(
  input: CollectWritingExportInput,
): Promise<WritingExportCollectionResult> {
  const { db, assets, signal, progress } = input;
  const lang: 'ar' | 'en' = input.lang === 'ar' ? 'ar' : 'en';

  checkAborted(signal);
  const settings = createReadOnlySettings(db);
  const books = readWorkTitles(db);
  const lectureSeries = readLectureSeries(db);

  // 1. Study notes (reusing StudyNotesService + SqliteKnowledgeRepository + exportableStudyNotes + exportNotesAsMarkdown)
  const notesService = new StudyNotesService(settings, db);
  const knowledgeRepo = new SqliteKnowledgeRepository(db);
  const notes = exportableStudyNotes(notesService.list(), knowledgeRepo.getAllKnowledge());

  const mineFolders = readNoteFolders(settings.get(NOTE_FOLDERS_SETTING));
  const courseNotes = settings.get<CourseNotesState | null>(COURSE_NOTES_SETTING) ?? null;
  const filing = notesFiling(notes, mineFolders, courseNotes);
  const labels = folderLabels(notes, lectureSeries, filing);

  const noteFolderSegments = new Map<string, string[]>();
  for (const note of notes) {
    const rawPath = noteFolders(note, lectureSeries, filing)[0] ?? 'other';
    const rawParts = rawPath.split('/');
    const displaySegments = rawParts
      .map((_, index) => rawParts.slice(0, index + 1).join('/'))
      .map(segment => safeFolderName(resolveNoteFolderDisplayName(segment, lang, labels, books)));
    noteFolderSegments.set(note.id, displaySegments);
  }

  checkAborted(signal);
  const notePictures = await picturesOfNotes(notes, assets);
  const noteFiles = exportNotesAsMarkdown(notes, books, (id, note) => {
    const picture = notePictures.get(id);
    if (!picture) return undefined;
    const depth = noteFolderSegments.get(note.id)?.length ?? 0;
    return `${'../'.repeat(depth)}images/${picture.name}`;
  });
  progress?.({ stage: 'notes', done: notes.length, total: Math.max(1, notes.length) });

  // 2. Research documents (reusing ManuscriptRepository + renderManuscriptDocumentsMarkdown)
  checkAborted(signal);
  const manuscriptRepo = new ManuscriptRepository(db);
  const manuscripts = manuscriptRepo.list(false);
  const usedManuscriptDirs = new Set<string>();
  const usedDocImages = new Set<string>();
  const docPictures = new Map<string, { name: string; bytes: Buffer; compressed: boolean }>();
  const docEntries: { entryPath: string; content: string }[] = [];

  let exportedManuscriptsCount = 0;
  let exportedDocumentsCount = 0;

  progress?.({ stage: 'documents', done: 0, total: Math.max(1, manuscripts.length) });

  for (let mIndex = 0; mIndex < manuscripts.length; mIndex += 1) {
    checkAborted(signal);
    const manuscript = manuscripts[mIndex];
    const docs = manuscriptRepo.documents(manuscript.id, false);
    if (docs.length === 0) {
      progress?.({ stage: 'documents', done: mIndex + 1, total: Math.max(1, manuscripts.length) });
      continue;
    }

    exportedManuscriptsCount += 1;
    const manuscriptDir = uniqueSafeFolderSegment(
      manuscript.title,
      `Manuscript ${exportedManuscriptsCount}`,
      usedManuscriptDirs,
    );

    // Preload all referenced document pictures from manuscript-assets once per blob id.
    for (const doc of docs) {
      for (const blobId of extractManuscriptImageIds(doc.snapshot)) {
        if (docPictures.has(blobId)) continue;
        try {
          const blob = await assets.get(blobId);
          if (!blob || blob.bytes.length === 0) continue;
          const fileName = safeImageFileName(blobId, blob.type || 'image/png', usedDocImages);
          const compressed = !fileName.toLowerCase().endsWith('.svg');
          docPictures.set(blobId, {
            name: fileName,
            bytes: Buffer.from(blob.bytes),
            compressed,
          });
        } catch {
          // Skip invalid/unreadable blob ids gracefully; markdown keeps its original reference.
        }
      }
    }

    const docPaths = buildManuscriptDocumentPaths(docs);
    for (const doc of docs) {
      checkAborted(signal);
      const relParts = docPaths.get(doc.id) ?? [`${doc.id}.md`];
      const depthFromDocumentsRoot = relParts.length; // 1 for documents/<ms>/<doc>.md, 2+ for nested docs
      const markdown = renderManuscriptDocumentsMarkdown(manuscript, [doc], {
        resolveImageUrl: sourceId => {
          const pic = docPictures.get(sourceId);
          if (!pic) return undefined;
          return `${'../'.repeat(depthFromDocumentsRoot)}images/${pic.name}`;
        },
        fallbackPlainText: true,
      });
      docEntries.push({
        entryPath: `documents/${manuscriptDir}/${relParts.join('/')}`,
        content: markdown,
      });
      exportedDocumentsCount += 1;
    }

    progress?.({ stage: 'documents', done: mIndex + 1, total: Math.max(1, manuscripts.length) });
  }

  checkAborted(signal);
  const usedPaths = new Set<string>();
  const entries: WritingExportCollectedEntry[] = [];

  noteFiles.forEach((file, index) => {
    const note = notes[index];
    const segments = note ? noteFolderSegments.get(note.id) ?? [] : [];
    const rawPath = segments.length ? `notes/${segments.join('/')}/${file.name}` : `notes/${file.name}`;
    entries.push({
      path: ensureUniqueZipEntryPath(rawPath, usedPaths),
      data: Buffer.from(file.text, 'utf8'),
      store: false,
    });
  });

  for (const picture of notePictures.values()) {
    entries.push({
      path: ensureUniqueZipEntryPath(`notes/images/${picture.name}`, usedPaths),
      data: picture.bytes,
      store: !picture.name.toLowerCase().endsWith('.svg'),
    });
  }

  for (const entry of docEntries) {
    entries.push({
      path: ensureUniqueZipEntryPath(entry.entryPath, usedPaths),
      data: Buffer.from(entry.content, 'utf8'),
      store: false,
    });
  }

  for (const picture of docPictures.values()) {
    entries.push({
      path: ensureUniqueZipEntryPath(`documents/images/${picture.name}`, usedPaths),
      data: picture.bytes,
      store: picture.compressed,
    });
  }

  return {
    entries,
    notesCount: notes.length,
    manuscriptsCount: exportedManuscriptsCount,
    documentsCount: exportedDocumentsCount,
    notesPicturesCount: notePictures.size,
    documentsPicturesCount: docPictures.size,
  };
}

export interface ExportWritingInput {
  db: Database.Database;
  assets: ResearchEditorAssets;
  targetPath: string;
  lang?: 'ar' | 'en';
  now?: Date;
  signal?: AbortSignal;
  progress?: (progress: WritingExportProgress) => void;
}

/**
 * Exports all non-deleted study notes and non-deleted research documents as Markdown
 * plus their pictures and a bilingual README.md into a single ZIP written atomically
 * via a temp file + rename.
 */
export async function exportWritingToZip(input: ExportWritingInput): Promise<WritingExportSummary> {
  const { db, assets, targetPath, signal, progress } = input;
  const lang: 'ar' | 'en' = input.lang === 'ar' ? 'ar' : 'en';
  const exportedAt = input.now ?? new Date();

  checkAborted(signal);
  progress?.({ stage: 'preparing', done: 0, total: 1 });

  const collected = await collectWritingExportEntries({
    db,
    assets,
    lang,
    signal,
    progress,
  });

  // Assemble ZIP sources (with global case-insensitive uniqueness)
  checkAborted(signal);
  const usedZipPaths = new Set<string>();
  const sources: ZipSource[] = [];

  const readme = buildWritingExportReadme({
    exportedAt,
    notesCount: collected.notesCount,
    manuscriptsCount: collected.manuscriptsCount,
    documentsCount: collected.documentsCount,
    notesPicturesCount: collected.notesPicturesCount,
    documentsPicturesCount: collected.documentsPicturesCount,
  });
  sources.push({
    name: ensureUniqueZipEntryPath('README.md', usedZipPaths),
    data: Buffer.from(readme, 'utf8'),
    store: false,
  });

  for (const entry of collected.entries) {
    sources.push({
      name: ensureUniqueZipEntryPath(entry.path, usedZipPaths),
      data: entry.data,
      store: entry.store,
    });
  }

  const totalBytes = Math.max(
    1,
    sources.reduce((sum, src) => sum + (src.data?.length ?? 0), 0),
  );

  // Write atomically to temp file in target directory, then rename.
  await mkdir(path.dirname(targetPath), { recursive: true });
  const tempPath = path.join(path.dirname(targetPath), `.baglib-writing-${randomUUID()}.tmp`);

  progress?.({ stage: 'zipping', done: 0, total: totalBytes });
  try {
    await writeZip(tempPath, sources, signal, writtenBytes => {
      progress?.({ stage: 'zipping', done: Math.min(writtenBytes, totalBytes), total: totalBytes });
    });
    checkAborted(signal);
    await moveFileAtomic(tempPath, targetPath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }

  progress?.({ stage: 'done', done: totalBytes, total: totalBytes });
  return {
    filePath: targetPath,
    notesCount: collected.notesCount,
    manuscriptsCount: collected.manuscriptsCount,
    documentsCount: collected.documentsCount,
    picturesCount: collected.notesPicturesCount + collected.documentsPicturesCount,
    entriesCount: sources.length,
  };
}

/** Runs one writing-export job against a SQLite database file (opened read-only). */
export async function runWritingExportJob(
  job: WritingExportJob,
  signal?: AbortSignal,
  progress?: (progress: WritingExportProgress) => void,
): Promise<WritingExportSummary> {
  const db = new Database(job.database, { readonly: true, fileMustExist: true });
  try {
    db.pragma('busy_timeout = 15000');
    const assets = researchEditorAssets(job.database);
    const now = job.nowIso ? new Date(job.nowIso) : new Date();
    return await exportWritingToZip({
      db,
      assets,
      targetPath: job.targetPath,
      lang: job.lang,
      now: Number.isNaN(now.getTime()) ? new Date() : now,
      signal,
      progress,
    });
  } finally {
    db.close();
  }
}
