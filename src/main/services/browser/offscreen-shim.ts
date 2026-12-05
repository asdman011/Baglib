import { BrowserWindow, ipcMain, type Session } from 'electron';

export interface OffscreenCreateOptions {
  url: string;
  reasons?: string[];
  justification?: string;
}

const VALID_EXT_ID = /^[a-z0-9]{16,64}$/i;
const OFFSCREEN_LOAD_TIMEOUT_MS = 15_000;
const OFFSCREEN_RECREATE_COOLDOWN_MS = 3_000;

/**
 * Lightweight MV3 `chrome.offscreen` compatibility shim for Electron.
 * Hosts each extension's offscreen document inside a hidden, session-bound
 * `BrowserWindow` so DOM/Canvas/WebGL/TFJS workers can run and communicate
 * with the extension's service worker via `chrome.runtime` messaging.
 */
export class OffscreenShim {
  private readonly attachedSessions = new Set<Session>();
  private readonly windowsByExtId = new Map<string, BrowserWindow>();
  private readonly lastCreatedAt = new Map<string, number>();
  private ipcRegistered = false;

  public attachToSession(targetSession: Session): void {
    if (!targetSession || typeof targetSession !== 'object') return;
    this.attachedSessions.add(targetSession);
  }

  public registerIpcHandlers(): void {
    if (this.ipcRegistered || !ipcMain || typeof ipcMain.handle !== 'function') return;
    this.ipcRegistered = true;

    ipcMain.handle('baglib-offscreen:create-document', async (_ev, extId: unknown, opts: unknown) => {
      const id = typeof extId === 'string' ? extId.trim() : '';
      const options = (opts && typeof opts === 'object' ? opts : {}) as OffscreenCreateOptions;
      await this.createDocument(id, options);
    });

    ipcMain.handle('baglib-offscreen:close-document', (_ev, extId: unknown) => {
      const id = typeof extId === 'string' ? extId.trim() : '';
      this.closeDocument(id);
    });

    ipcMain.handle('baglib-offscreen:has-document', (_ev, extId: unknown) => {
      const id = typeof extId === 'string' ? extId.trim() : '';
      return this.hasDocument(id);
    });
  }

  public hasDocument(extId: string): boolean {
    if (!VALID_EXT_ID.test(extId)) return false;
    const win = this.windowsByExtId.get(extId);
    if (!win || win.isDestroyed()) {
      this.windowsByExtId.delete(extId);
      return false;
    }
    return true;
  }

  public closeDocument(extId: string): void {
    const win = this.windowsByExtId.get(extId);
    this.windowsByExtId.delete(extId);
    if (win && !win.isDestroyed()) {
      try {
        win.destroy();
      } catch {
        // Ignore already-destroyed window
      }
    }
  }

  public closeAll(): void {
    for (const extId of Array.from(this.windowsByExtId.keys())) {
      this.closeDocument(extId);
    }
    this.lastCreatedAt.clear();
  }

  public async createDocument(extId: string, options: OffscreenCreateOptions): Promise<void> {
    if (!VALID_EXT_ID.test(extId)) {
      throw new Error('Invalid extension ID for offscreen document.');
    }
    const rawUrl = typeof options?.url === 'string' ? options.url.trim() : '';
    if (!rawUrl) {
      throw new Error('Offscreen document URL is required.');
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(rawUrl, `chrome-extension://${extId}/`);
    } catch {
      throw new Error('Invalid offscreen document URL.');
    }
    if (targetUrl.protocol !== 'chrome-extension:' || targetUrl.hostname !== extId) {
      throw new Error('Offscreen document URL must belong to the calling extension.');
    }

    const existing = this.windowsByExtId.get(extId);
    if (existing && !existing.isDestroyed()) {
      const currentUrl = existing.webContents?.getURL() || '';
      if (currentUrl === targetUrl.toString()) {
        return;
      }
      this.closeDocument(extId);
    }

    const now = Date.now();
    const prevCreated = this.lastCreatedAt.get(extId) ?? 0;
    if (now - prevCreated < OFFSCREEN_RECREATE_COOLDOWN_MS) {
      return;
    }
    this.lastCreatedAt.set(extId, now);

    const targetSession = this.findSessionForExtension(extId);
    if (!targetSession) {
      throw new Error(`No active session found for extension ${extId}.`);
    }

    const win = new BrowserWindow({
      show: false,
      width: 800,
      height: 600,
      skipTaskbar: true,
      webPreferences: {
        session: targetSession,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: true,
      },
    });

    this.windowsByExtId.set(extId, win);
    win.on('closed', () => {
      if (this.windowsByExtId.get(extId) === win) {
        this.windowsByExtId.delete(extId);
      }
    });

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve();
      };

      const timer = setTimeout(() => {
        finish();
      }, OFFSCREEN_LOAD_TIMEOUT_MS);

      win.webContents.once('did-finish-load', () => finish());
      win.webContents.once('did-fail-load', (_e, code, desc) => {
        if (code === -3) {
          finish();
          return;
        }
        finish(new Error(`Offscreen document failed to load (${code}): ${desc}`));
      });

      win.loadURL(targetUrl.toString()).catch((err) => {
        finish(err instanceof Error ? err : new Error(String(err)));
      });
    });
  }

  private findSessionForExtension(extId: string): Session | null {
    for (const ses of this.attachedSessions) {
      try {
        const list =
          ses.extensions && typeof ses.extensions.getAllExtensions === 'function'
            ? ses.extensions.getAllExtensions()
            : typeof ses.getAllExtensions === 'function'
              ? ses.getAllExtensions()
              : [];
        if (list.some((ext) => ext.id === extId)) {
          return ses;
        }
      } catch {
        // Ignore destroyed session
      }
    }
    return null;
  }
}

export const offscreenShim = new OffscreenShim();
