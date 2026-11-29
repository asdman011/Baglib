import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import type { BackupProvider, DriveAccount } from '../../../shared/drive-backup';
import type { CloudSession } from '../pdf-editor/cloud-session';
import type { CloudSlot } from '../pdf-editor/cloud-vault';
import { DriveError, driveFailure } from './drive-client';

/** What a backup says about itself. Google keeps it as file properties; the others in the file's name. */
export interface BackupFacts { sha256: string; schema: number; books: number; notes: number; app: string }
export interface RemoteBackup { id: string; name: string; bytes: number; createdAt: string; facts: BackupFacts }
export type Transfer = (done: number, total: number) => void;

/** A place for backups. Every failure is a `DriveError` the panel can explain. */
export interface BackupRemote {
  account(signal?: AbortSignal): Promise<DriveAccount>;
  list(signal?: AbortSignal): Promise<RemoteBackup[]>;
  upload(file: string, name: string, facts: BackupFacts, signal: AbortSignal, progress: Transfer): Promise<RemoteBackup>;
  download(id: string, target: string, limit: number, signal: AbortSignal, progress: Transfer): Promise<RemoteBackup>;
  /** Best effort; the local sign-in is cleared in any case. */
  revoke(): Promise<void>;
}
export const backupSlot = (provider: BackupProvider): CloudSlot => `${provider}-backup`;
export const BACKUP_PART = 8 * 1024 * 1024;
export const RETRIES = 4;

const NAME = /^BagLib (\d{4}-\d\d-\d\d) (\d\d)-(\d\d)-(\d\d) v(\d{1,6}) b(\d{1,9}) n(\d{1,9}) ([0-9a-f]{16})\.zip$/u;
/** `BagLib 2026-11-29 09-12-33 v61 b6 n0 <start of the SHA-256>.zip`: readable, and all the list needs without opening a file. */
export function backupName(at: Date, facts: BackupFacts): string {
  return `BagLib ${at.toISOString().slice(0, 10)} ${at.toISOString().slice(11, 19).replaceAll(':', '-')} v${facts.schema} b${facts.books} n${facts.notes} ${facts.sha256.slice(0, 16)}.zip`;
}
export function parseBackupName(name: string): { createdAt: string; facts: BackupFacts } | null {
  const match = NAME.exec(name);
  if (!match || Number.isNaN(Date.parse(match[1]))) return null;
  return { createdAt: `${match[1]}T${match[2]}:${match[3]}:${match[4]}Z`, facts: { schema: Number(match[5]), books: Number(match[6]), notes: Number(match[7]), sha256: match[8], app: '' } };
}
export const newestFirst = (items: RemoteBackup[]): RemoteBackup[] => items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 1000);

export function timed(signal: AbortSignal | undefined, ms: number): AbortSignal { return signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms); }

/** A request with the slot's bearer token, renewed once when the provider refuses it. */
export async function sendWithToken(session: CloudSession, slot: CloudSlot, request: typeof fetch, url: string, init: RequestInit, signal?: AbortSignal, ms = 60_000): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const token = await session.access(slot, attempt > 0);
    const response = await request(url, { ...init, headers: { ...Object.fromEntries(new Headers(init.headers)), Authorization: `Bearer ${token}` }, redirect: 'manual', signal: timed(signal, ms) });
    if (response.status === 401 && attempt === 0) { await response.body?.cancel(); continue; }
    return response;
  }
}

/** Reads a file part by part. */
export async function withParts<T>(file: string, action: (total: number, part: (offset: number) => Promise<Uint8Array<ArrayBuffer>>, size: number) => Promise<T>, size = BACKUP_PART): Promise<T> {
  const handle = await open(file, 'r');
  try {
    const total = (await handle.stat()).size;
    return await action(total, async offset => {
      const bytes = new Uint8Array(Math.min(size, total - offset));
      for (let read = 0; read < bytes.length;) { const { bytesRead } = await handle.read(bytes, read, bytes.length - read, offset + read); if (!bytesRead) throw new DriveError('storage'); read += bytesRead; }
      return bytes;
    }, size);
  } finally { await handle.close(); }
}

/** Runs one step of a transfer again after a dropped connection or a server fault, waiting longer each time. */
export async function retried<T>(step: (attempt: number) => Promise<T>, pause: (ms: number) => Promise<void>, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await step(attempt); }
    catch (error) {
      const failure = driveFailure(error, signal);
      if (attempt >= RETRIES || failure.code !== 'offline' && failure.code !== 'network') throw failure;
      await pause(1000 * 2 ** attempt);
      if (signal?.aborted) throw new DriveError('cancelled');
    }
  }
}

/** Saves a download, never more than announced, and ends a line that stalls for a minute and a half. */
export async function saveBody(response: Response, target: string, expected: number, stall: AbortController, progress: Transfer, hashes: { update(bytes: Uint8Array): unknown }[] = []): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) throw new DriveError('network');
  const handle = await open(target, 'wx');
  let done = 0;
  try {
    for (;;) {
      const timer = setTimeout(() => stall.abort(), 90_000);
      let chunk: Awaited<ReturnType<typeof reader.read>>;
      try { chunk = await reader.read(); } finally { clearTimeout(timer); }
      if (chunk.done) break;
      done += chunk.value.length;
      if (done > expected) { await reader.cancel().catch(() => {}); throw new DriveError('damaged'); }
      for (const hash of hashes) hash.update(chunk.value);
      await handle.write(chunk.value);
      progress(done, expected);
    }
  } finally { await handle.close(); }
  if (done !== expected) throw new DriveError('damaged');
}

/** Dropbox's checksum: SHA-256 over the SHA-256 of every 4 MB. */
export class DropboxHash {
  private outer = createHash('sha256');
  private inner = createHash('sha256');
  private used = 0;
  update(bytes: Uint8Array): void {
    for (let at = 0; at < bytes.length;) {
      const part = bytes.subarray(at, at + 4 * 1024 * 1024 - this.used);
      this.inner.update(part); this.used += part.length; at += part.length;
      if (this.used === 4 * 1024 * 1024) { this.outer.update(this.inner.digest()); this.inner = createHash('sha256'); this.used = 0; }
    }
  }
  digest(): string { if (this.used) this.outer.update(this.inner.digest()); return this.outer.digest('hex'); }
}
