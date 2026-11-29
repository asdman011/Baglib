import { createHash, randomUUID } from 'node:crypto';

/** A stand-in for Google's sign-in, token and Drive endpoints (KEY-64). It checks what a real client must send; nothing reaches the network. */
interface Stored { id: string; name: string; mimeType: string; parents: string[]; appProperties: Record<string, string>; createdTime: string; trashed: boolean; bytes: Buffer }
interface Upload { meta: Partial<Stored>; total: number; received: Buffer }

export class FakeGoogle {
  files = new Map<string, Stored>();
  uploads = new Map<string, Upload>();
  requests: string[] = [];
  requireSecret: string | null = null;
  offline = false;
  limit: string | null = String(15 * 1024 ** 3);
  usage = 1024 ** 3;
  scope = 'https://www.googleapis.com/auth/drive.file';
  email = 'reader@example.invalid';
  /** Status codes (or `drop`) answered to the next PUTs of upload parts. */
  partFailures: (number | 'drop')[] = [];
  /** Keep only this many bytes of the next part. */
  keepOnly: number | null = null;
  refuse: { status: number; reason: string } | null = null;
  beforePart: (() => void) | null = null;
  revoked = false;
  refreshValid = true;
  expiresIn = 3600;
  browser: 'accept' | 'deny' | 'ignore' = 'accept';
  private challenge = '';
  private code = '';
  private access = new Set<string>();
  private refresh = '';
  private clock = Date.parse('2026-11-29T08:00:00Z');

  expireAccess(): void { this.access.clear(); }

  /** What the user's browser does with the sign-in address. */
  openBrowser = async (address: string): Promise<void> => {
    const url = new URL(address);
    const get = (name: string) => url.searchParams.get(name) || '';
    if (url.origin + url.pathname !== 'https://accounts.google.com/o/oauth2/v2/auth') throw new Error('wrong sign-in page');
    if (get('scope') !== 'https://www.googleapis.com/auth/drive.file' || get('code_challenge_method') !== 'S256' || get('access_type') !== 'offline' || !get('state')) throw new Error('wrong sign-in request');
    const back = new URL(get('redirect_uri'));
    if (back.hostname !== '127.0.0.1' || back.protocol !== 'http:') throw new Error('wrong redirect');
    this.challenge = get('code_challenge');
    if (this.browser === 'ignore') return;
    this.code = randomUUID();
    back.searchParams.set('state', get('state'));
    if (this.browser === 'deny') back.searchParams.set('error', 'access_denied'); else back.searchParams.set('code', this.code);
    const page = await globalThis.fetch(back);
    if (!page.ok) throw new Error('the app refused the return');
  };

  private error(status: number, reason: string): Response { return Response.json({ error: { code: status, errors: [{ reason }] } }, { status }); }
  private describe(file: Stored) {
    return { id: file.id, name: file.name, mimeType: file.mimeType, createdTime: file.createdTime, appProperties: file.appProperties, ...(file.bytes.length ? { size: String(file.bytes.length), md5Checksum: createHash('md5').update(file.bytes).digest('hex') } : {}) };
  }
  private save(meta: Partial<Stored>, bytes: Buffer): Stored {
    this.clock += 60_000;
    const file: Stored = { id: 'f' + randomUUID().replaceAll('-', ''), name: '', mimeType: '', parents: [], appProperties: {}, trashed: false, ...meta, createdTime: new Date(this.clock).toISOString(), bytes };
    this.files.set(file.id, file);
    this.usage += bytes.length;
    return file;
  }

