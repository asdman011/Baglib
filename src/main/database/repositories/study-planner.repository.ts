import type Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import { DEFAULT_TASK_LIST, addCivilDays, civilDate, localDateTime, nextTaskDate, parseCivilDate, parseLocalDateTime, validateTask, validateTaskList, type StudyTimeLog, type TaskList, type TaskListInput, type TaskStep, type StudyTask, type StudyTaskInput } from '../../../shared/study-planner';

interface TaskRow {
  id: string; title: string; description: string; status: StudyTask['status'];
  start_date: string | null; due_date: string | null; priority: number; sort_order: number;
  list_id: string; recurrence: string | null; reminder_at: string | null; subject: string;
  references_json: string; completed_at: string | null; created_at: string; updated_at: string;
  important: number; my_day: string | null; steps_json: string;
}

function decode(row: TaskRow): StudyTask {
  return { id: row.id, title: row.title, description: row.description, status: row.status,
    startDate: row.start_date, dueDate: row.due_date, priority: row.priority, sortOrder: row.sort_order,
    listId: row.list_id, recurrence: row.recurrence ? JSON.parse(row.recurrence) : null, reminderAt: row.reminder_at, subject: row.subject,
    references: JSON.parse(row.references_json), completedAt: row.completed_at, createdAt: row.created_at, updatedAt: row.updated_at,
    important: row.important === 1, myDay: row.my_day, steps: JSON.parse(row.steps_json || '[]') as TaskStep[] };
}

/** What was deleted since the app started, for "Undo". */
const REMOVED = new Map<string, { row: TaskRow; logs: string[] }>();

export class StudyPlannerRepository {
  constructor(private readonly db: Database.Database) {}

  list(): StudyTask[] {
    return (this.db.prepare('SELECT * FROM study_task ORDER BY sort_order, created_at, id LIMIT 5000').all() as TaskRow[]).map(decode);
  }

