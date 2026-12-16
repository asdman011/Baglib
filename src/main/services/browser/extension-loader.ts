import { compatExtensionId, resolveLoadPath } from './extension-compat';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, session, webContents, type MenuItem, type Session, type WebContents } from 'electron';
import { unzipSync } from 'fflate';
import {
  BROWSER_EXTENSIONS_SETTING,
  extensionPathKey,
  isElectronSessionIsolationPatched,
  normalizeExtensionPath,
  parseBrowserExtensionsSetting,
  parseManifestMetadata,
  type BrowserExtensionActionResult,
  type BrowserExtensionErrorCode,
  type BrowserExtensionReadyState,
  type BrowserExtensionRecord,
  type BrowserExtensionScope,
  type BrowserExtensionStatus,
  type BrowserExtensionSystemInfo,
  type ParsedManifestMetadata,
} from '../../../shared/browser-extensions';
import { errorMessage } from '../../../shared/errors';
import { FEED_PARTITION } from '../../../shared/feed';
import { settingsRepository, type ISettingsRepository } from '../../database/repositories/settings.repository';
import { dnrRuleEngine } from './dnr-shim';
import { offscreenShim } from './offscreen-shim';
import { patchExtensionRouterHostObservation } from './extension-router-guard';
import { ContentShieldService } from '../shield/content-shield.service';

export interface ExtensionSessionLike {
  loadExtension?(extensionPath: string, options?: { allowFileAccess?: boolean }): Promise<{ id: string; name: string }>;
  removeExtension?(extensionId: string): void;
  getAllExtensions?(): Array<{ id: string; name: string }>;
  extensions?: {
    loadExtension(extensionPath: string, options?: { allowFileAccess?: boolean }): Promise<{ id: string; name: string }>;
    removeExtension(extensionId: string): void;
    getAllExtensions(): Array<{ id: string; name: string }>;
  };
  registerPreloadScript?(script: { id?: string; type: 'frame' | 'service-worker'; filePath: string }): void;
}

export interface BrowserTabBridge {
  createTab?: (details: { url?: string; active?: boolean }) => Promise<[WebContents, BrowserWindow]>;
  selectTab?: (tab: WebContents, win: BrowserWindow) => void;
  removeTab?: (tab: WebContents, win: BrowserWindow) => void;
  getHostWindow?: () => BrowserWindow | null;
}

export interface BlockerProbeWebContentsLike {
  isDestroyed(): boolean;
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  once?(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(event: string, listener: (...args: unknown[]) => void): unknown;
}

/**
 * Evaluates a readiness probe against an extension background page with a hard timeout and
 * destroy/crash abort guards (KEY-702). On first install, uBlock Origin calls `vAPI.app.restart()`
 * (`chrome.runtime.reload()`), which reloads its background page mid-`executeJavaScript`; without
 * this guard Electron's promise can hang indefinitely and deadlock `ensureFeedExtensionsReady()`.
 */
export async function probeWebContentsReady(
  wc: BlockerProbeWebContentsLike,
  probe: string,
  timeoutMs: number,
): Promise<boolean> {
  if (!wc || wc.isDestroyed() || timeoutMs <= 0) return false;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        wc.removeListener?.('destroyed', onAbort);
        wc.removeListener?.('render-process-gone', onAbort);
      } catch {
        // Ignore teardown errors
      }
      resolve(value);
    };
    const onAbort = () => finish(false);
    const timer = setTimeout(() => finish(false), timeoutMs);
    try {
      wc.once?.('destroyed', onAbort);
      wc.once?.('render-process-gone', onAbort);
    } catch {
      // Safe fallback for minimal mocks
    }
    try {
      void wc.executeJavaScript(probe, true).then(
        (result) => finish(result === true),
        () => finish(false),
      );
    } catch {
      finish(false);
    }
  });
}

interface CoreBootGuardState {
  consecutiveCrashes: number;
  active: boolean;
}

type InspectResult =
  | { ok: true; path: string; metadata: ParsedManifestMetadata }
  | { ok: false; error: BrowserExtensionErrorCode; detail?: string };

const EXTENSION_READY_TIMEOUT_MS = 15_000;

