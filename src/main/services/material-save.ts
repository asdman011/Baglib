import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Database } from 'better-sqlite3';
import { parseMaterialHistory } from './knowledge-history';
import { publishPdfOutput } from './pdf-editor/publication';
import { isSignedPdf } from './pdf-editor/signed';
import { fileSha256 } from './pdf-editor/source';
import { BACKUP_RETENTION_MS, EMBED_OCR_ON_SAVE_KEY, additionsKey, collectAdditions, filterForExport, ocrEmbedPendingKey, ocrEmbeddedPagesKey, type AdditionsPayload, type CommentRow, type ExportOptions, type MarkRow, type MaterialSaveStatus } from '../../shared/material-save';
import { ocrPageIndexKey, ocrPageStorageKey } from '../../shared/utils/ocr-overlay-layout';
import type { OcrPageResult } from '../../shared/types/ocr';

/**
 * ADR-012: writes BagLib's additions into a library PDF on the user's save policy, keeping exactly one emergency
 * copy per file: the file as it was before the latest successful write.
 */
export interface MaterialSaveEnvironment {
  db: Database;
  python: () => string | null;          // the PDF engine's Python, or null when it is not installed
  helper: string;                       // assets/pdf-editor/baglib_marks.py
  staging: string;                      // working folder for one save at a time (emptied after each)
  backupFolder: () => string;           // the user's emergency-copy folder
  now?: () => Date;
}
interface StateRow { source_id: string; file_sha256: string | null; written_digest: string | null; last_saved_at: string | null; backup_path: string | null; backup_expires_at: string | null; incident: MaterialSaveStatus['incident']; incident_at: string | null; redo_json: string | null }
export interface SaveResult { written: boolean; reason?: 'nothing-pending' | 'signed'; externalChange?: boolean; sha256?: string; ocrEmbedded?: number }

const run = (python: string, args: string[]) => new Promise<string>((resolve, reject) => {
  execFile(python, ['-I', ...args], { windowsHide: true, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
    if (error) reject(new Error(`pdf-helper-failed: ${String(stderr || error.message).slice(-400)}`)); else resolve(stdout);
  });
});
const digest = (text: string) => createHash('sha256').update(text).digest('hex');

export class MaterialSaveService {
  private readonly locks = new Set<string>();
  private readonly statusInFlight = new Map<string, Promise<MaterialSaveStatus>>();
  private engineChecked: Promise<boolean> | null = null;
  constructor(private readonly env: MaterialSaveEnvironment) {}
  private now() { return this.env.now?.() ?? new Date(); }

  /** The Source that owns a library book's PDF file (Work → Edition → Source). */
  file(workId: string): { sourceId: string; path: string } | null {
    const row = this.env.db.prepare(`SELECT s.id AS sourceId, fsd.file_path AS path FROM edition e JOIN source s ON s.edition_id = e.id
      JOIN file_source_detail fsd ON fsd.source_id = s.id WHERE e.work_id = ? AND fsd.file_path IS NOT NULL AND lower(fsd.file_path) LIKE '%.pdf' LIMIT 1`).get(workId) as { sourceId: string; path: string } | undefined;
    return row && existsSync(row.path) ? row : null;
  }

  /** The Source that owns a library book's file (Work → Edition → Source), PDF, EPUB, or other format. */
  materialSource(workId: string): { sourceId: string; path: string } | null {
    // Always preserve PDF file precedence so existing PDF save/redo states are never hijacked
    const pdf = this.file(workId);
    if (pdf) return pdf;

    // Otherwise, check for any other valid format (e.g. EPUB), deterministically ordered
    const row = this.env.db.prepare(`SELECT s.id AS sourceId, fsd.file_path AS path FROM edition e JOIN source s ON s.edition_id = e.id
      JOIN file_source_detail fsd ON fsd.source_id = s.id WHERE e.work_id = ? AND fsd.file_path IS NOT NULL
      ORDER BY s.id ASC LIMIT 1`).get(workId) as { sourceId: string; path: string } | undefined;
    return row && existsSync(row.path) ? row : null;
  }

