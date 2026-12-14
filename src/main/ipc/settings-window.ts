/**
 * BagLib — Standalone Settings Window IPC (KEY-679)
 *
 * Follows the standalone window pattern (`src/main/ipc/search-window.ts`):
 * - Single dedicated BrowserWindow (~960x700 default, min 680x480), persisted position/size
 * - Loads `app://-/?widget=settings...` (packaged) or `http://localhost:3000/?widget=settings...` (dev)
 * - Opening again focuses the existing window and navigates it to the requested section/panel/query
 * - Live harness off-screen mode applies automatically via `installLiveHarnessWindowMode` (`browser-window-created`)
 */

import path from 'node:path';
import { app, BrowserWindow, ipcMain, screen, type IpcMainInvokeEvent } from 'electron';
import { keepOwnPages } from '../ipc-guard';
import { placeOnScreen } from '../services/window-position';
import { getDatabase } from '../database/connection';
import { SqliteSettingsRepository } from '../database/repositories/settings.repository';

const SETTINGS_WINDOW_POSITION_KEY = 'settings.window.position.v1';

const DEFAULT_WIDTH = 960;
const DEFAULT_HEIGHT = 700;
const MIN_WIDTH = 680;
const MIN_HEIGHT = 480;

export interface SettingsWindowNavigatePayload {
  section?: string;
  panel?: string;
  query?: string;
}

export type SettingsWindowMainAction =
  | { type: 'replay-tour' }
  | { type: 'first-run' }
  | { type: 'open-support' }
  | { type: 'open-view'; view: string };

const ALLOWED_VIEWS = new Set([
  'dashboard',
  'library',
  'reader',
  'notes',
  'notes-editor',
  'cards',
  'quran',
  'sunnah',
  'bayan',
  'pathways',
  'lectures',
  'coursera',
  'feed',
  'statistics',
  'planner',
  'categories',
]);

function assertOwnFrame(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  const allowed =
    (url.protocol === 'app:' && url.hostname === '-') ||
    (url.protocol === 'file:' && !url.hostname) ||
    url.origin === 'http://localhost:3000';
  if (url.username || url.password || !allowed) throw new Error('invalid-request');
}

function isPrimaryAppWindow(win: BrowserWindow, exclude: BrowserWindow | null): boolean {
  if (win.isDestroyed() || win === exclude) return false;
  const url = win.webContents.getURL();
  if (!url || url.startsWith('devtools://') || url.startsWith('chrome-extension://')) return false;
  try {
    const parsed = new URL(url);
    if (parsed.searchParams.has('widget')) return false;
  } catch {
    return false;
  }
  return true;
}

function sanitizePayload(raw: unknown): SettingsWindowNavigatePayload {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: SettingsWindowNavigatePayload = {};
  if (typeof obj.section === 'string' && obj.section.trim()) out.section = obj.section.trim().slice(0, 64);
  if (typeof obj.panel === 'string' && obj.panel.trim()) out.panel = obj.panel.trim().slice(0, 64);
  if (typeof obj.query === 'string') out.query = obj.query.slice(0, 200);
  return out;
}

function validateMainAction(raw: unknown): SettingsWindowMainAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.type === 'replay-tour' || obj.type === 'first-run' || obj.type === 'open-support') {
    return { type: obj.type };
  }
  if (obj.type === 'open-view' && typeof obj.view === 'string' && ALLOWED_VIEWS.has(obj.view)) {
    return { type: 'open-view', view: obj.view };
  }
  return null;
}