function resolvePreloadAssetPath(filename: string): string | null {
  const candidates = [
    path.join(__dirname, filename),
    path.join(__dirname, 'services', 'browser', filename),
    path.resolve(process.cwd(), 'dist', 'main', filename),
    path.resolve(process.cwd(), 'dist', 'main', 'services', 'browser', filename),
    path.resolve(process.cwd(), 'dist', filename),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function resolveElectronChromeModulePath(): string | undefined {
  const candidates = [
    __dirname,
    path.resolve(process.cwd(), 'dist', 'main'),
    path.resolve(process.cwd(), 'node_modules', 'electron-chrome-extensions'),
  ];
  for (const candidate of candidates) {
    if (
      fs.existsSync(path.join(candidate, 'dist', 'chrome-extension-api.preload.js')) ||
      fs.existsSync(path.join(candidate, 'chrome-extension-api.preload.js'))
    ) {
      return candidate;
    }
  }
  return undefined;
}

function stripCrxHeaderIfNeeded(buf: Uint8Array): Uint8Array {
  // CRX magic: "Cr24" (0x43 0x72 0x32 0x34)
  if (buf.length >= 16 && buf[0] === 0x43 && buf[1] === 0x72 && buf[2] === 0x32 && buf[3] === 0x34) {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const version = view.getUint32(4, true);
    if (version === 2) {
      const pubKeyLen = view.getUint32(8, true);
      const sigLen = view.getUint32(12, true);
      const offset = 16 + pubKeyLen + sigLen;
      if (offset < buf.length) return buf.subarray(offset);
    } else if (version === 3) {
      const headerLen = view.getUint32(8, true);
      const offset = 12 + headerLen;
      if (offset < buf.length) return buf.subarray(offset);
    }
  }
  return buf;
}

/**
 * Advanced 4-Layer Browser-Grade Chrome Extension Loader for BagLib.
 *
 * Two-Tier Scope Policy:
 * - `feed_browser` (default): ON in `persist:baglib-feed`, lazily initialized via `ensureFeedExtensionsReady()`.
 * - `whole_app` (opt-in): loads in both `persist:baglib-feed` AND `session.defaultSession` with Safe Mode guard.
 */
export class BrowserExtensionLoader {
  private static instance: BrowserExtensionLoader | null = null;

  private readonly attachedFeedSessions = new Set<ExtensionSessionLike>();
  private readonly browsingSessionsReady = new Map<ExtensionSessionLike, Promise<void>>();
  private readonly attachedCoreSessions = new Set<ExtensionSessionLike>();
  private readonly runtimeIdsBySession = new Map<string, Map<ExtensionSessionLike, string>>();
  private readonly readyStates = new Map<string, BrowserExtensionReadyState>();
  private readonly lastErrors = new Map<string, string | null>();
  private readonly chromeExtHosts = new WeakMap<ExtensionSessionLike, unknown>();
  private readonly layer2PreInstalled = new WeakSet<ExtensionSessionLike>();
  private readonly layer2PostInstalled = new WeakSet<ExtensionSessionLike>();
  private readonly pendingBlockerLoads = new Map<ExtensionSessionLike, number>();

  private feedReadyPromise: Promise<void> | null = null;
  private feedReadyComplete = false;
  private coreInitialized = false;
  private safeModeTriggered = false;
  private tabBridge: BrowserTabBridge = {};

  constructor(private readonly settingsRepo: ISettingsRepository = settingsRepository) {}

  public static getInstance(): BrowserExtensionLoader {
    if (!BrowserExtensionLoader.instance) {
      BrowserExtensionLoader.instance = new BrowserExtensionLoader();
    }
    return BrowserExtensionLoader.instance;
  }

  public setTabBridge(bridge: BrowserTabBridge): void {
    this.tabBridge = bridge;
  }

  public getExtensionsBaseDir(): string {
    let userDataDir = '';
    try {
      if (app && typeof app.getPath === 'function') {
        userDataDir = app.getPath('userData');
      }
    } catch {
      // Fallback outside Electron
    }
    if (!userDataDir) {
      userDataDir = process.env.BAGLIB_DATA_DIR || path.join(process.cwd(), '.baglib-data');
    }
    return path.join(userDataDir, 'extensions');
  }

  private getCoreBootGuardPath(): string {
    return path.join(this.getExtensionsBaseDir(), 'core-boot-guard.json');
  }

  public getSystemInfo(): BrowserExtensionSystemInfo {
    const electronVersion =
      (typeof process !== 'undefined' && process.versions?.electron) || '0.0.0';
    const records = this.readRecords();
    return {
      electronVersion,
      sessionIsolationPatched: isElectronSessionIsolationPatched(electronVersion),
      safeModeTriggered: this.safeModeTriggered,
      wholeAppCount: records.filter((r) => r.enabled && r.scope === 'whole_app').length,
      feedReady: this.feedReadyComplete,
    };
  }

  public dismissSafeModeNotice(): void {
    this.safeModeTriggered = false;
  }

  /**
   * Backward-compatible helper used by unit tests and session registration.
   */
  public attachToSession(targetSession: ExtensionSessionLike): void {
    if (!targetSession || this.attachedFeedSessions.has(targetSession)) return;
    this.attachedFeedSessions.add(targetSession);
    if (this.feedReadyComplete) {
      for (const record of this.readRecords()) {
        if (record.enabled) {
          void this.loadRecordIntoSession(record, targetSession);
        }
      }
    }
  }

  /**
   * Backward-compatible alias for `ensureFeedExtensionsReady()` used in existing unit tests.
   */
  public async loadAllEnabled(): Promise<void> {
    this.feedReadyComplete = true;
    for (const record of this.readRecords()) {
      if (!record.enabled) continue;
      for (const ses of this.attachedFeedSessions) {
        await this.loadRecordIntoSession(record, ses);
      }
    }
  }

  /**
   * Layer 4 Deterministic Pre-Feed Readiness Barrier.
   * Lazily initializes `persist:baglib-feed` (Layer 1 + Layer 2 + Layer 3 + extensions)
   * strictly once before any Feed fetch, Clean Reader extraction, or Integrated Browser navigation.
   */
  public async ensureFeedExtensionsReady(): Promise<void> {
    if (this.feedReadyComplete) return;
    if (this.feedReadyPromise) return this.feedReadyPromise;

    this.feedReadyPromise = (async () => {
      try {
        this.registerShimIpc();

        let feedSes: ExtensionSessionLike | null = null;
        if (typeof session !== 'undefined' && typeof session.fromPartition === 'function') {
          feedSes = session.fromPartition(FEED_PARTITION) as unknown as ExtensionSessionLike;
        } else if (this.attachedFeedSessions.size > 0) {
          feedSes = Array.from(this.attachedFeedSessions)[0];
        }

        if (feedSes) {
          this.attachedFeedSessions.add(feedSes);
          this.ensureSessionStack(feedSes, true);
          await this.loadEnabledForScope(feedSes, 'feed');
          await this.waitForBlockersToFilter(feedSes);
        }
        this.feedReadyComplete = true;
      } finally {
        this.feedReadyPromise = null;
      }
    })();

    return this.feedReadyPromise;
  }

  private shimIpcRegistered = false;

  /** The MV3 rule and offscreen bridges extensions call into, shared by every extension session. */
  private registerShimIpc(): void {
    if (this.shimIpcRegistered) return;
    this.shimIpcRegistered = true;
    dnrRuleEngine.configureStorage(path.join(this.getExtensionsBaseDir(), 'dnr-dynamic-rules.json'));
    dnrRuleEngine.registerIpcHandlers();
    offscreenShim.registerIpcHandlers();
  }

  /**
   * Another browsing session that should get the same extensions as the feed's built-in browser, such as Coursera's
   * (KEY-593): the reader's content blocker and modesty filter should work on every outside site BagLib shows. The
   * session gets its own extension host without the feed's tab bridge, so an extension cannot open feed tabs from it.
   */
  public async ensureBrowsingSessionReady(targetSession: ExtensionSessionLike, scopeKey: string): Promise<void> {
    // Only the shared rule and offscreen bridges are needed, not the feed's own session: starting every feed
    // extension too made Coursera wait for (and run) a second copy of each one.
    this.registerShimIpc();
    const pending = this.browsingSessionsReady.get(targetSession);
    if (pending) return pending;
    const ready = (async () => {
      this.attachedFeedSessions.add(targetSession);
      // A request-filtering extension needs the session's request hook, which BagLib's shield holds otherwise.
      if (this.readRecords().some((r) => r.enabled && r.hasWebRequest)) {
        ContentShieldService.getInstance().releaseSession(targetSession as unknown as Session);
      }
      this.ensureSessionStack(targetSession, false, scopeKey);
      await this.loadEnabledForScope(targetSession, 'feed');
      await this.waitForBlockersToFilter(targetSession);
    })();
    this.browsingSessionsReady.set(targetSession, ready);
    ready.catch(() => this.browsingSessionsReady.delete(targetSession));
    return ready;
  }

  /**
   * Content blockers (extensions that filter requests) need a moment after loading to read their filter lists. A page
   * opened before then loads unfiltered, with its ads and trackers, and uBlock warns "Could not filter properly at
   * browser launch" (KEY-585). Wait until each one's background page is up and, for uBlock, until it says it is ready
   * to filter, capped so a stuck extension never holds the browser back for long.
   */
  private async waitForBlockersToFilter(targetSession: ExtensionSessionLike, timeoutMs = 8000): Promise<void> {
    if (typeof webContents === 'undefined' || typeof webContents.getAllWebContents !== 'function') return;
    const blockerIds = new Set<string>();
    for (const record of this.readRecords()) {
      if (!record.enabled || !record.hasWebRequest) continue;
      const id = this.runtimeIdsBySession.get(record.id)?.get(targetSession);
      if (id) blockerIds.add(id);
    }
    if (blockerIds.size === 0) return;
    const probe =
      "(() => { const ub = self['µBlock']; if (ub) return ub.readyToFilter === true; return document.readyState === 'complete'; })()";
    const deadline = Date.now() + timeoutMs;
    const pending = new Set(blockerIds);
    while (pending.size > 0 && Date.now() < deadline) {
      for (const wc of webContents.getAllWebContents()) {
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) break;
        if (wc.isDestroyed() || (wc.session as unknown) !== targetSession) continue;
        const match = /^chrome-extension:\/\/([a-p]{32})\//u.exec(wc.getURL());
        if (!match || !pending.has(match[1]) || wc.getType() !== 'backgroundPage') continue;
        const ready = await probeWebContentsReady(wc, probe, Math.min(1000, remainingMs));
        if (ready) pending.delete(match[1]);
      }
      if (pending.size > 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(150, Math.max(0, deadline - Date.now()))));
      }
    }
  }

  /**
   * Initializes `session.defaultSession` ONLY when at least one enabled extension has `scope === 'whole_app'`.
   * Includes Crash-Loop Safe Mode guard (`--disable-core-extensions` or 2 consecutive abnormal exits).
   */
  public async initializeCoreAppIfNeeded(): Promise<void> {
    if (this.coreInitialized) return;
    this.coreInitialized = true;

    const records = this.readRecords();
    const wholeAppEnabled = records.filter((r) => r.enabled && r.scope === 'whole_app');
    if (wholeAppEnabled.length === 0) return;

    const disableFlag = typeof process !== 'undefined' && process.argv.includes('--disable-core-extensions');
    const guard = this.readCoreBootGuard();
    if (disableFlag || (guard.active && guard.consecutiveCrashes >= 2)) {
      this.revertWholeAppToFeedScope();
      this.safeModeTriggered = true;
      this.writeCoreBootGuard({ consecutiveCrashes: 0, active: false });
      return;
    }

    this.writeCoreBootGuard({ consecutiveCrashes: guard.consecutiveCrashes + 1, active: true });

    if (typeof session !== 'undefined' && session.defaultSession) {
      const coreSes = session.defaultSession as unknown as ExtensionSessionLike;
      this.attachedCoreSessions.add(coreSes);
      dnrRuleEngine.configureStorage(path.join(this.getExtensionsBaseDir(), 'dnr-dynamic-rules.json'));
      dnrRuleEngine.registerIpcHandlers();
      offscreenShim.registerIpcHandlers();
      this.ensureSessionStack(coreSes, false);
      await this.loadEnabledForScope(coreSes, 'core');
    }
  }

  /**
   * Called once the main window renders cleanly to disarm the crash-loop boot guard.
   */
  public markCoreBootClean(): void {
    const guard = this.readCoreBootGuard();
    if (guard.active || guard.consecutiveCrashes > 0) {
      this.writeCoreBootGuard({ consecutiveCrashes: 0, active: false });
    }
  }

  public getRecordById(id: string): BrowserExtensionRecord | undefined {
    return this.readRecords().find((r) => r.id === id);
  }

  public list(): BrowserExtensionStatus[] {
    return this.readRecords().map((record) => this.toStatus(record));
  }

  public getContextMenuItems(webContents: WebContents, params: Electron.ContextMenuParams): MenuItem[] {
    try {
      const host = this.chromeExtHosts.get(webContents.session as unknown as ExtensionSessionLike) as
        | { getContextMenuItems?: (wc: WebContents, p: Electron.ContextMenuParams) => MenuItem[] }
        | undefined;
      if (host && typeof host.getContextMenuItems === 'function') {
        return host.getContextMenuItems(webContents, params) || [];
      }
    } catch {
      // Safe fallback
    }
    return [];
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

  public async addFromPath(
    rawPath: string,
    opts?: { installedCopy?: boolean },
  ): Promise<BrowserExtensionActionResult<BrowserExtensionStatus>> {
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
      scope: 'feed_browser',
      optionsPage: inspected.metadata.optionsPage ?? null,
      hasDeclarativeNetRequest: inspected.metadata.hasDeclarativeNetRequest,
      hasWebRequest: inspected.metadata.hasWebRequest,
      installedCopy: opts?.installedCopy,
      enabled: true,
      addedAt: new Date().toISOString(),
    };

    this.writeRecords([...records, record]);
    if (typeof session !== 'undefined' && typeof session.fromPartition === 'function') {
      await this.ensureFeedExtensionsReady();
    }
    await this.loadRecordIntoTargetSessions(record);

    return { ok: true, data: this.toStatus(record) };
  }

  /**
   * Installs a `.zip` or `.crx` extension archive into `<userData>/extensions/<id>/` with Zip-Slip protection.
   */
  public async installFromArchive(archivePath: string): Promise<BrowserExtensionActionResult<BrowserExtensionStatus>> {
    if (typeof archivePath !== 'string' || !fs.existsSync(archivePath)) {
      return { ok: false, error: 'invalid-path' };
    }

    const tempId = crypto.randomUUID();
    const targetDir = path.join(this.getExtensionsBaseDir(), tempId);

    try {
      const rawBytes = new Uint8Array(fs.readFileSync(archivePath));
      const zipBytes = stripCrxHeaderIfNeeded(rawBytes);
      const entries = unzipSync(zipBytes);
      const entryNames = Object.keys(entries);
      if (entryNames.length === 0) {
        return { ok: false, error: 'archive-failed', detail: 'Empty archive' };
      }

      // Support archives wrapped in a single top-level directory if manifest.json sits one level deep
      let stripPrefix = '';
      if (!entryNames.includes('manifest.json')) {
        const nestedManifest = entryNames.find((name) => /^[^/\\]+\/manifest\.json$/i.test(name));
        if (nestedManifest) {
          stripPrefix = nestedManifest.slice(0, nestedManifest.indexOf('/') + 1);
        }
      }

      fs.mkdirSync(targetDir, { recursive: true });
      const resolvedRoot = path.resolve(targetDir);

      for (const [rawName, data] of Object.entries(entries)) {
        const rel = stripPrefix && rawName.startsWith(stripPrefix) ? rawName.slice(stripPrefix.length) : rawName;
        if (!rel || rel.endsWith('/')) continue;
        const dest = path.resolve(resolvedRoot, rel);
        if (!dest.startsWith(resolvedRoot + path.sep) && dest !== resolvedRoot) {
          throw new Error(`Unsafe archive path: ${rawName}`);
        }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, data);
      }

      const result = await this.addFromPath(targetDir, { installedCopy: true });
      if (!result.ok) {
        fs.rmSync(targetDir, { recursive: true, force: true });
      }
      return result;
    } catch (err) {
      fs.rmSync(targetDir, { recursive: true, force: true });
      return { ok: false, error: 'archive-failed', detail: errorMessage(err) };
    }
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
      if (typeof session !== 'undefined' && typeof session.fromPartition === 'function') {
        await this.ensureFeedExtensionsReady();
      }
      await this.loadRecordIntoTargetSessions(updated);
    } else {
      this.unloadRecordFromAllSessions(id);
      this.readyStates.set(id, 'idle');
      this.lastErrors.set(id, null);
    }

    return { ok: true, data: this.toStatus(updated) };
  }

  public async setScope(
    id: string,
    scope: BrowserExtensionScope,
  ): Promise<BrowserExtensionActionResult<BrowserExtensionStatus>> {
    const records = this.readRecords();
    const index = records.findIndex((r) => r.id === id);
    if (index === -1) {
      return { ok: false, error: 'not-found' };
    }

    const updated: BrowserExtensionRecord = { ...records[index], scope };
    const next = [...records];
    next[index] = updated;
    this.writeRecords(next);

    if (scope === 'feed_browser') {
      // Cleanly unload from core defaultSession while keeping in feed_browser
      for (const coreSes of this.attachedCoreSessions) {
        this.unloadRecordFromSession(id, coreSes);
      }
    } else if (updated.enabled) {
      // Opt-in to whole_app: initialize core host on defaultSession if needed and load
      await this.ensureCoreHostActive();
      for (const coreSes of this.attachedCoreSessions) {
        await this.loadRecordIntoSession(updated, coreSes);
      }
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
      this.readyStates.set(id, 'error');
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
      optionsPage: inspected.metadata.optionsPage ?? null,
      hasDeclarativeNetRequest: inspected.metadata.hasDeclarativeNetRequest,
      hasWebRequest: inspected.metadata.hasWebRequest,
    };
    const next = [...records];
    next[index] = updated;
    this.writeRecords(next);

    if (updated.enabled) {
      if (typeof session !== 'undefined' && typeof session.fromPartition === 'function') {
        await this.ensureFeedExtensionsReady();
      }
      await this.loadRecordIntoTargetSessions(updated);
    } else {
      this.readyStates.set(id, 'idle');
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

    const target = records[index];
    this.unloadRecordFromAllSessions(id);
    this.runtimeIdsBySession.delete(id);
    this.readyStates.delete(id);
    this.lastErrors.delete(id);

    const next = records.filter((r) => r.id !== id);
    this.writeRecords(next);

    if (target.installedCopy && target.path.startsWith(this.getExtensionsBaseDir())) {
      try {
        fs.rmSync(target.path, { recursive: true, force: true });
      } catch {
        // Ignore cleanup failure
      }
    }

    return { ok: true, data: undefined };
  }

  public getOptionsUrl(id: string): string | null {
    const record = this.getRecordById(id);
    if (!record || !record.optionsPage) return null;
    const status = this.toStatus(record);
    if (!status.loadedExtensionId) return null;
    return `chrome-extension://${status.loadedExtensionId}/${record.optionsPage.replace(/^\/+/, '')}`;
  }

  private async ensureCoreHostActive(): Promise<void> {
    if (typeof session === 'undefined' || !session.defaultSession) return;
    const coreSes = session.defaultSession as unknown as ExtensionSessionLike;
    this.attachedCoreSessions.add(coreSes);
    dnrRuleEngine.configureStorage(path.join(this.getExtensionsBaseDir(), 'dnr-dynamic-rules.json'));
    dnrRuleEngine.registerIpcHandlers();
    offscreenShim.registerIpcHandlers();
    this.ensureSessionStack(coreSes, false);
  }

  private registerPreloadPair(
    targetSession: ExtensionSessionLike,
    idPrefix: string,
    filename: string,
  ): void {
    if (typeof targetSession.registerPreloadScript !== 'function') return;
    const preloadPath = resolvePreloadAssetPath(filename);
    if (!preloadPath) return;
    targetSession.registerPreloadScript({
      id: `${idPrefix}-frame`,
      type: 'frame',
      filePath: preloadPath,
    });
    targetSession.registerPreloadScript({
      id: `${idPrefix}-sw`,
      type: 'service-worker',
      filePath: preloadPath,
    });
  }

  private getHostForWebContents(wc: WebContents):
    | {
        addTab?: (tab: WebContents, win: BrowserWindow) => void;
        selectTab?: (tab: WebContents) => void;
        removeTab?: (tab: WebContents) => void;
      }
    | undefined {
    try {
      if (!wc || wc.isDestroyed()) return undefined;
      return this.chromeExtHosts.get(wc.session as unknown as ExtensionSessionLike) as
        | {
            addTab?: (tab: WebContents, win: BrowserWindow) => void;
            selectTab?: (tab: WebContents) => void;
            removeTab?: (tab: WebContents) => void;
          }
        | undefined;
    } catch {
      return undefined;
    }
  }

  public registerBrowserTab(wc: WebContents, win: BrowserWindow): void {
    const host = this.getHostForWebContents(wc);
    if (!host || typeof host.addTab !== 'function' || !win || win.isDestroyed()) return;
    try {
      host.addTab(wc, win);
    } catch {
      // Safe fallback if already added or view closing
    }
  }

  public selectBrowserTab(wc: WebContents): void {
    const host = this.getHostForWebContents(wc);
    if (!host || typeof host.selectTab !== 'function') return;
    try {
      host.selectTab(wc);
    } catch {
      // Safe fallback
    }
  }

  public unregisterBrowserTab(wc: WebContents): void {
    const host = this.getHostForWebContents(wc);
    if (!host || typeof host.removeTab !== 'function') return;
    try {
      host.removeTab(wc);
    } catch {
      // Safe fallback
    }
  }

  private ensureSessionStack(
    targetSession: ExtensionSessionLike,
    isFeedSession: boolean,
    scopeKey: string = isFeedSession ? 'feed' : 'core',
  ): void {

    // Layer 2+3 Pre-Freeze Preload: preserve native chrome.webRequest & install chrome.declarativeNetRequest before Layer 1 freezes chrome
    if (!this.layer2PreInstalled.has(targetSession) && typeof targetSession.registerPreloadScript === 'function') {
      try {
        this.registerPreloadPair(targetSession, `baglib-ext-pre-${scopeKey}`, 'browser-namespace.preload.js');
        this.layer2PreInstalled.add(targetSession);
      } catch (err) {
        console.warn('[BrowserExtensionLoader] Layer 2 pre-preload notice:', errorMessage(err));
      }
    }

    // Layer 1: ElectronChromeExtensions
    if (!this.chromeExtHosts.has(targetSession)) {
      try {
        // Guard dynamic require so Node-only test runners without full Electron runtime still succeed
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const ece = require('electron-chrome-extensions') as {
          ElectronChromeExtensions?: new (opts: Record<string, unknown>) => unknown;
        };
        if (ece?.ElectronChromeExtensions) {
          const ElectronChromeExtensionsClass = ece.ElectronChromeExtensions as (new (
            opts: Record<string, unknown>,
          ) => unknown) & { handleCRXProtocol?: (s: Session) => void };
          if (typeof ElectronChromeExtensionsClass.handleCRXProtocol === 'function') {
            try {
              ElectronChromeExtensionsClass.handleCRXProtocol(targetSession as unknown as Session);
            } catch {
              // Protocol may already be registered
            }
          }
          const host = new ElectronChromeExtensionsClass({
            session: targetSession as unknown as Session,
            modulePath: resolveElectronChromeModulePath(),
            createTab: isFeedSession
              ? async (details: { url?: string; active?: boolean }) => {
                  if (this.tabBridge.createTab) return this.tabBridge.createTab(details);
                  const rawUrl = typeof details?.url === 'string' ? details.url : '';
                  if (rawUrl.startsWith('chrome-extension://')) {
                    throw new Error('extension-page-not-opened');
                  }
                  const win = this.tabBridge.getHostWindow?.() ?? BrowserWindow.getAllWindows()[0];
                  return [win.webContents, win];
                }
              : undefined,
            selectTab: isFeedSession
              ? (tab: WebContents, win: BrowserWindow) => {
                  this.tabBridge.selectTab?.(tab, win);
                }
              : undefined,
            removeTab: isFeedSession
              ? (tab: WebContents, win: BrowserWindow) => {
                  this.tabBridge.removeTab?.(tab, win);
                }
              : undefined,
          });
          patchExtensionRouterHostObservation(host);
          this.chromeExtHosts.set(targetSession, host);
        }
      } catch (err) {
        console.warn('[BrowserExtensionLoader] Layer 1 notice:', errorMessage(err));
      }
    }

    // Layer 2 Post-Init Preload: restore native chrome.webRequest.onHeadersReceived & alias globalThis.browser = globalThis.chrome in main world
    if (!this.layer2PostInstalled.has(targetSession) && typeof targetSession.registerPreloadScript === 'function') {
      try {
        this.registerPreloadPair(targetSession, `baglib-ext-post-${scopeKey}`, 'browser-namespace-post.preload.js');
        this.layer2PostInstalled.add(targetSession);
      } catch (err) {
        console.warn('[BrowserExtensionLoader] Layer 2 post-preload notice:', errorMessage(err));
      }
    }

    // Layer 3: DNR rule engine & MV3 offscreen document shim
    dnrRuleEngine.attachToSession(targetSession as unknown as Session);
    offscreenShim.attachToSession(targetSession as unknown as Session);
  }

  private isRecordReplaced(record: BrowserExtensionRecord): boolean {
    try {
      return Boolean(BrowserExtensionLoader.replacedBy?.(record));
    } catch {
      return false;
    }
  }

  private async loadEnabledForScope(targetSession: ExtensionSessionLike, mode: 'feed' | 'core'): Promise<void> {
    const records = this.readRecords().filter((r) =>
      mode === 'feed' ? r.enabled : r.enabled && r.scope === 'whole_app',
    );
    const hasPendingBlocker = records.some((r) => r.hasWebRequest && !this.isRecordReplaced(r));
    if (hasPendingBlocker) {
      this.pendingBlockerLoads.set(targetSession, (this.pendingBlockerLoads.get(targetSession) ?? 0) + 1);
      this.syncWebRequestOwner(targetSession);
    }
    try {
      await Promise.all(records.map((record) => this.loadRecordIntoSessionWithTimeout(record, targetSession)));
    } finally {
      if (hasPendingBlocker) {
        const nextCount = (this.pendingBlockerLoads.get(targetSession) ?? 1) - 1;
        if (nextCount <= 0) this.pendingBlockerLoads.delete(targetSession);
        else this.pendingBlockerLoads.set(targetSession, nextCount);
        this.syncWebRequestOwner(targetSession);
      }
    }
  }

  private async loadRecordIntoTargetSessions(record: BrowserExtensionRecord): Promise<void> {
    const targets: ExtensionSessionLike[] = [];
    if (this.feedReadyComplete) {
      targets.push(...this.attachedFeedSessions);
    }
    if (record.scope === 'whole_app') {
      await this.ensureCoreHostActive();
      targets.push(...this.attachedCoreSessions);
    }
    for (const ses of targets) {
      await this.loadRecordIntoSessionWithTimeout(record, ses);
    }
  }

  private async loadRecordIntoSessionWithTimeout(
    record: BrowserExtensionRecord,
    targetSession: ExtensionSessionLike,
  ): Promise<void> {
    this.readyStates.set(record.id, 'loading');
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        this.loadRecordIntoSession(record, targetSession),
        new Promise<void>((_, reject) => {
          timer = setTimeout(() => reject(new Error('extension-ready-timeout')), EXTENSION_READY_TIMEOUT_MS);
        }),
      ]);
    } catch (err) {
      const msg = errorMessage(err);
      if (msg === 'extension-ready-timeout') {
        this.readyStates.set(record.id, 'timeout');
        this.lastErrors.set(record.id, `Timed out waiting for extension readiness (${EXTENSION_READY_TIMEOUT_MS}ms)`);
      } else {
        this.readyStates.set(record.id, 'error');
        this.lastErrors.set(record.id, msg || 'load-failed');
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * KEY-635: extensions another BagLib feature does instead (HaramBlur, while BagLib's own modesty filter is on) are
   * not loaded, so pages are not filtered twice.
   */
  private static replacedBy: ((record: BrowserExtensionRecord) => boolean) | null = null;
  public static setReplacedExtensions(test: (record: BrowserExtensionRecord) => boolean): void {
    BrowserExtensionLoader.replacedBy = test;
  }

  private async loadRecordIntoSession(record: BrowserExtensionRecord, targetSession: ExtensionSessionLike): Promise<void> {
    try {
      if (BrowserExtensionLoader.replacedBy?.(record)) {
        this.readyStates.set(record.id, 'idle');
        this.lastErrors.delete(record.id);
        return;
      }
    } catch { /* load it as usual */ }
    if (!fs.existsSync(path.join(record.path, 'manifest.json'))) {
      this.readyStates.set(record.id, 'error');
      this.lastErrors.set(record.id, 'missing-manifest');
      return;
    }

    const sessionMap = this.runtimeIdsBySession.get(record.id) ?? new Map<ExtensionSessionLike, string>();
    if (!this.runtimeIdsBySession.has(record.id)) {
      this.runtimeIdsBySession.set(record.id, sessionMap);
    }

    const existingId = sessionMap.get(targetSession);
    if (existingId && this.getExtensionsFromSession(targetSession).some((e) => e.id === existingId)) {
      this.readyStates.set(record.id, 'ready');
      return;
    }

    // Some extensions need BagLib's compatibility copy (storage Electron lacks); others load from their folder.
    const loadPath = await resolveLoadPath(
      record.path,
      path.join(path.dirname(this.getExtensionsBaseDir()), 'extensions-compat'),
      record.id,
    );
    if (loadPath !== record.path) {
      // Chromium keeps a registered extension service worker and its script between runs. One saved before BagLib's
      // helper existed keeps starting without it and fails, so drop only that saved worker; the extension's settings
      // (its own storage) are kept.
      const id = compatExtensionId(loadPath);
      const ses = targetSession as unknown as Session;
      if (id && typeof ses.clearStorageData === 'function') {
        await ses.clearStorageData({ origin: `chrome-extension://${id}`, storages: ['serviceworkers'] }).catch(() => undefined);
      }
    }
    const loaded = await this.loadIntoSessionApi(targetSession, loadPath);
    sessionMap.set(targetSession, loaded.id);

    const inspected = this.inspectDirectory(record.path);
    if (inspected.ok && inspected.metadata.hasDeclarativeNetRequest) {
      dnrRuleEngine.registerExtension(
        loaded.id,
        record.path,
        inspected.metadata.ruleResources ?? [],
        targetSession as unknown as Session,
      );
    }

    this.syncWebRequestOwner(targetSession);
    this.readyStates.set(record.id, 'ready');
    this.lastErrors.set(record.id, null);
  }

  /**
   * Electron gives a session one request hook. When a request-filtering extension (uBlock, MV2 webRequest) runs in a
   * session, BagLib's MV3 rule shim must not take that hook: doing so hid every request from uBlock (it stopped
   * blocking) and ran each request through the main process. MV3 rules then apply only where no such blocker runs.
   */
  private syncWebRequestOwner(targetSession: ExtensionSessionLike): void {
    const ids = new Set(this.getExtensionsFromSession(targetSession).map((e) => e.id));
    const blockerPending = (this.pendingBlockerLoads.get(targetSession) ?? 0) > 0;
    const blockerLoaded =
      blockerPending ||
      this.readRecords().some((record) => {
        if (!record.enabled || !record.hasWebRequest) return false;
        const runtimeId = this.runtimeIdsBySession.get(record.id)?.get(targetSession);
        return Boolean(runtimeId && ids.has(runtimeId));
      });
    try {
      dnrRuleEngine.setSessionHasMv2WebRequest(targetSession as unknown as Session, blockerLoaded);
    } catch {
      // Test doubles without a request hook
    }
  }

  private async loadIntoSessionApi(
    targetSession: ExtensionSessionLike,
    extPath: string,
  ): Promise<{ id: string; name: string }> {
    if (targetSession.extensions && typeof targetSession.extensions.loadExtension === 'function') {
      return targetSession.extensions.loadExtension(extPath, { allowFileAccess: true });
    }
    if (typeof targetSession.loadExtension === 'function') {
      return targetSession.loadExtension(extPath, { allowFileAccess: true });
    }
    throw new Error('session-extensions-api-unavailable');
  }

  private removeFromSessionApi(targetSession: ExtensionSessionLike, runtimeId: string): void {
    if (targetSession.extensions && typeof targetSession.extensions.removeExtension === 'function') {
      targetSession.extensions.removeExtension(runtimeId);
      return;
    }
    if (typeof targetSession.removeExtension === 'function') {
      targetSession.removeExtension(runtimeId);
    }
  }

  private getExtensionsFromSession(targetSession: ExtensionSessionLike): Array<{ id: string; name: string }> {
    try {
      if (targetSession.extensions && typeof targetSession.extensions.getAllExtensions === 'function') {
        return targetSession.extensions.getAllExtensions();
      }
      if (typeof targetSession.getAllExtensions === 'function') {
        return targetSession.getAllExtensions();
      }
    } catch {
      // Ignore destroyed session
    }
    return [];
  }

  private unloadRecordFromSession(recordId: string, targetSession: ExtensionSessionLike): void {
    const sessionMap = this.runtimeIdsBySession.get(recordId);
    if (!sessionMap) return;
    const runtimeId = sessionMap.get(targetSession);
    if (!runtimeId) return;
    try {
      this.removeFromSessionApi(targetSession, runtimeId);
      dnrRuleEngine.unregisterExtension(runtimeId, targetSession as unknown as Session);
      offscreenShim.closeDocument(runtimeId);
    } catch {
      // Safe fallback
    }
    sessionMap.delete(targetSession);
    this.syncWebRequestOwner(targetSession);
  }

  private unloadRecordFromAllSessions(recordId: string): void {
    const sessionMap = this.runtimeIdsBySession.get(recordId);
    if (!sessionMap) return;
    for (const [ses, runtimeId] of sessionMap.entries()) {
      try {
        this.removeFromSessionApi(ses, runtimeId);
        dnrRuleEngine.unregisterExtension(runtimeId, ses as unknown as Session);
        offscreenShim.closeDocument(runtimeId);
      } catch {
        // Ignore
      }
    }
    const sessions = [...sessionMap.keys()];
    sessionMap.clear();
    for (const ses of sessions) this.syncWebRequestOwner(ses);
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
    defaultLocale?: string,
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

  private readCoreBootGuard(): CoreBootGuardState {
    try {
      const p = this.getCoreBootGuardPath();
      if (!fs.existsSync(p)) return { consecutiveCrashes: 0, active: false };
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as Partial<CoreBootGuardState>;
      return {
        consecutiveCrashes: typeof parsed.consecutiveCrashes === 'number' ? parsed.consecutiveCrashes : 0,
        active: parsed.active === true,
      };
    } catch {
      return { consecutiveCrashes: 0, active: false };
    }
  }

  private writeCoreBootGuard(state: CoreBootGuardState): void {
    try {
      const p = this.getCoreBootGuardPath();
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, JSON.stringify(state), 'utf8');
    } catch {
      // Ignore write error
    }
  }

  private revertWholeAppToFeedScope(): void {
    const records = this.readRecords();
    let changed = false;
    const next = records.map((r) => {
      if (r.scope === 'whole_app') {
        changed = true;
        return { ...r, scope: 'feed_browser' as const };
      }
      return r;
    });
    if (changed) {
      this.writeRecords(next);
    }
  }

  private toStatus(record: BrowserExtensionRecord): BrowserExtensionStatus {
    const existsOnDisk = fs.existsSync(path.join(record.path, 'manifest.json'));
    const sessionMap = this.runtimeIdsBySession.get(record.id);
    let loadedExtensionId: string | null = null;
    let loadedInFeed = false;
    let loadedInCore = false;

    if (sessionMap) {
      for (const [ses, runtimeId] of sessionMap.entries()) {
        if (this.getExtensionsFromSession(ses).some((ext) => ext.id === runtimeId)) {
          loadedExtensionId = loadedExtensionId ?? runtimeId;
          if (this.attachedCoreSessions.has(ses)) loadedInCore = true;
          else loadedInFeed = true;
        }
      }
    }

    const loaded = loadedInFeed || loadedInCore;
    const optionsUrl =
      loadedExtensionId && record.optionsPage
        ? `chrome-extension://${loadedExtensionId}/${record.optionsPage.replace(/^\/+/, '')}`
        : null;

    return {
      ...record,
      existsOnDisk,
      loadedExtensionId,
      loaded,
      loadedInFeed,
      loadedInCore,
      readyState: this.readyStates.get(record.id) ?? (loaded ? 'ready' : 'idle'),
      optionsUrl,
      lastError: this.lastErrors.get(record.id) ?? null,
    };
  }
}

export async function ensureFeedExtensionsReady(): Promise<void> {
  return BrowserExtensionLoader.getInstance().ensureFeedExtensionsReady();
}

/**
 * Waits for extension start-up, but never longer than `maxMs`: a page or article should not sit white while a cold
 * extension host starts (KEY-613). Start-up keeps going in the background; the wait only caps how long a page waits.
 */
export async function waitAtMost(ready: Promise<unknown>, maxMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  await Promise.race([
    ready.catch(() => undefined),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, maxMs);
    }),
  ]);
  if (timer) clearTimeout(timer);
}

/** Starts the feed's and Coursera's extensions soon after launch, so their first page doesn't wait (KEY-613). */
export function warmBrowsingExtensions(which: 'feed' | 'coursera', partition: string, delayMs: number): void {
  const timer = setTimeout(() => {
    const loader = BrowserExtensionLoader.getInstance();
    const work =
      which === 'feed'
        ? loader.ensureFeedExtensionsReady()
        : loader.ensureBrowsingSessionReady(session.fromPartition(partition) as unknown as ExtensionSessionLike, 'coursera');
    void work.catch((error) => console.warn(`[baglib:extensions] Starting the ${which} extensions early failed:`, error));
  }, delayMs);
  timer.unref?.();
}
