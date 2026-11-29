import { createHash } from 'node:crypto';
import { cloudId } from '../../../shared/types/pdf-cloud';
import type { DriveAccount } from '../../../shared/drive-backup';
import { boundedBody, CloudSession } from '../pdf-editor/cloud-session';
import type { CloudVault } from '../pdf-editor/cloud-vault';
import { newestFirst, parseBackupName, retried, saveBody, sendWithToken, timed, withParts, type BackupFacts, type BackupRemote, type RemoteBackup, type Transfer } from './backup-remote';
import { DriveError, driveFailure } from './drive-client';

type Json = Record<string, unknown>;
const API = 'https://graph.microsoft.com', ROOT = '/v1.0/me/drive/special/approot', FIELDS = 'id,name,size,createdDateTime,file';
const PART = 25 * 320 * 1024; // Microsoft asks for multiples of 320 KB.
const slot = 'microsoft-backup' as const;
/** Uploads and downloads happen at addresses that carry their own permission; they must be Microsoft's and never get the token. */
function storageAddress(value: unknown): URL {
  const url = new URL(String(value ?? ''));
  const known = ['.1drv.com', '.sharepoint.com', '.sharepoint-df.com', '.microsoftpersonalcontent.com'].some(suffix => url.hostname.endsWith(suffix)) || url.hostname === 'api.onedrive.com';
  if (url.protocol !== 'https:' || url.username || url.password || !known) throw new DriveError('network');
  return url;
}
async function refused(response: Response): Promise<DriveError> {
  const text = (await boundedBody(response, 64 * 1024).catch(() => Buffer.alloc(0))).toString('utf8');
  let code = '';
  try { code = String((JSON.parse(text) as { error?: { code?: string } }).error?.code || ''); } catch { /* no reason given */ }
  if (response.status === 507 || /quotaLimitReached|insufficientStorage/iu.test(code)) return new DriveError('drive-full');
  if (response.status === 401) return new DriveError('sign-in-expired');
  if (response.status === 403) return new DriveError('permission-denied');
  if (response.status === 404) return new DriveError('not-found');
  if (response.status === 429) return new DriveError('rate-limited');
  return new DriveError('network');
}

