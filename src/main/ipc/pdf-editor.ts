import { app, BrowserWindow, clipboard, dialog, ipcMain, safeStorage, shell, type IpcMainInvokeEvent } from 'electron';
import { PICTURE_TYPES } from '../../shared/note-pictures';
import { isSignedPdf } from '../services/pdf-editor/signed';
import fs from 'node:fs';
import { copyFile, mkdir, readFile, writeFile, unlink, stat, utimes } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { readerAssetUrl } from '../../shared/utils/reader-asset-url';
import { getDatabase } from '../database/connection';
import { PdfEditorJobs } from '../services/pdf-editor/jobs';
import { runPdfWorker } from '../services/pdf-editor/process';
import { publishPdfOutput } from '../services/pdf-editor/publication';

import { pdfCapabilities, type PdfError, type PdfResult } from '../../shared/types/pdf-editor';
import { proposePdfSaveFilename, sanitizeProposedFilename } from '../../shared/pdf-filename';
import { registerPdfCloudIpc } from './pdf-cloud';
import { registerPdfCollaborationIpc } from './pdf-collaboration';
import { pdfEngineTools } from '../services/pdf-editor/tools';
import { PdfViewCache } from '../services/pdf-editor/view-cache';
import { deletePdfVersion, listPdfVersions, versionFile } from '../services/pdf-editor/versions';
import { materialSave, runMaterialSaveTask } from './material-save';
import { pdfViewOptimizer } from '../services/pdf-editor/view-cache-runtime';
import { stirlingInspection, type PdfEngineTools } from '../services/pdf-editor/python';
import { runStirlingPdf, defaultStirlingSidecar, resolveStirlingEndpoint } from '../services/pdf-editor/stirling';
import { SqliteWorkRepository } from '../database/repositories/work.repository';
import type { PdfJob, PdfSaveRequest } from '../../shared/types/pdf-editor';
import { PdfAudit } from '../services/pdf-editor/audit';
import { runAccessibilityCheck, fixAccessibilityMetadata, saveAccessibilityFix } from '../services/pdf-editor/accessibility';
import { settingsRepository } from '../database/repositories/settings.repository';
import {
  stirlingProcessor,
  type StirlingPipeline,
  type StirlingGovernancePolicies,
  type WatchedFolderSource,
  exportPipelineAutomateJson,
  exportPipelineFolderScanJson,
  importPipelineJson,
  stagedResults,
} from '../services/pdf-editor/processor';

function isStirlingConfigured(tools: PdfEngineTools): boolean {
  return Boolean(tools.stirlingUrl || (tools.java && tools.stirlingJar && fs.existsSync(tools.java) && fs.existsSync(tools.stirlingJar)));
}

let lifecycleHooksRegistered = false;
const viewCaches = new Set<PdfViewCache>();
export async function shutdownPdfViewCaches(): Promise<void> {
  await Promise.allSettled([...viewCaches].map(cache => cache.dispose()));
  viewCaches.clear();
}

