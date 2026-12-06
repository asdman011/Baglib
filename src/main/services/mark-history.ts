import type { Database } from 'better-sqlite3';
import { KnowledgeHistoryService, headRevision, withKnowledgeHistory, NON_USER_HISTORY_ACTIONS } from './knowledge-history';

/**
 * Undo and redo of a material's marks and notes that survive a restart (ADR-012). Each user action is one history
 * batch (ADR-008 `entity_version.batch_id`); undo walks those batches newest first and redo re-applies them. The
 * history holds database snapshots, never PDF copies; the result is an ordinary pending change under the save
 * policy. Restoring the emergency PDF is a separate recovery action and never happens here.
 */
const NOT_USER_ACTIONS = NON_USER_HISTORY_ACTIONS;
const MARK_TYPES = ['highlight', 'note', 'question', 'bookmark', 'quote', 'study_note'];

export interface RedoStore { redoStack(workId: string): string[]; setRedoStack(workId: string, stack: string[]): void; discardedBatches?(workId: string): string[] }
export type MarkHistoryErrorCode = 'nothing-to-undo' | 'nothing-to-redo' | 'history-unappliable';
export class MarkHistoryError extends Error {
  constructor(readonly code: MarkHistoryErrorCode) { super(code); }
}
interface Batch { batch: string; at: string; action: string; sequence: number; kind: string; actor: string | null; items: number }
interface Version { id: string; revision: number; batch: string; at: string }
export interface HistoryStep { batch: string; items: number; action: string }
export interface MarkHistoryEntry {
  batch: string;
  at: string;
  action: string;
  kind: string;
  shape: string | null;
  page: number | null;
  preview: string;
  origin: 'reader' | 'notes';
  items: number;
  status: 'active' | 'undone' | 'branch';
  undone: boolean;
}

export class MarkHistoryService {
  private readonly history: KnowledgeHistoryService;
  constructor(private readonly db: Database, private readonly store: RedoStore) { this.history = new KnowledgeHistoryService(db); }

  private ids(workId: string): string[] {
    return (this.db.prepare(`SELECT id FROM knowledge WHERE work_id = ? AND knowledge_type IN (${MARK_TYPES.map(() => '?').join(',')})`).all(workId, ...MARK_TYPES) as { id: string }[]).map(row => row.id);
  }
  /** User batches of this material, newest first. */
  private readerOnly(): boolean {
    const row = this.db.prepare("SELECT value FROM app_settings WHERE key='undo.scope.v1'").get() as { value: string } | undefined;
    return row?.value === 'reader' || row?.value === '"reader"';
  }
  private batches(workId: string, scoped = true): Batch[] {
    const ids = this.ids(workId);
    if (!ids.length) return [];
    return this.db.prepare(`SELECT batch_id AS batch, MAX(v.created_at) AS at, MIN(action) AS action, MAX(v.rowid) AS sequence, MIN(k.knowledge_type) AS kind, MIN(actor) AS actor, COUNT(DISTINCT v.entity_id) AS items FROM entity_version v JOIN knowledge k ON k.id=v.entity_id
      WHERE entity_type = 'knowledge' AND batch_id IS NOT NULL AND entity_id IN (${ids.map(() => '?').join(',')}) AND action NOT IN (${NOT_USER_ACTIONS.map(() => '?').join(',')}) ${scoped && this.readerOnly() ? "AND actor = 'reader'" : ''}
      GROUP BY batch_id ORDER BY sequence DESC`).all(...ids, ...NOT_USER_ACTIONS) as Batch[];
  }
  private versions(batch: string, workId: string): Version[] {
    return this.db.prepare(`SELECT entity_id AS id, revision, batch_id AS batch, v.created_at AS at FROM entity_version v JOIN knowledge k ON k.id=v.entity_id WHERE entity_type='knowledge' AND batch_id=? AND k.work_id=? AND action NOT IN (${NOT_USER_ACTIONS.map(() => '?').join(',')})`).all(batch, workId, ...NOT_USER_ACTIONS) as Version[];
  }
  private describe(step: Batch): string { return [step.kind, step.action, step.actor === 'reader' ? 'reader' : 'notes'].join('|'); }
  private applyStep(workId: string, step: Batch, operation: (versions: Version[]) => void) {
    try {
      return this.db.transaction(() => {
        const versions = this.versions(step.batch, workId);
        if (!versions.length) throw new MarkHistoryError('history-unappliable');
        // Skipping another view must never overwrite its newer changes to the same item.
        if (this.readerOnly()) {
          const excluded = new Set([...this.store.redoStack(workId), ...this.store.discardedBatches?.(workId) || []]);
          const later = this.batches(workId, false).filter(batch => batch.sequence > step.sequence && !excluded.has(batch.batch));
          if (later.some(batch => this.versions(batch.batch, workId).some(version => versions.some(target => target.id === version.id)))) throw new MarkHistoryError('history-unappliable');
        }
        operation(versions);
        return { batch: step.batch, items: versions.length, action: this.describe(step) };
      })();
    } catch (error) {
      if (error instanceof MarkHistoryError) throw error;
      throw new MarkHistoryError('history-unappliable');
    }
  }