/** OneDrive through the app's own folder (`Files.ReadWrite.AppFolder`): nothing else in the user's OneDrive is reachable. */
export class OneDriveRemote implements BackupRemote {
  private session: CloudSession;
  constructor(vault: CloudVault, private request: typeof fetch = fetch, private pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))) { this.session = new CloudSession(vault, request); }

  private async json(route: string, init: RequestInit = {}, signal?: AbortSignal): Promise<Json> {
    try {
      const response = await sendWithToken(this.session, slot, this.request, API + route, init, signal);
      if (!response.ok) throw await refused(response);
      return JSON.parse((await boundedBody(response, 4 * 1024 * 1024)).toString('utf8')) as Json;
    } catch (error) { throw error instanceof SyntaxError ? new DriveError('network') : driveFailure(error, signal); }
  }
  private item(value: Json): RemoteBackup | null {
    const parsed = typeof value.name === 'string' ? parseBackupName(value.name) : null;
    if (!parsed || !value.file) return null;
    try { return { id: cloudId(value.id), name: String(value.name), bytes: Number(value.size) || 0, ...parsed }; } catch { return null; }
  }
  async account(signal?: AbortSignal): Promise<DriveAccount> {
    try {
      const value = await this.json('/v1.0/me/drive?$select=owner,quota', {}, signal), quota = (value.quota ?? {}) as Json, user = ((value.owner as Json | undefined)?.user ?? {}) as Json;
      return { email: String(user.email || user.displayName || ''), usedBytes: Number(quota.used) || 0, limitBytes: Number(quota.total) > 0 ? Number(quota.total) : null };
    } catch (error) {
      // The narrow permission may not cover the account's own details; the backups still work.
      if (['permission-denied', 'not-found'].includes((error as DriveError).code)) return { email: '', usedBytes: 0, limitBytes: null };
      throw error;
    }
  }
  async list(signal?: AbortSignal): Promise<RemoteBackup[]> {
    const found: RemoteBackup[] = [];
    let route = `${ROOT}/children?$select=${FIELDS}&$top=200`;
    for (let page = 0; page < 10 && route; page++) {
      const value = await this.json(route, {}, signal);
      if (!Array.isArray(value.value)) throw new DriveError('network');
      for (const entry of value.value as Json[]) { const item = this.item(entry); if (item) found.push(item); }
      route = '';
      if (typeof value['@odata.nextLink'] === 'string') {
        const next = new URL(value['@odata.nextLink']);
        if (next.origin !== API || !next.pathname.startsWith('/v1.0/')) throw new DriveError('network');
        route = next.pathname + next.search;
      }
    }
    return newestFirst(found);
  }
  async upload(file: string, name: string, _facts: BackupFacts, signal: AbortSignal, progress: Transfer): Promise<RemoteBackup> {
    let target: URL | null = null;
    try {
      const session = await this.json(`${ROOT}:/${encodeURIComponent(name)}:/createUploadSession`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'fail', name } }) }, signal);
      const address = target = storageAddress(session.uploadUrl);
      const value = await withParts(file, async (total, part) => {
        const sha256 = createHash('sha256'); // Computed here too: OneDrive gives it for some accounts.
        for (let offset = 0; offset < total; offset += PART) sha256.update(await part(offset));
        const expected = sha256.digest('hex');
        let offset = 0;
        for (let round = 0; round < 100_000; round++) {
          const answer = await retried(async attempt => {
            if (attempt) {
              // Ask what arrived before sending more.
              const state = await this.request(address, { redirect: 'error', signal: timed(signal, 60_000) });
              if (!state.ok) throw await refused(state);
              const next = Number(String((JSON.parse((await boundedBody(state, 64 * 1024)).toString('utf8')) as { nextExpectedRanges?: string[] }).nextExpectedRanges?.[0] ?? '').split('-')[0]);
              if (Number.isSafeInteger(next) && next >= 0 && next < total) offset = next;
            }
            const bytes = await part(offset);
            const response = await this.request(address, { method: 'PUT', headers: { 'Content-Range': `bytes ${offset}-${offset + bytes.length - 1}/${total}` }, body: bytes, redirect: 'error', signal: timed(signal, 300_000) });
            if (![200, 201, 202].includes(response.status)) throw await refused(response);
            return { response, sent: offset + bytes.length };
          }, this.pause, signal);
          const body = JSON.parse((await boundedBody(answer.response, 256 * 1024)).toString('utf8')) as Json;
          progress(answer.sent, total);
          if (answer.response.status !== 202) {
            const hash = String((((body.file as Json | undefined)?.hashes ?? {}) as Json).sha256Hash ?? '').toLowerCase();
            if (Number(body.size) !== total || hash && hash !== expected) { await this.json(`/v1.0/me/drive/items/${encodeURIComponent(cloudId(body.id))}`, { method: 'DELETE' }).catch(() => {}); throw new DriveError('damaged'); }
            return body;
          }
          const next = Number(String((body.nextExpectedRanges as string[] | undefined)?.[0] ?? '').split('-')[0]);
          offset = Number.isSafeInteger(next) && next > 0 && next < total ? next : answer.sent;
          if (offset >= total) throw new DriveError('network');
        }
        throw new DriveError('network');
      }, PART);
      target = null;
      const item = this.item({ ...value, name: value.name ?? name, file: value.file ?? {} });
      if (!item) throw new DriveError('network');
      return item;
    } catch (error) {
      // Nothing of an unfinished upload stays.
      if (target) await this.request(target, { method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(10_000) }).then(response => response.body?.cancel(), () => {});
      throw error instanceof SyntaxError ? new DriveError('network') : driveFailure(error, signal);
    }
  }
  async download(id: string, target: string, limit: number, signal: AbortSignal, progress: Transfer): Promise<RemoteBackup> {
    try {
      const route = `/v1.0/me/drive/items/${encodeURIComponent(cloudId(id))}`;
      const item = this.item(await this.json(`${route}?$select=${FIELDS}`, {}, signal));
      if (!item) throw new DriveError('not-a-backup');
      if (item.bytes > limit) throw new DriveError('too-large');
      const stall = new AbortController(), both = AbortSignal.any([signal, stall.signal]);
      let response = await sendWithToken(this.session, slot, this.request, `${API}${route}/content`, {}, both);
      if (response.status === 302 || response.status === 307) {
        const address = storageAddress(response.headers.get('location'));
        await response.body?.cancel();
        response = await this.request(address, { redirect: 'error', signal: both });
      }
      if (!response.ok) throw await refused(response);
      await saveBody(response, target, item.bytes, stall, progress);
      return item;
    } catch (error) { throw driveFailure(error, signal); }
  }
  /** Microsoft has no address for ending one app's permission; the user can at account.microsoft.com. */
  async revoke(): Promise<void> { /* the tokens are removed from this device */ }
}
