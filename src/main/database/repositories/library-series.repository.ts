import type { Database } from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { validSeriesName } from '../../../shared/lecture-series';
import type { LibrarySeries } from '../../../shared/library-series';

/**
 * Series of any material (KEY-529), in the tables of the lecture series: an item there is any work, and a work is in one
 * series at most. `LectureSeriesRepository` goes on showing the lectures only. No schema change.
 */
export class LibrarySeriesRepository {
  constructor(private db: Database) {}

  list(): LibrarySeries[] {
    const series = this.db.prepare('SELECT id,name,created_at AS createdAt FROM lecture_series ORDER BY created_at,id').all() as Omit<LibrarySeries, 'workIds'>[];
    const items = this.db.prepare('SELECT i.series_id AS seriesId,i.work_id AS workId FROM lecture_series_item i JOIN work w ON w.id=i.work_id WHERE w.deleted_at IS NULL ORDER BY i.position,i.work_id').all() as { seriesId: string; workId: string }[];
    return series.map(row => ({ ...row, workIds: items.filter(item => item.seriesId === row.id).map(item => item.workId) }));
  }

  /** `id` brings a deleted series back under its old id, so a list that holds it still finds it. */
  create(name: unknown, workIds: unknown = [], id?: unknown): LibrarySeries {
    const own = id === undefined || id === null ? randomUUID() : seriesId(id);
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO lecture_series(id,name,created_at,updated_at) VALUES (?,?,?,?)').run(own, validSeriesName(name), now, now);
      this.add(own, workIds);
    })();
    return this.list().find(item => item.id === own)!;
  }

  rename(id: unknown, name: unknown): void {
    const own = this.require(id);
    this.db.prepare('UPDATE lecture_series SET name=?,updated_at=? WHERE id=?').run(validSeriesName(name), new Date().toISOString(), own);
  }

  /** The books stay in the library. */
  remove(id: unknown): void { this.db.prepare('DELETE FROM lecture_series WHERE id=?').run(this.require(id)); }

  /** At the end, in the order given. A work of another series moves here; one that is here keeps its place. */
  add(id: unknown, workIds: unknown): void {
    this.db.transaction(() => {
      const own = this.require(id);
      for (const workId of ids(workIds)) {
        if (!this.db.prepare('SELECT 1 FROM work WHERE id=? AND deleted_at IS NULL').get(workId)) throw new Error('invalid-request');
        const old = this.db.prepare('SELECT series_id AS id FROM lecture_series_item WHERE work_id=?').get(workId) as { id: string } | undefined;
        if (old?.id === own) continue;
        this.db.prepare('DELETE FROM lecture_series_item WHERE work_id=?').run(workId);
        this.db.prepare('INSERT INTO lecture_series_item(series_id,work_id,position) SELECT ?,?,COALESCE(MAX(position),-1)+1 FROM lecture_series_item WHERE series_id=?').run(own, workId, own);
        if (old) this.touch(old.id);
      }
      this.touch(own);
    })();
  }

  take(id: unknown, workId: unknown): void {
    const own = this.require(id);
    this.db.prepare('DELETE FROM lecture_series_item WHERE series_id=? AND work_id=?').run(own, ids([workId])[0]);
    this.touch(own);
  }

  /** Works in the trash keep their places. */
  reorder(id: unknown, workIds: unknown): void {
    this.db.transaction(() => {
      const own = this.require(id);
      const wanted = ids(workIds);
      const current = this.db.prepare('SELECT i.work_id AS id,i.position FROM lecture_series_item i JOIN work w ON w.id=i.work_id WHERE i.series_id=? AND w.deleted_at IS NULL ORDER BY i.position,i.work_id').all(own) as { id: string; position: number }[];
      if (current.length !== wanted.length || current.some(row => !wanted.includes(row.id))) throw new Error('invalid-request');
      const update = this.db.prepare('UPDATE lecture_series_item SET position=? WHERE series_id=? AND work_id=?');
      wanted.forEach((workId, index) => update.run(current[index].position, own, workId));
      this.touch(own);
    })();
  }

  private require(id: unknown): string {
    const own = seriesId(id);
    if (!this.db.prepare('SELECT 1 FROM lecture_series WHERE id=?').get(own)) throw new Error('not-found');
    return own;
  }
  private touch(id: string): void { this.db.prepare('UPDATE lecture_series SET updated_at=? WHERE id=?').run(new Date().toISOString(), id); }
}

function seriesId(id: unknown): string {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/u.test(id)) throw new Error('invalid-request');
  return id;
}
function ids(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 10_000 || value.some(id => typeof id !== 'string' || !id || id.length > 200) || new Set(value).size !== value.length) throw new Error('invalid-request');
  return value as string[];
}
