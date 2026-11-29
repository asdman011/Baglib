import { createHash, randomUUID } from 'node:crypto';
import { DropboxHash } from '../../src/main/services/sync/backup-remote';

/** Stand-ins for Microsoft, Dropbox and a Nextcloud server (KEY-64). They check what a real client must send; nothing reaches the network. */
interface File { id: string; name: string; bytes: Buffer; at: string }
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const bodyOf = (init: RequestInit) => init.body instanceof URLSearchParams ? Buffer.from(init.body.toString()) : typeof init.body === 'string' ? Buffer.from(init.body) : init.body ? Buffer.from(init.body as Uint8Array) : Buffer.alloc(0);

abstract class FakeCloud {
  files = new Map<string, File>();
  requests: string[] = [];
  offline = false;
  limit = 15 * 1024 ** 3;
  usage = 1024;
  /** Answers to the next parts of an upload: a status code, or `drop`. A dropped one may have arrived (`late`). */
  partFailures: (number | 'drop' | 'late')[] = [];
  browser: 'accept' | 'deny' | 'ignore' = 'accept';
  opened: string[] = [];
  protected access = new Set<string>();
  protected refresh = '';
  refreshValid = true;
  scopeLess = false;
  private challenge = '';
  private code = '';
  abstract fetch: typeof fetch;
  expireAccess(): void { this.access.clear(); }

  /** The browser's part of an OAuth sign-in. */
  protected async authorize(address: string, page: string, redirect: RegExp): Promise<void> {
    this.opened.push(address);
    const url = new URL(address), get = (name: string) => url.searchParams.get(name) || '';
    if (url.origin + url.pathname !== page || get('code_challenge_method') !== 'S256' || !get('state') || !get('client_id') || !redirect.test(get('redirect_uri'))) throw new Error('wrong sign-in request ' + address);
    this.challenge = get('code_challenge');
    if (this.browser === 'ignore') return;
    this.code = randomUUID();
    const back = new URL(get('redirect_uri'));
    back.searchParams.set('state', get('state'));
    if (this.browser === 'deny') back.searchParams.set('error', 'access_denied'); else back.searchParams.set('code', this.code);
    // The browser reaches `localhost`; here the listener's own address is used with the same Host header.
    const answer = await globalThis.fetch(back);
    if (!answer.ok) throw new Error('the app refused the return');
  }
  protected token(init: RequestInit, scope: string, rotate: boolean): Response {
    const form = new URLSearchParams(bodyOf(init).toString());
    if (!form.get('client_id') || form.get('client_secret')) return Response.json({ error: 'invalid_request' }, { status: 400 });
    if (form.get('grant_type') === 'authorization_code') {
      if (form.get('code') !== this.code || createHash('sha256').update(form.get('code_verifier') || '').digest('base64url') !== this.challenge) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      this.refresh = 'refresh-' + randomUUID(); this.refreshValid = true;
    } else {
      if (!this.refreshValid || form.get('refresh_token') !== this.refresh) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      if (rotate) this.refresh = 'refresh-' + randomUUID();
    }
    const access = 'access-' + randomUUID();
    this.access.add(access);
    return Response.json({ access_token: access, token_type: 'bearer', expires_in: 3600, scope: this.scopeLess ? 'openid' : scope, ...(rotate || form.get('grant_type') === 'authorization_code' ? { refresh_token: this.refresh } : {}) });
  }
  protected allowed(headers: Headers): boolean { return this.access.has((headers.get('authorization') || '').replace('Bearer ', '')); }
  protected begin(input: Parameters<typeof fetch>[0], init: RequestInit): { url: URL; method: string; headers: Headers; body: Buffer } {
    const url = new URL(input instanceof Request ? input.url : String(input)), method = init.method || 'GET';
    this.requests.push(`${method} ${url.hostname}${url.pathname}`);
    if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    if (this.offline) throw new TypeError('fetch failed');
    return { url, method, headers: new Headers(init.headers), body: bodyOf(init) };
  }
  protected save(id: string, name: string, bytes: Buffer): File { const file = { id, name, bytes, at: new Date().toISOString() }; this.files.set(id, file); this.usage += bytes.length; return file; }
}

