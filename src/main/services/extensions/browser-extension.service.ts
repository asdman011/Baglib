import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  BROWSER_EXTENSIONS_SETTING,
  extensionPathKey,
  normalizeExtensionPath,
  parseBrowserExtensionsSetting,
  parseManifestMetadata,
  type BrowserExtensionActionResult,
  type BrowserExtensionErrorCode,
  type BrowserExtensionRecord,
  type BrowserExtensionStatus,
  type ParsedManifestMetadata,
} from '../../../shared/browser-extensions';
import { errorMessage } from '../../../shared/errors';
import { settingsRepository, type ISettingsRepository } from '../../database/repositories/settings.repository';

export interface ExtensionSessionLike {
  loadExtension(extensionPath: string, options?: { allowFileAccess?: boolean }): Promise<{ id: string; name: string }>;
  removeExtension(extensionId: string): void;
  getAllExtensions(): Array<{ id: string; name: string }>;
}

type InspectResult =
  | { ok: true; path: string; metadata: ParsedManifestMetadata }
  | { ok: false; error: BrowserExtensionErrorCode; detail?: string };

/**
 * Manages user-configured unpacked Chromium extensions across all Electron sessions.
 * Persists metadata and enable/disable state in `app_settings` (`browser.extensions.v1`).
 */
export class BrowserExtensionService {
  private static instance: BrowserExtensionService | null = null;

  private readonly attachedSessions = new Set<ExtensionSessionLike>();
  private readonly runtimeIds = new Map<string, Map<ExtensionSessionLike, string>>();
  private readonly lastErrors = new Map<string, string | null>();
  private initializedFromDb = false;

  constructor(private readonly settingsRepo: ISettingsRepository = settingsRepository) {}

  public static getInstance(): BrowserExtensionService {
    if (!BrowserExtensionService.instance) {
      BrowserExtensionService.instance = new BrowserExtensionService();
    }
    return BrowserExtensionService.instance;
  }

  /**
   * Registers an Electron session (default or partitioned) to receive enabled extensions.
   * Safe to call before `initializeDatabase()`; extensions are only read from DB once `loadAllEnabled()` runs.
   */
  public attachToSession(targetSession: ExtensionSessionLike): void {
    if (!targetSession || this.attachedSessions.has(targetSession)) return;
    this.attachedSessions.add(targetSession);

    if (this.initializedFromDb) {
      for (const record of this.readRecords()) {
        if (record.enabled) {
          void this.loadRecordIntoSession(record, targetSession);
        }
      }
    }
  }

  /**
   * Loads all persisted enabled extensions into every attached session.
   * Must be called after `initializeDatabase()`.
   */
  public async loadAllEnabled(): Promise<void> {
    this.initializedFromDb = true;
    const records = this.readRecords();
    for (const record of records) {
      if (!record.enabled) continue;
      await this.loadRecordIntoAllSessions(record);
    }
  }

  public getRecordById(id: string): BrowserExtensionRecord | undefined {
    return this.readRecords().find((r) => r.id === id);
  }

  public list(): BrowserExtensionStatus[] {
    return this.readRecords().map((record) => this.toStatus(record));
  }

  public inspectDirectory(rawPath: string): InspectResult {
    if (typeof rawPath !== 'string') {
      return { ok: false, error: 'invalid-path' };
    }
    const normalized = normalizeExtensionPath(rawPath);
    if (!normalized) {
      return { ok: false, error: 'invalid-path' };
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(normalized);
    } catch {
      return { ok: false, error: 'invalid-path' };
    }
    if (!stat.isDirectory()) {
      return { ok: false, error: 'invalid-path' };
    }

    const manifestPath = path.join(normalized, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      return { ok: false, error: 'missing-manifest' };
    }

    let rawManifest: string;
    try {
      rawManifest = fs.readFileSync(manifestPath, 'utf8');
    } catch (err) {
      return { ok: false, error: 'invalid-manifest', detail: errorMessage(err) };
    }

    const fallbackName = path.basename(normalized) || 'Extension';
    const initial = parseManifestMetadata(rawManifest, fallbackName);
    if (!initial.ok) {
      return { ok: false, error: 'invalid-manifest' };
    }

    const messages = this.readLocaleMessages(normalized, initial.data.defaultLocale);
    const parsed = messages ? parseManifestMetadata(rawManifest, fallbackName, messages) : initial;
    if (!parsed.ok) {
      return { ok: false, error: 'invalid-manifest' };
    }

    return { ok: true, path: normalized, metadata: parsed.data };
  }

