// KEY-623: must stay the first import, so a moved data folder is used before anything reads it.
import './data-location-boot';
import { STALL_REPORT_MS, requestsSince, setFreezeLogSink } from './ipc-watch';
import { getCrashLog, installCrashLogHooks, logCrash, logFreezeLine } from './crash-log-host';
import { describeStall } from './stall-report';
import { startFreezeProfiler, traceStartup } from './freeze-profiler';
import { cleanUpLeftovers } from './services/storage-cleanup';
import { removeFolderLeftByMove, settleDataLocationAtStart } from './data-move';
import { registerAppStorageIpc, startStorageWatch, stopStorageWatch } from './ipc/app-storage';
import { installPageFilter, registerModestyIpc, registerModestyPageIpc } from './ipc/modesty';
import { modestyEngine } from './services/modesty/engine-host';
import { getDatabasePath } from './database/connection';
import { busyPercentBetween, cpuTotals } from './services/heavy-work';
import { installExtensionWarningFilter } from './extension-warnings';
installExtensionWarningFilter();
import { editorDirectory, registerResearchEditorIpc, RESEARCH_EDITOR_AVAILABILITY_CHANNEL, RESEARCH_EDITOR_BLOB_READ_CHANNEL } from './ipc/research-editor';
import { researchEditorFile } from './services/research-editor-serving';
import { MANUSCRIPT_CHANNELS, registerManuscriptIpc } from './ipc/manuscripts';
import { installEditorContextMenu } from './services/editor-context-menu';
import { parseDeepLink, protocolRegistrationArgs } from '../shared/deep-link';
import { errorMessage } from '../shared/errors';
import { confirmedQuitCleanup } from './services/quit-cleanup';
import { appPageOrigins, guardIpc, keepOwnPages } from './ipc-guard';
import { installLiveHarnessWindowMode, isLiveHarnessRun } from './live-harness-window';
import { installVisibleWindows } from './window-visibility';
import { app, BrowserWindow, Menu, protocol, dialog, ipcMain, net, session, contentTracing } from "electron";
import { isAllowedSessionPermission } from '../shared/voice-notes';
import { translations } from '../renderer/translations';
import { registerKnowledgeHistoryIpc } from './ipc/knowledge-history';
import path from "path";
import fs from "fs";
import { setupSystemIPC } from "./ipc/system";
import { setupDatabaseIPC } from "./ipc/database";
import { setupMetadataIPC } from "./ipc/metadata";
import { setupShamelaIPC } from './ipc/shamela';
import { registerFirstBookIpc } from './ipc/first-book';
import { setupDigitalIPC } from "./ipc/digital";
import { setupPhysicalIPC } from "./ipc/physical";
import { setupLibraryViewsIPC } from "./ipc/library-views";
import { setupCategoriesIPC } from "./ipc/categories";
import { setupSearchIPC } from "./ipc/search";
import { registerAddMaterialIpc } from "./ipc/add-material";
import { registerDocumentScanIpc } from './ipc/document-scan';
import { registerPageSaveIpc } from "./ipc/page-save";
import { registerSearchWindowIpc } from "./ipc/search-window";
import { registerSettingsWindowIpc } from "./ipc/settings-window";
import { setupEnrichmentIPC } from "./ipc/enrichment";
import { registerOcrIpc } from "./ipc/ocr";
import { registerQuranOnlineIpc } from './ipc/quran-online';
import { installSuppliedLexicons, registerDictionaryIpc } from "./ipc/dictionary";
import { registerAIIpc } from "./ipc/ai";
import { registerExplainBackIpc } from "./ipc/explain-back";
import { registerAiActionsIpc } from "./ipc/ai-actions";
import { registerAudioIpc, shutdownAudioIpc } from "./ipc/audio";
import { registerCloudSyncIpc } from "./ipc/cloud-sync";
import { registerDriveBackupIpc } from "./ipc/drive-backup";
import { registerOpdsIpcHandlers } from "./ipc/opds";
import { registerWebClipperIpcHandlers } from "./ipc/web-clipper";
import { registerPdfExportIpcHandlers } from "./ipc/pdf-export";
import { registerReadingStatisticsIpc } from "./ipc/reading-statistics";
import { registerSecurityIpc } from "./ipc/security";
import { registerReaderPluginsIpc } from "./ipc/reader-plugins";
import { registerBrowserExtensionsIpc } from "./ipc/browser-extensions";
import { registerAnkiConnectIpc } from "./ipc/anki-connect";
import { registerSunnahIpc, shutdownSunnahServices } from "./ipc/sunnah";
import { registerQuranIpc, shutdownQuranServices } from "./ipc/quran";
import { isAthanSchedulerRunning, registerAthanIpc, startAthanScheduler, stopAthanScheduler } from "./ipc/athan";
import { registerNotificationIpc } from "./ipc/notifications";
import { registerStudyNotesIpc } from "./ipc/study-notes";
import { registerWritingExportIpc } from "./ipc/writing-export";
import { registerDataExportIpc } from "./ipc/data-export";
import { registerBoardsIpc } from "./ipc/boards";
import { registerStudyAssistantIpc } from "./ipc/study-assistant";
import { registerBookRevisionIpc } from "./ipc/book-revision";
import { registerPersonDeckIpc } from "./ipc/person-decks";
import { registerLexiconDeckIpc } from "./ipc/lexicon-decks";
import { registerRevisionRecommendationIpc } from "./ipc/revision-recommendations";
import { registerAnkiPackageIpc } from "./ipc/anki-package";
import { registerPersonalListsIpc } from "./ipc/personal-lists";
import { registerMaterialSaveIpc, initializeMaterialSave, shutdownMaterialSave } from "./ipc/material-save";
import { registerPdfCompareIpc } from "./ipc/pdf-compare";
import { registerPdfEditorIpc, shutdownPdfViewCaches } from "./ipc/pdf-editor";
import { registerPoetryIpc, shutdownPoetryServices } from './ipc/poetry';
import { registerKnowledgeCardIpc } from './ipc/knowledge-cards';
import { deckSyncScheduler } from './services/deck-sync-scheduler';
import { registerStudyPlannerIpc, startPlannerReminders } from './ipc/study-planner';
import { registerPathwayIpc } from './ipc/pathways';
import { isFeedIdleSyncRunning, registerFeedIpc, shutdownFeedServices } from './ipc/feed';
import { isRssWatcherRunning, setupRssIpc, startRssWatcher, stopRssWatcher } from './ipc/rss';
import { registerLectureIpc } from './ipc/lectures';
import { registerLibrarySeriesIpc } from './ipc/library-series';
import { registerTranscriptionIpc } from './ipc/transcription';
import { registerCourseIpc } from './ipc/courses';
import { registerBookScannerIpc } from './ipc/book-scanner';
import { registerSourceUrlIpc } from './ipc/source-urls';
import { registerFeatureIpc } from './ipc/features';
import { registerAddonsIpc } from './ipc/addons';
import { AddonStateService } from './services/addons';
import { AddonHost, STATISTICS_RECORDING_CHANNELS } from './services/addon-host';
import { featuresDirectory } from './services/features';
import { setAddedResources } from './services/added-resources';
import { defaultStirlingSidecar } from './services/pdf-editor/stirling';
import { pdfEngineTools } from './services/pdf-editor/tools';
import { stirlingProcessor } from './services/pdf-editor/processor';
import { ocrService } from './services/ocr/ocr.service';
import { isKhatmahRemindersRunning, startKhatmahReminders, stopKhatmahReminders } from './services/quran/khatmah-reminders';
import { applyPendingDatabase, initializeDatabase, closeDatabase, getDatabase } from "./database";
import { repairOverTrimmedTitles } from './services/metadata/title-repair';
import { settingsRepository } from './database/repositories/settings.repository';
import { ContentShieldService } from "./services/shield/content-shield.service";
import { BrowserExtensionLoader, warmBrowsingExtensions } from "./services/browser/extension-loader";
import { FEED_PARTITION } from "../shared/feed";
import { COURSERA_PARTITION } from "./services/courses/coursera-personal";
import { offscreenShim } from "./services/browser/offscreen-shim";
import { installPdfDiagnosticFilter } from "./services/digital/pdf-diagnostics";
import { streamAssetResponse } from './services/digital/asset-range';
import { getOrCreateCoverThumbnail, thumbnailWidthFromQuery } from './services/cover-thumbnail.service';
import { createWindowRegistry } from './window-registry';
import { shouldQuitAfterClose } from './last-window';
import { createTabTransferBroker } from './workspace-windows';
import {
  parseClosed, parsePrefs, parseTabs, TAB_LIMITS, WORKSPACE_CLOSED_SETTING, WORKSPACE_PREFS_SETTING,
  type TabsState,
} from '../shared/workspace-tabs';
import {
  parseSavedSecondaryWindows, serializeSavedSecondaryWindows, WORKSPACE_WINDOW_CHANNELS, WORKSPACE_WINDOWS_SETTING,
  type SavedSecondaryWindow, type ScreenPoint, type WindowBounds,
} from '../shared/workspace-window-transfer';