  /** Brings an item to the state of one revision; a revision in which it was deleted means trashing it. */
  private apply(id: string, revision: number, action: 'undo' | 'redo') {
    const snapshot = this.history.read(id, revision) as { knowledge: { deleted_at?: unknown } | null };
    if (!snapshot.knowledge || snapshot.knowledge.deleted_at) this.trash(id, action);
    else this.history.restore(id, revision, headRevision(this.db, id), true, action);
  }
  private trash(id: string, action: 'undo' | 'redo') {
    withKnowledgeHistory(this.db, [id], action, () => {
      const now = new Date().toISOString();
      this.db.prepare('UPDATE knowledge SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL').run(now, now, id);
      this.db.prepare('DELETE FROM annotations WHERE id = ?').run(id);
    });
  }

  undo(workId: string): HistoryStep {
    const undone = this.store.redoStack(workId);
    const excluded = new Set([...undone, ...this.store.discardedBatches?.(workId) || []]);
    const step = this.batches(workId).find(entry => !excluded.has(entry.batch));
    if (!step) throw new MarkHistoryError('nothing-to-undo');
    return this.applyStep(workId, step, versions => {
      for (const version of versions) {
        const previous = this.db.prepare("SELECT MAX(revision) AS revision FROM entity_version WHERE entity_type='knowledge' AND entity_id=? AND revision<?").get(version.id, version.revision) as { revision: number | null };
        if (previous.revision) this.apply(version.id, previous.revision, 'undo'); else this.trash(version.id, 'undo');
      }
      this.store.setRedoStack(workId, [...undone, step.batch]);
    });
  }

  redo(workId: string): HistoryStep {
    const stack = this.store.redoStack(workId);
    const batch = stack.at(-1);
    if (!batch) throw new MarkHistoryError('nothing-to-redo');
    const step = this.batches(workId).find(entry => entry.batch === batch);
    if (!step) throw new MarkHistoryError('history-unappliable');
    // Compatibility for in-memory stores used by callers without material_save_state.
    if (!this.store.discardedBatches) {
      const newest = this.batches(workId).find(entry => !stack.includes(entry.batch));
      const ids = this.ids(workId);
      const last = this.db.prepare(`SELECT MAX(rowid) AS sequence FROM entity_version WHERE entity_type='knowledge' AND entity_id IN (${ids.map(() => '?').join(',')}) AND action IN ('undo','redo')`).get(...ids) as { sequence: number | null };
      if (newest && last.sequence !== null && newest.sequence > last.sequence) { this.store.setRedoStack(workId, []); throw new MarkHistoryError('nothing-to-redo'); }
    }
    return this.applyStep(workId, step, versions => {
      for (const version of versions) this.apply(version.id, version.revision, 'redo');
      this.store.setRedoStack(workId, stack.slice(0, -1));
    });
  }

  private entrySummary(version: Version): { shape: string | null; page: number | null; preview: string } {
    const readSafe = (rev: number) => {
      try {
        return this.history.read(version.id, rev) as {
          knowledge?: Record<string, unknown> | null;
          details?: Record<string, Record<string, unknown> | null>;
          comments?: Array<Record<string, unknown>>;
        };
      } catch {
        return null;
      }
    };
    let snap = readSafe(version.revision);
    if (!snap) return { shape: null, page: null, preview: '' };
    if (snap.knowledge?.deleted_at) {
      const prev = this.db.prepare("SELECT MAX(revision) AS revision FROM entity_version WHERE entity_type='knowledge' AND entity_id=? AND revision<?").get(version.id, version.revision) as { revision: number | null };
      if (prev.revision) snap = readSafe(prev.revision) ?? snap;
    }
    const rawLocation = String(snap.knowledge?.location ?? '');
    let shape: string | null = null;
    let page: number | null = null;
    if (rawLocation.startsWith('{')) {
      try {
        const parsed = JSON.parse(rawLocation) as { shape?: unknown; style?: unknown; page?: unknown; comment?: unknown };
        if (typeof parsed.page === 'number' && Number.isFinite(parsed.page)) page = parsed.page;
        if (typeof parsed.shape === 'string' && parsed.shape) shape = parsed.shape;
        else if (typeof parsed.style === 'string' && parsed.style) shape = parsed.style;
        else if (parsed.comment) shape = 'pin';
      } catch { /* ignore */ }
    } else {
      const n = Number.parseInt(rawLocation, 10);
      if (Number.isFinite(n) && n >= 1) page = n;
    }
    const details = snap.details ?? {};
    const rawPreview = String(
      details.note_detail?.content
      ?? details.study_note_detail?.content
      ?? details.highlight_detail?.quoted_text
      ?? details.quote_detail?.quoted_text
      ?? details.question_detail?.question_text
      ?? details.bookmark_detail?.label
      ?? snap.comments?.at(-1)?.content
      ?? '',
    );
    const collapsed = rawPreview.replace(/\s+/gu, ' ').trim();
    const preview = collapsed.length > 90 ? `${collapsed.slice(0, 89)}…` : collapsed;
    return { shape, page, preview };
  }

