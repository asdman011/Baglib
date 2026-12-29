import type { Database } from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { SqliteSettingsRepository } from '../database/repositories/settings.repository';
import { DEFAULT_TASK_LIST } from '../../shared/study-planner';

type Row = Record<string, unknown>;
interface Kept { pathwayId: string; tables: Array<[table: string, rows: Row[]]>; logs: Array<{ id: string; task_id: string }>; folders: string[]; settings: Array<[key: string, value: unknown]> }

/** What was removed from pathways since the app started, for "Undo" (KEY-956, PTH-04). */
const REMOVED = new Map<string, Kept>();

export const pathwaySettingKeys = (id: string) => [`pathways.prerequisites.v1:${id}`, `pathways.prerequisites.dismissed.v1:${id}`, `pathways.exam.v1:${id}`];

const marks = (values: readonly unknown[]) => values.map(() => '?').join(',');

/**
 * Removes steps and sources of one pathway, or the pathway itself, together with the planner tasks that only these
 * steps used. Returns the key that `restoreRemoved` takes. `change` does the rest of the removal in the same transaction.
 */
export function removeWithUndo(db: Database, pathwayId: string, itemIds: string[] | 'all', change?: () => void): string {
  const settings = new SqliteSettingsRepository(db);
  return db.transaction(() => {
    const all = db.prepare('SELECT * FROM pathway_item WHERE collection_id=?').all(pathwayId) as Row[];
    const items = itemIds === 'all' ? all : all.filter(row => itemIds.includes(row.id as string));
    const ids = items.map(row => row.id as string);
    const read = (sql: string, values: unknown[]) => values.length ? db.prepare(sql).all(...values) as Row[] : [];
    const taskIds = items.filter(row => row.kind === 'step' && String(row.reference).startsWith('task:')).map(row => String(row.reference).slice(5))
      .filter(task => !(read('SELECT id FROM pathway_item WHERE reference=?', [`task:${task}`])).some(row => !ids.includes(row.id as string)));
    const whole = itemIds === 'all';
    const kept: Kept = {
      pathwayId,
      tables: [
        ['collection', whole ? read('SELECT * FROM collection WHERE id=?', [pathwayId]) : []],
        ['work_collection', whole ? read('SELECT * FROM work_collection WHERE collection_id=?', [pathwayId]) : []],
        ['knowledge_collection', whole ? read('SELECT * FROM knowledge_collection WHERE collection_id=?', [pathwayId]) : []],
        ['study_task', read(`SELECT * FROM study_task WHERE id IN (${marks(taskIds)})`, taskIds)],
        ['pathway_item', items],
        ['pathway_step_part', read(`SELECT * FROM pathway_step_part WHERE step_id IN (${marks(ids)})`, ids)],
      ],
      logs: read(`SELECT id, task_id FROM study_time_log WHERE task_id IN (${marks(taskIds)})`, taskIds) as Kept['logs'],
      folders: whole ? read('SELECT id FROM watched_folder WHERE pathway_id=?', [pathwayId]).map(row => row.id as string) : [],
      settings: pathwaySettingKeys(pathwayId).map((key): [string, unknown] => [key, settings.get(key)]),
    };
    if (ids.length) db.prepare(`DELETE FROM pathway_item WHERE id IN (${marks(ids)})`).run(...ids);
    if (taskIds.length) db.prepare(`DELETE FROM study_task WHERE id IN (${marks(taskIds)})`).run(...taskIds);
    change?.();
    const key = randomUUID();
    REMOVED.set(key, kept);
    if (REMOVED.size > 50) REMOVED.delete(REMOVED.keys().next().value!);
    return key;
  })();
}

/** Puts back what one removal took, in its old place. */
export function restoreRemoved(db: Database, key: string): void {
  const kept = REMOVED.get(key);
  if (!kept) throw new Error('invalid-request');
  const settings = new SqliteSettingsRepository(db);
  db.transaction(() => {
    const has = (table: string, id: unknown) => Boolean(db.prepare(`SELECT 1 FROM ${table} WHERE id=?`).get(id));
    for (const [table, rows] of kept.tables) for (const row of rows) {
      // Books, cards and task lists may have been deleted in the meantime.
      if (table === 'work_collection' && !has('work', row.work_id) || table === 'knowledge_collection' && !has('knowledge', row.knowledge_id)) continue;
      const value = table === 'study_task' && !has('task_list', row.list_id) ? { ...row, list_id: DEFAULT_TASK_LIST } : row;
      const columns = Object.keys(value);
      db.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(column => '@' + column).join(',')})`).run(value);
    }
    for (const log of kept.logs) db.prepare('UPDATE study_time_log SET task_id=? WHERE id=? AND task_id IS NULL').run(log.task_id, log.id);
    for (const id of kept.folders) db.prepare('UPDATE watched_folder SET pathway_id=? WHERE id=? AND pathway_id IS NULL').run(kept.pathwayId, id);
    for (const [name, value] of kept.settings) if (value !== null && value !== undefined) settings.set(name, value);
  })();
  REMOVED.delete(key);
}