  public async addFromPath(rawPath: string): Promise<BrowserExtensionActionResult<BrowserExtensionStatus>> {
    const inspected = this.inspectDirectory(rawPath);
    if (!inspected.ok) {
      return { ok: false, error: inspected.error, detail: inspected.detail };
    }

    const records = this.readRecords();
    const targetKey = extensionPathKey(inspected.path);
    if (records.some((r) => extensionPathKey(r.path) === targetKey)) {
      return { ok: false, error: 'already-added' };
    }

    const record: BrowserExtensionRecord = {
      id: crypto.randomUUID(),
      path: inspected.path,
      name: inspected.metadata.name,
      version: inspected.metadata.version,
      manifestVersion: inspected.metadata.manifestVersion,
      description: inspected.metadata.description,
      unsupportedPermissions: inspected.metadata.unsupportedPermissions,
      enabled: true,
      addedAt: new Date().toISOString(),
    };

    const next = [...records, record];
    this.writeRecords(next);
    await this.loadRecordIntoAllSessions(record);

    return { ok: true, data: this.toStatus(record) };
  }

  public async setEnabled(id: string, enabled: boolean): Promise<BrowserExtensionActionResult<BrowserExtensionStatus>> {
    const records = this.readRecords();
    const index = records.findIndex((r) => r.id === id);
    if (index === -1) {
      return { ok: false, error: 'not-found' };
    }

    const updated: BrowserExtensionRecord = { ...records[index], enabled };
    const next = [...records];
    next[index] = updated;
    this.writeRecords(next);

    if (enabled) {
      await this.loadRecordIntoAllSessions(updated);
    } else {
      this.unloadRecordFromAllSessions(id);
      this.lastErrors.set(id, null);
    }

    return { ok: true, data: this.toStatus(updated) };
  }

  public async reload(id: string): Promise<BrowserExtensionActionResult<BrowserExtensionStatus>> {
    const records = this.readRecords();
    const index = records.findIndex((r) => r.id === id);
    if (index === -1) {
      return { ok: false, error: 'not-found' };
    }

    const existing = records[index];
    this.unloadRecordFromAllSessions(id);

    const inspected = this.inspectDirectory(existing.path);
    if (!inspected.ok) {
      this.lastErrors.set(id, inspected.detail || inspected.error);
      return { ok: false, error: inspected.error, detail: inspected.detail };
    }

    const updated: BrowserExtensionRecord = {
      ...existing,
      name: inspected.metadata.name,
      version: inspected.metadata.version,
      manifestVersion: inspected.metadata.manifestVersion,
      description: inspected.metadata.description,
      unsupportedPermissions: inspected.metadata.unsupportedPermissions,
    };
    const next = [...records];
    next[index] = updated;
    this.writeRecords(next);

    if (updated.enabled) {
      await this.loadRecordIntoAllSessions(updated);
    } else {
      this.lastErrors.set(id, null);
    }

    return { ok: true, data: this.toStatus(updated) };
  }

  public async remove(id: string): Promise<BrowserExtensionActionResult<void>> {
    const records = this.readRecords();
    const index = records.findIndex((r) => r.id === id);
    if (index === -1) {
      return { ok: false, error: 'not-found' };
    }

    this.unloadRecordFromAllSessions(id);
    this.runtimeIds.delete(id);
    this.lastErrors.delete(id);

    const next = records.filter((r) => r.id !== id);
    this.writeRecords(next);
    return { ok: true, data: undefined };
  }

