import { LectureSeriesRepository } from '../../database/repositories/lecture-series.repository';
import { SqliteTagRepository } from '../../database/repositories/tag.repository';
import { extractFolderTags, IMPORT_FOLDER_TAGS_SETTING } from '../../../shared/folder-tags';
import type { Database } from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { SqliteSettingsRepository } from '../../database/repositories/settings.repository';
import type { OnlineLectureState } from '../../../shared/online-lectures';
import { LECTURE_EXTENSIONS, lectureKind, type Lecture, type LectureProgress, type LectureSection } from '../../../shared/lectures';
import { SqliteWorkRepository } from '../../database/repositories/work.repository';
import { readLectureMetadata } from './media-metadata';
import type { DigitalFormat } from '../../../shared/types/work';
import { readSections } from './media-sections';

const LIBRARY_KEY = 'media.lectures.v1';
/** Seconds by lecture, as the player read them. */
export const DURATIONS_KEY = 'media.lecture-durations.v1';

/** Lecture Works use the approved Work → Edition → Source model. Existing settings retain user sections. */
export class LectureLibrary {
  private settings: SqliteSettingsRepository;
  constructor(private db: Database) { this.settings = new SqliteSettingsRepository(db); }

  list(): Lecture[] {
    const legacy = this.settings.get<Lecture[]>(LIBRARY_KEY) ?? [];
    this.db.transaction(() => {
      if (this.settings.get('media.lectures-works.v1')) return;
      const repository = new SqliteWorkRepository(this.db);
      for (const lecture of legacy) {
        if (typeof lecture.title !== 'string' || typeof lecture.path !== 'string' || this.db.prepare('SELECT id FROM work WHERE id=?').get(lecture.id)) continue;
        repository.addBook({ id: lecture.id, title: lecture.title, workType: 'lecture', bookType: 'digital', filePath: lecture.path, digitalFormat: path.extname(lecture.path).slice(1).toLowerCase() as DigitalFormat });
      }
      this.settings.set('media.lectures-works.v1', true);
      this.store(legacy);
    })();
    const rows = this.db.prepare(`SELECT w.id, w.title, f.file_path AS path, o.external_id AS videoId, o.channel, o.state, w.created_at AS addedAt,
      COALESCE(p.is_completed, 0) AS completed, COALESCE(p.current_time_seconds, 0) AS position, p.last_played_at AS lastPlayedAt
      FROM work w JOIN edition e ON e.work_id=w.id JOIN source s ON s.edition_id=e.id
      LEFT JOIN file_source_detail f ON f.source_id=s.id
      LEFT JOIN online_source_detail o ON o.source_id=s.id
      LEFT JOIN audiobook_playback_progress p ON p.book_id=w.id
      WHERE w.work_type_id='wt-lecture' AND w.deleted_at IS NULL AND (o.source_id IS NOT NULL OR f.file_path IS NOT NULL
        AND lower(f.file_format) IN (${LECTURE_EXTENSIONS.map(() => '?').join(',')}))
      ORDER BY w.created_at, w.rowid, e.rowid, s.rowid`).all(...LECTURE_EXTENSIONS.map(extension => extension.slice(1))) as { id: string; title: string; path: string | null; videoId: string | null; channel: string | null; state: OnlineLectureState; addedAt: string; completed: number; position: number; lastPlayedAt: string | null }[];
    const durations = this.settings.get<Record<string, number>>(DURATIONS_KEY) ?? {};
    const seen = new Set<string>();
    return rows.filter(row => { if (seen.has(row.id)) return false; seen.add(row.id); return true; }).map(row => {
      const saved = legacy.find(item => item.id === row.id);
      return {
        id: row.id,
        title: row.title,
        path: row.path ?? '',
        addedAt: row.addedAt,
        kind: lectureKind(path.extname(row.path ?? '')),
        sections: saved?.sections ?? [],
        sectionSource: saved?.sectionSource ?? 'none',
        missing: row.path ? !existsSync(row.path) : false,
        completed: row.completed === 1,
        position: row.position,
        duration: durations[row.id],
        lastPlayedAt: row.lastPlayedAt,
        // A file that was linked to it since is played instead.
        ...(row.videoId && !row.path ? { online: { videoId: row.videoId, channel: row.channel ?? '', state: row.state } } : {}),
      };
    });
  }
  private store(lectures: Lecture[]): void {
    this.settings.set(LIBRARY_KEY, lectures.map(({ id, sections, sectionSource }) => ({ id, sections, sectionSource })));
  }
  private find(id: string): Lecture {
    const lecture = this.list().find(item => item.id === id);
    if (!lecture) throw new Error('invalid-request');
    return lecture;
  }

