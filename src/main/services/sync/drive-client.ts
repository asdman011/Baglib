import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { DRIVE_FOLDER_NAME, type DriveAccount, type DriveBackupError } from '../../../shared/drive-backup';
import type { BackupFacts, BackupRemote, RemoteBackup } from './backup-remote';
import { cloudId } from '../../../shared/types/pdf-cloud';
import { boundedBody, CloudSession, CloudSignInError } from '../pdf-editor/cloud-session';
import type { CloudVault } from '../pdf-editor/cloud-vault';

type Json = Record<string, unknown>;
export interface DriveFile { id: string; name: string; bytes: number; createdAt: string; md5: string; properties: Record<string, string> }

const API = 'https://www.googleapis.com';
const FIELDS = 'id,name,size,createdTime,md5Checksum,appProperties';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const PART = 8 * 1024 * 1024; // Google asks for multiples of 256 KB.
const RETRIES = 4;
const slot = 'google-backup' as const;

export class DriveError extends Error { constructor(readonly code: DriveBackupError) { super(code); } }

/** Any failure of a request, as one of the codes the panel can explain. */
export function driveFailure(error: unknown, signal?: AbortSignal): DriveError {
  if (error instanceof DriveError) return error;
  if (signal?.aborted) return new DriveError('cancelled');
  if (error instanceof CloudSignInError) return new DriveError(error.reason === 'expired' ? 'sign-in-expired' : error.reason === 'client-secret' ? 'client-secret' : 'sign-in-failed');
  const { name, message } = error as Error;
  if (['not-connected', 'secure-storage-unavailable', 'permission-denied', 'network', 'cancelled', 'damaged', 'too-large'].includes(message)) return new DriveError(message as DriveBackupError);
  if (message === 'login-failed') return new DriveError('sign-in-failed');
  if (message === 'login-cancelled') return new DriveError('cancelled');
  if (message === 'login-timeout') return new DriveError('sign-in-timeout');
  // fetch reports an unreachable host, a dropped connection or a timeout this way.
  if (name === 'TypeError' || name === 'TimeoutError' || name === 'AbortError') return new DriveError('offline');
  return new DriveError('network');
}
async function refused(response: Response): Promise<DriveError> {
  const text = (await boundedBody(response, 64 * 1024).catch(() => Buffer.alloc(0))).toString('utf8');
  let reason = '';
  try { const body = JSON.parse(text) as { error?: { errors?: { reason?: string }[]; status?: string } }; reason = String(body.error?.errors?.[0]?.reason || body.error?.status || ''); } catch { /* no reason given */ }
  if (reason === 'storageQuotaExceeded' || reason === 'quotaExceeded') return new DriveError('drive-full');
  if (reason === 'accessNotConfigured' || reason === 'SERVICE_DISABLED') return new DriveError('api-disabled');
  if (response.status === 429 || /rateLimitExceeded|RESOURCE_EXHAUSTED/iu.test(reason)) return new DriveError('rate-limited');
  if (response.status === 401) return new DriveError('sign-in-expired');
  if (response.status === 403) return new DriveError('permission-denied');
  if (response.status === 404) return new DriveError('not-found');
  return new DriveError('network');
}