// Before any handler is registered, here or in the IPC files.
guardIpc(ipcMain, appPageOrigins());
installPdfDiagnosticFilter();
setFreezeLogSink(logFreezeLine);
installCrashLogHooks();

// Global process error boundary to intercept uncaught exceptions and unhandled promise rejections,
// preventing abrupt Node process exits or terminal crash artifacts during transient network failures.
process.on('unhandledRejection', (reason: unknown) => {
  const message = errorMessage(reason);
  const stack = reason instanceof Error ? reason.stack : undefined;
  console.warn('[baglib:process] Intercepted unhandled async rejection:', message);
  logCrash({ level: 'error', process: 'main', event: 'unhandledRejection', message, stack });
});

process.on('uncaughtException', (error: Error) => {
  const message = error?.message || String(error);
  console.error('[baglib:process] Intercepted uncaught exception:', message);
  logCrash({ level: 'error', process: 'main', event: 'uncaughtException', message, stack: error?.stack });
});

const isDev = !app.isPackaged;
// KEY-740: an unpacked run can load the built page (app://) like the installed app, so start-up timing measures what users get.
const useDevServer = isDev && process.env.BAGLIB_RENDERER !== 'export';
// Live test harnesses keep their windows off-screen and unfocused (BAGLIB_LIVE_VISIBLE=1 to watch).
const liveHarness = isDev && installLiveHarnessWindowMode(app);
// A direct `npm run dev` or app start shows its windows even when the terminal started the process hidden.
if (!liveHarness) installVisibleWindows(app);
const rendererDirectory = path.join(__dirname, '../../out');
const loadApp = (window: BrowserWindow) => window.loadURL('app://-/');

