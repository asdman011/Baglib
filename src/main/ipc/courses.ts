import { pageWord } from '../services/dialog-words';
import { app, BrowserWindow, dialog, ipcMain, safeStorage, session, shell, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { settingsRepository } from '../database/repositories/settings.repository';
import { COURSERA_API, CourseraClient } from '../services/courses/coursera';
import {
  classifyCourseraWindowUrl,
  courseraNewWindow,
  COURSERA_PARTITION,
  COURSERA_WEB,
  CourseraPersonalClient,
} from '../services/courses/coursera-personal';
import { importPersonalExportFile } from '../services/courses/personal-export';
import { CourseraWorker } from '../services/courses/coursera-worker';
import { readCourseNotesState, syncCourseNotes } from '../services/courses/coursera-notes';
import { researchEditorAssets } from '../services/research-editor-assets';
import { StudyNotesService } from '../services/study-notes';
import { getDatabase, getDatabasePath } from '../database/connection';
import { MAX_PICTURE_BYTES } from '../../shared/note-pictures';
import { translations } from '../../renderer/translations';
import { CourseraEmbed } from '../services/courses/coursera-embed';
import { allowedExternalUrl } from './external-url';
import { validAccount, type CourseraAccount, type CourseraViewCommand, type CourseSessionStatus, type CourseSnapshot } from '../../shared/courses';

const ACCOUNT_KEY = 'courses.coursera.account.v1';
const SNAPSHOT_KEY = 'courses.coursera.v1';
const MAX_CAPTURED_PAYLOADS = 40;
const MAX_CAPTURED_BODY_BYTES = 2 * 1024 * 1024;
const MAX_CAPTURED_TOTAL_BYTES = 10 * 1024 * 1024;
const DENIED_PERMISSIONS = new Set(['media', 'mediaKeySystem', 'camera', 'microphone', 'geolocation', 'notifications']);

const authorize = (event: IpcMainInvokeEvent | IpcMainEvent) => {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000')) throw new Error('invalid-request');
};

// Basic text encryption would leave the secret readable, so only a real OS keystore counts.
const secure = () => safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text';
const readAccount = (): CourseraAccount | null => {
  const stored = settingsRepository.get<string>(ACCOUNT_KEY);
  if (!stored) return null;
  if (!secure()) throw new Error('secure-storage-unavailable');
  return JSON.parse(safeStorage.decryptString(Buffer.from(stored, 'base64'))) as CourseraAccount;
};

// A local stand-in server is used for development checks; installed builds always talk to Coursera.
const client = () => new CourseraClient(!app.isPackaged && process.env.BAGLIB_COURSERA_API ? process.env.BAGLIB_COURSERA_API : COURSERA_API);
const webBase = () => (!app.isPackaged && process.env.BAGLIB_COURSERA_WEB ? process.env.BAGLIB_COURSERA_WEB : COURSERA_WEB);

let signInWindow: BrowserWindow | null = null;
const capturedPayloads: unknown[] = [];
const capturedSizes: number[] = [];
let capturedTotalBytes = 0;
let permissionsConfigured = false;
const personalClient = new CourseraPersonalClient(COURSERA_WEB, 5000);

const embed = new CourseraEmbed({
  guard: contents => { ensureCourseraPartitionPermissions(); applyCourseraWindowGuards(contents, webBase()); },
  capture: contents => attachPassiveCapture(contents, new URL(webBase()).origin),
  signedIn: async () => (await getSessionStatus()).signedIn,
  webBase,
});
const worker = new CourseraWorker({
  guard: contents => { ensureCourseraPartitionPermissions(); applyCourseraWindowGuards(contents, webBase()); },
  capture: contents => attachPassiveCapture(contents, new URL(webBase()).origin),
  webBase,
});
const VIEW_COMMANDS = new Set<CourseraViewCommand>(['back', 'forward', 'reload', 'stop', 'home']);

function getPersonalClient(): CourseraPersonalClient {
  const base = webBase();
  if (base === COURSERA_WEB) return personalClient;
  return new CourseraPersonalClient(base, 0);
}

function ensureCourseraPartitionPermissions(): void {
  if (permissionsConfigured) return;
  permissionsConfigured = true;
  const ses = session.fromPartition(COURSERA_PARTITION);
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(!DENIED_PERMISSIONS.has(permission));
  });
  ses.setPermissionCheckHandler((_wc, permission) => !DENIED_PERMISSIONS.has(permission));
}

