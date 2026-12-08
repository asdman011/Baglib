/**
 * BagLib — Standalone Always-On-Top Global Search Window IPC (KEY-581)
 *
 * Follows the planner mini window pattern (`src/main/ipc/study-planner.ts`):
 * - Frameless BrowserWindow with `alwaysOnTop` toggle, persisted position/size
 * - Loads `app://-/?widget=search` (packaged) or `http://localhost:3000/?widget=search` (dev)
 * - Dispatches navigation, command, setting, show-all, and note-insert actions to
 *   the main BrowserWindow over validated main-process IPC
 */

import path from 'node:path';
import { app, BrowserWindow, clipboard, ipcMain, screen, type IpcMainInvokeEvent } from 'electron';
import { keepOwnPages } from '../ipc-guard';
import { placeOnScreen } from '../services/window-position';
import { getDatabase } from '../database/connection';
import { SqliteSettingsRepository } from '../database/repositories/settings.repository';
import { validateGlobalSearchMainAction } from '../../shared/global-search';

const SEARCH_WINDOW_POSITION_KEY = 'search.window.position.v1';
const SEARCH_WINDOW_PINNED_KEY = 'search.window.alwaysOnTop.v1';

const DEFAULT_WIDTH = 460;
const DEFAULT_HEIGHT = 600;
const MIN_WIDTH = 340;
const MIN_HEIGHT = 320;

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