  fetch: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input)), method = init.method || 'GET', headers = new Headers(init.headers);
    this.requests.push(`${method} ${url.hostname}${url.pathname}`);
    if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    if (this.offline) throw new TypeError('fetch failed');
    if (url.hostname === 'oauth2.googleapis.com') {
      const form = new URLSearchParams(String(init.body));
      if (url.pathname === '/revoke') { this.revoked = true; this.refresh = ''; this.access.clear(); return new Response(null, { status: 200 }); }
      if (!form.get('client_id')) return Response.json({ error: 'invalid_request' }, { status: 400 });
      if (this.requireSecret !== null) {
        if (!form.get('client_secret')) return Response.json({ error: 'invalid_request', error_description: 'client_secret is missing.' }, { status: 400 });
        if (form.get('client_secret') !== this.requireSecret) return Response.json({ error: 'invalid_client' }, { status: 401 });
      }
      if (form.get('grant_type') === 'authorization_code') {
        const verifier = form.get('code_verifier') || '';
        if (form.get('code') !== this.code || createHash('sha256').update(verifier).digest('base64url') !== this.challenge) return Response.json({ error: 'invalid_grant' }, { status: 400 });
        this.code = '';
        this.refresh = 'refresh-' + randomUUID(); this.refreshValid = true; this.revoked = false;
      } else if (!this.refreshValid || form.get('refresh_token') !== this.refresh) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      const token = 'access-' + randomUUID();
      this.access.add(token);
      return Response.json({ access_token: token, expires_in: this.expiresIn, token_type: 'Bearer', scope: this.scope, ...(form.get('grant_type') === 'authorization_code' ? { refresh_token: this.refresh } : {}) });
    }
    if (url.hostname !== 'www.googleapis.com') throw new Error('unexpected host ' + url.hostname);
    const upload = url.searchParams.get('upload_id');
    if (upload) return this.part(upload, headers, init);
    if (!this.access.has((headers.get('authorization') || '').replace('Bearer ', ''))) return this.error(401, 'authError');
    if (this.refuse) return this.error(this.refuse.status, this.refuse.reason);
    if (url.pathname === '/drive/v3/about') return Response.json({ user: { emailAddress: this.email }, storageQuota: { ...(this.limit === null ? {} : { limit: this.limit }), usage: String(this.usage) } });
    if (url.pathname === '/upload/drive/v3/files' && method === 'POST') {
      const meta = JSON.parse(String(init.body)) as Partial<Stored>;
      if (!meta.parents?.every(id => this.files.has(id))) return this.error(404, 'notFound');
      const id = randomUUID();
      this.uploads.set(id, { meta, total: Number(headers.get('x-upload-content-length')), received: Buffer.alloc(0) });
      return new Response(null, { status: 200, headers: { location: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=${id}` } });
    }
    if (url.pathname === '/drive/v3/files' && method === 'POST') return Response.json(this.describe(this.save(JSON.parse(String(init.body)) as Partial<Stored>, Buffer.alloc(0))));
    if (url.pathname === '/drive/v3/files') {
      const value = /value='([^']+)'/u.exec(url.searchParams.get('q') || '')?.[1];
      const found = [...this.files.values()].filter(file => !file.trashed && file.appProperties.baglib === value).sort((a, b) => b.createdTime.localeCompare(a.createdTime));
      return Response.json({ files: found.map(file => this.describe(file)) });
    }
    const file = this.files.get(url.pathname.split('/').at(-1)!);
    if (!file || file.trashed) return this.error(404, 'notFound');
    if (method === 'PATCH') { Object.assign(file, JSON.parse(String(init.body))); return Response.json({ id: file.id }); }
    if (url.searchParams.get('alt') === 'media') return new Response(new Uint8Array(file.bytes));
    return Response.json(this.describe(file));
  };

  private part(id: string, headers: Headers, init: RequestInit): Response {
    const upload = this.uploads.get(id);
    if (!upload) return this.error(404, 'notFound');
    const range = /^bytes (?:(\d+)-(\d+)|\*)\/(\d+)$/u.exec(headers.get('content-range') || '');
    if (!range || Number(range[3]) !== upload.total) return this.error(400, 'badRequest');
    if (range[1] !== undefined) {
      this.beforePart?.();
      const failure = this.partFailures.shift();
      if (failure === 'drop') throw new TypeError('fetch failed');
      if (failure) return failure === 403 ? this.error(403, 'storageQuotaExceeded') : new Response(null, { status: failure });
      if (Number(range[1]) !== upload.received.length) return this.error(400, 'badRequest');
      let body = Buffer.from(init.body as Uint8Array);
      if (body.length !== Number(range[2]) - Number(range[1]) + 1) return this.error(400, 'badRequest');
      if (this.keepOnly !== null) { body = body.subarray(0, this.keepOnly); this.keepOnly = null; }
      upload.received = Buffer.concat([upload.received, body]);
    }
    if (upload.received.length === upload.total) { this.uploads.delete(id); return Response.json(this.describe(this.save(upload.meta, upload.received))); }
    return new Response(null, { status: 308, headers: upload.received.length ? { range: `bytes=0-${upload.received.length - 1}` } : {} });
  }
}