export function registerSettingsWindowIpc(getMainWindow?: () => BrowserWindow | null): void {
  let settingsWindow: BrowserWindow | null = null;
  let creatingPromise: Promise<{ open: boolean; reused: boolean }> | null = null;

  const resolveMainWindow = (): BrowserWindow | null => {
    const candidate = getMainWindow?.();
    if (candidate && isPrimaryAppWindow(candidate, settingsWindow)) return candidate;
    return BrowserWindow.getAllWindows().find(win => isPrimaryAppWindow(win, settingsWindow)) ?? null;
  };

  ipcMain.handle('settings-window:state', event => {
    assertOwnFrame(event);
    const open = Boolean(settingsWindow && !settingsWindow.isDestroyed());
    return { open };
  });

  ipcMain.handle('settings-window:close', event => {
    assertOwnFrame(event);
    if (settingsWindow && !settingsWindow.isDestroyed()) {
      settingsWindow.close();
      settingsWindow = null;
    }
    return { open: false };
  });

  ipcMain.handle('settings-window:open', async (event, rawOptions?: unknown) => {
    assertOwnFrame(event);
    const payload = sanitizePayload(rawOptions);

    if (creatingPromise) {
      await creatingPromise;
    }

    if (settingsWindow && !settingsWindow.isDestroyed()) {
      if (settingsWindow.isMinimized()) settingsWindow.restore();
      settingsWindow.show();
      settingsWindow.focus();
      if (payload.section || payload.panel || payload.query !== undefined) {
        settingsWindow.webContents.send('settings-window:navigate', payload);
      }
      return { open: true, reused: true };
    }

    creatingPromise = (async () => {
      const settings = new SqliteSettingsRepository(getDatabase());
      const savedBounds = settings.get<{ x?: number; y?: number; width?: number; height?: number }>(
        SETTINGS_WINDOW_POSITION_KEY
      );
      const width =
        typeof savedBounds?.width === 'number' && savedBounds.width >= MIN_WIDTH && savedBounds.width <= 2400
          ? Math.round(savedBounds.width)
          : DEFAULT_WIDTH;
      const height =
        typeof savedBounds?.height === 'number' && savedBounds.height >= MIN_HEIGHT && savedBounds.height <= 1800
          ? Math.round(savedBounds.height)
          : DEFAULT_HEIGHT;
      const placed = placeOnScreen(
        typeof savedBounds?.x === 'number' && typeof savedBounds?.y === 'number'
          ? { x: savedBounds.x, y: savedBounds.y }
          : null,
        { width, height },
        screen.getAllDisplays().map(display => display.workArea)
      );

      settingsWindow = new BrowserWindow({
        width,
        height,
        ...(placed ?? {}),
        minWidth: MIN_WIDTH,
        minHeight: MIN_HEIGHT,
        autoHideMenuBar: true,
        show: false,
        title: 'Settings',
        webPreferences: {
          preload: path.join(__dirname, '../preload/index.js'),
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
        },
      });

      keepOwnPages(settingsWindow.webContents);

      settingsWindow.once('ready-to-show', () => {
        if (settingsWindow && !settingsWindow.isDestroyed()) {
          settingsWindow.show();
        }
      });

      let saveTimer: NodeJS.Timeout | null = null;
      const schedulePersistBounds = () => {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
          if (!settingsWindow || settingsWindow.isDestroyed()) return;
          const [x, y] = settingsWindow.getPosition();
          const [w, h] = settingsWindow.getSize();
          try {
            settings.set(SETTINGS_WINDOW_POSITION_KEY, { x, y, width: w, height: h });
          } catch {
            /* best-effort window bounds persistence */
          }
        }, 300);
      };

      settingsWindow.on('moved', schedulePersistBounds);
      settingsWindow.on('resized', schedulePersistBounds);
      settingsWindow.on('closed', () => {
        if (saveTimer) clearTimeout(saveTimer);
        settingsWindow = null;
      });

      const params = new URLSearchParams({ widget: 'settings' });
      if (payload.section) params.set('section', payload.section);
      if (payload.panel) params.set('panel', payload.panel);
      if (payload.query !== undefined && payload.query !== '') params.set('query', payload.query);

      const base = app.isPackaged ? 'app://-/' : 'http://localhost:3000/';
      const url = `${base}?${params.toString()}`;
      await settingsWindow.loadURL(url).catch(error => console.warn('[baglib:settings-window] load failed', error));
      if (settingsWindow && !settingsWindow.isDestroyed() && !settingsWindow.isVisible()) {
        settingsWindow.show();
      }
      return { open: true, reused: false };
    })();

    try {
      return await creatingPromise;
    } finally {
      creatingPromise = null;
    }
  });

  ipcMain.handle('settings-window:dispatch', (event, rawAction: unknown) => {
    assertOwnFrame(event);
    const action = validateMainAction(rawAction);
    if (!action) throw new Error('invalid-request');
    const target = resolveMainWindow();
    if (!target) return { ok: false };
    if (target.isMinimized()) target.restore();
    target.show();
    target.focus();
    target.webContents.send('settings-window:action', action);
    return { ok: true };
  });
}
