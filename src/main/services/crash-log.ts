/**
 * BagLib — local rotating async crash & freeze logger (KEY-686).
 *
 * Writes human-readable, bounded entries into `<userData>/logs/baglib.log` with size-based rotation
 * (`baglib.log.1`, `baglib.log.2`). Strictly local (no network upload) and strictly asynchronous
 * (zero sync filesystem calls) so logging never blocks Electron's main thread.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_CRASH_LOG_FILE = 'baglib.log';
export const DEFAULT_CRASH_LOG_MAX_BYTES = 2 * 1024 * 1024; // 2 MiB per file
export const DEFAULT_CRASH_LOG_MAX_FILES = 2; // baglib.log + .1 + .2 (~6 MiB max)
const MAX_QUEUE_ENTRIES = 500;
const MAX_MESSAGE_CHARS = 2_000;
const MAX_STACK_CHARS = 8_000;

export interface CrashLogEntry {
  time?: string;
  level?: 'error' | 'warn' | 'info';
  process: string;
  event: string;
  message: string;
  stack?: string;
}

export interface CrashLogOptions {
  directory: string;
  fileName?: string;
  maxBytes?: number;
  maxFiles?: number;
  appVersion: string;
}

function sanitizeLine(value: string, maxChars: number): string {
  const cleaned = String(value ?? '').replace(/\r\n/gu, '\n').replace(/\r/gu, '\n').trim();
  return cleaned.length > maxChars ? `${cleaned.slice(0, maxChars)}…` : cleaned;
}

export function formatCrashLogEntry(entry: CrashLogEntry, appVersion: string): string {
  const time = entry.time || new Date().toISOString();
  const level = (entry.level || 'error').toUpperCase();
  const proc = sanitizeLine(entry.process || 'main', 40).replace(/\s+/gu, '-');
  const evt = sanitizeLine(entry.event || 'error', 64).replace(/\s+/gu, '-');
  const message = sanitizeLine(entry.message || '(no message)', MAX_MESSAGE_CHARS).replace(/\n/gu, ' | ');
  const header = `[${time}] [v${appVersion || '0.0.0'}] [${level}] [${proc}] [${evt}] ${message}\n`;
  if (!entry.stack) return header;
  const stack = sanitizeLine(entry.stack, MAX_STACK_CHARS);
  if (!stack) return header;
  const indented = stack
    .split('\n')
    .map(line => `  ${line}`)
    .join('\n');
  return `${header}${indented}\n`;
}

export class CrashLogWriter {
  public readonly directory: string;
  public readonly filePath: string;
  private readonly maxBytes: number;
  private readonly maxFiles: number;
  private readonly appVersion: string;

  private readonly pending: string[] = [];
  private draining: Promise<void> | null = null;
  private dirEnsured = false;
  private currentBytes: number | null = null;

  constructor(options: CrashLogOptions) {
    this.directory = options.directory;
    this.filePath = path.join(options.directory, options.fileName || DEFAULT_CRASH_LOG_FILE);
    this.maxBytes = Math.max(1024, options.maxBytes ?? DEFAULT_CRASH_LOG_MAX_BYTES);
    this.maxFiles = Math.max(1, Math.min(10, options.maxFiles ?? DEFAULT_CRASH_LOG_MAX_FILES));
    this.appVersion = options.appVersion || '0.0.0';
  }

  /**
   * Queues a formatted log entry for async writing and returns immediately without blocking.
   */
  public record(entry: CrashLogEntry): void {
    const formatted = formatCrashLogEntry(entry, this.appVersion);
    if (this.pending.length >= MAX_QUEUE_ENTRIES) {
      this.pending.shift();
    }
    this.pending.push(formatted);
    this.scheduleDrain();
  }

  /**
   * Resolves once all currently queued entries have been written (and rotated if needed) on disk.
   */
  public async flush(): Promise<void> {
    while (this.pending.length > 0 || this.draining) {
      this.scheduleDrain();
      if (this.draining) {
        await this.draining;
      }
    }
  }

  private scheduleDrain(): void {
    if (this.draining || this.pending.length === 0) return;
    this.draining = this.drainLoop().finally(() => {
      this.draining = null;
      if (this.pending.length > 0) {
        this.scheduleDrain();
      }
    });
  }

  private async ensureReady(): Promise<void> {
    if (!this.dirEnsured) {
      await fs.mkdir(this.directory, { recursive: true });
      this.dirEnsured = true;
    }
    if (this.currentBytes === null) {
      try {
        const info = await fs.stat(this.filePath);
        this.currentBytes = info.size;
      } catch {
        this.currentBytes = 0;
      }
    }
  }

  private async rotate(): Promise<void> {
    // Delete oldest rotated file if present
    const oldest = `${this.filePath}.${this.maxFiles}`;
    await fs.unlink(oldest).catch(() => undefined);

    // Shift .(n-1) -> .n down to .1 -> .2
    for (let i = this.maxFiles - 1; i >= 1; i--) {
      const from = `${this.filePath}.${i}`;
      const to = `${this.filePath}.${i + 1}`;
      await fs.rename(from, to).catch(() => undefined);
    }

    // Move active log -> .1
    await fs.rename(this.filePath, `${this.filePath}.1`).catch(() => undefined);
    this.currentBytes = 0;
  }

  private async drainLoop(): Promise<void> {
    try {
      await this.ensureReady();
      while (this.pending.length > 0) {
        const chunk = this.pending.shift()!;
        const chunkBytes = Buffer.byteLength(chunk, 'utf8');
        if ((this.currentBytes ?? 0) > 0 && (this.currentBytes ?? 0) + chunkBytes > this.maxBytes) {
          await this.rotate();
        }
        await fs.appendFile(this.filePath, chunk, 'utf8');
        this.currentBytes = (this.currentBytes ?? 0) + chunkBytes;
      }
    } catch {
      // Never throw from crash logger — disk failures must not trigger cascading unhandled rejections.
      this.currentBytes = null;
    }
  }
}