  additions(workId: string): AdditionsPayload {
    const rows = this.env.db.prepare(`SELECT k.id, CASE WHEN k.knowledge_type='study_note' THEN 'note' ELSE k.knowledge_type END AS type, COALESCE(k.location,'') AS location, k.created_at AS createdAt, k.updated_at AS updatedAt,
        hd.color, COALESCE(hd.quoted_text, qd2.quoted_text) AS quote, COALESCE(nd.content, snd.content) AS note, qd.question_text AS question, bd.label
      FROM knowledge k LEFT JOIN highlight_detail hd ON hd.knowledge_id = k.id LEFT JOIN quote_detail qd2 ON qd2.knowledge_id = k.id
      LEFT JOIN study_note_detail snd ON snd.knowledge_id = k.id LEFT JOIN note_detail nd ON nd.knowledge_id = k.id LEFT JOIN question_detail qd ON qd.knowledge_id = k.id LEFT JOIN bookmark_detail bd ON bd.knowledge_id = k.id
      WHERE k.work_id = ? AND k.deleted_at IS NULL AND k.knowledge_type IN ('highlight','note','question','bookmark','quote','study_note')`).all(workId) as MarkRow[];
    const comments = rows.length ? this.env.db.prepare(`SELECT c.knowledge_id AS knowledgeId, c.parent_comment_id AS parentId, c.content, c.created_at AS createdAt, c.updated_at AS updatedAt, c.resolved_at AS resolvedAt
      FROM comment c JOIN knowledge k ON k.id = c.knowledge_id WHERE k.work_id = ? AND k.deleted_at IS NULL`).all(workId) as CommentRow[] : [];
    return collectAdditions(rows, comments);
  }

  private state(sourceId: string): StateRow | undefined {
    return this.env.db.prepare('SELECT * FROM material_save_state WHERE source_id = ?').get(sourceId) as StateRow | undefined;
  }
  private upsert(sourceId: string, fields: Partial<Omit<StateRow, 'source_id'>>) {
    const current = this.state(sourceId);
    const next = { file_sha256: null, written_digest: null, last_saved_at: null, backup_path: null, backup_expires_at: null, incident: null, incident_at: null, redo_json: null, ...current, ...fields };
    if ('incident' in fields) next.incident_at = fields.incident ? (current?.incident === fields.incident ? current.incident_at : this.now().toISOString()) : null;
    this.env.db.prepare(`INSERT INTO material_save_state(source_id,file_sha256,written_digest,last_saved_at,backup_path,backup_expires_at,incident,incident_at,redo_json,updated_at)
      VALUES(@source_id,@file_sha256,@written_digest,@last_saved_at,@backup_path,@backup_expires_at,@incident,@incident_at,@redo_json,@updated_at)
      ON CONFLICT(source_id) DO UPDATE SET file_sha256=excluded.file_sha256,written_digest=excluded.written_digest,last_saved_at=excluded.last_saved_at,backup_path=excluded.backup_path,
        backup_expires_at=excluded.backup_expires_at,incident=excluded.incident,incident_at=excluded.incident_at,redo_json=excluded.redo_json,updated_at=excluded.updated_at`)
      .run({ ...next, source_id: sourceId, updated_at: this.now().toISOString() });
  }

  async writable(): Promise<boolean> {
    const python = this.env.python();
    if (!python || !existsSync(python) || !existsSync(this.env.helper)) return false;
    this.engineChecked ??= run(python, ['-c', 'import pikepdf']).then(() => true, () => { this.engineChecked = null; return false; });
    return this.engineChecked;
  }

