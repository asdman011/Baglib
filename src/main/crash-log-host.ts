/**
 * BagLib — Electron main-process crash log wiring (KEY-686).
 *
 * Connects CrashLogWriter to:
 * - every webContents (`render-process-gone`, `unresponsive`, `responsive`)
 * - `child-process-gone`
 * - renderer `window.onerror` and `unhandledrejection` forwarded via IPC
 * - `[baglib:freeze]` lines and main `uncaughtException` / `unhandledRejection`
 */
import { app, ipcMain, type WebContents } from 'electron';
import path from 'node:path';
import { CrashLogWriter, type CrashLogEntry } from './services/crash-log';

export const RENDERER_ERROR_IPC_CHANNEL = 'system:report-renderer-error';

let writer: CrashLogWriter | null = null;
let hooksInstalled = false;

export function getLogsDirectory(): string {
  return path.join(app.getPath('userData'), 'logs');
}

export function getCrashLog(): CrashLogWriter {
  if (!writer) {
    writer = new CrashLogWriter({
      directory: getLogsDirectory(),
      appVersion: typeof app.getVersion === 'function' ? app.getVersion() : '0.0.0',
    });
  }
  return writer;
}

export function logCrash(entry: CrashLogEntry): void {
  try {
    getCrashLog().record(entry);
  } catch {
    /* never throw from logging */
  }
}

export function logFreezeLine(line: string): void {
  logCrash({
    level: 'warn',
    process: 'freeze',
    event: 'freeze',
    message: line,
  });
}

function attachWebContentsHooks(wc: WebContents): void {
  let unresponsiveAt = 0;
  const label = () => {
    try {
      const url = wc.getURL();
      return url ? `wc#${wc.id} (${url.slice(0, 160)})` : `wc#${wc.id}`;
    } catch {
      return `wc#${wc.id}`;
    }
  };

  wc.on('render-process-gone', (_event, details) => {
    logCrash({
      level: 'error',
      process: 'renderer',
      event: 'render-process-gone',
      message: `${label()} reason=${details.reason} exitCode=${details.exitCode}`,
    });
  });

  wc.on('unresponsive', () => {
    unresponsiveAt = Date.now();
    logCrash({
      level: 'warn',
      process: 'renderer',
      event: 'unresponsive',
      message: `${label()} stopped responding`,
    });
  });

  wc.on('responsive', () => {
    if (!unresponsiveAt) return;
    const ms = Date.now() - unresponsiveAt;
    unresponsiveAt = 0;
    logCrash({
      level: 'info',
      process: 'renderer',
      event: 'responsive',
      message: `${label()} responded again after ${ms} ms`,
    });
  });
}

export function installCrashLogHooks(): void {
  if (hooksInstalled) return;
  hooksInstalled = true;

  app.on('web-contents-created', (_event, wc) => {
    attachWebContentsHooks(wc);
  });

  app.on('child-process-gone', (_event, details) => {
    logCrash({
      level: 'error',
      process: 'child',
      event: 'child-process-gone',
      message: `type=${details.type} reason=${details.reason} exitCode=${details.exitCode} name=${details.name ?? ''}`.trim(),
    });
  });

  ipcMain.handle(RENDERER_ERROR_IPC_CHANNEL, (_event, raw: unknown) => {
    if (!raw || typeof raw !== 'object') return false;
    const payload = raw as {
      event?: unknown;
      message?: unknown;
      stack?: unknown;
      source?: unknown;
      line?: unknown;
      column?: unknown;
    };
    const eventName = payload.event === 'unhandledrejection' ? 'unhandledrejection' : 'window.onerror';
    const baseMessage = typeof payload.message === 'string' && payload.message.trim()
      ? payload.message.trim()
      : 'Renderer error';
    const locationParts: string[] = [];
    if (typeof payload.source === 'string' && payload.source.trim()) {
      locationParts.push(payload.source.trim().slice(0, 240));
    }
    if (typeof payload.line === 'number' && Number.isFinite(payload.line)) {
      locationParts.push(
        typeof payload.column === 'number' && Number.isFinite(payload.column)
          ? `${payload.line}:${payload.column}`
          : String(payload.line)
      );
    }
    const message = locationParts.length ? `${baseMessage} (${locationParts.join(' @ ')})` : baseMessage;
    const stack = typeof payload.stack === 'string' && payload.stack.trim() ? payload.stack : undefined;

    logCrash({
      level: 'error',
      process: 'renderer',
      event: eventName,
      message,
      stack,
    });
    return true;
  });
}