  listHistory(workId: string, limit = 50): MarkHistoryEntry[] {
    const undone = new Set(this.store.redoStack(workId));
    const discarded = new Set(this.store.discardedBatches?.(workId) || []);
    return this.batches(workId)
      .slice(0, Math.max(1, limit))
      .map(entry => {
        const first = this.versions(entry.batch, workId)[0];
        const summary = first ? this.entrySummary(first) : { shape: null, page: null, preview: '' };
        const isUndone = undone.has(entry.batch);
        const status: MarkHistoryEntry['status'] = isUndone ? 'undone' : discarded.has(entry.batch) ? 'branch' : 'active';
        return {
          batch: entry.batch,
          at: entry.at,
          action: entry.action,
          kind: entry.kind,
          shape: summary.shape,
          page: summary.page,
          preview: summary.preview,
          origin: entry.actor === 'reader' ? 'reader' : 'notes',
          items: entry.items,
          status,
          undone: isUndone,
        };
      });
  }

  redoToBatch(workId: string, targetBatch: string): { redone: number } {
    const stack = this.store.redoStack(workId);
    const pos = stack.lastIndexOf(targetBatch);
    if (pos === -1) throw new MarkHistoryError('history-unappliable');
    const steps = stack.length - pos;
    const previousRedo = [...stack];
    try {
      return this.db.transaction(() => {
        let redone = 0;
        for (let i = 0; i < steps; i++) {
          this.redo(workId);
          redone += 1;
        }
        return { redone };
      })();
    } catch (error) {
      this.store.setRedoStack(workId, previousRedo);
      throw error;
    }
  }

  restoreBatch(workId: string, targetBatch: string): { restored: number } {
    const versions = this.versions(targetBatch, workId);
    if (!versions.length) throw new MarkHistoryError('history-unappliable');
    try {
      return this.db.transaction(() => {
        let restored = 0;
        for (const version of versions) {
          let targetRevision = version.revision;
          const snap = this.history.read(version.id, targetRevision) as { knowledge: { deleted_at?: unknown } | null };
          if (!snap.knowledge || snap.knowledge.deleted_at) {
            const earlier = this.db.prepare("SELECT revision FROM entity_version WHERE entity_type='knowledge' AND entity_id=? AND revision<? ORDER BY revision DESC").all(version.id, version.revision) as { revision: number }[];
            const found = earlier.find(row => {
              const candidate = this.history.read(version.id, row.revision) as { knowledge: { deleted_at?: unknown } | null };
              return Boolean(candidate.knowledge && !candidate.knowledge.deleted_at);
            });
            if (!found) throw new MarkHistoryError('history-unappliable');
            targetRevision = found.revision;
          }
          this.history.restore(version.id, targetRevision, headRevision(this.db, version.id), true, 'save', 'reader');
          restored += 1;
        }
        return { restored };
      })();
    } catch (error) {
      if (error instanceof MarkHistoryError) throw error;
      throw new MarkHistoryError('history-unappliable');
    }
  }

  revertToBatch(workId: string, targetBatch: string): { reverted: number } {
    const undone = new Set(this.store.redoStack(workId));
    const discarded = new Set(this.store.discardedBatches?.(workId) || []);
    const active = this.batches(workId).filter(entry => !undone.has(entry.batch) && !discarded.has(entry.batch));
    const index = active.findIndex(entry => entry.batch === targetBatch);
    if (index === -1) throw new MarkHistoryError('history-unappliable');
    const previousRedo = [...this.store.redoStack(workId)];
    try {
      return this.db.transaction(() => {
        let reverted = 0;
        for (let i = 0; i <= index; i++) {
          this.undo(workId);
          reverted += 1;
        }
        return { reverted };
      })();
    } catch (error) {
      this.store.setRedoStack(workId, previousRedo);
      throw error;
    }
  }
}