export function registerPdfEditorIpc(options: { viewCacheDirectory?: string } = {}): void {
  let jobs: PdfEditorJobs | undefined;
  const owners = new Set<number>();
  const viewCache = new PdfViewCache(options.viewCacheDirectory || path.join(app.isPackaged ? app.getPath('userData') : path.join(app.getAppPath(), '.baglib-data'), 'cache', 'pdf-view'), async (...args) => {
    const tools = pdfEngineTools();
    await pdfViewOptimizer(tools.python, path.join(path.dirname(tools.script), 'view_cache.py'))(...args);
  }, { optimizeDelayMs: options.viewCacheDirectory ? 0 : 20_000, onChanged: (ownerId, id) => {
    const window = BrowserWindow.getAllWindows().find(candidate => candidate.webContents.id === ownerId);
    if (window && !window.isDestroyed()) window.webContents.send('pdf-editor:view-source-changed', id);
  } });
  viewCaches.add(viewCache);

  if (!lifecycleHooksRegistered) {
    lifecycleHooksRegistered = true;
    defaultStirlingSidecar.onStatusChange(info => {
      for (const win of BrowserWindow.getAllWindows()) {
        try {
          if (!win.isDestroyed()) {
            win.webContents.send('pdf-editor:engine-status-changed', info);
          }
        } catch { /* ignore */ }
      }
    });
    const cleanup = () => { void defaultStirlingSidecar.stop(); };
    app.once('will-quit', cleanup);
    process.once('SIGINT', cleanup);
    process.once('SIGTERM', cleanup);
  }

  const controller = () => jobs ||= new PdfEditorJobs(getDatabase(), path.join(app.getPath('userData'), 'pdf-editor', 'jobs'), async (input, signal, progress) => {
    const tools = pdfEngineTools();
    const useStirling = isStirlingConfigured(tools);
    if (!useStirling) return runPdfWorker(input, signal, progress);
    const audit = new PdfAudit(settingsRepository, safeStorage);
    if (['sign', 'prepare-signature'].includes(input.operation) && !audit.verify().valid) throw new Error('invalid-output');
    const result = await runStirlingPdf(tools, input, signal, progress);
    if (input.operation === 'sign' || input.operation === 'prepare-signature' || input.operation === 'verify-signatures') {
      const signature = input.operation === 'sign' || input.operation === 'prepare-signature' ? result.signature : result;
      const record = signature as { status?: string; signatures?: { fingerprint?: string; subject?: string }[] };
      getDatabase().transaction(() => audit.append({ operation: input.operation, sourceHash: input.expectedHash, outputHash: result.outputs?.[0]?.sha256 || input.expectedHash, status: record.status || 'Draft', certificateFingerprint: record.signatures?.at(-1)?.fingerprint, signer: record.signatures?.at(-1)?.subject }))();
    }
    return input.operation === 'inspect' ? stirlingInspection(result) : result;
  });
  const owner = (event: IpcMainInvokeEvent) => {
    const url = new URL(event.sender.getURL());
    if (event.senderFrame !== event.sender.mainFrame || !(url.protocol === 'file:' || url.protocol === 'app:' && url.hostname === '-' || url.origin === 'http://localhost:3000')) throw new Error('permission-denied');
    if (!owners.has(event.sender.id)) {
      const id = event.sender.id; owners.add(id);
      event.sender.once('destroyed', () => { owners.delete(id); viewCache.closeOwner(id); void jobs?.closeOwner(id); });
    }
    return event.sender.id;
  };
  const result = async <T>(event: IpcMainInvokeEvent, run: (owner: number) => Promise<T> | T): Promise<PdfResult<T>> => {
    try { const id = owner(event); return { ok: true, data: await runMaterialSaveTask(() => run(id)) }; }
    catch (error) {
      const code = (error as Error).message;
      return { ok: false, error: (['invalid-request', 'invalid-source', 'source-required', 'source-changed', 'encrypted', 'permission-denied', 'unsupported', 'busy', 'cancelled', 'engine-missing', 'signed-document-locked', 'owner-password-required', 'invalid-output', 'no-output', 'no-tables', 'no-text', 'no-bookmarks', 'redaction-unverified', 'certificate-invalid', 'no-redactions', 'no-pictures', 'words-not-found', 'no-title', 'certificate-password', 'password-characters', 'document-too-large'].includes(code) ? code : 'storage') as PdfError };
    }
  };
  ipcMain.handle('pdf-editor:engine-status', event => result(event, () => ({ ...defaultStirlingSidecar.getStatus(), configured: isStirlingConfigured(pdfEngineTools()) })));
  ipcMain.handle('pdf-editor:warm-engine', event => result(event, () => {
    void resolveStirlingEndpoint(pdfEngineTools()).catch(error => console.warn('[baglib:pdf] Engine warm-up unavailable:', (error as Error).message));
    return null;
  }));
  ipcMain.handle('pdf-editor:view-source', (event, input) => result(event, ownerId => {
    if (!input || typeof input.path !== 'string' || input.path.length > 32768 || !path.isAbsolute(input.path) || input.id !== undefined && (typeof input.id !== 'string' || input.id.length > 100)) throw new Error('invalid-request');
    return viewCache.acquire(ownerId, input.path, input.id, input.page);
  }));
  ipcMain.handle('pdf-editor:evict-view-source', (event, id) => result(event, async ownerId => {
    if (typeof id !== 'string' || id.length > 100) throw new Error('invalid-request');
    await viewCache.evict(ownerId, id); return null;
  }));
  ipcMain.handle('pdf-editor:save-view-preview', (event, id, page, preview) => result(event, async ownerId => {
    if (typeof id !== 'string' || id.length > 100 || !preview || typeof preview !== 'object') throw new Error('invalid-request');
    await viewCache.savePreview(ownerId, id, page, preview); return null;
  }));
  ipcMain.handle('pdf-editor:release-view-source', (event, id) => result(event, ownerId => {
    if (typeof id !== 'string' || id.length > 100) throw new Error('invalid-request');
    viewCache.release(ownerId, id); return null;
  }));
  ipcMain.handle('pdf-editor:capabilities', async event => {
    owner(event); const tools = pdfEngineTools();
    const hasStirling = isStirlingConfigured(tools);
    if (!hasStirling) return pdfCapabilities();
    try {
      const featureSet = new Set<string>(['review', 'summarize']);
      const stirlingResult = await runStirlingPdf(tools, { filename: '', output: path.join(app.getPath('temp'), 'capabilities.json'), operation: 'capabilities', language: 'en', expectedHash: '' }, new AbortController().signal, () => {}).catch(() => ({ features: [] }));
      if (Array.isArray(stirlingResult.features)) for (const f of stirlingResult.features) if (typeof f === 'string') featureSet.add(f);
      return pdfCapabilities([...featureSet]);
    } catch { return pdfCapabilities(); }
  });
  registerPdfCloudIpc(controller, owner);
  registerPdfCollaborationIpc(controller, owner);
  ipcMain.handle('pdf-editor:audit', event => result(event, () => new PdfAudit(settingsRepository, safeStorage).verify()));
  ipcMain.handle('pdf-editor:open', (event, input) => result(event, owner => controller().open(owner, input?.workId, input?.sourceId)));
  ipcMain.handle('pdf-editor:sources', (event, workId) => result(event, () => {
    if (typeof workId !== 'string' || !/^[\w-]{1,180}$/u.test(workId)) throw new Error('invalid-request');
    const rows = getDatabase().prepare(`SELECT s.id, f.file_path filename FROM edition e JOIN source s ON s.edition_id=e.id JOIN file_source_detail f ON f.source_id=s.id WHERE e.work_id=? AND upper(f.file_format)='PDF' ORDER BY e.id,s.id`).all(workId) as { id: string; filename: string }[];
    return rows.map(row => ({ id: row.id, filename: path.basename(row.filename) }));
  }));
  ipcMain.handle('pdf-editor:start', (event, input) => result(event, owner => controller().start(owner, input)));
  const withPreview = async (owner: number, job: PdfJob) => {
    if (job.state === 'completed' && job.outputs?.length === 1 && job.outputs[0].format === 'pdf') job.previewUrl = readerAssetUrl((await controller().output(owner, job.id)).filename);
    return job;
  };
  ipcMain.handle('pdf-editor:status', (event, id) => result(event, owner => withPreview(owner, controller().status(owner, id))));
  ipcMain.handle('pdf-editor:undo-change', (event, id) => result(event, async owner => {
    const before = controller().undoChange(owner, id);
    return before && withPreview(owner, before);
  }));
  ipcMain.handle('pdf-editor:cancel', (event, id) => result(event, owner => { controller().cancel(owner, id); return null; }));
  ipcMain.handle('pdf-editor:close', (event, id) => result(event, async owner => { await controller().close(owner, id); return null; }));
  ipcMain.handle('pdf-editor:blank-session', event => result(event, owner => controller().blank(owner)));
  ipcMain.handle('pdf-editor:choose-source', event => result(event, async owner => {
    const selection = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    return selection.canceled || !selection.filePaths[0] ? null : controller().openPath(owner, selection.filePaths[0]);
  }));
  ipcMain.handle('pdf-editor:choose-asset', (event, kind) => result(event, async owner => {
    const extensions = kind === 'image' ? ['png', 'jpg', 'jpeg', 'webp', 'tiff', 'bmp'] : kind === 'certificate' ? ['p12', 'pfx'] : kind === 'trust-root' ? ['pem', 'crt', 'cer'] : null;
    if (!extensions) throw new Error('invalid-request');
    const selection = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: extensions.join(', '), extensions }] });
    return selection.canceled || !selection.filePaths[0] ? null : controller().asset(owner, selection.filePaths[0], kind);
  }));
  ipcMain.handle('pdf-editor:choose-tool-files', (event, extensions, multiple) => result(event, async () => {
    if (!Array.isArray(extensions) || !extensions.length || extensions.some(item => typeof item !== 'string' || !/^[a-z0-9]{1,8}$/u.test(item))) throw new Error('invalid-request');
    const selection = await dialog.showOpenDialog({ properties: multiple === true ? ['openFile', 'multiSelections'] : ['openFile'], filters: [{ name: extensions.join(', '), extensions }] });
    return selection.canceled ? [] : selection.filePaths;
  }));
  ipcMain.handle('pdf-editor:clipboard', event => result(event, async owner => {
    const nativeClipboard = clipboard as unknown as { readImage(): Electron.NativeImage; readText(): string };
    const image = nativeClipboard.readImage();
    if (image.isEmpty()) return { text: nativeClipboard.readText().slice(0, 100000) };
    const directory = path.join(app.getPath('userData'), 'pdf-editor', 'clipboard'); await mkdir(directory, { recursive: true });
    const temporary = path.join(directory, `${randomUUID()}.png`);
    try { await writeFile(temporary, image.toPNG(), { flag: 'wx', mode: 0o600 }); return { asset: await controller().asset(owner, temporary, 'image') }; }
    finally { await unlink(temporary).catch(() => {}); }
  }));
  /** Keeps a finished PDF in BagLib's own folder, as a new book or as another edition of one. */
  const addManagedPdf = async (staged: string, sha256: string, title: string, editionOf?: string) => {
    const directory = path.join(app.getPath('userData'), 'pdf-editor', 'documents'); await mkdir(directory, { recursive: true });
    const filename = path.join(directory, `${randomUUID()}.pdf`), workId = editionOf ?? randomUUID();
    await publishPdfOutput({ staged, target: filename, stagedSha256: sha256 });
    try {
      const db = getDatabase(), repository = new SqliteWorkRepository(db);
      db.transaction(() => {
        if (editionOf) { if (!repository.addEditionToWork(workId, { edition: title, filePath: filename, fileHash: sha256, digitalFormat: 'PDF' })) throw new Error('invalid-source'); }
        else repository.addBook({ id: workId, title, author: '', workType: 'book', bookType: 'digital', filePath: filename, digitalFormat: 'PDF' });
        db.prepare('UPDATE file_source_detail SET file_hash=?,file_size_bytes=?,is_managed=1 WHERE file_path=?').run(sha256, fs.statSync(filename).size, filename);
      })();
    } catch (error) { await unlink(filename).catch(() => {}); throw error; }
    return { workId, filename };
  };
  const save = async (event: IpcMainInvokeEvent, owner: number, input: PdfSaveRequest) => {
    if (!input || !['copy', 'overwrite', 'edition', 'new-work'].includes(input.mode)) throw new Error('invalid-request');
    const output = await controller().output(owner, input.jobId, input.outputIndex);
    if (input.mode === 'overwrite') await controller().acceptOwnSave(owner, output.job.sessionId);
    const source = controller().source(owner, output.job.sessionId);
    if (input.mode === 'overwrite') {
      if (!source.path || output.format !== 'pdf') throw new Error('invalid-request');
      if (await isSignedPdf(source.path)) throw new Error('signed-document-locked');
      await materialSave().publishFileChange(source.workId ?? null, source.path, output.filename, source.sha256);
      const publication: { backup?: string } = {};
      try {
        if (source.sourceId) {
          const size = (await stat(source.path)).size, db = getDatabase();
          db.transaction(() => {
            db.prepare('UPDATE file_source_detail SET file_hash=?,file_size_bytes=?,last_verified_at=? WHERE source_id=?').run(output.sha256, size, new Date().toISOString(), source.sourceId);
            db.prepare('DELETE FROM book_content_fts WHERE book_id=?').run(source.workId);
          })();
        }
      } catch (error) {
        // The emergency copy holds the file as it was before this write: put it back.
        if (source.workId) await materialSave().restoreEmergency(source.workId).catch(() => {});
        throw error;
      }
      const session = controller().rebase(owner, output.job.sessionId, output.sha256);
      event.sender.send('pdf-editor:source-changed', { workId: source.workId, sourceId: source.sourceId });
      return { saved: true, backup: publication.backup, session };
    }
    if (input.mode === 'edition' || input.mode === 'new-work') {
      if (output.format !== 'pdf' || input.mode === 'edition' && !source.workId || typeof input.title !== 'string' || !input.title.trim() || input.title.length > 1000) throw new Error('invalid-request');
      const { workId, filename } = await addManagedPdf(output.filename, output.sha256, input.title, input.mode === 'edition' ? source.workId! : undefined);
      const sourceRow = getDatabase().prepare('SELECT source_id id FROM file_source_detail WHERE file_path=?').get(filename) as { id: string };
      const session = await controller().open(owner, workId, sourceRow.id);
      return { saved: true, session };
    }
    const window = BrowserWindow.fromWebContents(event.sender);
    // PDF-16: propose a recognizable, Windows-safe filename under 120 chars; the system dialog asks before overwriting.
    const workRow = source.workId ? getDatabase().prepare('SELECT title FROM work WHERE id=?').get(source.workId) as { title?: string } | undefined : undefined;
    const defaultName = typeof input.suggestedName === 'string' && input.suggestedName.trim()
      ? sanitizeProposedFilename(input.suggestedName, output.format)
      : proposePdfSaveFilename({
          bookTitle: workRow?.title,
          sourceFilename: source.path ? path.basename(source.path) : undefined,
          fallbackStem: path.basename(output.filename),
          format: output.format,
        });
    const options = { defaultPath: defaultName, filters: [{ name: output.format.toUpperCase(), extensions: [output.format] }] };
    const selection = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
    if (selection.canceled || !selection.filePath) return { saved: false };
    if (path.extname(selection.filePath).toLowerCase() !== `.${output.format}`) throw new Error('invalid-request');
    await publishPdfOutput({ staged: output.filename, target: selection.filePath, stagedSha256: output.sha256 });
    return { saved: true };
  };
  // KEY-508: a picture of a book, saved where the user chooses.
  ipcMain.handle('reader:save-picture', async (event, input: unknown) => {
    const frame = event.senderFrame;
    if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
    const { bytes, type, name } = (input ?? {}) as { bytes?: unknown; type?: unknown; name?: unknown };
    const extension = typeof type === 'string' ? PICTURE_TYPES[type] : undefined;
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 200 * 1024 * 1024 || !extension) throw new Error('invalid-request');
    const stem = String(name ?? '').replace(/[\u0000-\u001f\\/:*?"<>|]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 100) || 'picture';
    const window = BrowserWindow.fromWebContents(event.sender);
    const options = { defaultPath: `${stem}.${extension}`, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] };
    const selection = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
    if (selection.canceled || !selection.filePath) return false;
    await writeFile(path.extname(selection.filePath).toLowerCase() === `.${extension}` ? selection.filePath : `${selection.filePath}.${extension}`, bytes);
    return true;
  });
  ipcMain.handle('pdf-editor:save', (event, input) => result(event, owner => save(event, owner, input)));
  ipcMain.handle('pdf-editor:save-copy', (event, id) => result(event, owner => save(event, owner, { jobId: id, mode: 'copy' })));
  ipcMain.handle('pdf-editor:pipelines:list', event => result(event, () => stirlingProcessor.listPipelines()));
  ipcMain.handle('pdf-editor:pipelines:save', (event, input) => result(event, () => stirlingProcessor.savePipeline(input as StirlingPipeline)));
  ipcMain.handle('pdf-editor:pipelines:delete', (event, id) => result(event, () => stirlingProcessor.deletePipeline(id)));
  ipcMain.handle('pdf-editor:pipelines:execute', (event, input) => result(event, async () => {
    const tools = pdfEngineTools();
    return stirlingProcessor.executePipeline(tools, input.filePaths, input.pipelineConfig, new AbortController().signal);
  }));
  ipcMain.handle('pdf-editor:tool-result', (event, input: { path: string; action: string; title?: string }) => result(event, async () => {
    // Only files the tools made: this must not become a way to open or copy anything else.
    const staged = path.resolve(stagedResults()), file = path.resolve(String(input?.path ?? ''));
    if (!file.startsWith(staged + path.sep) || !fs.existsSync(file)) throw new Error('invalid-source');
    if (input.action === 'read') return { text: await readFile(file, 'utf8') };
    if (input.action === 'open') { if (await shell.openPath(file)) throw new Error('unsupported'); return {}; }
    if (input.action === 'reveal') { shell.showItemInFolder(file); return {}; }
    if (input.action === 'add') {
      const title = String(input.title ?? '').trim().slice(0, 1000) || path.parse(file).name;
      if (path.extname(file).toLowerCase() !== '.pdf') throw new Error('unsupported');
      return { path: (await addManagedPdf(file, createHash('sha256').update(await readFile(file)).digest('hex'), title)).filename };
    }
    if (input.action !== 'save') throw new Error('invalid-request');
    const extension = path.extname(file).slice(1), window = BrowserWindow.fromWebContents(event.sender);
    const options = { defaultPath: path.join(app.getPath('downloads'), path.basename(file)), filters: [{ name: extension.toUpperCase(), extensions: [extension] }] };
    const selection = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
    if (selection.canceled || !selection.filePath) return { saved: false };
    const target = path.extname(selection.filePath).toLowerCase() === `.${extension}` ? selection.filePath : `${selection.filePath}.${extension}`;
    await copyFile(file, target);
    return { saved: true, path: target };
  }));
  ipcMain.handle('pdf-editor:pipelines:export-automate', (event, pipeline) => result(event, () => exportPipelineAutomateJson(pipeline as StirlingPipeline)));
  ipcMain.handle('pdf-editor:pipelines:export-folder-scan', (event, folder, pipeline) => result(event, () => exportPipelineFolderScanJson(folder as WatchedFolderSource, pipeline as StirlingPipeline)));
  ipcMain.handle('pdf-editor:pipelines:import', (event, jsonContent: string) => result(event, () => stirlingProcessor.savePipeline(importPipelineJson(jsonContent))));
  ipcMain.handle('pdf-editor:processor:check-folders', event => result(event, async () => {
    const tools = pdfEngineTools();
    return stirlingProcessor.checkWatchedFolders(tools);
  }));
  ipcMain.handle('pdf-editor:processor:telemetry', event => result(event, () => stirlingProcessor.getTelemetry()));
  ipcMain.handle('pdf-editor:processor:policies', event => result(event, () => stirlingProcessor.getPolicies()));
  ipcMain.handle('pdf-editor:processor:save-policies', (event, input) => result(event, () => stirlingProcessor.savePolicies(input as Partial<StirlingGovernancePolicies>)));
  ipcMain.handle('pdf-editor:processor:folders', event => result(event, () => stirlingProcessor.getWatchedFolders()));
  ipcMain.handle('pdf-editor:processor:save-folders', (event, input) => result(event, () => stirlingProcessor.saveWatchedFolders(input as WatchedFolderSource[])));

  const backupDirectory = () => app.isPackaged ? path.join(app.getPath('userData'), 'backups') : path.join(app.getAppPath(), '.baglib-data', 'backups');
  /** `select` gives the file to put in place; the replaced file becomes the one emergency copy (ADR-012). */
  const applyRestoredVersion = async (event: IpcMainInvokeEvent, owner: number, sessionId: string, select: (source: ReturnType<ReturnType<typeof controller>['source']>) => Promise<string>) => {
    const source = controller().source(owner, sessionId);
    if (!source.path || !source.sourceId) throw new Error('invalid-source');
    const staged = await select(source);
    const restored = { sha256: await materialSave().publishFileChange(source.workId ?? null, source.path, staged, source.sha256) };
    const now = new Date();
    await utimes(source.path, now, now);
    const size = (await stat(source.path)).size;
    try {
      const db = getDatabase();
      db.transaction(() => {
        db.prepare('UPDATE file_source_detail SET file_hash=?,file_size_bytes=?,last_verified_at=? WHERE source_id=?').run(restored.sha256, size, new Date().toISOString(), source.sourceId);
        db.prepare('DELETE FROM book_content_fts WHERE book_id=?').run(source.workId);
      })();
    } catch (error) {
      if (source.workId) await materialSave().restoreEmergency(source.workId).catch(() => {});
      throw error;
    }
    const session = controller().rebase(owner, sessionId, restored.sha256, true);
    event.sender.send('pdf-editor:source-changed', { workId: source.workId, sourceId: source.sourceId });
    return { restored: true, session };
  };
  ipcMain.handle('pdf-editor:versions:list', (event, sessionId: string) => result(event, async owner => {
    const source = controller().source(owner, sessionId);
    return source.sourceId ? listPdfVersions(backupDirectory(), source.sourceId) : [];
  }));
  ipcMain.handle('pdf-editor:versions:restore', (event, sessionId: string, versionFilename: string) => result(event, owner => applyRestoredVersion(event, owner, sessionId, async source => versionFile(backupDirectory(), source.sourceId!, versionFilename))));
  // File undo puts back the emergency copy: the file as it was before the last write. It is a file action, separate
  // from Ctrl+Z on marks and notes, and it can itself be reversed because the replaced file becomes the copy.
  ipcMain.handle('pdf-editor:versions:undo', (event, sessionId: string) => result(event, owner => applyRestoredVersion(event, owner, sessionId, async source => {
    const copy = source.workId ? (await materialSave().status(source.workId)).backup?.path : null;
    if (!copy) throw new Error('invalid-request');
    return copy;
  })));
  ipcMain.handle('pdf-editor:versions:delete', (event, sessionId: string, versionFilename: string) => result(event, async owner => {
    const source = controller().source(owner, sessionId);
    if (!source.sourceId) throw new Error('invalid-source');
    await deletePdfVersion(backupDirectory(), source.sourceId, versionFilename);
    return true;

  }));
  ipcMain.handle('pdf-editor:accessibility-check', (event, input: { path: string; runVeraPdf?: boolean }) => result(event, async () => {
    if (!input || typeof input.path !== 'string' || !path.isAbsolute(input.path)) throw new Error('invalid-request');
    const tools = pdfEngineTools();
    return runAccessibilityCheck(tools, input.path, { runVeraPdf: input.runVeraPdf });
  }));
  ipcMain.handle('pdf-editor:fix-accessibility', (event, input: { path: string; language?: string; title?: string }) => result(event, async () => {
    if (!input || typeof input.path !== 'string' || !path.isAbsolute(input.path)) throw new Error('invalid-request');
    const tools = pdfEngineTools();
    return fixAccessibilityMetadata(tools, input.path, { language: input.language, title: input.title });
  }));
  ipcMain.handle('pdf-editor:save-accessibility-fix', (event, input: { path: string; stagedPath: string }) => result(event, async () => {
    if (!input || typeof input.path !== 'string' || typeof input.stagedPath !== 'string') throw new Error('invalid-request');
    const tools = pdfEngineTools();
    return saveAccessibilityFix(tools, input.path, input.stagedPath);
  }));
}