function applyCourseraWindowGuards(contents: WebContents, base: string): void {
  const devOverride = base !== COURSERA_WEB ? base : undefined;

  const handleNavigation = (event: Electron.Event, url: string, openExternal: boolean) => {
    const decision = classifyCourseraWindowUrl(url, devOverride);
    if (decision === 'allow') return;
    event.preventDefault();
    if (decision === 'external' && openExternal) {
      const safe = allowedExternalUrl(url);
      if (safe) void shell.openExternal(safe);
    }
  };

  contents.on('will-navigate', (event, url) => handleNavigation(event, url, true));
  contents.on('will-frame-navigate', event => handleNavigation(event, event.url, event.isMainFrame));

  contents.setWindowOpenHandler(({ url }) => {
    const decision = courseraNewWindow(url, devOverride);
    if (decision === 'same-page') {
      setImmediate(() => { if (!contents.isDestroyed()) void contents.loadURL(url).catch(() => undefined); });
      return { action: 'deny' };
    }
    if (decision === 'window') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          parent: BrowserWindow.fromWebContents(contents) ?? undefined,
          autoHideMenuBar: true,
          webPreferences: {
            partition: COURSERA_PARTITION,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (decision === 'external') {
      const safe = allowedExternalUrl(url);
      if (safe) void shell.openExternal(safe);
    }
    return { action: 'deny' };
  });

  contents.on('did-create-window', child => {
    applyCourseraWindowGuards(child.webContents, base);
  });
}

async function getSessionStatus(): Promise<CourseSessionStatus> {
  const ses = session.fromPartition(COURSERA_PARTITION);
  const base = webBase();
  const cookies = await ses.cookies.get({ url: base }).catch(() => []);
  const signedIn = cookies.some(c => c.name === 'CAUTH' || (base !== COURSERA_WEB && Boolean(c.value)));
  return {
    provider: 'coursera',
    signedIn,
    windowOpen: Boolean(signInWindow && !signInWindow.isDestroyed()),
    capturedCount: capturedPayloads.length,
  };
}

const outside = (url: string, init?: RequestInit) => session.fromPartition(COURSERA_PARTITION).fetch(url, { ...init, credentials: 'include' });

/** A snapshot the learner took, as it was taken: an image of at most 25 MB from a public https address. */
async function readSnapshot(url: string): Promise<{ bytes: Buffer; type: string } | null> {
  try {
    const address = new URL(url);
    if (address.protocol !== 'https:' && !(webBase() !== COURSERA_WEB && address.origin === new URL(webBase()).origin)) return null;
    if (address.protocol === 'https:' && (/^[\d.]+$|:|^localhost$/u.test(address.hostname) || !address.hostname.includes('.'))) return null;
    const response = await session.fromPartition(COURSERA_PARTITION).fetch(url, { headers: { Referer: `${webBase()}/` } });
    if (!response.ok || Number(response.headers.get('content-length') ?? 0) > MAX_PICTURE_BYTES) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    const type = bytes.length > 8 && bytes.readUInt32BE(0) === 0x89504e47 ? 'image/png' : bytes.length > 3 && bytes.readUInt16BE(0) === 0xffd8 ? 'image/jpeg' : bytes.length > 12 && bytes.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null;
    return type ? { bytes, type } : null;
  } catch { return null; }
}

/**
 * Keeps Coursera's own progress answers (its JSON API) while the user browses, for "Sync progress".
 *
 * Only requests to Coursera's API paths are looked at: the debugger's Fetch domain pauses just those, at the response,
 * and lets everything else through untouched. The earlier Network-domain listener sent an event to the main process for
 * every request and every received chunk (lecture video, images, scripts), which made the Coursera tab and BagLib slow.
 */
function attachPassiveCapture(contents: WebContents, allowedOrigin: string): void {
  try {
    contents.debugger.attach('1.3');
  } catch {
    return;
  }
  const send = <T = unknown>(method: string, params?: Record<string, unknown>) =>
    contents.isDestroyed() || !contents.debugger.isAttached() ? Promise.resolve(undefined as T | undefined) : (contents.debugger.sendCommand(method, params) as Promise<T>);
  const keep = (text: string) => {
    const bodyBytes = Buffer.byteLength(text, 'utf8');
    if (bodyBytes > MAX_CAPTURED_BODY_BYTES) return;
    const json = JSON.parse(text) as unknown;
    capturedPayloads.push(json);
    capturedSizes.push(bodyBytes);
    capturedTotalBytes += bodyBytes;
    // The latest answers are the ones that count.
    while (capturedPayloads.length > MAX_CAPTURED_PAYLOADS || capturedTotalBytes > MAX_CAPTURED_TOTAL_BYTES) { capturedPayloads.shift(); capturedTotalBytes -= capturedSizes.shift() ?? 0; }
  };
  contents.debugger.on('message', (_event, method, params) => {
    if (method !== 'Fetch.requestPaused') return;
    const requestId = String(params?.requestId ?? '');
    const release = () => { void send('Fetch.continueRequest', { requestId }).catch(() => {}); };
    try {
      const url = new URL(String(params?.request?.url ?? ''));
      const status = Number(params?.responseStatusCode ?? 0);
      const headers = (params?.responseHeaders ?? []) as Array<{ name: string; value: string }>;
      const type = headers.find(h => h.name.toLowerCase() === 'content-type')?.value ?? '';
      const length = Number(headers.find(h => h.name.toLowerCase() === 'content-length')?.value ?? 0);
      if (url.origin !== allowedOrigin || status < 200 || status >= 300 || !type.includes('json') || length > MAX_CAPTURED_BODY_BYTES) { release(); return; }
      void send<{ body?: string; base64Encoded?: boolean }>('Fetch.getResponseBody', { requestId })
        .then(res => { if (res?.body) keep(res.base64Encoded ? Buffer.from(res.body, 'base64').toString('utf8') : res.body); })
        .catch(() => {})
        .finally(release);
    } catch {
      release();
    }
  });
  void send('Fetch.enable', {
    patterns: [
      { urlPattern: `${allowedOrigin}/api/*`, requestStage: 'Response' },
      { urlPattern: `${allowedOrigin}/graphql*`, requestStage: 'Response' },
    ],
  }).catch(() => {});
}

export function registerCourseIpc(): void {
  ipcMain.handle('courses:account', event => {
    authorize(event);
    const account = secure() ? readAccount() : null;
    return { saved: !!settingsRepository.get(ACCOUNT_KEY), organizationId: account?.organizationId ?? '', learner: account?.learner ?? '', secureStorage: secure() };
  });

  ipcMain.handle('courses:save-account', (event, input: unknown) => {
    authorize(event);
    if (!secure()) throw new Error('secure-storage-unavailable');
    settingsRepository.set(ACCOUNT_KEY, safeStorage.encryptString(JSON.stringify(validAccount(input))).toString('base64'));
  });

  ipcMain.handle('courses:forget', event => { authorize(event); settingsRepository.delete(ACCOUNT_KEY); });

  ipcMain.handle('courses:import', async event => {
    authorize(event);
    const account = readAccount();
    if (!account) throw new Error('invalid-request');
    const snapshot = await client().progress(account);
    settingsRepository.set(SNAPSHOT_KEY, snapshot);
    return snapshot;
  });

  ipcMain.handle('courses:import-export', async (event, maybePath?: unknown) => {
    authorize(event);
    let filePath: string | undefined;
    if (!app.isPackaged && typeof maybePath === 'string' && maybePath.trim()) {
      filePath = maybePath.trim();
    } else {
      const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined;
      const result = await dialog.showOpenDialog(parent as BrowserWindow, {
        properties: ['openFile'],
        filters: [{ name: await pageWord(event, 'dialogFilterCoursera'), extensions: ['json', 'csv', 'zip'] }],
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      filePath = result.filePaths[0];
    }
    const snapshot = importPersonalExportFile(filePath, 'coursera');
    settingsRepository.set(SNAPSHOT_KEY, snapshot);
    return snapshot;
  });

  ipcMain.handle('courses:session-status', async event => {
    authorize(event);
    return getSessionStatus();
  });

  ipcMain.handle('courses:open-signin', async event => {
    authorize(event);
    ensureCourseraPartitionPermissions();
    const base = webBase();
    const allowedOrigin = new URL(base).origin;

    if (signInWindow && !signInWindow.isDestroyed()) {
      if (process.env.BAGLIB_LIVE_OFFSCREEN !== '1') signInWindow.focus();
      return getSessionStatus();
    }

    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const offscreen = process.env.BAGLIB_LIVE_OFFSCREEN === '1';
    signInWindow = new BrowserWindow({
      parent: offscreen ? undefined : parent,
      width: 980,
      height: 740,
      x: offscreen ? -32000 : undefined,
      y: offscreen ? -32000 : undefined,
      show: !offscreen,
      autoHideMenuBar: true,
      webPreferences: {
        partition: COURSERA_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    if (offscreen) signInWindow.showInactive();

    applyCourseraWindowGuards(signInWindow.webContents, base);
    attachPassiveCapture(signInWindow.webContents, allowedOrigin);
    signInWindow.on('closed', () => { signInWindow = null; });

    const loginUrl = base === COURSERA_WEB ? `${COURSERA_WEB}/?authMode=login` : `${base}/`;
    await signInWindow.loadURL(loginUrl);
    return getSessionStatus();
  });

  ipcMain.handle('courses:sync-session', async event => {
    authorize(event);
    if (!(await getSessionStatus()).signedIn && !capturedPayloads.length) throw new Error('coursera-sign-in-required');
    const snapshot = await worker.use(outside, async (fetcher, settle) => {
      const client = getPersonalClient();
      try { return await client.sync(fetcher, capturedPayloads); }
      catch (error) {
        // The page the learner sees on Coursera names their courses too: once it has been read, they are known.
        if (!/sign-in-required|unavailable/u.test((error as Error).message)) throw error;
        await settle();
        if (!capturedPayloads.length) throw error;
        return getPersonalClient().sync(fetcher, capturedPayloads, true);
      }
    });
    settingsRepository.set(SNAPSHOT_KEY, snapshot);
    return snapshot;
  });

  // KEY-507: the learner's notes on Coursera, as BagLib notes. Nothing on Coursera is changed.
  ipcMain.handle('courses:notes', event => { authorize(event); return readCourseNotesState(settingsRepository); });
  let notesRunning: Promise<unknown> | null = null;
  ipcMain.handle('courses:sync-notes', async (event, courseId: unknown, language: unknown) => {
    authorize(event);
    if (courseId !== undefined && courseId !== null && (typeof courseId !== 'string' || !/^[\w-]{1,100}$/u.test(courseId))) throw new Error('invalid-request');
    if (!(await getSessionStatus()).signedIn) throw new Error('coursera-sign-in-required');
    if (notesRunning) throw new Error('coursera-rate-limited');
    const sender = event.sender;
    const run = worker.use(outside, async fetcher => {
      const courses = await getPersonalClient().courses(fetcher);
      const wanted = courseId ? courses.filter(course => course.courseId === courseId) : courses;
      if (!wanted.length) throw new Error('coursera-no-courses');
      return syncCourseNotes(wanted, {
        db: getDatabase(), settings: settingsRepository, notes: new StudyNotesService(settingsRepository, getDatabase()), assets: researchEditorAssets(getDatabasePath()),
        base: webBase(), fetcher, snapshot: readSnapshot, changedLabel: translations[language === 'ar' ? 'ar' : 'en'].courseNotesChanged,
        pause: webBase() === COURSERA_WEB ? undefined : 0,
        progress: (done, total) => { if (!sender.isDestroyed()) sender.send('courses:notes-progress', { done, total }); },
      }, courses);
    });
    notesRunning = run;
    try { return await run; }
    finally {
      notesRunning = null;
      for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send('study-notes:changed');
    }
  });

  ipcMain.handle('courses:sign-out', async event => {
    authorize(event);
    if (signInWindow && !signInWindow.isDestroyed()) {
      signInWindow.close();
      signInWindow = null;
    }
    await embed.reset();
    worker.close();
    capturedPayloads.length = 0;
    capturedSizes.length = 0;
    capturedTotalBytes = 0;
    const ses = session.fromPartition(COURSERA_PARTITION);
    await ses.clearStorageData();
    await ses.clearAuthCache();
    return getSessionStatus();
  });

  // KEY-461: Coursera inside a BagLib tab.
  ipcMain.handle('courses:view-show', (event, bounds: unknown) => { authorize(event); return embed.show(event.sender, bounds); });
  ipcMain.on('courses:view-bounds', (event, bounds: unknown) => { try { authorize(event); embed.setBounds(event.sender, bounds); } catch { /* ignore foreign senders */ } });
  ipcMain.on('courses:view-close', event => { try { authorize(event); embed.close(event.sender); } catch { /* ignore foreign senders */ } });
  ipcMain.on('courses:view-hide', event => { try { authorize(event); embed.hide(event.sender); } catch { /* ignore foreign senders */ } });
  ipcMain.handle('courses:view-command', (event, command: unknown) => {
    authorize(event);
    if (!VIEW_COMMANDS.has(command as CourseraViewCommand)) throw new Error('invalid-request');
    return embed.command(command as CourseraViewCommand);
  });
  ipcMain.handle('courses:view-open', (event, url: unknown) => {
    authorize(event);
    // Only Coursera itself: not its sign-in providers, and not another site.
    if (typeof url !== 'string' || new URL(url).origin !== new URL(webBase()).origin || classifyCourseraWindowUrl(url, webBase()) !== 'allow') throw new Error('invalid-request');
    return embed.open(url);
  });
  ipcMain.handle('courses:view-snapshot', event => { authorize(event); return embed.snapshot(); });
  ipcMain.handle('courses:view-selection', event => { authorize(event); return embed.selection(); });
  ipcMain.handle('courses:view-frame', event => { authorize(event); return embed.frame(); });

  ipcMain.handle('courses:snapshot', event => {
    authorize(event);
    return settingsRepository.get<CourseSnapshot>(SNAPSHOT_KEY) ?? null;
  });
}