/** Only the endpoints Drive backup needs. With `drive.file`, Google shows this client nothing but BagLib's own files. */
export class DriveClient implements BackupRemote {
  private session: CloudSession;
  constructor(private vault: CloudVault, private request: typeof fetch = fetch, private pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))) { this.session = new CloudSession(vault, request); }

  private remote(file: DriveFile): RemoteBackup {
    const number = (name: string) => { const value = Number(file.properties[name]); return Number.isSafeInteger(value) && value >= 0 ? value : 0; };
    return { id: file.id, name: file.name, bytes: file.bytes, createdAt: file.createdAt, facts: { sha256: file.properties.sha256 || '', schema: number('schema'), books: number('books'), notes: number('notes'), app: (file.properties.app || '').slice(0, 30) } };
  }
  async list(signal?: AbortSignal): Promise<RemoteBackup[]> { return (await this.backups(signal)).map(file => this.remote(file)); }
  async upload(file: string, name: string, facts: BackupFacts, signal: AbortSignal, progress: (done: number, total: number) => void): Promise<RemoteBackup> {
    const folder = await this.folder(signal);
    return this.remote(await this.sendFile(file, { name, folder, properties: { baglib: 'backup', v: '1', sha256: facts.sha256, schema: String(facts.schema), books: String(facts.books), notes: String(facts.notes), app: facts.app } }, signal, progress));
  }
  async download(id: string, target: string, limit: number, signal: AbortSignal, progress: (done: number, total: number) => void): Promise<RemoteBackup> { return this.remote(await this.fetchFile(id, target, limit, signal, progress)); }

  private async send(url: string, init: RequestInit, signal?: AbortSignal, timeout = 60_000): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const token = await this.session.access(slot, attempt > 0);
      const response = await this.request(url, { ...init, headers: { ...Object.fromEntries(new Headers(init.headers)), Authorization: `Bearer ${token}` }, redirect: 'manual', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout) });
      if (response.status === 401 && attempt === 0) { await response.body?.cancel(); continue; }
      return response;
    }
  }
  private async json(route: string, init: RequestInit = {}, signal?: AbortSignal): Promise<Json> {
    try {
      const response = await this.send(API + route, init, signal);
      if (!response.ok) throw await refused(response);
      const value: unknown = JSON.parse((await boundedBody(response, 4 * 1024 * 1024)).toString('utf8'));
      if (!value || typeof value !== 'object') throw new DriveError('network');
      return value as Json;
    } catch (error) { throw error instanceof SyntaxError ? new DriveError('network') : driveFailure(error, signal); }
  }
  private file(value: Json): DriveFile {
    const properties = value.appProperties && typeof value.appProperties === 'object' ? Object.fromEntries(Object.entries(value.appProperties).filter(([, item]) => typeof item === 'string')) as Record<string, string> : {};
    let id: string;
    try { id = cloudId(value.id); } catch { throw new DriveError('network'); }
    return { id, name: String(value.name ?? '').slice(0, 300), bytes: Number(value.size) || 0, createdAt: String(value.createdTime ?? ''), md5: String(value.md5Checksum ?? ''), properties };
  }

  async account(signal?: AbortSignal): Promise<DriveAccount> {
    const value = await this.json('/drive/v3/about?fields=user(emailAddress),storageQuota(limit,usage)', {}, signal);
    const quota = (value.storageQuota ?? {}) as Json, limit = Number(quota.limit);
    return { email: String((value.user as Json | undefined)?.emailAddress ?? ''), usedBytes: Number(quota.usage) || 0, limitBytes: quota.limit !== undefined && Number.isFinite(limit) ? limit : null };
  }
  private async search(query: string, signal?: AbortSignal): Promise<DriveFile[]> {
    const found: DriveFile[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const params = new URLSearchParams({ q: query, fields: `nextPageToken,files(${FIELDS})`, pageSize: '100', orderBy: 'createdTime desc', spaces: 'drive' });
      if (cursor) params.set('pageToken', cursor);
      const value = await this.json('/drive/v3/files?' + params, {}, signal);
      if (!Array.isArray(value.files)) throw new DriveError('network');
      found.push(...(value.files as Json[]).map(item => this.file(item)));
      cursor = typeof value.nextPageToken === 'string' && value.nextPageToken.length < 8192 ? value.nextPageToken : undefined;
      if (!cursor) break;
    }
    return found;
  }
  backups(signal?: AbortSignal): Promise<DriveFile[]> { return this.search("trashed=false and appProperties has { key='baglib' and value='backup' }", signal); }
  async folder(signal?: AbortSignal): Promise<string> {
    const [existing] = await this.search(`trashed=false and mimeType='${FOLDER_MIME}' and appProperties has { key='baglib' and value='backup-folder' }`, signal);
    if (existing) return existing.id;
    return this.file(await this.json('/drive/v3/files?fields=' + FIELDS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: DRIVE_FOLDER_NAME, mimeType: FOLDER_MIME, appProperties: { baglib: 'backup-folder' } }) }, signal)).id;
  }
  async metadata(id: string, signal?: AbortSignal): Promise<DriveFile> { return this.file(await this.json(`/drive/v3/files/${encodeURIComponent(cloudId(id))}?fields=${FIELDS}`, {}, signal)); }

  /** Sends the file in parts; a dropped connection continues from what Drive already has. */
  private async sendFile(file: string, info: { name: string; folder: string; properties: Record<string, string> }, signal?: AbortSignal, progress?: (done: number, total: number) => void): Promise<DriveFile> {
    const handle = await open(file, 'r');
    try {
      const total = (await handle.stat()).size;
      const md5 = createHash('md5');
      for await (const chunk of handle.createReadStream({ start: 0, autoClose: false, highWaterMark: 1024 * 1024 })) md5.update(chunk as Buffer);
      const expected = md5.digest('hex');
      const start = await this.send(`${API}/upload/drive/v3/files?uploadType=resumable&fields=${FIELDS}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/zip', 'X-Upload-Content-Length': String(total) },
        body: JSON.stringify({ name: info.name, mimeType: 'application/zip', parents: [info.folder], appProperties: info.properties }),
      }, signal);
      if (!start.ok) throw await refused(start);
      await start.body?.cancel();
      const target = new URL(start.headers.get('location') || 'about:blank');
      // The upload address carries its own permission and must be Google's.
      if (target.protocol !== 'https:' || target.hostname !== 'www.googleapis.com' || target.username || target.password) throw new DriveError('network');
      const put = (range: string, body?: Uint8Array<ArrayBuffer>) => this.request(target, { method: 'PUT', headers: { 'Content-Range': `bytes ${range}/${total}` }, body, redirect: 'manual', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(300_000)]) : AbortSignal.timeout(300_000) });
      let offset = 0, failures = 0, asking = false;
      for (;;) {
        let response: Response | null = null;
        try {
          if (asking) response = await put('*');
          else {
            const part = new Uint8Array(Math.min(PART, total - offset));
            for (let read = 0; read < part.length;) { const { bytesRead } = await handle.read(part, read, part.length - read, offset + read); if (!bytesRead) throw new DriveError('storage'); read += bytesRead; }
            response = await put(part.length ? `${offset}-${offset + part.length - 1}` : '*', part);
          }
        } catch (error) { if (signal?.aborted || error instanceof DriveError || failures >= RETRIES) throw error; }
        if (response?.ok) {
          const value = this.file(JSON.parse((await boundedBody(response, 256 * 1024)).toString('utf8')) as Json);
          const stored = value.md5 ? value : await this.metadata(value.id, signal);
          if (stored.bytes !== total || stored.md5 !== expected) { await this.trash(value.id).catch(() => {}); throw new DriveError('damaged'); }
          progress?.(total, total);
          return stored;
        }
        if (response?.status === 308) {
          const range = /^bytes=0-(\d+)$/u.exec(response.headers.get('range') || '');
          await response.body?.cancel();
          const next = range ? Number(range[1]) + 1 : 0;
          if (next >= total) throw new DriveError('network');
          if (next > offset) failures = 0;
          else if (!asking && ++failures > RETRIES) throw new DriveError('network');
          asking = false; offset = next;
          progress?.(offset, total);
          continue;
        }
        if (response && response.status < 500) throw await refused(response);
        await response?.body?.cancel();
        if (++failures > RETRIES) throw new DriveError(response ? 'network' : 'offline');
        await this.pause(1000 * 2 ** (failures - 1));
        if (signal?.aborted) throw new DriveError('cancelled');
        asking = true; // Ask how much arrived before sending more.
      }
    } catch (error) { throw driveFailure(error, signal); }
    finally { await handle.close().catch(() => {}); }
  }

  /** Saves one backup to disk and checks it against the size and checksum Drive gives. */
  private async fetchFile(id: string, target: string, limit: number, signal?: AbortSignal, progress?: (done: number, total: number) => void): Promise<DriveFile> {
    try {
      const about = await this.metadata(id, signal);
      if (about.properties.baglib !== 'backup') throw new DriveError('not-a-backup');
      if (about.bytes > limit) throw new DriveError('too-large');
      // No total time limit: a large backup on a slow line may take long. A stalled line ends below.
      const stall = new AbortController();
      const response = await this.send(`${API}/drive/v3/files/${encodeURIComponent(id)}?alt=media`, {}, signal ? AbortSignal.any([signal, stall.signal]) : stall.signal, 6 * 3600_000);
      if (!response.ok) throw await refused(response);
      const reader = response.body?.getReader();
      if (!reader) throw new DriveError('network');
      const handle = await open(target, 'wx'), md5 = createHash('md5');
      let done = 0;
      try {
        for (;;) {
          const timer = setTimeout(() => stall.abort(), 90_000);
          let chunk: Awaited<ReturnType<typeof reader.read>>;
          try { chunk = await reader.read(); } finally { clearTimeout(timer); }
          if (chunk.done) break;
          done += chunk.value.length;
          if (done > about.bytes) { await reader.cancel().catch(() => {}); throw new DriveError('damaged'); }
          md5.update(chunk.value);
          await handle.write(chunk.value);
          progress?.(done, about.bytes);
        }
      } finally { await handle.close(); }
      if (done !== about.bytes || md5.digest('hex') !== about.md5) throw new DriveError('damaged');
      return about;
    } catch (error) { throw driveFailure(error, signal); }
  }
  /** Only for an upload that arrived damaged; a user's backups are never removed by BagLib. */
  private async trash(id: string): Promise<void> { await this.json(`/drive/v3/files/${encodeURIComponent(id)}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); }
  /** Best effort: the local sign-in is cleared whether or not Google can be reached. */
  async revoke(): Promise<void> {
    const { tokens } = this.vault.read(slot), token = tokens?.refresh || tokens?.access;
    if (!token) return;
    const response = await this.request('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }), redirect: 'error', signal: AbortSignal.timeout(10_000) });
    await response.body?.cancel();
  }
}
