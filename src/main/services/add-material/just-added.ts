import type { Database } from 'better-sqlite3';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { seriesListRef } from '../../../shared/library-series';
import { LectureSeriesRepository } from '../../database/repositories/lecture-series.repository';
import { SqliteTagRepository } from '../../database/repositories/tag.repository';
import { SqliteWorkRepository } from '../../database/repositories/work.repository';

/**
 * KEY-843: Undo. What was added since BagLib was opened can be taken back whole; anything older is refused, whatever is asked.
 * A file of the user is never touched: only copies that BagLib itself made in its own folders go with the record.
 */
export class JustAdded {
  private works = new Set<string>();
  private series = new Set<string>();
  private folders = new Set<string>();
  constructor(private ownFolders: () => string[]) {}

  note(what: { workIds?: readonly string[]; seriesId?: string | null; folderId?: string | null }): void {
    for (const id of what.workIds ?? []) this.works.add(id);
    if (what.seriesId) this.series.add(what.seriesId);
    if (what.folderId) this.folders.add(what.folderId);
  }
  hasFolder(id: unknown): id is string { return typeof id === 'string' && this.folders.has(id); }

  undo(db: Database, what: { workIds: readonly string[]; seriesId?: string | null }): number {
    const ids = [...new Set(what.workIds)].filter(id => this.works.has(id));
    const works = new SqliteWorkRepository(db), own = this.ownFolders().map(folder => path.resolve(folder) + path.sep);
    const files = ids.flatMap(id => (db.prepare('SELECT f.file_path AS file FROM file_source_detail f JOIN source s ON s.id=f.source_id JOIN edition e ON e.id=s.edition_id WHERE e.work_id=? AND f.file_path IS NOT NULL').all(id) as { file: string }[]).map(row => row.file));
    let gone = 0;
    db.transaction(() => {
      for (const id of ids) {
        db.prepare('DELETE FROM pathway_item WHERE reference=?').run(`book:${id}`);
        if (works.permanentlyDeleteBook(id)) gone++;
        this.works.delete(id);
      }
      if (what.seriesId && this.series.has(what.seriesId)) {
        db.prepare('DELETE FROM pathway_item WHERE reference=?').run(seriesListRef(what.seriesId));
        if (!db.prepare('SELECT 1 FROM lecture_series_item WHERE series_id=?').get(what.seriesId)) new LectureSeriesRepository(db).remove(what.seriesId);
        this.series.delete(what.seriesId);
      }
    })();
    for (const file of files) {
      const full = path.resolve(file);
      if (!own.some(folder => full.startsWith(folder)) || !existsSync(full) || db.prepare('SELECT 1 FROM file_source_detail WHERE file_path=?').get(file)) continue;
      try { rmSync(full); } catch { /* still open; a file left behind harms nothing */ }
    }
    return gone;
  }
}

/** Tags the material with the pathway's name and lists it among the pathway's sources, once. */
export function listInPathway(db: Database, what: { workIds: readonly string[]; seriesId?: string | null; pathwayId: string; section?: string }): { tagsCreated: number; linksAdded: number } {
  const pathway = db.prepare("SELECT name FROM collection WHERE id=? AND collection_type IN ('research','curriculum')").get(what.pathwayId) as { name: string } | undefined;
  if (!pathway) throw new Error('invalid-request');
  return db.transaction(() => {
    const section = (what.section ?? '').slice(0, 200), now = new Date().toISOString();
    const here = db.prepare('SELECT 1 FROM pathway_item WHERE collection_id=? AND reference=?');
    const list = (reference: string, title: string) => {
      if (here.get(what.pathwayId, reference)) return;
      const { next } = db.prepare('SELECT COALESCE(MAX(sort_order),-1)+1 AS next FROM pathway_item WHERE collection_id=?').get(what.pathwayId) as { next: number };
      db.prepare("INSERT INTO pathway_item (id,collection_id,section,kind,reference,title,url,sort_order,created_at) VALUES (?,?,?,'resource',?,?,NULL,?,?)").run(crypto.randomUUID(), what.pathwayId, section, reference, title.slice(0, 500), next, now);
    };
    const works = what.workIds.flatMap(id => db.prepare('SELECT id, title FROM work WHERE id=? AND deleted_at IS NULL').get(id) as { id: string; title: string } | undefined ?? []);
    const tags = new SqliteTagRepository(db).applyFolderTagsBatch(works.map(work => ({ workId: work.id, tags: [pathway.name] })));
    // A playlist is one source of the pathway, not a source for every video in it.
    const series = what.seriesId ? db.prepare('SELECT id, name FROM lecture_series WHERE id=?').get(what.seriesId) as { id: string; name: string } | undefined : undefined;
    if (series) list(seriesListRef(series.id), series.name);
    else for (const work of works) list(`book:${work.id}`, work.title);
    return tags;
  })();
}
