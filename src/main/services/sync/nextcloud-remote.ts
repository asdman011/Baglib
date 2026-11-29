import { randomUUID } from 'node:crypto';
import { DRIVE_FOLDER_NAME, type DriveAccount } from '../../../shared/drive-backup';
import { boundedBody } from '../pdf-editor/cloud-session';
import type { CloudVault } from '../pdf-editor/cloud-vault';
import { newestFirst, parseBackupName, retried, saveBody, timed, withParts, type BackupFacts, type BackupRemote, type RemoteBackup, type Transfer } from './backup-remote';
import { DriveError, driveFailure } from './drive-client';

const slot = 'nextcloud-backup' as const;
const AGENT = { 'User-Agent': 'BagLib' };
export interface NextcloudLogin { server: string; loginName: string; appPassword: string }

/** The address the user typed, as one clean https address. */
export function nextcloudServer(value: unknown): string {
  let url: URL;
  try {
    if (typeof value !== 'string' || value.length > 500) throw new Error();
    const text = value.trim();
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//iu.test(text) ? text : `https://${text}`);
  } catch { throw new DriveError('bad-server'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !url.hostname.includes('.') && url.hostname !== 'localhost') throw new DriveError('bad-server');
  return url.origin + url.pathname.replace(/\/(?:index\.php|remote\.php)(?:\/.*)?$/u, '').replace(/\/+$/u, '');
}

/** Nextcloud's own browser sign-in (Login Flow v2): the password is typed only on the server's page; BagLib gets an app password. */
export async function nextcloudLogin(server: string, open: (url: string, host: string) => Promise<void>, signal: AbortSignal, request: typeof fetch = fetch, pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))): Promise<NextcloudLogin> {
  const host = new URL(server).host;
  const same = (value: unknown) => { const url = new URL(String(value ?? '')); if (url.protocol !== 'https:' || url.host !== host || url.username || url.password) throw new DriveError('sign-in-failed'); return url.href; };
  try {
    const start = await request(`${server}/index.php/login/v2`, { method: 'POST', headers: AGENT, redirect: 'error', signal: timed(signal, 30_000) });
    if (!start.ok) { await start.body?.cancel(); throw new DriveError('bad-server'); }
    const value = JSON.parse((await boundedBody(start, 64 * 1024)).toString('utf8')) as { poll?: { token?: string; endpoint?: string }; login?: string };
    const endpoint = same(value.poll?.endpoint), login = same(value.login), token = String(value.poll?.token ?? '');
    if (!token || token.length > 1000) throw new DriveError('sign-in-failed');
    await open(login, host);
    const until = Date.now() + 10 * 60_000;
    while (Date.now() < until) {
      await pause(1500);
      if (signal.aborted) throw new DriveError('cancelled');
      let answer: Response;
      try { answer = await request(endpoint, { method: 'POST', headers: { ...AGENT, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }), redirect: 'error', signal: timed(signal, 30_000) }); }
      catch (error) { if (signal.aborted) throw error; continue; } // A dropped connection while waiting is not the end.
      if (answer.status === 404 || answer.status >= 500) { await answer.body?.cancel(); continue; }
      if (!answer.ok) { await answer.body?.cancel(); throw new DriveError('sign-in-failed'); }
      const granted = JSON.parse((await boundedBody(answer, 64 * 1024)).toString('utf8')) as Partial<NextcloudLogin>;
      if (typeof granted.loginName !== 'string' || typeof granted.appPassword !== 'string' || !granted.loginName || !granted.appPassword || granted.appPassword.length > 1000) throw new DriveError('sign-in-failed');
      return { server: nextcloudServer(same(granted.server)), loginName: granted.loginName, appPassword: granted.appPassword };
    }
    throw new DriveError('sign-in-timeout');
  } catch (error) { throw error instanceof SyntaxError ? new DriveError('bad-server') : driveFailure(error, signal); }
}