  async add(files: string[], options?: { addFolderTags?: boolean }): Promise<Lecture[]> {
    this.list();
    const added: Lecture[] = [];
    const folders: string[] = [];
    const selected: string[] = [];
    const folderRoots = new Map<string, string>();
    const collect = async (input: string, root?: string): Promise<void> => {
      const info = await stat(input);
      if (info.isDirectory()) {
        const resolvedDir = path.resolve(input);
        const nextRoot = root ?? resolvedDir;
        folders.push(resolvedDir);
        for (const entry of await readdir(input, { withFileTypes: true })) {
          if (!entry.isSymbolicLink() && (entry.isDirectory() || (LECTURE_EXTENSIONS as readonly string[]).includes(path.extname(entry.name).toLowerCase()))) {
            await collect(path.join(input, entry.name), nextRoot);
          }
        }
      } else if (info.isFile() && (LECTURE_EXTENSIONS as readonly string[]).includes(path.extname(input).toLowerCase())) {
        const canonical = path.resolve(input);
        selected.push(canonical);
        if (root && !folderRoots.has(canonical)) folderRoots.set(canonical, root);
      }
    };
    for (const file of files) await collect(file);
    for (const file of new Set(selected)) {
      const extension = path.extname(file).toLowerCase();
      if (!(LECTURE_EXTENSIONS as readonly string[]).includes(extension) || !(await stat(file)).isFile()) continue;
      const canonical = path.resolve(file);
      const samePath = (value: string) => process.platform === 'win32' ? value.toLowerCase() === canonical.toLowerCase() : value === canonical;
      const metadata = await readLectureMetadata(canonical);
      const sections = await readSections(canonical).catch(() => []);
      this.db.transaction(() => {
        if (this.list().some(item => samePath(item.path))) return;
        const id = randomUUID();
        new SqliteWorkRepository(this.db).addBook({ id, title: metadata.title!, author: metadata.speaker, speaker: metadata.speaker,
          recordingDate: metadata.recordingDate, coverImage: metadata.coverPath, workType: 'lecture', bookType: 'digital', filePath: canonical, digitalFormat: metadata.format, language: metadata.language });
        const lecture: Lecture = { id, title: metadata.title!, path: canonical, kind: lectureKind(extension), sections, sectionSource: sections.length ? 'file' : 'none', addedAt: new Date().toISOString() };
        this.store([...(this.settings.get<Lecture[]>(LIBRARY_KEY) ?? []), lecture]);
        added.push(lecture);
      })();
    }
    const shouldTagFolders = options?.addFolderTags ?? (this.settings.get<boolean>(IMPORT_FOLDER_TAGS_SETTING, true) !== false);
    if (shouldTagFolders && added.length > 0) {
      const assignments: { workId: string; tags: string[] }[] = [];
      for (const item of added) {
        const root = folderRoots.get(item.path);
        if (!root) continue;
        const tags = extractFolderTags(item.path, root);
        if (tags.length > 0) assignments.push({ workId: item.id, tags });
      }
      if (assignments.length > 0) {
        new SqliteTagRepository(this.db).applyFolderTagsBatch(assignments);
      }
    }
    new LectureSeriesRepository(this.db).importFiles(selected, added.map(item => ({ path: item.path, workId: item.id })), folders);
    return added;
  }