  private readSetting<T>(key: string, fallback: T): T {
    const row = this.env.db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined;
    if (!row) return fallback;
    try { return JSON.parse(row.value) as T; } catch { return row.value as unknown as T; }
  }
  private writeSetting(key: string, value: unknown): void {
    this.env.db.prepare(`INSERT INTO app_settings(key, value, updated_at) VALUES(?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).run(key, JSON.stringify(value));
  }
  private availableOcrPageNumbers(workId: string, sourceId: string): number[] {
    const pages = new Set<number>();
    for (const scope of [sourceId, `book:${workId}`]) {
      const list = this.readSetting<unknown>(ocrPageIndexKey(scope), []);
      if (Array.isArray(list)) {
        for (const n of list) if (typeof n === 'number' && Number.isInteger(n) && n >= 1) pages.add(n);
      }
    }
    return [...pages].sort((a, b) => a - b);
  }
  private readOcrPage(workId: string, sourceId: string, pageNumber: number): OcrPageResult | null {
    for (const scope of [sourceId, `book:${workId}`]) {
      const saved = this.readSetting<unknown>(ocrPageStorageKey(scope, pageNumber), null);
      if (saved && typeof saved === 'object' && typeof (saved as OcrPageResult).text === 'string') {
        return saved as OcrPageResult;
      }
    }
    return null;
  }
  private pendingOcrPages(workId: string, sourceId: string): OcrPageResult[] {
    const queuedRaw = this.readSetting<unknown>(ocrEmbedPendingKey(sourceId), []);
    const queued = new Set(Array.isArray(queuedRaw) ? queuedRaw.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1) : []);
    const autoEmbed = this.readSetting<unknown>(EMBED_OCR_ON_SAVE_KEY, false) === true;
    if (autoEmbed) {
      const embeddedRaw = this.readSetting<unknown>(ocrEmbeddedPagesKey(sourceId), []);
      const embedded = new Set(Array.isArray(embeddedRaw) ? embeddedRaw.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1) : []);
      for (const p of this.availableOcrPageNumbers(workId, sourceId)) {
        if (!embedded.has(p)) queued.add(p);
      }
    }
    const results: OcrPageResult[] = [];
    for (const pageNum of [...queued].sort((a, b) => a - b)) {
      const page = this.readOcrPage(workId, sourceId, pageNum);
      if (page && (page.words?.length > 0 || page.lines?.length > 0)) results.push(page);
    }
    return results;
  }

  /** Queues OCR'd pages for invisible text-layer embedding on the next ADR-012 save (does not touch the PDF file yet). */
  queueOcrEmbed(workId: string, pages?: number[]): { queuedPages: number[] } {
    const file = this.file(workId);
    if (!file) throw new Error('unsupported');
    const available = this.availableOcrPageNumbers(workId, file.sourceId);
    const filter = pages && pages.length ? new Set(pages.filter(p => Number.isInteger(p) && p >= 1)) : null;
    const target = available.filter(p => !filter || filter.has(p));
    const existingRaw = this.readSetting<unknown>(ocrEmbedPendingKey(file.sourceId), []);
    const merged = new Set<number>(Array.isArray(existingRaw) ? existingRaw.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1) : []);
    for (const p of target) merged.add(p);
    const queuedPages = [...merged].sort((a, b) => a - b);
    this.writeSetting(ocrEmbedPendingKey(file.sourceId), queuedPages);
    return { queuedPages };
  }

  status(workId: string): Promise<MaterialSaveStatus> {
    const existing = this.statusInFlight.get(workId);
    if (existing) return existing;
    const task = this.computeStatus(workId).finally(() => {
      if (this.statusInFlight.get(workId) === task) this.statusInFlight.delete(workId);
    });
    this.statusInFlight.set(workId, task);
    return task;
  }

  private async computeStatus(workId: string): Promise<MaterialSaveStatus> {
    const file = this.file(workId);
    if (!file) return { supported: false, writable: false, pending: false, lastSavedAt: null, incident: null, backup: null };
    const state = this.state(file.sourceId);
    const payload = this.additions(workId);
    const pendingOcr = this.pendingOcrPages(workId, file.sourceId).length > 0;
    // A file BagLib never wrote has nothing pending until there is something to write.
    const pending = pendingOcr || (state?.written_digest ? digest(additionsKey(payload)) !== state.written_digest : payload.items.length + payload.bookmarks.length > 0);
    const [writable, signed] = await Promise.all([this.writable(), isSignedPdf(file.path)]);
    return {
      supported: true, writable, signed, pending, lastSavedAt: state?.last_saved_at ?? null, incident: state?.incident ?? null,
      backup: state?.backup_path && existsSync(state.backup_path) ? { path: state.backup_path, expiresAt: state.backup_expires_at } : null,
    };
  }

  private async withLock<T>(key: string, action: () => Promise<T>): Promise<T> {
    if (this.locks.has(key)) throw new Error('busy');
    this.locks.add(key);
    try { return await action(); } finally { this.locks.delete(key); }
  }
  private emergencyPath(sourceId: string) { return path.join(this.env.backupFolder(), `${sourceId}.emergency.pdf`); }
  private nextPath(sourceId: string) { return path.join(this.env.backupFolder(), `${sourceId}.emergency.next.pdf`); }

  /**
   * Publishes `staged` over the file, rotating the one emergency copy so it ends up holding the file as it was just
   * before this write. If publication fails the old emergency copy is untouched. Returns the new file's hash.
   */
  private async publishWithEmergency(sourceId: string, target: string, staged: string, currentSha: string): Promise<string> {
    const stagedSha = await fileSha256(staged);
    await mkdir(this.env.backupFolder(), { recursive: true });
    const next = this.nextPath(sourceId);
    await rm(next, { force: true });
    await copyFile(target, next);
    if (await fileSha256(next) !== currentSha) { await rm(next, { force: true }); throw new Error('source-changed'); }
    try {
      await publishPdfOutput({ staged, target, stagedSha256: stagedSha, expectedTargetSha256: currentSha, backup: false });
    } catch (error) { await rm(next, { force: true }); throw error; }
    await rename(next, this.emergencyPath(sourceId));
    return stagedSha;
  }

  private async stage(python: string, source: string, payload: AdditionsPayload): Promise<{ output: string; ocrEmbedded: number; covered: number; cleanup: () => Promise<void> }> {
    await mkdir(this.env.staging, { recursive: true });
    const id = randomUUID();
    const input = path.join(this.env.staging, `${id}.json`), output = path.join(this.env.staging, `${id}.pdf`);
    await writeFile(input, JSON.stringify(payload), { flag: 'wx' });
    const cleanup = async () => { await rm(input, { force: true }); await rm(output, { force: true }); };
    try {
      const result = JSON.parse(await run(python, [this.env.helper, 'write', source, output, input])) as { written: number; bookmarks: number; ocrEmbedded?: number; covered?: number };
      // Validate before anything is published: the output opens, has the same pages, and holds what was written.
      const check = JSON.parse(await run(python, [this.env.helper, 'inspect', output])) as { pages: number; owned: number; ownedOutline: number };
      const before = JSON.parse(await run(python, [this.env.helper, 'inspect', source])) as { pages: number; outside: number };
      if (check.pages !== before.pages || check.owned < result.written || check.ownedOutline !== result.bookmarks) throw new Error('corrupt-output');
      // KEY-639: a copy that should hide women but did not draw every patch is never published.
      const wanted = (payload.covers ?? []).reduce((sum, cover) => sum + cover.boxes.length, 0);
      if ((result.covered ?? 0) < wanted) throw new Error('corrupt-output');
      return { output, ocrEmbedded: result.ocrEmbedded ?? 0, covered: result.covered ?? 0, cleanup };
    } catch (error) { await cleanup(); throw error; }
  }

  /** Writes the material's BagLib additions into its PDF now (Ctrl+S, Save, or the save policy). */
  async save(workId: string, options: { force?: boolean } = {}): Promise<SaveResult> {
    const file = this.file(workId);
    if (!file) throw new Error('unsupported');
    const python = this.env.python();
    if (!python || !await this.writable()) throw new Error('engine-missing');
    return this.withLock(file.sourceId, async () => {
      const state = this.state(file.sourceId);
      if (state?.incident) throw new Error('incident');
      const payload = this.additions(workId);
      const ocrPages = this.pendingOcrPages(workId, file.sourceId);
      const key = digest(additionsKey(payload));
      if (!options.force && state?.written_digest === key && ocrPages.length === 0) return { written: false, reason: 'nothing-pending' as const };
      if (!state?.written_digest && !payload.items.length && !payload.bookmarks.length && ocrPages.length === 0) return { written: false, reason: 'nothing-pending' as const };
      // Rewriting a signed file would make its signature invalid, so the marks stay in BagLib.
      if (await isSignedPdf(file.path)) return { written: false, reason: 'signed' as const };
      const currentSha = await fileSha256(file.path);
      const externalChange = !!state?.file_sha256 && state.file_sha256 !== currentSha;
      let staged: Awaited<ReturnType<MaterialSaveService['stage']>>;
      try { staged = await this.stage(python, file.path, ocrPages.length ? { ...payload, ocrPages } : payload); }
      catch (error) {
        // The working file cannot be read as a PDF: keep the emergency copy until the user resolves it.
        if (/pdf-helper-failed/u.test(String((error as Error).message)) && !await run(python, [this.env.helper, 'inspect', file.path]).then(() => true, () => false)) {
          this.upsert(file.sourceId, { incident: 'corrupt' });
          throw new Error('incident');
        }
        throw error;
      }
      try {
        const sha256 = await this.publishWithEmergency(file.sourceId, file.path, staged.output, currentSha);
        const now = this.now();
        this.upsert(file.sourceId, { file_sha256: sha256, written_digest: key, last_saved_at: now.toISOString(), backup_path: this.emergencyPath(file.sourceId), backup_expires_at: new Date(now.getTime() + BACKUP_RETENTION_MS).toISOString(), incident: null });
        if (ocrPages.length > 0) {
          this.writeSetting(ocrEmbedPendingKey(file.sourceId), []);
          const embeddedRaw = this.readSetting<unknown>(ocrEmbeddedPagesKey(file.sourceId), []);
          const embedded = new Set<number>(Array.isArray(embeddedRaw) ? embeddedRaw.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1) : []);
          for (const page of ocrPages) embedded.add(page.pageNumber);
          this.writeSetting(ocrEmbeddedPagesKey(file.sourceId), [...embedded].sort((a, b) => a - b));
        }
        return { written: true, externalChange, sha256, ocrEmbedded: staged.ocrEmbedded };
      } finally { await staged.cleanup(); }
    });
  }

  /**
   * Full-file operations (OCR, compression, page edits, version restore) publish through here so they share the one
   * emergency copy instead of leaving a restore point each time.
   */
  async publishFileChange(workId: string | null, target: string, staged: string, expectedSha: string): Promise<string> {
    const sourceId = (workId && this.file(workId)?.sourceId) || this.sourceByPath(target);
    if (!sourceId) return (await publishPdfOutput({ staged, target, stagedSha256: await fileSha256(staged), expectedTargetSha256: expectedSha, backup: false })).sha256;
    return this.withLock(sourceId, async () => {
      const state = this.state(sourceId);
      if (state?.incident) throw new Error('incident');
      const sha256 = await this.publishWithEmergency(sourceId, target, staged, expectedSha);
      const now = this.now();
      // The file changed under BagLib's additions: they are pending again until the next save writes them.
      this.upsert(sourceId, { file_sha256: sha256, written_digest: null, last_saved_at: now.toISOString(), backup_path: this.emergencyPath(sourceId), backup_expires_at: new Date(now.getTime() + BACKUP_RETENTION_MS).toISOString() });
      return sha256;
    });
  }
  private sourceByPath(target: string): string | null {
    const rows = this.env.db.prepare('SELECT source_id AS id, file_path AS path FROM file_source_detail WHERE file_path IS NOT NULL').all() as { id: string; path: string }[];
    const key = (value: string) => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
    return rows.find(row => key(row.path) === key(target))?.id ?? null;
  }

  /**
   * KEY-605: library books whose PDF does not yet hold all of its BagLib marks (manual mode, an interval not yet
   * reached, or a book closed without saving). "Export my data" gives these a fresh copy with every mark instead of
   * copying the file as it is; the working file itself is not written, so "Manual only" is respected.
   */
  worksWithUnsavedMarks(): { workId: string; path: string }[] {
    const rows = this.env.db.prepare(`SELECT DISTINCT e.work_id AS workId FROM edition e JOIN source s ON s.edition_id = e.id
      JOIN file_source_detail fsd ON fsd.source_id = s.id WHERE fsd.file_path IS NOT NULL AND lower(fsd.file_path) LIKE '%.pdf'`).all() as { workId: string }[];
    const result: { workId: string; path: string }[] = [];
    for (const { workId } of rows) {
      const file = this.file(workId);
      if (!file) continue;
      const payload = this.additions(workId);
      const state = this.state(file.sourceId);
      const pending = state?.written_digest ? digest(additionsKey(payload)) !== state.written_digest : payload.items.length + payload.bookmarks.length > 0;
      if (pending) result.push({ workId, path: file.path });
    }
    return result;
  }

  /** An exported copy with only the chosen BagLib additions; the working file and the database are not changed. */
  async exportCopy(workId: string, options: ExportOptions, destination: string): Promise<{ items: number; bookmarks: number; covered: number }> {
    const file = this.file(workId);
    if (!file) throw new Error('unsupported');
    const python = this.env.python();
    if (!python || !await this.writable()) throw new Error('engine-missing');
    const payload = filterForExport(this.additions(workId), options);
    const staged = await this.stage(python, file.path, payload);
    try {
      await publishPdfOutput({ staged: staged.output, target: destination, stagedSha256: await fileSha256(staged.output), ...(existsSync(destination) ? { expectedTargetSha256: await fileSha256(destination) } : {}), backup: false });
      return { items: payload.items.length, bookmarks: payload.bookmarks.length, covered: staged.covered };
    } finally { await staged.cleanup(); }
  }

  /** Puts the emergency copy back as the working file. The replaced file becomes the emergency copy, so this can be reversed. */
  async restoreEmergency(workId: string): Promise<void> {
    const file = this.file(workId);
    if (!file) throw new Error('unsupported');
    await this.withLock(file.sourceId, async () => {
      const copy = this.state(file.sourceId)?.backup_path;
      if (!copy || !existsSync(copy)) throw new Error('no-backup');
      const held = path.join(this.env.staging, `${randomUUID()}.pdf`);
      await mkdir(this.env.staging, { recursive: true });
      await copyFile(copy, held);
      try {
        const sha256 = await this.publishWithEmergency(file.sourceId, file.path, held, await fileSha256(file.path));
        const now = this.now();
        this.upsert(file.sourceId, { file_sha256: sha256, written_digest: null, incident: null, last_saved_at: now.toISOString(), backup_expires_at: new Date(now.getTime() + BACKUP_RETENTION_MS).toISOString() });
      } finally { await rm(held, { force: true }); }
    });
  }

  /** The user keeps the current file as it is; the recovery copy then follows the normal 24-hour expiry. */
  resolveIncident(workId: string): void {
    const file = this.file(workId);
    if (!file) throw new Error('unsupported');
    const now = this.now();
    this.upsert(file.sourceId, { incident: null, backup_expires_at: new Date(now.getTime() + BACKUP_RETENTION_MS).toISOString() });
  }

  /**
   * At launch: a `.next` copy left behind means a save stopped between publishing and rotating. If the file still has
   * the `.next` bytes, nothing was published and `.next` is simply removed; otherwise the rotation is completed. Either
   * way an incident is recorded so the user is told and the copy is kept until they resolve it.
   */
  async recoverInterrupted(): Promise<number> {
    const folder = this.env.backupFolder();
    let found = 0;
    for (const name of await readdir(folder).catch(() => [] as string[])) {
      const match = /^(.+)\.emergency\.next\.pdf$/u.exec(name);
      if (!match) continue;
      const sourceId = match[1], next = path.join(folder, name);
      const row = this.env.db.prepare('SELECT file_path AS path FROM file_source_detail WHERE source_id = ?').get(sourceId) as { path: string } | undefined;
      if (!row || !existsSync(row.path)) continue;
      found++;
      if (await fileSha256(row.path) === await fileSha256(next)) await unlink(next);
      else await rename(next, this.emergencyPath(sourceId));
      this.upsert(sourceId, { incident: 'interrupted', backup_path: this.emergencyPath(sourceId) });
    }
    return found;
  }

  /** Removes emergency copies 24 hours after the last successful save, except those of unresolved incidents. */
  async cleanupExpired(): Promise<number> {
    const now = this.now().toISOString();
    const rows = this.env.db.prepare('SELECT source_id, backup_path FROM material_save_state WHERE backup_path IS NOT NULL AND incident IS NULL AND backup_expires_at IS NOT NULL AND backup_expires_at <= ?').all(now) as { source_id: string; backup_path: string }[];
    for (const row of rows) {
      await rm(row.backup_path, { force: true });
      this.env.db.prepare('UPDATE material_save_state SET backup_path = NULL, backup_expires_at = NULL, updated_at = ? WHERE source_id = ?').run(now, row.source_id);
    }
    return rows.length;
  }

  /** Leftovers of a stopped save in the staging folder (never a version collection): removed at launch. */
  async clearStaging(): Promise<void> {
    for (const name of await readdir(this.env.staging).catch(() => [] as string[])) {
      const file = path.join(this.env.staging, name);
      if ((await stat(file).catch(() => null))?.isFile()) await rm(file, { force: true });
    }
  }

  redoStack(workId: string): string[] {
    const file = this.materialSource(workId);
    const raw = file ? this.state(file.sourceId)?.redo_json : this.readSetting<string | null>(`mark.history.state.v1:${workId}`, null);
    return parseMaterialHistory(raw).redo;
  }
  discardedBatches(workId: string): string[] {
    const file = this.materialSource(workId);
    const raw = file ? this.state(file.sourceId)?.redo_json : this.readSetting<string | null>(`mark.history.state.v1:${workId}`, null);
    return parseMaterialHistory(raw).discarded;
  }
  setRedoStack(workId: string, stack: string[]): void {
    const payload = JSON.stringify({ redo: stack, discarded: this.discardedBatches(workId) });
    const file = this.materialSource(workId);
    if (file) this.upsert(file.sourceId, { redo_json: payload });
    else this.writeSetting(`mark.history.state.v1:${workId}`, payload);
  }
}