  private readRecords(): BrowserExtensionRecord[] {
    try {
      return parseBrowserExtensionsSetting(this.settingsRepo.get(BROWSER_EXTENSIONS_SETTING, []));
    } catch {
      return [];
    }
  }

  private writeRecords(records: BrowserExtensionRecord[]): void {
    this.settingsRepo.set(BROWSER_EXTENSIONS_SETTING, records);
  }

  private readLocaleMessages(
    dirPath: string,
    defaultLocale?: string
  ): Record<string, { message?: string }> | undefined {
    const candidates = [defaultLocale, 'en'].filter((v): v is string => Boolean(v && v.trim()));
    for (const locale of candidates) {
      const msgPath = path.join(dirPath, '_locales', locale, 'messages.json');
      if (!fs.existsSync(msgPath)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(msgPath, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, { message?: string }>;
        }
      } catch {
        // Ignore malformed optional locale files
      }
    }
    return undefined;
  }

  private async loadRecordIntoAllSessions(record: BrowserExtensionRecord): Promise<void> {
    if (!fs.existsSync(path.join(record.path, 'manifest.json'))) {
      this.lastErrors.set(record.id, 'missing-manifest');
      return;
    }
    this.lastErrors.set(record.id, null);
    for (const ses of this.attachedSessions) {
      await this.loadRecordIntoSession(record, ses);
    }
  }

  private async loadRecordIntoSession(record: BrowserExtensionRecord, targetSession: ExtensionSessionLike): Promise<void> {
    if (!fs.existsSync(path.join(record.path, 'manifest.json'))) {
      this.lastErrors.set(record.id, 'missing-manifest');
      return;
    }

    try {
      const sessionMap = this.runtimeIds.get(record.id) ?? new Map<ExtensionSessionLike, string>();
      if (!this.runtimeIds.has(record.id)) {
        this.runtimeIds.set(record.id, sessionMap);
      }
      const existingRuntimeId = sessionMap.get(targetSession);
      if (existingRuntimeId) {
        const alreadyLoaded = targetSession.getAllExtensions().some((ext) => ext.id === existingRuntimeId);
        if (alreadyLoaded) return;
      }

      const loaded = await targetSession.loadExtension(record.path, { allowFileAccess: true });
      sessionMap.set(targetSession, loaded.id);
      this.lastErrors.set(record.id, null);
    } catch (err) {
      this.lastErrors.set(record.id, errorMessage(err) || 'load-failed');
    }
  }

  private unloadRecordFromAllSessions(recordId: string): void {
    const sessionMap = this.runtimeIds.get(recordId);
    if (!sessionMap) return;
    for (const [ses, runtimeId] of sessionMap.entries()) {
      try {
        ses.removeExtension(runtimeId);
      } catch {
        // Session may already be destroyed or extension already unloaded
      }
    }
    sessionMap.clear();
  }

  private toStatus(record: BrowserExtensionRecord): BrowserExtensionStatus {
    const existsOnDisk = fs.existsSync(path.join(record.path, 'manifest.json'));
    const sessionMap = this.runtimeIds.get(record.id);
    let loadedExtensionId: string | null = null;
    let loaded = false;

    if (sessionMap) {
      for (const [ses, runtimeId] of sessionMap.entries()) {
        try {
          if (ses.getAllExtensions().some((ext) => ext.id === runtimeId)) {
            loadedExtensionId = runtimeId;
            loaded = true;
            break;
          }
        } catch {
          // Ignore destroyed session
        }
      }
    }

    return {
      ...record,
      existsOnDisk,
      loadedExtensionId,
      loaded,
      lastError: this.lastErrors.get(record.id) ?? null,
    };
  }
}
