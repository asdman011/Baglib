import { app, BrowserWindow, dialog, ipcMain, safeStorage, session, shell, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { settingsRepository } from '../database/repositories/settings.repository';
import { COURSERA_API, CourseraClient } from '../services/courses/coursera';
import {
  classifyCourseraWindowUrl,
  COURSERA_PARTITION,
  COURSERA_WEB,
  CourseraPersonalClient,
} from '../services/courses/coursera-personal';
import { importPersonalExportFile } from '../services/courses/personal-export';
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
let capturedTotalBytes = 0;
let permissionsConfigured = false;
const personalClient = new CourseraPersonalClient(COURSERA_WEB, 5000);

const embed = new CourseraEmbed({
  guard: contents => { ensureCourseraPartitionPermissions(); applyCourseraWindowGuards(contents, webBase()); },
  capture: contents => attachPassiveCapture(contents, new URL(webBase()).origin),
  signedIn: async () => (await getSessionStatus()).signedIn,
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
    const decision = classifyCourseraWindowUrl(url, devOverride);
    if (decision === 'allow') {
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

function attachPassiveCapture(contents: WebContents, allowedOrigin: string): void {
  try {
    contents.debugger.attach('1.3');
  } catch {
    return;
  }
  const trackedRequests = new Set<string>();
  contents.debugger.on('message', (_event, method, params) => {
    if (method === 'Network.responseReceived') {
      const reqUrl = String(params?.response?.url ?? '');
      const mime = String(params?.response?.mimeType ?? '');
      try {
        const parsed = new URL(reqUrl);
        if (parsed.origin === allowedOrigin && mime.includes('json') && (parsed.pathname.startsWith('/api/') || parsed.pathname.startsWith('/graphql'))) {
          trackedRequests.add(String(params.requestId));
        }
      } catch {
        // Ignore malformed URLs
      }
    } else if (method === 'Network.loadingFinished') {
      const requestId = String(params?.requestId ?? '');
      if (!trackedRequests.delete(requestId)) return;
      if (capturedPayloads.length >= MAX_CAPTURED_PAYLOADS || capturedTotalBytes >= MAX_CAPTURED_TOTAL_BYTES) return;
      void contents.debugger.sendCommand('Network.getResponseBody', { requestId }).then((res: { body?: string; base64Encoded?: boolean }) => {
        if (!res?.body || res.base64Encoded) return;
        const bodyBytes = Buffer.byteLength(res.body, 'utf8');
        if (bodyBytes > MAX_CAPTURED_BODY_BYTES) return;
        if (capturedPayloads.length >= MAX_CAPTURED_PAYLOADS || capturedTotalBytes + bodyBytes > MAX_CAPTURED_TOTAL_BYTES) return;
        const json = JSON.parse(res.body) as unknown;
        capturedPayloads.push(json);
        capturedTotalBytes += bodyBytes;
      }).catch(() => {});
    }
  });
  void contents.debugger.sendCommand('Network.enable').catch(() => {});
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
        filters: [{ name: 'Coursera Export', extensions: ['json', 'csv', 'zip'] }],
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
    const ses = session.fromPartition(COURSERA_PARTITION);
    const snapshot = await getPersonalClient().sync((url, init) => ses.fetch(url, init), capturedPayloads);
    settingsRepository.set(SNAPSHOT_KEY, snapshot);
    return snapshot;
  });

  ipcMain.handle('courses:sign-out', async event => {
    authorize(event);
    if (signInWindow && !signInWindow.isDestroyed()) {
      signInWindow.close();
      signInWindow = null;
    }
    await embed.reset();
    capturedPayloads.length = 0;
    capturedTotalBytes = 0;
    const ses = session.fromPartition(COURSERA_PARTITION);
    await ses.clearStorageData();
    await ses.clearAuthCache();
    return getSessionStatus();
  });

  // KEY-461: Coursera inside a BagLib tab.
  ipcMain.handle('courses:view-show', (event, bounds: unknown) => { authorize(event); return embed.show(event.sender, bounds); });
  ipcMain.on('courses:view-bounds', (event, bounds: unknown) => { try { authorize(event); embed.setBounds(event.sender, bounds); } catch { /* ignore foreign senders */ } });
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

  ipcMain.handle('courses:snapshot', event => {
    authorize(event);
    return settingsRepository.get<CourseSnapshot>(SNAPSHOT_KEY) ?? null;
  });
}