  save(raw: StudyTaskInput): StudyTask {
    const input = validateTask(raw);
    return this.db.transaction(() => {
      const previous = input.id ? this.db.prepare('SELECT * FROM study_task WHERE id = ?').get(input.id) as TaskRow | undefined : undefined;
      if (input.id && (!previous || previous.updated_at !== input.expectedUpdatedAt)) throw new Error('planner-conflict');
      const timestamp = new Date(Math.max(Date.now(), previous ? Date.parse(previous.updated_at) + 1 : 0)).toISOString();
      const id = previous?.id || randomUUID();
      const listId = input.listId ?? previous?.list_id ?? DEFAULT_TASK_LIST;
      if (!this.db.prepare('SELECT id FROM task_list WHERE id=?').get(listId)) throw new Error('invalid-request');
      const storedRepeat = input.recurrence === undefined ? previous?.recurrence ? JSON.parse(previous.recurrence) : null : input.recurrence;
      const repeatInput = storedRepeat ? { ...storedRepeat } : null;
      if (repeatInput && previous && (input.dueDate || input.startDate) !== (previous.due_date || previous.start_date)) {
        delete repeatInput.anchorDay;
        delete repeatInput.anchorMonth;
      }
      const recurrence = repeatInput ? JSON.stringify(repeatInput) : null;
      const reminder = input.reminderAt === undefined ? previous?.reminder_at ?? null : input.reminderAt;
      const subject = input.subject ?? previous?.subject ?? '';
      const completed = input.status === 'completed' ? previous?.completed_at || timestamp : null;
      // KEY-469: star, My Day and steps keep their stored value when the input leaves them out.
      const important = input.important === undefined ? previous?.important ?? 0 : input.important ? 1 : 0;
      const myDay = input.myDay === undefined ? previous?.my_day ?? null : input.myDay;
      const steps = input.steps === undefined ? previous?.steps_json ?? '[]' : JSON.stringify(input.steps);
      if (previous) {
        this.db.prepare('UPDATE study_task SET title=?, description=?, status=?, start_date=?, due_date=?, priority=?, sort_order=?, references_json=?, completed_at=?, updated_at=?, list_id=?, recurrence=?, reminder_at=?, subject=?, important=?, my_day=?, steps_json=? WHERE id=?').run(input.title, input.description, input.status, input.startDate, input.dueDate, input.priority, input.sortOrder, JSON.stringify(input.references), completed, timestamp, listId, recurrence, reminder, subject, important, myDay, steps, id);
      } else {
        this.db.prepare('INSERT INTO study_task (id,title,description,status,start_date,due_date,priority,sort_order,references_json,completed_at,created_at,updated_at,list_id,recurrence,reminder_at,subject,important,my_day,steps_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, input.title, input.description, input.status, input.startDate, input.dueDate, input.priority, input.sortOrder, JSON.stringify(input.references), completed, timestamp, timestamp, listId, recurrence, reminder, subject, important, myDay, steps);
      }
      if (previous && input.status === 'completed' && previous.status !== 'completed' && recurrence) {
        const repeat = JSON.parse(recurrence);
        const base = input.dueDate || input.startDate || civilDate(new Date());
        const date = parseCivilDate(base);
        repeat.anchorDay ??= date.getDate();
        repeat.anchorMonth ??= date.getMonth();
        const due = nextTaskDate(base, repeat);
        const shift = Math.round((parseCivilDate(due).getTime() - date.getTime()) / 86_400_000);
        let nextReminder: string | null = null;
        if (reminder) {
          const clock = parseLocalDateTime(reminder);
          clock.setDate(clock.getDate() + shift);
          nextReminder = localDateTime(clock);
        }
        // Stable successor identity makes reopen/re-complete and retried completion idempotent.
        // The next occurrence keeps the star and the steps (all unticked), and is not in My Day.
        const freshSteps = JSON.stringify((JSON.parse(steps) as TaskStep[]).map(step => ({ ...step, done: false })));
        this.db.prepare(`INSERT OR IGNORE INTO study_task
          (id,title,description,status,start_date,due_date,priority,sort_order,references_json,completed_at,created_at,updated_at,list_id,recurrence,reminder_at,subject,important,my_day,steps_json)
          VALUES (?,?,?,'open',?,?,?,?,?,NULL,?,?,?,?,?,?,?,NULL,?)`).run(
          this.successorId(id), input.title, input.description,
          input.startDate ? civilDate(addCivilDays(parseCivilDate(input.startDate), shift)) : null,
          due, input.priority, input.sortOrder, JSON.stringify(input.references), timestamp, timestamp,
          listId, JSON.stringify(repeat), nextReminder, subject, important, freshSteps);
      }
      return decode(this.db.prepare('SELECT * FROM study_task WHERE id=?').get(id) as TaskRow);
    })();
  }

  private successorId(id: string): string {
    return `repeat-${createHash('sha256').update(id).digest('hex')}`;
  }

  lists(): TaskList[] {
    return this.db.prepare(`SELECT id,name,icon,group_name AS groupName,sort_order AS sortOrder,theme,
      created_at AS createdAt,updated_at AS updatedAt FROM task_list ORDER BY sort_order,created_at,id`).all() as TaskList[];
  }

  saveList(raw: TaskListInput): TaskList {
    const input = validateTaskList(raw);
    return this.db.transaction(() => {
      const previous = this.lists().find(list => list.id === input.id);
      if (input.id && (!previous || previous.updatedAt !== input.expectedUpdatedAt)) throw new Error('planner-conflict');
      const id = previous?.id ?? randomUUID();
      const timestamp = new Date(Math.max(Date.now(), previous ? Date.parse(previous.updatedAt) + 1 : 0)).toISOString();
      const theme = input.theme === undefined ? previous?.theme ?? null : input.theme;
      this.db.prepare(`INSERT INTO task_list (id,name,icon,group_name,sort_order,theme,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,icon=excluded.icon,group_name=excluded.group_name,sort_order=excluded.sort_order,theme=excluded.theme,updated_at=excluded.updated_at`).run(
        id, input.name, input.icon, input.groupName, input.sortOrder, theme, previous?.createdAt ?? timestamp, timestamp);
      return this.lists().find(list => list.id === id)!;
    })();
  }

  removeList(id: string, expected: string): void {
    if (id === DEFAULT_TASK_LIST) throw new Error('invalid-request');
    this.db.transaction(() => {
      const list = this.lists().find(item => item.id === id);
      if (!list || list.updatedAt !== expected) throw new Error('planner-conflict');
      // Move tasks before deletion. Bump revisions so an open editor cannot restore a deleted list.
      const latest = this.db.prepare('SELECT MAX(updated_at) AS revision FROM study_task WHERE list_id=?').get(id) as { revision: string | null };
      const timestamp = new Date(Math.max(Date.now(), latest.revision ? Date.parse(latest.revision) + 1 : 0)).toISOString();
      this.db.prepare('UPDATE study_task SET list_id=?,updated_at=? WHERE list_id=?').run(DEFAULT_TASK_LIST, timestamp, id);
      this.db.prepare('DELETE FROM task_list WHERE id=?').run(id);
    })();
  }

  renameGroup(name: string, nextName: string | null): void {
    if (typeof name !== 'string' || !name || name.length > 100 || nextName !== null && (typeof nextName !== 'string' || !nextName.trim() || nextName.length > 100)) throw new Error('invalid-request');
    this.db.transaction(() => {
      const grouped = this.lists().filter(list => list.groupName === name);
      for (const list of grouped) this.saveList({ ...list, groupName: nextName, expectedUpdatedAt: list.updatedAt });
    })();
  }

  /** KEY-469: a finished timer session on a task (or on no task). Sessions over 12 hours are refused. */
  logTime(input: { taskId: string | null; startedAt: string; endedAt: string }): { log: StudyTimeLog; totalSeconds: number } {
    const started = Date.parse(input?.startedAt);
    const ended = Date.parse(input?.endedAt);
    const seconds = Math.round((ended - started) / 1000);
    if (!Number.isFinite(started) || !Number.isFinite(ended) || seconds <= 0 || seconds > 12 * 3600) throw new Error('invalid-request');
    if (input.taskId !== null && (typeof input.taskId !== 'string' || !this.db.prepare('SELECT id FROM study_task WHERE id=?').get(input.taskId))) throw new Error('invalid-request');
    const log: StudyTimeLog = { id: randomUUID(), taskId: input.taskId, startedAt: new Date(started).toISOString(), endedAt: new Date(ended).toISOString(), seconds };
    this.db.prepare('INSERT INTO study_time_log (id,task_id,started_at,ended_at,seconds,created_at) VALUES (?,?,?,?,?,?)').run(log.id, log.taskId, log.startedAt, log.endedAt, log.seconds, new Date().toISOString());
    const total = log.taskId ? (this.db.prepare('SELECT COALESCE(SUM(seconds),0) AS total FROM study_time_log WHERE task_id=?').get(log.taskId) as { total: number }).total : seconds;
    return { log, totalSeconds: total };
  }

  /** KEY-469: total logged seconds per task. */
  timeTotals(): Record<string, number> {
    const rows = this.db.prepare('SELECT task_id AS taskId, SUM(seconds) AS total FROM study_time_log WHERE task_id IS NOT NULL GROUP BY task_id').all() as Array<{ taskId: string; total: number }>;
    return Object.fromEntries(rows.map(row => [row.taskId, row.total]));
  }

  remove(id: string, expected: string): void {
    if (typeof id !== 'string' || id.length > 100 || typeof expected !== 'string') throw new Error('invalid-request');
    this.db.transaction(() => {
      const row = this.db.prepare('SELECT * FROM study_task WHERE id=? AND updated_at=?').get(id, expected) as TaskRow | undefined;
      if (!row) throw new Error('planner-conflict');
      const logs = (this.db.prepare('SELECT id FROM study_time_log WHERE task_id=?').all(id) as Array<{ id: string }>).map(log => log.id);
      this.db.prepare('DELETE FROM study_task WHERE id=?').run(id);
      REMOVED.delete(id); REMOVED.set(id, { row, logs });
      if (REMOVED.size > 50) REMOVED.delete(REMOVED.keys().next().value!);
    })();
  }

  /** KEY-950: undoes a deletion of this session: the same task in the same place, with the study time recorded on it. */
  restore(id: string): StudyTask {
    const kept = typeof id === 'string' ? REMOVED.get(id) : undefined;
    if (!kept) throw new Error('invalid-request');
    return this.db.transaction(() => {
      const row = { ...kept.row, list_id: this.db.prepare('SELECT id FROM task_list WHERE id=?').get(kept.row.list_id) ? kept.row.list_id : DEFAULT_TASK_LIST };
      const columns = Object.keys(row);
      this.db.prepare(`INSERT INTO study_task (${columns.join(',')}) VALUES (${columns.map(column => '@' + column).join(',')})`).run(row);
      for (const log of kept.logs) this.db.prepare('UPDATE study_time_log SET task_id=? WHERE id=? AND task_id IS NULL').run(id, log);
      REMOVED.delete(id);
      return decode(row);
    })();
  }
}