export class FakeOneDrive extends FakeCloud {
  /** With the narrow permission some accounts do not answer for the drive itself. */
  hideAccount = false;
  giveHash = true;
  private uploads = new Map<string, { name: string; received: Buffer }>();
  openBrowser = (address: string) => this.authorize(address, 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', /^http:\/\/localhost:\d+\/baglib-oauth$/u);
  private describe(file: File) { return { id: file.id, name: file.name, size: file.bytes.length, createdDateTime: file.at, file: { mimeType: 'application/zip', hashes: this.giveHash ? { sha256Hash: sha256(file.bytes).toUpperCase() } : {} } }; }
  private error(status: number, code: string) { return Response.json({ error: { code } }, { status }); }

  fetch: typeof fetch = async (input, init = {}) => {
    const { url, method, headers, body } = this.begin(input, init);
    if (url.hostname === 'login.microsoftonline.com') return this.token(init, 'https://graph.microsoft.com/Files.ReadWrite.AppFolder', true);
    if (url.hostname === 'up.my.microsoftpersonalcontent.com') {
      if (headers.get('authorization')) throw new Error('the token must not reach a storage address');
      const id = url.pathname.slice(1), upload = this.uploads.get(id), kept = this.files.get(id);
      if (method === 'GET' && kept) return new Response(new Uint8Array(kept.bytes));
      if (!upload) return this.error(404, 'itemNotFound');
      if (method === 'DELETE') { this.uploads.delete(id); return new Response(null, { status: 204 }); }
      if (method === 'GET') return Response.json({ nextExpectedRanges: [`${upload.received.length}-`] });
      const range = /^bytes (\d+)-(\d+)\/(\d+)$/u.exec(headers.get('content-range') || '')!;
      const failure = this.partFailures.shift();
      if (failure === 'drop') throw new TypeError('fetch failed');
      if (typeof failure === 'number') return this.error(failure, failure === 507 ? 'insufficientStorage' : 'x');
      if (Number(range[1]) !== upload.received.length || body.length !== Number(range[2]) - Number(range[1]) + 1 || Number(range[2]) + 1 !== Number(range[3]) && body.length % (320 * 1024)) return this.error(416, 'invalidRange');
      upload.received = Buffer.concat([upload.received, body]);
      if (failure === 'late') throw new TypeError('fetch failed');
      if (upload.received.length < Number(range[3])) return Response.json({ nextExpectedRanges: [`${upload.received.length}-`] }, { status: 202 });
      this.uploads.delete(id);
      return Response.json(this.describe(this.save(id, upload.name, upload.received)), { status: 201 });
    }
    if (url.hostname !== 'graph.microsoft.com') throw new Error('unexpected host ' + url.hostname);
    if (!this.allowed(headers)) return this.error(401, 'InvalidAuthenticationToken');
    const route = decodeURIComponent(url.pathname);
    if (route === '/v1.0/me/drive') return this.hideAccount ? this.error(403, 'accessDenied') : Response.json({ owner: { user: { displayName: 'قارئ', email: 'reader@example.invalid' } }, quota: { used: this.usage, total: this.limit } });
    if (route === '/v1.0/me/drive/special/approot/children') return Response.json({ value: [...this.files.values()].map(file => this.describe(file)) });
    const create = /^\/v1\.0\/me\/drive\/special\/approot:\/(.+):\/createUploadSession$/u.exec(route);
    if (create && method === 'POST') { const id = 'U' + randomUUID(); this.uploads.set(id, { name: create[1], received: Buffer.alloc(0) }); return Response.json({ uploadUrl: `https://up.my.microsoftpersonalcontent.com/${id}` }); }
    const [, id, content] = /^\/v1\.0\/me\/drive\/items\/([^/]+)(\/content)?$/u.exec(route) || [];
    const file = this.files.get(id);
    if (!file) return this.error(404, 'itemNotFound');
    if (method === 'DELETE') { this.files.delete(id); return new Response(null, { status: 204 }); }
    return content ? new Response(null, { status: 302, headers: { location: `https://up.my.microsoftpersonalcontent.com/${id}` } }) : Response.json(this.describe(file));
  };
}

export class FakeDropbox extends FakeCloud {
  revoked = false;
  private uploads = new Map<string, Buffer>();
  openBrowser = (address: string) => {
    if (new URL(address).searchParams.get('token_access_type') !== 'offline') throw new Error('a renewable sign-in must be asked for');
    return this.authorize(address, 'https://www.dropbox.com/oauth2/authorize', /^http:\/\/localhost:43820\/baglib-oauth$/u);
  };
  private describe(file: File) { const hash = new DropboxHash(); hash.update(file.bytes); return { '.tag': 'file', id: file.id, name: file.name, size: file.bytes.length, server_modified: file.at, content_hash: hash.digest() }; }
  private error(status: number, summary: string, error: object = {}) { return Response.json({ error_summary: summary, error }, { status }); }