  /** The file and any notes stay; only the entry and its position go. */
  remove(id: string): void {
    this.find(id);
    new SqliteWorkRepository(this.db).softDeleteBook(id);
    this.store((this.settings.get<Lecture[]>(LIBRARY_KEY) ?? []).filter(item => item.id !== id));
    this.db.prepare('DELETE FROM audiobook_playback_progress WHERE book_id = ?').run(id);
    const { [id]: _gone, ...durations } = this.settings.get<Record<string, number>>(DURATIONS_KEY) ?? {};
    this.settings.set(DURATIONS_KEY, durations);
  }

  async relink(id: string, newPath: string): Promise<Lecture> {
    if (this.find(id).online) throw new Error('invalid-request');
    if (typeof newPath !== 'string' || !path.isAbsolute(newPath)) throw new Error('unsupported-media');
    const extension = path.extname(newPath).toLowerCase();
    if (!(LECTURE_EXTENSIONS as readonly string[]).includes(extension)) throw new Error('unsupported-media');
    const info = await stat(newPath).catch(() => null);
    if (!info || !info.isFile()) throw new Error('unsupported-media');
    const canonical = path.resolve(newPath);
    const now = new Date().toISOString();
    this.db.prepare(`UPDATE file_source_detail
      SET file_path=?, file_format=?, file_size_bytes=?, storage_state='available', last_verified_at=?
      WHERE source_id IN (SELECT s.id FROM source s JOIN edition e ON e.id=s.edition_id WHERE e.work_id=?)`)
      .run(canonical, extension.slice(1), info.size, now, id);
    return this.find(id);
  }

  update(id: string, changes: { title?: string; sections?: LectureSection[] }): Lecture {
    if (changes.title !== undefined && (!changes.title.trim() || changes.title.length > 300)) throw new Error('invalid-request');
    const title = changes.title?.trim();
    const lecture = { ...this.find(id), ...(title ? { title } : {}), ...(changes.sections ? { sections: changes.sections, sectionSource: changes.sections.length ? 'user' as const : 'none' as const } : {}) };
    this.db.transaction(() => {
      this.db.prepare('UPDATE work SET title=? WHERE id=?').run(lecture.title, id);
      const saved = this.settings.get<Lecture[]>(LIBRARY_KEY) ?? [];
      this.store([...saved.filter(item => item.id !== id), lecture]);
    })();
    return lecture;
  }

  progress(id: string): LectureProgress | null {
    const row = this.db.prepare('SELECT current_time_seconds AS position, playback_rate AS rate, is_completed AS completed FROM audiobook_playback_progress WHERE book_id = ?').get(id) as { position: number; rate: number; completed: number } | undefined;
    return row ? { position: row.position, rate: row.rate, completed: row.completed === 1 } : null;
  }

  saveProgress(id: string, progress: LectureProgress): void {
    this.find(id);
    this.db.prepare(`INSERT INTO audiobook_playback_progress (book_id, current_file_id, current_time_seconds, playback_rate, is_completed, last_played_at)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(book_id) DO UPDATE SET current_time_seconds=excluded.current_time_seconds, playback_rate=excluded.playback_rate,
      is_completed=excluded.is_completed, last_played_at=excluded.last_played_at`).run(id, id, progress.position, progress.rate, progress.completed ? 1 : 0, new Date().toISOString());
  }

  saveDuration(id: string, seconds: unknown): void {
    this.find(id);
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) throw new Error('invalid-request');
    const durations = this.settings.get<Record<string, number>>(DURATIONS_KEY) ?? {};
    const value = Math.round(seconds);
    if (durations[id] !== value) this.settings.set(DURATIONS_KEY, { ...durations, [id]: value });
  }
}