// Register privileged custom schemes before app.whenReady()
// Grants standard, secure, fetch, streaming, CORS, and CSP privileges to reader assets.
// The renderer and optional editor share this standard origin.
queueMicrotask(() => protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      allowServiceWorkers: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      codeCache: true,
    },
  },
  {
    // KEY-624: the hidden modesty engine page, its LiteRT WASM and models.
    scheme: 'baglib-modesty',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
  {
    scheme: 'baglib-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
  {
    scheme: 'local-pdf',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
  {
    scheme: 'crx',
    privileges: {
      standard: true,
      secure: true,
      bypassCSP: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]));

let mainWindow: BrowserWindow | null = null;
let isAppQuitting = false;
const windowRegistry = createWindowRegistry<BrowserWindow>();
const tabTransfers = createTabTransferBroker<BrowserWindow>({
  registry: windowRegistry,
  createWindow: opts => createWindow({ secondary: true, position: opts?.position }),
});

function readSavedSecondaryWindows(): SavedSecondaryWindow[] {
  try {
    return parseSavedSecondaryWindows(settingsRepository.get(WORKSPACE_WINDOWS_SETTING));
  } catch {
    return [];
  }
}

function writeSavedSecondaryWindows(windows: readonly SavedSecondaryWindow[]): void {
  try {
    settingsRepository.set(WORKSPACE_WINDOWS_SETTING, serializeSavedSecondaryWindows(windows));
  } catch (err) {
    console.warn('[baglib:tabs] Failed to persist secondary windows:', errorMessage(err));
  }
}

ipcMain.handle(WORKSPACE_WINDOW_CHANNELS.moveTab, (event, payload: unknown) => tabTransfers.moveTabToNewWindow(event.sender.id, payload));
ipcMain.handle(WORKSPACE_WINDOW_CHANNELS.windowReady, event => tabTransfers.windowReady(event.sender.id));
ipcMain.handle(WORKSPACE_WINDOW_CHANNELS.saveWindowTabs, (event, rawState: unknown) => {
  const win = windowRegistry.fromWebContents(event.sender.id);
  const windowKey = tabTransfers.getWindowKey(event.sender.id);
  if (!win || !windowKey) return false;
  const parsed = parseTabs(rawState);
  const existing = readSavedSecondaryWindows().filter(entry => entry.windowKey !== windowKey);
  if (parsed.tabs.length > 0) {
    existing.push({ windowKey, bounds: win.getBounds(), state: parsed });
  }
  writeSavedSecondaryWindows(existing);
  return true;
});
let studyNavigationReady = false;
const pendingStudyTargets: string[] = [];
function flushStudyTargets() {
  if (!studyNavigationReady || !mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoading()) return;
  for (const target of pendingStudyTargets.splice(0)) mainWindow.webContents.send('study:navigate', target);
}
function receiveStudyLink(url: string): boolean {
  const target = parseDeepLink(url);
  if (!target) return false;
  // Bound untrusted input while the renderer is starting or reloading.
  if (pendingStudyTargets.length >= 32) pendingStudyTargets.shift();
  pendingStudyTargets.push(target);
  flushStudyTargets();
  return true;
}
ipcMain.on('study:navigation-ready', event => {
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) return;
  studyNavigationReady = true;
  flushStudyTargets();
});

// MIME type map for streaming digital book formats and internal asset files
const MIME_BY_EXT: Record<string, string> = {
  '.epub': 'application/epub+zip',
  '.pdf': 'application/pdf',
  '.mobi': 'application/x-mobipocket-ebook',
  '.azw3': 'application/vnd.amazon.mobi8-ebook',
  '.azw': 'application/vnd.amazon.ebook',
  '.fb2': 'application/x-fictionbook+xml',
  '.fbz': 'application/x-zip-compressed-fb2',
  '.cbz': 'application/vnd.comicbook+zip',
  '.cbr': 'application/vnd.comicbook-rar',
  '.cbt': 'application/x-tar',
  '.cb7': 'application/x-7z-compressed',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.xhtml': 'application/xhtml+xml; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4b': 'audio/mp4',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  // Chromium reads QuickTime and Matroska through its MP4 and WebM demuxers.
  '.mov': 'video/mp4',
  '.mkv': 'video/webm',
};

function resolveLocalFilePath(rawUrlPath: string): string | null {
  let decodedPath = rawUrlPath;
  try {
    decodedPath = decodeURIComponent(rawUrlPath);
  } catch {}

  // Strip leading slashes, e.g. "///C:/..." or "/C:/..." -> "C:/..."
  decodedPath = decodedPath.replace(/^\/+/, '');
  // If Windows drive letter followed by slash or colon, e.g. "C:/..." or "c:/..."
  if (/^[a-zA-Z]:[\\/]/.test(decodedPath)) {
    decodedPath = path.normalize(decodedPath);
  } else if (/^[a-zA-Z][\\/]/.test(decodedPath)) {
    decodedPath = path.normalize(`${decodedPath[0]}:${decodedPath.slice(1)}`);
  } else {
    decodedPath = path.normalize(`/${decodedPath}`);
  }

  if (fs.existsSync(decodedPath)) {
    return decodedPath;
  }
  const candidate1 = path.resolve(process.cwd(), '..', decodedPath);
  if (fs.existsSync(candidate1)) return candidate1;
  const candidate2 = path.resolve(process.cwd(), decodedPath);
  if (fs.existsSync(candidate2)) return candidate2;
  return null;
}

async function handleAssetProtocolRequest(request: Request): Promise<Response> {
  const origin = request.headers.get('origin');
  const allowedOrigin = origin === 'http://localhost:3000' || origin === 'http://127.0.0.1:3000' || origin === 'app://-';
  if (origin && origin !== 'null' && !allowedOrigin) return new Response(null, { status: 403 });
  const corsHeaders: Record<string, string> = allowedOrigin ? {
    'Access-Control-Allow-Origin': origin!,
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range',
    'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges, Content-Length',
    'Vary': 'Origin',
  } : {};
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { ...corsHeaders, Allow: 'GET, HEAD, OPTIONS' } });
  try {
    let rawPath = request.url.replace(/^(baglib-asset|local-pdf):\/\//, '');
    const hashIndex = rawPath.indexOf('#');
    if (hashIndex !== -1) rawPath = rawPath.slice(0, hashIndex);
    let queryString = '';
    const questionIndex = rawPath.indexOf('?');
    if (questionIndex !== -1) {
      queryString = rawPath.slice(questionIndex + 1);
      rawPath = rawPath.slice(0, questionIndex);
    }

    const filePath = resolveLocalFilePath(rawPath);
    if (!filePath) {
      return new Response("File not found on disk", { status: 404 });
    }

    const thumbWidth = queryString ? thumbnailWidthFromQuery(new URLSearchParams(queryString).get('thumb')) : null;
    if (thumbWidth) {
      const thumbsDir = path.join(app.getPath('userData'), 'covers', 'thumbs');
      const thumb = await getOrCreateCoverThumbnail(filePath, { thumbsDir, width: thumbWidth });
      if (thumb) {
        return await streamAssetResponse(request, thumb.path, thumb.mimeType, {
          ...corsHeaders,
          'Cache-Control': 'public, max-age=31536000, immutable',
        });
      }
    }

    const ext = path.extname(filePath).toLowerCase();
    const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';
    const extraHeaders = mimeType.startsWith('image/')
      ? { ...corsHeaders, 'Cache-Control': 'private, max-age=3600' }
      : corsHeaders;
    return await streamAssetResponse(request, filePath, mimeType, extraHeaders);
  } catch (err: unknown) {
    console.error('[baglib:protocol] Error streaming asset:', err);
    return new Response('Internal asset streaming error', { status: 500 });
  }
}

