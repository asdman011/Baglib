import type { Database } from 'better-sqlite3';
import {
  BOARD_MIGRATION_SETTING_KEY,
  mapBoardToEdgelessSnapshot,
  type BoardMigrationItemReport,
  type BoardMigrationResult,
  type BoardMigrationState,
  type BoardMigrationStatus,
  type MigratedBoardInput,
} from '../../shared/board-migration';
import { ManuscriptRepository } from '../database/repositories/manuscript.repository';
import { BoardStore } from './boards';

const EMPTY_STATE: BoardMigrationState = {
  promptDismissed: false,
  migrated: {},
};

export class BoardMigrationService {
  constructor(
    private readonly db: Database,
    private readonly boardStore: BoardStore
  ) {}

  private readState(): BoardMigrationState {
    const row = this.db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get(BOARD_MIGRATION_SETTING_KEY) as { value: string } | undefined;
    if (!row?.value) return { ...EMPTY_STATE, migrated: {} };
    try {
      const parsed = JSON.parse(row.value) as Partial<BoardMigrationState>;
      return {
        promptDismissed: Boolean(parsed.promptDismissed),
        manuscriptId: typeof parsed.manuscriptId === 'string' ? parsed.manuscriptId : undefined,
        migrated:
          parsed.migrated && typeof parsed.migrated === 'object' && !Array.isArray(parsed.migrated)
            ? parsed.migrated
            : {},
      };
    } catch {
      return { ...EMPTY_STATE, migrated: {} };
    }
  }

  private writeState(state: BoardMigrationState): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(BOARD_MIGRATION_SETTING_KEY, JSON.stringify(state), now);
  }

  private documentExists(documentId: string): boolean {
    const row = this.db
      .prepare('SELECT id FROM manuscript_document WHERE id = ? AND deleted_at IS NULL')
      .get(documentId) as { id: string } | undefined;
    return Boolean(row);
  }

  private manuscriptExists(manuscriptId: string): boolean {
    const row = this.db
      .prepare('SELECT id FROM manuscript WHERE id = ? AND deleted_at IS NULL')
      .get(manuscriptId) as { id: string } | undefined;
    return Boolean(row);
  }

  getStatus(): BoardMigrationStatus {
    const state = this.readState();
    const summaries = this.boardStore.list();
    const pendingBoards = summaries.filter(b => {
      const rec = state.migrated[b.id];
      return !rec || !this.documentExists(rec.documentId);
    });
    return {
      pendingCount: pendingBoards.length,
      pendingBoards,
      promptDismissed: Boolean(state.promptDismissed),
      manuscriptId: state.manuscriptId,
      migratedCount: Object.keys(state.migrated).length,
    };
  }

  dismissPrompt(): void {
    const state = this.readState();
    state.promptDismissed = true;
    this.writeState(state);
  }

  resolveMigratedDocument(boardId: string): { manuscriptId: string; documentId: string } | null {
    const state = this.readState();
    const rec = state.migrated[boardId];
    if (!rec) return null;
    if (!this.documentExists(rec.documentId) || !this.manuscriptExists(rec.manuscriptId)) {
      return null;
    }
    return { manuscriptId: rec.manuscriptId, documentId: rec.documentId };
  }

  migrateAll(options?: {
    manuscriptTitle?: string;
    untitledLabel?: string;
    dir?: 'rtl' | 'ltr';
  }): BoardMigrationResult {
    const state = this.readState();
    const summaries = this.boardStore.list();
    const repo = new ManuscriptRepository(this.db);

    const pendingIds = summaries
      .filter(b => {
        const rec = state.migrated[b.id];
        return !rec || !this.documentExists(rec.documentId);
      })
      .map(b => b.id);

    const skippedCount = summaries.length - pendingIds.length;
    let manuscriptId =
      state.manuscriptId && this.manuscriptExists(state.manuscriptId)
        ? state.manuscriptId
        : undefined;

    if (pendingIds.length === 0) {
      return {
        manuscriptId: manuscriptId ?? '',
        migrated: [],
        skippedCount,
      };
    }

    if (!manuscriptId) {
      const mTitle = options?.manuscriptTitle?.trim() || 'Migrated Study Boards';
      const ms = repo.create(mTitle, 'research');
      manuscriptId = ms.id;
      state.manuscriptId = manuscriptId;
    }

    const migratedReports: BoardMigrationItemReport[] = [];

    for (const boardId of pendingIds) {
      const board = this.boardStore.get(boardId) as MigratedBoardInput | null;
      if (!board) continue;

      const docTitle = board.title?.trim() || options?.untitledLabel || 'Untitled';
      const doc = repo.createDocument(manuscriptId, docTitle, null);
      const { snapshot, report } = mapBoardToEdgelessSnapshot(board, {
        documentId: doc.id,
        dir: options?.dir,
        untitledLabel: options?.untitledLabel,
      });

      repo.save({
        id: doc.id,
        snapshot,
        primary_mode: 'edgeless',
      });

      state.migrated[board.id] = {
        documentId: doc.id,
        manuscriptId,
        boardTitle: docTitle,
        migratedAt: new Date().toISOString(),
        unmappedCount: report.unmapped.length,
      };

      migratedReports.push({
        boardId: board.id,
        boardTitle: docTitle,
        documentId: doc.id,
        ...report,
      });
    }

    this.writeState(state);

    return {
      manuscriptId,
      migrated: migratedReports,
      skippedCount,
    };
  }
}
