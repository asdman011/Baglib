import type { DriveAccount } from '../../../shared/drive-backup';
import { boundedBody, CloudSession } from '../pdf-editor/cloud-session';
import type { CloudVault } from '../pdf-editor/cloud-vault';
import { DropboxHash, newestFirst, parseBackupName, retried, saveBody, sendWithToken, withParts, type BackupFacts, type BackupRemote, type RemoteBackup, type Transfer } from './backup-remote';
import { DriveError, driveFailure } from './drive-client';

type Json = Record<string, unknown>;
const API = 'https://api.dropboxapi.com/2', CONTENT = 'https://content.dropboxapi.com/2';
const slot = 'dropbox-backup' as const;
const FILE_ID = /^id:[A-Za-z0-9_-]{1,200}$/u;
/** HTTP headers carry ASCII only; Dropbox reads JSON escapes. */
const header = (value: unknown) => JSON.stringify(value).replace(/[\u007f-￿]/gu, char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));

class WrongOffset extends Error { constructor(readonly offset: number) { super('network'); } }
async function refused(response: Response): Promise<Error> {
  const text = (await boundedBody(response, 64 * 1024).catch(() => Buffer.alloc(0))).toString('utf8');
  let summary = '', error: Json = {};
  try { const body = JSON.parse(text) as Json; summary = String(body.error_summary || ''); error = (body.error ?? {}) as Json; } catch { /* no reason given */ }
  const offset = Number(error.correct_offset ?? (error.lookup_failed as Json | undefined)?.correct_offset);
  if (/incorrect_offset/u.test(summary) && Number.isSafeInteger(offset)) return new WrongOffset(offset);
  if (/insufficient_space/u.test(summary)) return new DriveError('drive-full');
  if (/missing_scope|no_write_permission|access_denied/u.test(summary) || response.status === 403) return new DriveError('permission-denied');
  if (/not_found/u.test(summary)) return new DriveError('not-found');
  if (response.status === 401) return new DriveError('sign-in-expired');
  if (response.status === 429) return new DriveError('rate-limited');
  return new DriveError('network');
}