async function createWindow(options: {
  secondary?: boolean;
  position?: ScreenPoint;
  bounds?: WindowBounds;
  restored?: { windowKey: string; state: TabsState };
} = {}): Promise<BrowserWindow> {
  const initialBounds = options.bounds
    ? { x: options.bounds.x, y: options.bounds.y, width: options.bounds.width, height: options.bounds.height }
    : options.position
      ? { x: Math.round(options.position.x - 120), y: Math.round(options.position.y - 24), width: 1200, height: 800 }
      : { width: 1200, height: 800 };
  const win = new BrowserWindow({
    show: false,
    ...initialBounds,
    backgroundColor: '#0e161b',
    webPreferences: {
      autoplayPolicy: 'no-user-gesture-required',
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      // Same-origin protection stays on (KEY-568): feed articles, extensions and embedded players must not reach
      // BagLib's own page or its preload API. Local files come through the baglib-asset/local-pdf schemes, which
      // send CORS headers, and local services that refuse BagLib's origin (AnkiConnect) go through the main process.
      webSecurity: true,
      plugins: true,
      // KEY-670: live harnesses drive screens directly, so the first-use guides wait unless a run asks for them.
      additionalArguments: [
        ...(options.secondary ? ['--baglib-secondary-window'] : []),
        ...(isLiveHarnessRun() && process.env.BAGLIB_LIVE_GUIDES !== '1' ? ['--baglib-hold-screen-guides'] : []),
      ],
    },
  });
  const webContentsId = win.webContents.id;
  if (options.restored) {
    tabTransfers.registerRestoredWindow(webContentsId, options.restored.windowKey, options.restored.state);
  }
  if (!options.secondary) mainWindow = win;
  windowRegistry.add(win);
  hadAppWindow = true;
  win.on('focus', () => windowRegistry.noteFocus(win));
  win.on('closed', () => {
    windowRegistry.remove(win);
    if (mainWindow === win) mainWindow = windowRegistry.primary() ?? null;
    if (options.secondary) {
      const windowKey = tabTransfers.getWindowKey(webContentsId);
      tabTransfers.forgetWindow(webContentsId);
      if (!isAppQuitting && windowKey) {
        const allSaved = readSavedSecondaryWindows();
        const closing = allSaved.find(entry => entry.windowKey === windowKey);
        writeSavedSecondaryWindows(allSaved.filter(entry => entry.windowKey !== windowKey));
        if (closing && closing.state.tabs.length > 0) {
          try {
            const existingClosed = parseClosed(settingsRepository.get(WORKSPACE_CLOSED_SETTING));
            const nextClosed = [...closing.state.tabs, ...existingClosed].slice(0, TAB_LIMITS.maxClosed);
            settingsRepository.set(WORKSPACE_CLOSED_SETTING, nextClosed);
          } catch {}
          const primary = windowRegistry.primary();
          if (primary && !primary.isDestroyed()) {
            primary.webContents.send(WORKSPACE_WINDOW_CHANNELS.appendClosedTabs, closing.state.tabs);
          }
        }
      }
    }
  });

  keepOwnPages(win.webContents);
  installEditorContextMenu(win);
  if (!options.secondary) {
    studyNavigationReady = false;
    win.webContents.on('did-start-loading', () => { studyNavigationReady = false; });
    win.webContents.on('did-finish-load', () => {
      flushStudyTargets();
      if (addonHost.isEnabled('browserExtensions')) {
        BrowserExtensionLoader.getInstance().markCoreBootClean();
      }
    });
  }

  // ADR-012 retains the stuck-renderer fallback. A responding manuscript guard can hold it
  // while its asynchronous save finishes, then explicitly approve or cancel the close.
  {
    const owner = win;
    let allowed = false;
    let waiting = false;
    owner.on('close', event => {
      if (allowed || owner.webContents.isDestroyed() || owner.webContents.isCrashed()) return;
      event.preventDefault();
      if (waiting) return;
      waiting = true;
      const cleanup = () => {
        clearTimeout(fallback);
        waiting = false;
        ipcMain.removeListener('app:close-answer', answer);
        ipcMain.removeListener('app:close-hold', hold);
        owner.removeListener('closed', cleanup);
      };
      const fromOwner = (message: Electron.IpcMainEvent) => message.sender === owner.webContents && message.senderFrame === owner.webContents.mainFrame;
      const answer = (message: Electron.IpcMainEvent, close: boolean) => {
        if (!fromOwner(message)) return;
        cleanup();
        if (close) { allowed = true; if (!owner.isDestroyed()) owner.close(); }
      };
      const hold = (message: Electron.IpcMainEvent) => { if (fromOwner(message)) clearTimeout(fallback); };
      const fallback = setTimeout(() => { cleanup(); allowed = true; if (!owner.isDestroyed()) owner.close(); }, 5000);
      ipcMain.on('app:close-answer', answer);
      ipcMain.on('app:close-hold', hold);
      owner.once('closed', cleanup);
      owner.webContents.send('app:close-requested');
    });
  }
  win.once('ready-to-show', () => {
    win?.show();
    win?.focus();
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    if (errorCode !== -3) {
      console.warn(`[baglib:renderer] Navigation failed (${errorCode}: ${errorDescription}) on ${validatedURL}`);
    }
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[baglib:renderer] Render process gone: reason=${details.reason} exitCode=${details.exitCode}`);
  });

  // Freeze log (KEY-585): when the window stops answering, say so and for how long, so a freeze can be traced.
  let unresponsiveSince = 0;
  win.on('unresponsive', () => {
    unresponsiveSince = Date.now();
    const line = '[baglib:freeze] The BagLib window stopped responding.';
    console.warn(line);
    logFreezeLine(line);
  });
  win.on('responsive', () => {
    if (unresponsiveSince) {
      const line = `[baglib:freeze] The BagLib window responds again after ${Date.now() - unresponsiveSince} ms.`;
      console.warn(line);
      logFreezeLine(line);
    }
    unresponsiveSince = 0;
  });

  if (options.secondary) {
    // One attempt, not awaited: the first window already proved the page loads, and the transfer broker must record
    // the waiting tab before the page's renderer can ask for it.
    void (useDevServer ? win.loadURL(process.env.BAGLIB_DEV_URL || 'http://localhost:3000') : loadApp(win)).catch(() => undefined);
    return win;
  }
  if (useDevServer) {
    const devUrl = process.env.BAGLIB_DEV_URL || "http://localhost:3000";
    let loaded = false;
    const maxRetries = 60;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      if (!win || win.isDestroyed()) break;
      try {
        await win.loadURL(devUrl);
        loaded = true;
        console.log(`[baglib] Successfully connected to dev server on attempt ${attempt}.`);
        if (win && !win.isDestroyed()) {
          win.show();
          win.focus();
        }
        break;
      } catch {
        if (attempt === 1 || attempt % 5 === 0) {
          console.log(`[baglib] Dev server not ready yet (attempt ${attempt}/${maxRetries}), retrying in 500ms...`);
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    if (!loaded && win && !win.isDestroyed()) {
      console.error(`[baglib] Could not connect to dev server at ${devUrl} after ${maxRetries} attempts.`);
    }
  } else {
    await loadApp(win);
  }
  return win;
}

// Single-instance lock and OS file association / protocol routing
const registration = protocolRegistrationArgs(app.isPackaged, process.env.BAGLIB_REGISTER_PROTOCOL, process.execPath, process.argv[1] ? path.resolve(process.argv[1]) : undefined);
if (registration) {
  if (registration.length === 1) app.setAsDefaultProtocolClient(registration[0]);
  else app.setAsDefaultProtocolClient(...registration);
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
  process.exit(0);
} else {
  app.on('second-instance', (_event, argv) => {
    const hasStudyLink = argv.some(receiveStudyLink);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      const openArg = !hasStudyLink && argv.find(
        (arg) => !/^baglib:/iu.test(arg) && !arg.startsWith('--') && !arg.endsWith('.exe') && fs.existsSync(arg)
      );
      if (openArg) {
        mainWindow.webContents.send('reader:open-file', openArg);
      }
    } else if (hadAppWindow && !shutdownStarted) {
      // Only a small window (the planner or prayer widget) is still open: starting BagLib again opens the main window.
      void createWindow();
    }
  });
}

// Cold starts and macOS URL delivery use the same validated queue.
process.argv.some(receiveStudyLink);
app.on('open-url', (event, url) => {
  event.preventDefault();
  if (!receiveStudyLink(url)) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (mainWindow) {
    mainWindow.webContents.send('reader:open-file', filePath);
  }
});

// Before any handler keeps the open database: a restored, put back or reset library takes its place here.
applyPendingDatabase();

// KEY-588 (A2): Add-on Host gates add-on IPC handlers and owns add-on background jobs.
const addonStateService = new AddonStateService();
const addonHost = new AddonHost({ stateReader: addonStateService, ipc: ipcMain });
if (liveHarness) {
  (globalThis as { __baglibAddonHost?: AddonHost }).__baglibAddonHost = addonHost;
}

// Core IPC Handlers (never switchable; never guarded by AddonHost)
setupSystemIPC();
setupDatabaseIPC();
setupMetadataIPC();
setupShamelaIPC();
registerFirstBookIpc();
setupDigitalIPC();
registerAddMaterialIpc();
registerDocumentScanIpc();
registerPageSaveIpc();
setupPhysicalIPC();
setupLibraryViewsIPC();
setupCategoriesIPC();
setupSearchIPC();
registerSearchWindowIpc(() => mainWindow ?? windowRegistry.primary() ?? null);
registerSettingsWindowIpc(() => mainWindow ?? windowRegistry.primary() ?? null);
setupEnrichmentIPC();
registerDictionaryIpc();
registerAudioIpc();
registerSecurityIpc();
registerReaderPluginsIpc();
registerNotificationIpc(addonStateService);
registerStudyNotesIpc();
registerWritingExportIpc();
registerDataExportIpc();
registerBoardsIpc();
registerBookRevisionIpc();
registerPersonDeckIpc();
registerLexiconDeckIpc();
registerRevisionRecommendationIpc();
registerPersonalListsIpc();
registerMaterialSaveIpc();
registerKnowledgeCardIpc();
registerKnowledgeHistoryIpc();
registerStudyPlannerIpc();
registerPathwayIpc();
registerLibrarySeriesIpc();
registerSourceUrlIpc();
setAddedResources(featuresDirectory(app.getPath('userData')));
registerFeatureIpc();
registerAddonsIpc(() => addonHost.sync());
registerAppStorageIpc();
registerModestyIpc();
registerModestyPageIpc();

// Switchable Add-on IPC Handlers (disabled add-ons are deferred at launch and load on enable without restart;
// enabled add-ons remain guarded to throw `addon-disabled` if turned off later)
addonHost.withAddon('feed', () => {
  registerFeedIpc();
  setupRssIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('athan', () => {
  registerAthanIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('courses', () => {
  registerCourseIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('lectures', () => {
  registerLectureIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('anki', () => {
  registerAnkiConnectIpc();
  registerAnkiPackageIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('cloudSync', () => {
  registerCloudSyncIpc();
  registerDriveBackupIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('ai', () => {
  registerAIIpc();
  registerExplainBackIpc();
  registerAiActionsIpc();
  registerStudyAssistantIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('statistics', () => {
  registerReadingStatisticsIpc();
}, { alwaysOn: STATISTICS_RECORDING_CHANNELS });
addonHost.withAddon('browserExtensions', () => {
  registerBrowserExtensionsIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('opds', () => {
  registerOpdsIpcHandlers();
}, { deferWhenDisabled: true });
addonHost.withAddon('webClipper', () => {
  registerWebClipperIpcHandlers();
}, { deferWhenDisabled: true });
addonHost.withAddon('bookScanner', () => {
  registerBookScannerIpc(() => addonHost.isEnabled('ai'));
}, { deferWhenDisabled: true });
addonHost.withAddon('quran', () => {
  registerQuranIpc();
  registerQuranOnlineIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('sunnah', () => {
  registerSunnahIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('poetry', () => {
  registerPoetryIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('pdfTools', () => {
  registerPdfEditorIpc();
  registerPdfCompareIpc();
  registerPdfExportIpcHandlers();
}, { deferWhenDisabled: true });
addonHost.withAddon('ocr', () => {
  registerOcrIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('transcription', () => {
  registerTranscriptionIpc();
}, { deferWhenDisabled: true });
addonHost.withAddon('researchEditor', () => {
  registerManuscriptIpc();
  registerResearchEditorIpc(() => addonHost.isEnabled('researchEditor'));
}, { alwaysOn: [RESEARCH_EDITOR_AVAILABILITY_CHANNEL, RESEARCH_EDITOR_BLOB_READ_CHANNEL, ...MANUSCRIPT_CHANNELS] });

// Add-on background jobs (started after database initialization only when their add-on is enabled)
let crxProtocolRegistered = false;
addonHost.registerJob('browserExtensions', {
  id: 'browserExtensions:core-app',
  start: async () => {
    if (!crxProtocolRegistered && typeof session !== 'undefined' && session.defaultSession) {
      crxProtocolRegistered = true;
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const ece = require('electron-chrome-extensions') as {
          ElectronChromeExtensions?: { handleCRXProtocol?: (s: Electron.Session) => void };
        };
        ece?.ElectronChromeExtensions?.handleCRXProtocol?.(session.defaultSession);
      } catch {
        // Safe fallback if protocol already registered
      }
    }
    await BrowserExtensionLoader.getInstance().initializeCoreAppIfNeeded();
  },
  stop: () => {
    offscreenShim.closeAll();
  },
});
addonHost.registerJob('athan', {
  id: 'athan:scheduler',
  start: () => startAthanScheduler(),
  stop: () => stopAthanScheduler(),
  isRunning: () => isAthanSchedulerRunning(),
});
addonHost.registerJob('quran', {
  id: 'quran:khatmah-reminders',
  start: () => startKhatmahReminders(),
  stop: () => stopKhatmahReminders(),
  isRunning: () => isKhatmahRemindersRunning(),
});
addonHost.registerJob('quran', {
  id: 'quran:workers',
  start: () => {},
  stop: () => shutdownQuranServices(),
});
addonHost.registerJob('sunnah', {
  id: 'sunnah:corpus',
  start: () => {},
  stop: () => shutdownSunnahServices(),
});
addonHost.registerJob('poetry', {
  id: 'poetry:workers',
  start: () => {},
  stop: () => shutdownPoetryServices(),
});
addonHost.registerJob('anki', {
  id: 'anki:deck-sync',
  start: () => deckSyncScheduler.start(),
  stop: () => deckSyncScheduler.stop(),
  isRunning: () => deckSyncScheduler.isRunning(),
});
addonHost.registerJob('feed', {
  id: 'feed:rss-watcher',
  start: () => startRssWatcher(),
  stop: () => stopRssWatcher(),
  isRunning: () => isRssWatcherRunning(),
});
// KEY-613: start the browsing extensions a few seconds after launch, so the first Feed or Coursera page doesn't wait.
addonHost.registerJob('feed', {
  id: 'feed:warm-extensions',
  start: () => warmBrowsingExtensions('feed', FEED_PARTITION, 4000),
  stop: () => {},
});
addonHost.registerJob('courses', {
  id: 'courses:warm-extensions',
  start: () => warmBrowsingExtensions('coursera', COURSERA_PARTITION, 7000),
  stop: () => {},
});
addonHost.registerJob('feed', {
  id: 'feed:services',
  start: () => {},
  stop: () => shutdownFeedServices(),
  isRunning: () => isFeedIdleSyncRunning(),
});
addonHost.registerJob('pdfTools', {
  id: 'pdfTools:watched-folders',
  start: () => {
    try {
      const tools = pdfEngineTools();
      stirlingProcessor.startWatchedFoldersDaemon(tools);
    } catch (error) {
      console.warn('[baglib:pdf] Background engine configuration unavailable:', errorMessage(error));
    }
  },
  stop: async () => {
    await Promise.allSettled([stirlingProcessor.stopWatchedFoldersDaemon(), defaultStirlingSidecar.stop()]);
  },
  isRunning: () => stirlingProcessor.isWatchedFoldersDaemonRunning(),
});
addonHost.registerJob('ocr', {
  id: 'ocr:worker',
  start: () => {},
  stop: () => ocrService.shutdown(),
});

// Freeze log (KEY-585): a main-process stall freezes every window and the built-in browser at once.
{
  // KEY-621: in development, name the code behind each stall (BAGLIB_FREEZE_PROFILE=1 turns it on in a packaged app).
  let longStallSeen = false;
  const emitFreeze = (line: string) => {
    console.warn(line);
    logFreezeLine(line);
  };
  if ((!app.isPackaged || process.env.BAGLIB_FREEZE_PROFILE === '1') && process.env.BAGLIB_DISABLE_STARTUP_TRACE !== '1') {
    void app.whenReady().then(() => traceStartup({ contentTracing }, path.join(app.getPath('userData'), 'logs', 'startup-trace.json'), () => longStallSeen, 25_000, emitFreeze));
  }
  const freezeProfiler = !app.isPackaged || process.env.BAGLIB_FREEZE_PROFILE === '1' ? startFreezeProfiler(emitFreeze) : null;
  if (!app.isPackaged) {
    // Say where a listener leak comes from, once per kind.
    const leaks = new Set<string>();
    process.on('warning', warning => {
      if (warning.name !== 'MaxListenersExceededWarning' || leaks.has(warning.message)) return;
      leaks.add(warning.message);
      console.warn(`[baglib:leak] ${warning.message}\n${(warning.stack ?? '').split('\n').slice(1, 9).join('\n')}`);
    });
  }
  let lastTick = Date.now();
  let lastCpuUsage = process.cpuUsage();
  // The whole computer's processor counters, read once a second (cheap enough), so a stall can say how busy it was.
  let computerBase = cpuTotals(), computerTick = 0;
  setInterval(() => {
    const now = Date.now();
    const stall = now - lastTick - 100;
    const cpuUsage = process.cpuUsage();
    if (stall >= STALL_REPORT_MS) {
      const used = (cpuUsage.user - lastCpuUsage.user + cpuUsage.system - lastCpuUsage.system) / 1000;
      emitFreeze(describeStall(stall, requestsSince(lastTick), used, busyPercentBetween(computerBase, cpuTotals())));
      freezeProfiler?.report(lastTick + 100, now);
      if (stall >= 2000) longStallSeen = true;
    }
    if (++computerTick >= 10 || stall >= STALL_REPORT_MS) { computerBase = cpuTotals(); computerTick = 0; }
    lastTick = now;
    lastCpuUsage = cpuUsage;
  }, 100).unref();
}

app.on('child-process-gone', (_event, details) => {
  console.error(`[baglib:app] Child process gone: type=${details.type} reason=${details.reason} exitCode=${details.exitCode} name=${details.name ?? ''}`);
});

app.whenReady().then(async () => {
  if (!await settleDataLocationAtStart()) return;
  // Remove the default Chromium/Electron menu so built-in Edit accelerators
  // (e.g. Ctrl+Z / Ctrl+Shift+Z) don't swallow reader mark history shortcuts.
  Menu.setApplicationMenu(null);
  const staticResponse = async (request: Request) => {
    try {
      const file = await researchEditorFile(request.url, editorDirectory(), rendererDirectory);
      return file ? net.fetch(file) : new Response(null, { status: 404 });
    } catch { return new Response(null, { status: 404 }); }
  };
  protocol.handle('app', staticResponse);
  if (isDev) {
    // Intercept only our editor path. All Next requests bypass this custom HTTP handler.
    protocol.handle('http', request => {
      const url = new URL(request.url);
      if (['http://localhost:3000', 'http://127.0.0.1:3000'].includes(url.origin) && (url.pathname === '/research-editor' || url.pathname.startsWith('/research-editor/'))) return staticResponse(request);
      return net.fetch(request, { bypassCustomProtocolHandlers: true });
    });
  }
  // Initialize Content Shield for ad & redirect protection
  ContentShieldService.getInstance().initialize();

  // KEY-451: Decide only 'media'/'microphone' (audio-only for BagLib's own pages, dev origins only when unpacked);
  // preserve Electron's default allow behavior for all other permissions (clipboard, fullscreen, notifications, embeds).
  if (session.defaultSession) {
    const permissionPolicyOptions = { allowDevOrigins: !app.isPackaged };
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
      const requestDetails = details as { mediaTypes?: readonly string[]; requestingUrl?: string } | undefined;
      callback(
        isAllowedSessionPermission(
          requestDetails?.requestingUrl || webContents?.getURL(),
          permission,
          requestDetails?.mediaTypes,
          permissionPolicyOptions
        )
      );
    });
    session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
      const mediaType = (details as { mediaType?: string } | undefined)?.mediaType;
      return isAllowedSessionPermission(
        requestingOrigin || webContents?.getURL(),
        permission,
        mediaType,
        permissionPolicyOptions
      );
    });
  }

  // Initialize SQLite database and run pending migrations
  try {
    await initializeDatabase();
    if (shutdownStarted) return;
    try {
      const repair = repairOverTrimmedTitles(getDatabase());
      if (repair.repaired > 0) console.info(`[baglib:titles] Restored ${repair.repaired} over-trimmed title(s) from original filenames.`);
    } catch (err) {
      console.warn('[baglib:titles] Over-trimmed title repair skipped:', errorMessage(err));
    }
    // The page's first requests go through the add-on host, so it starts before the window.
    addonHost.start();
    console.log("[baglib] Database initialized successfully.");
  } catch (e) {
    console.error("[baglib] Database initialization failed:", e);
    const language = app.getLocale().startsWith('ar') ? 'ar' : 'en';
    dialog.showErrorBox(translations[language].waveBackupTitle,translations[language].waveBackupFailed);
    app.exit(1);
    return;
  }

  // Register privileged custom streaming protocols
  try {
    protocol.handle('baglib-asset', handleAssetProtocolRequest);
    protocol.handle('local-pdf', handleAssetProtocolRequest);
  } catch (e) {
    console.error("Protocol registration error:", e);
  }

  // The page filter only listens for the Feed and Courses sessions (KEY-740), so it goes before anything can open them.
  installPageFilter();

  // KEY-740: open the window now, so Chromium starts its page and GPU processes while the rest of the start runs.
  // The page needs about 150 ms before its first request; the work below doesn't serve it.
  createWindow();
  try {
    const prefs = parsePrefs(settingsRepository.get(WORKSPACE_PREFS_SETTING));
    if (prefs.restoreTabs) {
      const savedWindows = readSavedSecondaryWindows();
      for (const entry of savedWindows) {
        void createWindow({ secondary: true, bounds: entry.bounds, restored: { windowKey: entry.windowKey, state: entry.state } });
      }
    } else {
      writeSavedSecondaryWindows([]);
    }
  } catch (err) {
    console.warn('[baglib:tabs] Failed to restore secondary windows:', errorMessage(err));
  }

  // After the window: save recovery (a save the page asks for meanwhile waits in its queue), planner reminders and the
  // storage watch.
  try {
    await initializeMaterialSave();
    if (shutdownStarted) return;
    startPlannerReminders();
    if (!isLiveHarnessRun()) startStorageWatch();
    void removeFolderLeftByMove().catch(error => console.warn('[baglib:storage] Old data folder not removed:', errorMessage(error)));
  } catch (e) {
    console.error('[baglib] Start-up step after the window failed:', errorMessage(e));
  }

  // Live harnesses start with empty dictionaries unless they ask for this.
  if (!isLiveHarnessRun() || process.env.BAGLIB_LEXICON_AUTO === '1') setTimeout(() => { if (!shutdownStarted) void installSuppliedLexicons(); }, 5000);

  // KEY-634: AI keys saved before they were encrypted are encrypted once the start has settled,
  // whether or not the AI add-on is on (reading the settings encrypts a plain row).
  setTimeout(() => {
    if (shutdownStarted) return;
    void import('./services/ai/ai-research.service')
      .then(({ AIResearchService }) => { AIResearchService.getInstance().getSettings(); })
      .catch(error => console.warn('[baglib:ai] Key protection skipped:', errorMessage(error)));
  }, 8000).unref?.();

  // KEY-622: remove old update backups and failed poetry imports, after the start has settled.
  if (!isLiveHarnessRun()) setTimeout(() => {
    if (shutdownStarted) return;
    void cleanUpLeftovers(app.getPath('userData'), path.dirname(getDatabasePath())).then(({ removed, bytes }) => {
      if (removed.length) console.info(`[baglib:cleanup] Removed ${removed.length} leftovers, ${Math.round(bytes / 1048576)} MB freed.`);
    }).catch(error => console.warn('[baglib:cleanup] Cleanup skipped:', errorMessage(error)));
  }, 120_000).unref?.();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// Hidden helper windows must not keep BagLib running after its last visible window closes.
let hadAppWindow = false;
app.on('browser-window-created', (_event, win) => {
  win.once('closed', () => setImmediate(() => {
    if (shutdownStarted || quitRequested) return;
    if (shouldQuitAfterClose({ platform: process.platform, hadAppWindow, appWindows: windowRegistry.all().length, windows: BrowserWindow.getAllWindows() })) app.quit();
  }));
});

let shutdownComplete = false;
let shutdownStarted = false;
let quitRequested = false;
app.on('before-quit', event => {
  if (shutdownComplete) return;
  event.preventDefault();
  if (shutdownStarted || quitRequested) return;
  const openWindows = windowRegistry.all().filter(w => !w.isDestroyed());
  if (openWindows.length > 0) {
    isAppQuitting = true;
    quitRequested = true;
    let cancelled = false;
    const onAnswer = (answer: Electron.IpcMainEvent, close: boolean) => {
      if (close === false && openWindows.some(w => !w.isDestroyed() && answer.sender === w.webContents)) {
        cancelled = true;
        isAppQuitting = false;
        quitRequested = false;
        ipcMain.removeListener('app:close-answer', onAnswer);
      }
    };
    const onClosed = () => {
      if (cancelled) return;
      if (windowRegistry.all().every(w => w.isDestroyed())) {
        ipcMain.removeListener('app:close-answer', onAnswer);
        quitRequested = false;
        app.quit();
      }
    };
    ipcMain.on('app:close-answer', onAnswer);
    for (const w of openWindows) {
      w.once('closed', onClosed);
      w.close();
    }
    return;
  }
  shutdownStarted = true;
  stopStorageWatch();
  modestyEngine.close();
  offscreenShim.closeAll();
  ocrService.shutdown();
  void shutdownMaterialSave().then(() => Promise.allSettled([addonHost.shutdown(), confirmedQuitCleanup.run(), shutdownAudioIpc(), shutdownPdfViewCaches(), stirlingProcessor.stopWatchedFoldersDaemon(), defaultStirlingSidecar.stop(), getCrashLog().flush()])).finally(() => {
    shutdownFeedServices();
    closeDatabase();
    shutdownComplete = true;
    app.quit();
  });
});