export function registerSearchWindowIpc(getMainWindow?: () => BrowserWindow | null): void {
  let searchWindow: BrowserWindow | null = null;
  let noteState: { open: boolean; title?: string } = { open: false };

  const readPinned = (): boolean => {
    try {
      const settings = new SqliteSettingsRepository(getDatabase());
      const saved = settings.get<boolean>(SEARCH_WINDOW_PINNED_KEY);
      return typeof saved === 'boolean' ? saved : true;
    } catch {
      return true;
    }
  };

  let pinnedState = readPinned();

  const resolveMainWindow = (): BrowserWindow | null => {
    const candidate = getMainWindow?.();
    if (candidate && isPrimaryAppWindow(candidate, searchWindow)) return candidate;
    return BrowserWindow.getAllWindows().find(win => isPrimaryAppWindow(win, searchWindow)) ?? null;
  };

  ipcMain.handle('search-window:state', event => {
    assertOwnFrame(event);
    const open = Boolean(searchWindow && !searchWindow.isDestroyed());
    return { open, alwaysOnTop: pinnedState };
  });

  ipcMain.handle(
    'search-window:toggle',
    async (event, options?: { focusOnly?: boolean; initialQuery?: string }) => {
      assertOwnFrame(event);
      const focusOnly = Boolean(options && typeof options === 'object' && options.focusOnly === true);
      const initialQuery =
        options && typeof options === 'object' && typeof options.initialQuery === 'string'
          ? options.initialQuery.slice(0, 400)
          : '';

      if (searchWindow && !searchWindow.isDestroyed()) {
        if (focusOnly) {
          if (searchWindow.isMinimized()) searchWindow.restore();
          searchWindow.show();
          searchWindow.focus();
          if (initialQuery) searchWindow.webContents.send('search-window:set-query', initialQuery);
          return { open: true, alwaysOnTop: pinnedState };
        }
        searchWindow.close();
        searchWindow = null;
        return { open: false, alwaysOnTop: pinnedState };
      }

      const settings = new SqliteSettingsRepository(getDatabase());
      pinnedState = readPinned();
      const savedBounds = settings.get<{ x?: number; y?: number; width?: number; height?: number }>(
        SEARCH_WINDOW_POSITION_KEY
      );
      const width =
        typeof savedBounds?.width === 'number' && savedBounds.width >= MIN_WIDTH && savedBounds.width <= 1200
          ? Math.round(savedBounds.width)
          : DEFAULT_WIDTH;
      const height =
        typeof savedBounds?.height === 'number' && savedBounds.height >= MIN_HEIGHT && savedBounds.height <= 1200
          ? Math.round(savedBounds.height)
          : DEFAULT_HEIGHT;
      const placed = placeOnScreen(
        typeof savedBounds?.x === 'number' && typeof savedBounds?.y === 'number'
          ? { x: savedBounds.x, y: savedBounds.y }
          : null,
        { width, height },
        screen.getAllDisplays().map(display => display.workArea)
      );

      searchWindow = new BrowserWindow({
        width,
        height,
        ...(placed ?? {}),
        minWidth: MIN_WIDTH,
        minHeight: MIN_HEIGHT,
        frame: false,
        alwaysOnTop: pinnedState,
        skipTaskbar: false,
        webPreferences: {
          preload: path.join(__dirname, '../preload/index.js'),
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
        },
      });

      keepOwnPages(searchWindow.webContents);

      let saveTimer: NodeJS.Timeout | null = null;
      const schedulePersistBounds = () => {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
          if (!searchWindow || searchWindow.isDestroyed()) return;
          const [x, y] = searchWindow.getPosition();
          const [w, h] = searchWindow.getSize();
          try {
            settings.set(SEARCH_WINDOW_POSITION_KEY, { x, y, width: w, height: h });
          } catch {
            /* convenience */
          }
        }, 300);
      };

      searchWindow.on('moved', schedulePersistBounds);
      searchWindow.on('resized', schedulePersistBounds);
      searchWindow.on('closed', () => {
        if (saveTimer) clearTimeout(saveTimer);
        searchWindow = null;
      });

      if (initialQuery) {
        searchWindow.webContents.once('did-finish-load', () => {
          if (searchWindow && !searchWindow.isDestroyed()) {
            searchWindow.webContents.send('search-window:set-query', initialQuery);
          }
        });
      }

      const url = app.isPackaged ? 'app://-/?widget=search' : 'http://localhost:3000/?widget=search';
      await searchWindow.loadURL(url).catch(error => console.warn('[baglib:search-window] load failed', error));
      return { open: true, alwaysOnTop: pinnedState };
    }
  );

  ipcMain.handle('search-window:set-always-on-top', (event, pinned: unknown) => {
    assertOwnFrame(event);
    if (typeof pinned !== 'boolean') throw new Error('invalid-request');
    pinnedState = pinned;
    try {
      new SqliteSettingsRepository(getDatabase()).set(SEARCH_WINDOW_PINNED_KEY, pinned);
    } catch {
      /* convenience */
    }
    const open = Boolean(searchWindow && !searchWindow.isDestroyed());
    if (open && searchWindow) {
      searchWindow.setAlwaysOnTop(pinned);
    }
    return { open, alwaysOnTop: pinnedState };
  });

  ipcMain.handle('search-window:dispatch', (event, rawAction: unknown) => {
    assertOwnFrame(event);
    const action = validateGlobalSearchMainAction(rawAction);
    if (!action) throw new Error('invalid-request');
    const target = resolveMainWindow();
    if (!target) return { ok: false };
    if (action.type !== 'insert-note') {
      if (target.isMinimized()) target.restore();
      target.show();
      target.focus();
    }
    target.webContents.send('search-window:action', action);
    return { ok: true };
  });

  ipcMain.handle('search-window:copy', (event, text: unknown) => {
    assertOwnFrame(event);
    if (typeof text !== 'string' || text.length > 100_000) throw new Error('invalid-request');
    clipboard.writeText(text);
    return true;
  });

  ipcMain.handle('search-window:set-note-state', (event, state: unknown) => {
    assertOwnFrame(event);
    if (!state || typeof state !== 'object') throw new Error('invalid-request');
    const raw = state as { open?: unknown; title?: unknown };
    noteState = {
      open: Boolean(raw.open),
      ...(typeof raw.title === 'string' && raw.title ? { title: raw.title.slice(0, 200) } : {}),
    };
    if (searchWindow && !searchWindow.isDestroyed()) {
      searchWindow.webContents.send('search-window:note-state-changed', noteState);
    }
  });

  ipcMain.handle('search-window:get-note-state', event => {
    assertOwnFrame(event);
    return noteState;
  });
}