async function refused(response: Response): Promise<DriveError> {
  await response.body?.cancel();
  return new DriveError(response.status === 401 ? 'sign-in-expired' : response.status === 403 ? 'permission-denied' : response.status === 404 ? 'not-found' : response.status === 507 || response.status === 413 ? 'drive-full' : response.status === 429 ? 'rate-limited' : 'network');
}
const tag = (xml: string, name: string) => new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([^<]*)</`, 'u').exec(xml)?.[1] ?? '';
const unescape = (text: string) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');

export class NextcloudRemote implements BackupRemote {
  constructor(private vault: CloudVault, private request: typeof fetch = fetch, private pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))) {}

  private where() {
    const { config, tokens } = this.vault.read(slot);
    if (!tokens || !config.server || !config.loginName) throw new DriveError('not-connected');
    return { server: config.server, user: encodeURIComponent(config.clientId), headers: { ...AGENT, Authorization: 'Basic ' + Buffer.from(`${config.loginName}:${tokens.access}`, 'utf8').toString('base64') } };
  }
  private send(method: string, url: string, init: { headers?: Record<string, string>; body?: BodyInit } = {}, signal?: AbortSignal, ms = 60_000): Promise<Response> {
    const { headers } = this.where();
    return this.request(url, { method, headers: { ...headers, ...init.headers }, body: init.body, redirect: 'error', signal: timed(signal, ms) });
  }
  private async ocs(route: string, method: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const response = await this.send(method, `${this.where().server}${route}?format=json`, { headers: { 'OCS-APIRequest': 'true', Accept: 'application/json' } }, signal);
    if (!response.ok) throw await refused(response);
    return ((JSON.parse((await boundedBody(response, 1024 * 1024)).toString('utf8')) as { ocs?: { data?: Record<string, unknown> } }).ocs?.data ?? {});
  }
  private folder() { const { server, user } = this.where(); return `${server}/remote.php/dav/files/${user}/${encodeURIComponent(DRIVE_FOLDER_NAME)}`; }
  private async find(url: string, depth: '0' | '1', signal?: AbortSignal): Promise<RemoteBackup[] | null> {
    const response = await this.send('PROPFIND', url, { headers: { Depth: depth, 'Content-Type': 'application/xml; charset=utf-8' }, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getcontentlength/></d:prop></d:propfind>' }, signal);
    if (response.status === 404) { await response.body?.cancel(); return null; }
    if (response.status !== 207) throw await refused(response);
    const xml = (await boundedBody(response, 8 * 1024 * 1024)).toString('utf8');
    return [...xml.matchAll(/<(?:[\w-]+:)?response[\s>]([\s\S]*?)<\/(?:[\w-]+:)?response>/gu)].flatMap(([, entry]) => {
      let name = '';
      try { name = decodeURIComponent(unescape(tag(entry, 'href')).split('/').filter(Boolean).at(-1) ?? ''); } catch { return []; }
      const parsed = parseBackupName(name);
      return parsed ? [{ id: name, name, bytes: Number(tag(entry, 'getcontentlength')) || 0, ...parsed }] : [];
    });
  }
  /** The user's id (file addresses need it; the login name may be an e-mail address). */
  async userId(signal?: AbortSignal): Promise<string> {
    try {
      const id = (await this.ocs('/ocs/v2.php/cloud/user', 'GET', signal)).id;
      if (typeof id !== 'string' || !id || id.length > 300) throw new DriveError('sign-in-failed');
      return id;
    } catch (error) { throw error instanceof SyntaxError ? new DriveError('network') : driveFailure(error, signal); }
  }
  async account(signal?: AbortSignal): Promise<DriveAccount> {
    try {
      const data = await this.ocs('/ocs/v2.php/cloud/user', 'GET', signal), quota = (data.quota ?? {}) as Record<string, unknown>;
      // A negative quota means "no limit" in Nextcloud.
      return { email: String(data.email || data.id || ''), usedBytes: Number(quota.used) || 0, limitBytes: Number(quota.quota) > 0 ? Number(quota.total) || null : null };
    } catch (error) { throw error instanceof SyntaxError ? new DriveError('network') : driveFailure(error, signal); }
  }
  async list(signal?: AbortSignal): Promise<RemoteBackup[]> {
    try { return newestFirst(await this.find(this.folder(), '1', signal) ?? []); } catch (error) { throw driveFailure(error, signal); }
  }
  async upload(file: string, name: string, _facts: BackupFacts, signal: AbortSignal, progress: Transfer): Promise<RemoteBackup> {
    const { server, user } = this.where(), target = `${this.folder()}/${encodeURIComponent(name)}`, parts = `${server}/remote.php/dav/uploads/${user}/baglib-${randomUUID()}`;
    let begun = false;
    try {
      const made = await this.send('MKCOL', this.folder(), {}, signal);
      if (!made.ok && made.status !== 405) throw await refused(made);
      await made.body?.cancel();
      await withParts(file, async (total, part, size) => {
        const put = async (url: string, method: string, body: Uint8Array<ArrayBuffer> | undefined, headers: Record<string, string>) => retried(async () => {
          const response = await this.send(method, url, { headers, body }, signal, 600_000);
          if (!response.ok) throw await refused(response);
          await response.body?.cancel();
        }, this.pause, signal);
        if (total <= size) { await put(target, 'PUT', await part(0), { 'Content-Type': 'application/zip' }); progress(total, total); return; }
        // Larger files go up in parts (the server joins them), so a proxy's size limit does not matter.
        const about = { Destination: target, 'OC-Total-Length': String(total) };
        begun = true;
        await put(parts, 'MKCOL', undefined, about);
        for (let offset = 0, index = 1; offset < total; index++) {
          const bytes = await part(offset);
          await put(`${parts}/${String(index).padStart(5, '0')}`, 'PUT', bytes, about);
          offset += bytes.length;
          progress(offset, total);
        }
        // Joining a large file can outlast a proxy's patience although the server finishes it.
        await put(`${parts}/.file`, 'MOVE', undefined, about).catch(async error => { if (!(await this.find(target, '0', signal))?.length) throw error; });
        begun = false;
      });
      const [item] = await this.find(target, '0', signal) ?? [];
      const bytes = await withParts(file, async total => total);
      if (!item || item.bytes !== bytes) throw new DriveError('damaged');
      return item;
    } catch (error) {
      if (begun) await this.send('DELETE', parts, {}, undefined, 10_000).then(response => response.body?.cancel(), () => {});
      throw driveFailure(error, signal);
    }
  }
  async download(id: string, target: string, limit: number, signal: AbortSignal, progress: Transfer): Promise<RemoteBackup> {
    try {
      if (!parseBackupName(id)) throw new DriveError('invalid-request');
      const url = `${this.folder()}/${encodeURIComponent(id)}`;
      const [item] = await this.find(url, '0', signal) ?? [];
      if (!item) throw new DriveError('not-found');
      if (item.bytes > limit) throw new DriveError('too-large');
      const stall = new AbortController();
      const response = await this.send('GET', url, {}, AbortSignal.any([signal, stall.signal]), 6 * 3600_000);
      if (!response.ok) throw await refused(response);
      await saveBody(response, target, item.bytes, stall, progress);
      return item;
    } catch (error) { throw driveFailure(error, signal); }
  }
  /** Removes the app password on the server. */
  async revoke(): Promise<void> {
    const response = await this.send('DELETE', `${this.where().server}/ocs/v2.php/core/apppassword`, { headers: { 'OCS-APIRequest': 'true' } }, undefined, 10_000);
    await response.body?.cancel();
  }
}