/** Dropbox with an "App folder" registration: paths below are inside that folder, the only place BagLib can reach. */
export class DropboxRemote implements BackupRemote {
  private session: CloudSession;
  constructor(vault: CloudVault, private request: typeof fetch = fetch, private pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))) { this.session = new CloudSession(vault, request); }

  private async call(route: string, body: unknown, signal?: AbortSignal): Promise<Json> {
    try {
      const response = await sendWithToken(this.session, slot, this.request, API + route, { method: 'POST', ...(body === null ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }, signal);
      if (!response.ok) throw await refused(response);
      const text = (await boundedBody(response, 4 * 1024 * 1024)).toString('utf8');
      return (text && text !== 'null' ? JSON.parse(text) : {}) as Json;
    } catch (error) { throw error instanceof SyntaxError ? new DriveError('network') : driveFailure(error, signal); }
  }
  private async content(route: string, arg: unknown, body: Uint8Array<ArrayBuffer> | null, signal: AbortSignal, ms = 300_000): Promise<Response> {
    const response = await sendWithToken(this.session, slot, this.request, CONTENT + route, { method: 'POST', headers: { 'Dropbox-API-Arg': header(arg), ...(body ? { 'Content-Type': 'application/octet-stream' } : {}) }, ...(body ? { body } : {}) }, signal, ms);
    if (!response.ok) throw await refused(response);
    return response;
  }
  private item(value: Json): RemoteBackup | null {
    const parsed = typeof value.name === 'string' ? parseBackupName(value.name) : null;
    return parsed && FILE_ID.test(String(value.id)) ? { id: String(value.id), name: String(value.name), bytes: Number(value.size) || 0, ...parsed } : null;
  }
  async account(signal?: AbortSignal): Promise<DriveAccount> {
    const user = await this.call('/users/get_current_account', null, signal), space = await this.call('/users/get_space_usage', null, signal);
    const limit = Number((space.allocation as Json | undefined)?.allocated);
    return { email: String(user.email ?? ''), usedBytes: Number(space.used) || 0, limitBytes: limit > 0 ? limit : null };
  }
  async list(signal?: AbortSignal): Promise<RemoteBackup[]> {
    const found: RemoteBackup[] = [];
    let value = await this.call('/files/list_folder', { path: '', limit: 500 }, signal);
    for (let page = 0; page < 10; page++) {
      if (!Array.isArray(value.entries)) throw new DriveError('network');
      for (const entry of value.entries as Json[]) { const item = entry['.tag'] === 'file' ? this.item(entry) : null; if (item) found.push(item); }
      if (value.has_more !== true || typeof value.cursor !== 'string') break;
      value = await this.call('/files/list_folder/continue', { cursor: value.cursor }, signal);
    }
    return newestFirst(found);
  }
  async upload(file: string, name: string, _facts: BackupFacts, signal: AbortSignal, progress: Transfer): Promise<RemoteBackup> {
    try {
      return await withParts(file, async (total, part, size) => {
        const hash = new DropboxHash();
        for (let offset = 0; offset < total; offset += size) hash.update(await part(offset));
        const expected = hash.digest();
        const start = await retried(async () => JSON.parse((await boundedBody(await this.content('/files/upload_session/start', { close: false }, new Uint8Array(0), signal), 64 * 1024)).toString('utf8')) as Json, this.pause, signal);
        const id = String(start.session_id ?? '');
        if (!id || id.length > 500) throw new DriveError('network');
        for (let offset = 0; offset < total;) {
          const bytes = await part(offset);
          // After a lost answer Dropbox says how much it already has.
          const next = await retried(async () => {
            try { await (await this.content('/files/upload_session/append_v2', { cursor: { session_id: id, offset }, close: false }, bytes, signal)).body?.cancel(); return offset + bytes.length; }
            catch (error) { if (error instanceof WrongOffset && error.offset >= 0 && error.offset <= total && error.offset !== offset) return error.offset; throw error; }
          }, this.pause, signal);
          offset = next;
          progress(offset, total);
        }
        const value = await retried(async () => JSON.parse((await boundedBody(await this.content('/files/upload_session/finish', { cursor: { session_id: id, offset: total }, commit: { path: `/${name}`, mode: 'add', autorename: false, mute: true } }, new Uint8Array(0), signal), 256 * 1024)).toString('utf8')) as Json, this.pause, signal);
        const item = this.item(value);
        if (!item || item.bytes !== total || value.content_hash !== expected) { if (item) await this.call('/files/delete_v2', { path: item.id }).catch(() => {}); throw new DriveError('damaged'); }
        return item;
      });
    } catch (error) { throw error instanceof SyntaxError ? new DriveError('network') : driveFailure(error, signal); }
  }
  async download(id: string, target: string, limit: number, signal: AbortSignal, progress: Transfer): Promise<RemoteBackup> {
    try {
      if (!FILE_ID.test(id)) throw new DriveError('invalid-request');
      const value = await this.call('/files/get_metadata', { path: id }, signal), item = this.item(value);
      if (!item) throw new DriveError('not-a-backup');
      if (item.bytes > limit) throw new DriveError('too-large');
      const stall = new AbortController(), hash = new DropboxHash();
      const response = await this.content('/files/download', { path: id }, null, AbortSignal.any([signal, stall.signal]), 6 * 3600_000);
      await saveBody(response, target, item.bytes, stall, progress, [hash]);
      if (hash.digest() !== value.content_hash) throw new DriveError('damaged');
      return item;
    } catch (error) { throw driveFailure(error, signal); }
  }
  async revoke(): Promise<void> { await this.call('/auth/token/revoke', null, AbortSignal.timeout(10_000)); }
}