  fetch: typeof fetch = async (input, init = {}) => {
    const { url, headers, body } = this.begin(input, init);
    if (url.href === 'https://api.dropboxapi.com/oauth2/token') return this.token(init, 'account_info.read files.content.read files.content.write files.metadata.read', false);
    if (!['api.dropboxapi.com', 'content.dropboxapi.com'].includes(url.hostname)) throw new Error('unexpected host ' + url.hostname);
    if (!this.allowed(headers)) return this.error(401, 'expired_access_token/');
    const arg = (url.hostname.startsWith('content') ? JSON.parse(headers.get('dropbox-api-arg') || '{}') : body.length ? JSON.parse(body.toString()) : {}) as { path?: string; cursor?: { session_id: string; offset: number }; commit?: { path: string } };
    if (/[^\x20-\x7e]/u.test(headers.get('dropbox-api-arg') || '')) throw new Error('the header must be ASCII');
    const file = [...this.files.values()].find(item => item.id === arg.path);
    switch (url.pathname) {
      case '/2/users/get_current_account': return Response.json({ email: 'reader@example.invalid' });
      case '/2/users/get_space_usage': return Response.json({ used: this.usage, allocation: { '.tag': 'individual', allocated: this.limit } });
      case '/2/files/list_folder': return Response.json({ entries: [...this.files.values()].map(item => this.describe(item)), has_more: false, cursor: 'c' });
      case '/2/files/upload_session/start': { const id = randomUUID(); this.uploads.set(id, Buffer.alloc(0)); return Response.json({ session_id: id }); }
      case '/2/files/upload_session/append_v2': {
        const held = this.uploads.get(arg.cursor!.session_id)!, failure = this.partFailures.shift();
        if (failure === 'drop') throw new TypeError('fetch failed');
        if (failure === 507) return this.error(409, 'path/insufficient_space/..');
        if (typeof failure === 'number') return new Response('', { status: failure });
        if (arg.cursor!.offset !== held.length) return this.error(409, 'incorrect_offset/..', { '.tag': 'incorrect_offset', correct_offset: held.length });
        this.uploads.set(arg.cursor!.session_id, Buffer.concat([held, body]));
        if (failure === 'late') throw new TypeError('fetch failed');
        return new Response('');
      }
      case '/2/files/upload_session/finish': {
        const held = this.uploads.get(arg.cursor!.session_id)!;
        if (arg.cursor!.offset !== held.length) return this.error(409, 'lookup_failed/incorrect_offset/..');
        return Response.json(this.describe(this.save('id:' + randomUUID().replaceAll('-', ''), arg.commit!.path.slice(1), held)));
      }
      case '/2/files/get_metadata': return file ? Response.json(this.describe(file)) : this.error(409, 'path/not_found/..');
      case '/2/files/download': return file ? new Response(new Uint8Array(file.bytes)) : this.error(409, 'path/not_found/..');
      case '/2/auth/token/revoke': this.revoked = true; this.access.clear(); return new Response('null');
      default: throw new Error('unexpected ' + url.pathname);
    }
  };
}

export class FakeNextcloud extends FakeCloud {
  appPassword = '';
  revoked = false;
  quota = 15 * 1024 ** 3;
  /** What the login answer claims; a wrong one must be refused. */
  claims: { login?: string; server?: string } = {};
  installed = true;
  private granted = false;
  private waiting = '';
  private parts = new Map<string, Map<string, Buffer>>();
  private folderMade = false;
  constructor(readonly server = 'https://cloud.example.invalid/nc') { super(); }
  openBrowser = async (address: string): Promise<void> => {
    this.opened.push(address);
    if (this.browser === 'accept') { this.granted = true; this.appPassword = 'app-' + randomUUID(); }
  };
  private describe(file: File) { return `<d:response><d:href>${new URL(this.server).pathname}/remote.php/dav/files/u-1/BagLib%20Backups/${encodeURIComponent(file.name)}</d:href><d:propstat><d:prop><d:getcontentlength>${file.bytes.length}</d:getcontentlength></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`; }
  private multi(files: File[]) { return new Response(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${files.map(file => this.describe(file)).join('')}</d:multistatus>`, { status: 207 }); }
  revokeOutside(): void { this.appPassword = ''; }

  fetch: typeof fetch = async (input, init = {}) => {
    const { url, method, headers, body } = this.begin(input, init);
    if (!url.href.startsWith(this.server + '/')) throw new Error('unexpected address ' + url.href);
    const route = decodeURIComponent(url.href.slice(this.server.length).split('?')[0]);
    if (route === '/index.php/login/v2') {
      if (!this.installed) return new Response('not here', { status: 404 });
      if (headers.get('authorization')) throw new Error('the start is anonymous');
      this.waiting = randomUUID(); this.granted = false;
      return Response.json({ poll: { token: this.waiting, endpoint: `${this.server}/login/v2/poll` }, login: this.claims.login ?? `${this.server}/login/v2/flow/${randomUUID()}` });
    }
    if (route === '/login/v2/poll') {
      if (new URLSearchParams(body.toString()).get('token') !== this.waiting || !this.granted) return new Response('[]', { status: 404 });
      this.waiting = '';
      return Response.json({ server: this.claims.server ?? this.server, loginName: 'reader@example.invalid', appPassword: this.appPassword });
    }
    if (!this.appPassword || headers.get('authorization') !== 'Basic ' + Buffer.from(`reader@example.invalid:${this.appPassword}`).toString('base64')) return new Response('', { status: 401 });
    if (route === '/ocs/v2.php/cloud/user') return headers.get('ocs-apirequest') === 'true' ? Response.json({ ocs: { data: { id: 'u-1', email: 'reader@example.invalid', quota: { used: this.usage, total: this.quota, quota: this.quota } } } }) : new Response('', { status: 412 });
    if (route === '/ocs/v2.php/core/apppassword' && method === 'DELETE') { this.revoked = true; this.appPassword = ''; return Response.json({}); }
    const folder = '/remote.php/dav/files/u-1/BagLib Backups', name = route.startsWith(folder + '/') ? route.slice(folder.length + 1) : '';
    if (route === folder && method === 'MKCOL') { const made = this.folderMade; this.folderMade = true; return new Response(null, { status: made ? 405 : 201 }); }
    if (route === folder && method === 'PROPFIND') return this.folderMade ? this.multi([...this.files.values()]) : new Response('', { status: 404 });
    const fail = () => { const failure = this.partFailures.shift(); if (failure === 'drop') throw new TypeError('fetch failed'); return typeof failure === 'number' ? new Response('', { status: failure }) : null; };
    if (name) {
      if (method === 'PUT') return fail() ?? (this.save(name, name, body), new Response(null, { status: 201 }));
      const file = this.files.get(name);
      if (!file) return new Response('', { status: 404 });
      return method === 'PROPFIND' ? this.multi([file]) : new Response(new Uint8Array(file.bytes));
    }
    const [, upload, part] = /^\/remote\.php\/dav\/uploads\/u-1\/([^/]+)(?:\/(.+))?$/u.exec(route) || [];
    if (!upload) throw new Error('unexpected ' + route);
    if (method === 'DELETE') { this.parts.delete(upload); return new Response(null, { status: 204 }); }
    const destination = decodeURIComponent(headers.get('destination') || '');
    if (!destination.startsWith(this.server + folder + '/')) return new Response('', { status: 400 });
    if (method === 'MKCOL') { this.parts.set(upload, new Map()); return new Response(null, { status: 201 }); }
    const held = this.parts.get(upload)!;
    if (method === 'PUT') return fail() ?? (held.set(part, body), new Response(null, { status: 201 }));
    const joined = Buffer.concat([...held].sort(([a], [b]) => a.localeCompare(b)).map(([, bytes]) => bytes));
    if (part !== '.file' || method !== 'MOVE' || joined.length !== Number(headers.get('oc-total-length'))) return new Response('', { status: 400 });
    const target = destination.split('/').at(-1)!;
    this.save(target, target, joined); this.parts.delete(upload);
    return new Response(null, { status: 201 });
  };
  get unfinished(): number { return this.parts.size; }
}
