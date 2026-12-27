/**
 * KEY-787: the phone as BagLib's camera over home Wi-Fi, for the pages of a document and the covers of books.
 *
 * The QR code opens a small plain page that says what the phone will ask, and passes on by itself when the phone already
 * knows this computer. The camera page is served securely (certificate.ts), because only then may it show the live camera and
 * take photo after photo without an "OK" for each. "Choose photos instead" works from the plain page for phones that refuse.
 *
 * Safety, as for the first phone link (KEY-640): one chosen home address, a 256-bit token on every path, JPEG bodies only,
 * Origin must match, 25 MB a photo, two at once, a limit a minute, a strict page policy, nothing cached, and it stops after
 * 30 minutes without use or when the window is closed.
 */
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { HomeCertificate } from './certificate';

export const PHOTO_BYTES = 25 * 1024 * 1024;
const IDLE_MS = 30 * 60 * 1000;
const PARALLEL = 2, PER_MINUTE = 180, STREAMS = 8;
/** The same doors every time, so that a phone that said yes once is not asked again; any other when one is taken. */
const DOORS = { plain: 47_815, secure: 47_816 };
const UPLOAD_ID = /^[A-Za-z0-9_-]{8,64}$/u;

/** What the phone says about a photo. */
export interface PhotoAbout {
  /** Photos chosen together, how many they are and which of them this is. */ batch?: string; of?: number; index?: number;
  name?: string; modified?: number;
  /** The outline the phone showed when it was taken. */ quad?: number[];
  /** The title page of the book taken before it. */ title?: boolean;
  /** The page or book it takes the place of. */ again?: string;
}
/** A picture the phone can look at and change (KEY-863). */
export interface PhoneShot {
  id: string;
  /** Which page or book it is. */ n: number;
  /** Changes whenever the picture does. */ v: string;
  /** The page or cover was made from the photo. */ ready: boolean;
  /** The title page of book `n`. */ title?: boolean;
  quad?: number[] | null;
}
/** What the phone is told: BagLib's language, how many there are, whether one is to be taken again, and the pictures. */
export interface CameraState { lang?: 'ar' | 'en'; count: number; again: { id: string; number: number } | null; shots?: PhoneShot[] }
export type ShotPicture = 'thumb' | 'page' | 'photo' | 'title';
/** What the reader wants done with a picture. The work itself is done on the computer. */
export type ShotChange = { id: string } & ({ do: 'remove'; title: boolean } | { do: 'restore' | 'turn' | 'is-title' } | { do: 'trim'; quad: number[] });

export type CameraPage = 'welcome' | 'camera';
export interface CameraLinkDeps {
  page(which: CameraPage, nonce: string, acceptLanguage: string | undefined, addresses: { camera: string; plain: string }): string;
  state(): CameraState;
  addPhoto(bytes: Buffer, about: PhotoAbout): { id: string };
  /** A picture as JPEG. */ picture?(id: string, which: ShotPicture): Promise<Buffer>;
  alter?(change: ShotChange): void;
  onChange(listener: () => void): () => void;
  /** A phone has the page open, or none has any more. */ onConnected?(connected: boolean): void;
  /** It stopped by itself. */ onStopped?(): void;
}

const words = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/[\p{Cc}]/gu, ' ').trim().slice(0, max) || undefined : undefined;
const whole = (value: unknown, max: number) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max ? value : undefined;
const outline = (value: unknown): number[] | undefined => Array.isArray(value) && value.length === 8 && value.every(part => typeof part === 'number' && part >= 0 && part <= 1) ? value as number[] : undefined;
export function cleanShotChange(raw: unknown): ShotChange | null {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, id = value.id, quad = outline(value.quad);
  if (typeof id !== 'string' || !UPLOAD_ID.test(id)) return null;
  if (value.do === 'remove') return { id, do: 'remove', title: value.title === true };
  if (value.do === 'trim') return quad ? { id, do: 'trim', quad } : null;
  return value.do === 'restore' || value.do === 'turn' || value.do === 'is-title' ? { id, do: value.do } : null;
}
export function cleanAbout(raw: unknown): PhotoAbout {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, about: PhotoAbout = {};
  const batch = words(value.batch, 64), again = words(value.again, 64);
  if (batch && UPLOAD_ID.test(batch)) { about.batch = batch; about.of = whole(value.of, 2000); about.index = whole(value.index, 2000); }
  if (again && UPLOAD_ID.test(again)) about.again = again;
  about.name = words(value.name, 200);
  about.modified = whole(value.modified, 8e15);
  const quad = outline(value.quad);
  if (quad) about.quad = quad;
  if (value.title === true) about.title = true;
  return about;
}

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }

export class CameraLink {
  private servers: http.Server[] = [];
  private token = '';
  private plain = '';
  private secure = '';
  private idle: NodeJS.Timeout | null = null;
  private quiet: NodeJS.Timeout | null = null;
  private off: (() => void) | null = null;
  private readonly streams = new Set<http.ServerResponse>();
  private readonly done = new Map<string, string>();
  private readonly recent: number[] = [];
  private active = 0;
  private connected = false;

  constructor(private readonly deps: CameraLinkDeps, private readonly options: { idleMs?: number; doors?: { plain: number; secure: number } } = {}) {}

  get url(): string { return this.servers.length ? `${this.plain}/p/${this.token}` : ''; }
  get cameraUrl(): string { return this.servers.length ? `${this.secure}/p/${this.token}` : ''; }

  async start(host: string, certificate: HomeCertificate): Promise<string> {
    await this.stop();
    this.token = randomBytes(32).toString('base64url');
    const doors = this.options.doors ?? DOORS;
    const open = async (server: http.Server, port: number): Promise<number> => {
      server.headersTimeout = 20_000;
      server.requestTimeout = 180_000;
      const listen = (door: number) => new Promise<void>((resolve, reject) => {
        const fail = (error: Error) => reject(error);
        server.once('error', fail);
        server.listen({ host, port: door, exclusive: true }, () => { server.off('error', fail); resolve(); });
      });
      try { await listen(port); } catch (error) { if (!['EADDRINUSE', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error; await listen(0); }
      this.servers.push(server);
      return (server.address() as AddressInfo).port;
    };
    try {
      this.plain = `http://${host}:${await open(http.createServer((req, res) => { void this.handle(req, res, false); }), doors.plain)}`;
      const secure = https.createServer({ cert: certificate.cert, key: certificate.key }, (req, res) => { void this.handle(req, res, true); });
      // A phone that does not know the certificate yet breaks off the greeting; that is expected.
      secure.on('tlsClientError', () => undefined);
      this.secure = `https://${host}:${await open(secure, doors.secure)}`;
    } catch (error) { await this.stop(); throw error; }
    this.off = this.deps.onChange(() => this.push());
    this.touch();
    return this.url;
  }

  async stop(): Promise<void> {
    if (this.idle) clearTimeout(this.idle);
    if (this.quiet) clearTimeout(this.quiet);
    this.idle = this.quiet = null;
    this.off?.();
    this.off = null;
    for (const stream of this.streams) stream.end('event: stopped\ndata: {}\n\n');
    this.streams.clear();
    this.token = '';
    this.done.clear();
    this.connected = false;
    const servers = this.servers;
    this.servers = [];
    await Promise.all(servers.map(server => new Promise<void>(resolve => { server.close(() => resolve()); setTimeout(() => server.closeAllConnections(), 150).unref(); })));
  }

  private touch(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => { void this.stop().then(() => this.deps.onStopped?.()); }, this.options.idleMs ?? IDLE_MS);
    this.idle.unref?.();
  }

  /** Tells the phone what is so now. */
  push(): void {
    const message = `event: state\ndata: ${JSON.stringify(this.deps.state())}\n\n`;
    for (const stream of this.streams) stream.write(message);
  }

  /** The phone's connection drops for a moment whenever its screen turns or sleeps. */
  private tellConnected(): void {
    if (this.quiet) clearTimeout(this.quiet);
    this.quiet = null;
    const now = this.streams.size > 0;
    if (now === this.connected) return;
    const tell = () => { if ((this.streams.size > 0) !== this.connected) { this.connected = !this.connected; this.deps.onConnected?.(this.connected); } };
    if (now) tell(); else { this.quiet = setTimeout(tell, 4000); this.quiet.unref?.(); }
  }

  private headers(res: http.ServerResponse, type: string, nonce?: string): void {
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', nonce
      ? `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src blob: data: ${this.secure}; media-src blob: mediastream:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
      : "default-src 'none'; frame-ancestors 'none'");
    if (nonce) res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  }

  private send(res: http.ServerResponse, status: number, body: unknown): void {
    if (res.headersSent) { res.end(); return; }
    this.headers(res, 'application/json; charset=utf-8');
    res.statusCode = status;
    res.end(JSON.stringify(body));
  }

  private known(candidate: string): boolean {
    const expected = Buffer.from(this.token), given = Buffer.from(candidate);
    return this.token.length > 0 && given.length === expected.length && timingSafeEqual(given, expected);
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse, secure: boolean): Promise<void> {
    try {
      const parts = new URL(req.url ?? '/', 'http://phone.invalid').pathname.split('/').filter(Boolean);
      if (parts[0] !== 'p' || !parts[1] || !this.known(parts[1])) { res.statusCode = 404; this.headers(res, 'text/plain; charset=utf-8'); res.end(); return; }
      this.touch();
      const route = parts.slice(2).join('/'), method = req.method ?? 'GET';
      if (method === 'POST' && req.headers.origin !== undefined && req.headers.origin !== (secure ? this.secure : this.plain)) throw new HttpError(403, 'origin');
      if (method === 'GET' && route === '') {
        const nonce = randomBytes(16).toString('base64');
        this.headers(res, 'text/html; charset=utf-8', nonce);
        res.end(this.deps.page(secure ? 'camera' : 'welcome', nonce, req.headers['accept-language'], { camera: this.cameraUrl, plain: this.url }));
        return;
      }
      // A picture the plain page can load only when the phone already accepts this computer.
      if (method === 'GET' && route === 'known.svg' && secure) { this.headers(res, 'image/svg+xml'); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'); return; }
      if (method === 'GET' && route === 'events') {
        if (this.streams.size >= STREAMS) throw new HttpError(429, 'busy');
        this.headers(res, 'text/event-stream; charset=utf-8');
        res.write(`retry: 2000\n\nevent: state\ndata: ${JSON.stringify(this.deps.state())}\n\n`);
        this.streams.add(res);
        this.tellConnected();
        const beat = setInterval(() => res.write(': here\n\n'), 20_000);
        beat.unref?.();
        res.on('close', () => { clearInterval(beat); this.streams.delete(res); if (this.servers.length) this.tellConnected(); });
        return;
      }
      if (method === 'POST' && route === 'photo') { await this.photo(req, res); return; }
      if (method === 'GET' && parts[2] === 'shot' && parts.length === 5 && this.deps.picture) { await this.shot(res, parts[3], parts[4]); return; }
      if (method === 'POST' && route === 'shot' && this.deps.alter) { await this.alter(req, res); return; }
      throw new HttpError(404, 'not-found');
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 413) { res.setHeader('Connection', 'close'); res.once('finish', () => req.destroy()); }
      if (!(error instanceof HttpError)) console.warn('[phone-camera] request failed:', error);
      this.send(res, status, { error: error instanceof HttpError ? error.message : 'failed' });
    }
  }

  private async shot(res: http.ServerResponse, id: string, which: string): Promise<void> {
    if (!UPLOAD_ID.test(id) || which !== 'thumb' && which !== 'page' && which !== 'photo' && which !== 'title') throw new HttpError(400, 'invalid-request');
    let bytes: Buffer;
    // It was deleted a moment ago, or is being made again.
    try { bytes = await this.deps.picture!(id, which); } catch { throw new HttpError(404, 'not-found'); }
    this.headers(res, 'image/jpeg');
    res.setHeader('Content-Length', bytes.length);
    res.end(bytes);
  }

  private async alter(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') throw new HttpError(415, 'json-only');
    let body = '';
    for await (const chunk of req) { body += String(chunk); if (body.length > 4096) throw new HttpError(413, 'too-large'); }
    let change: ShotChange | null = null;
    try { change = cleanShotChange(JSON.parse(body)); } catch { /* not JSON */ }
    if (!change) throw new HttpError(400, 'invalid-request');
    this.deps.alter!(change);
    this.send(res, 200, { ok: true });
  }

  private async photo(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'image/jpeg') throw new HttpError(415, 'jpeg-only');
    const upload = String(req.headers['x-upload-id'] ?? '');
    if (!UPLOAD_ID.test(upload)) throw new HttpError(400, 'upload-id');
    // The answer got lost on the way and the phone sent it again: it is here already.
    const here = this.done.get(upload);
    if (here) { req.resume(); this.send(res, 200, { id: here }); return; }
    const now = Date.now();
    while (this.recent.length && now - this.recent[0] > 60_000) this.recent.shift();
    if (this.active >= PARALLEL || this.recent.length >= PER_MINUTE) { req.resume(); throw new HttpError(429, 'busy'); }
    let raw: unknown;
    try { raw = JSON.parse(decodeURIComponent(String(req.headers['x-photo'] ?? '%7B%7D'))); } catch { throw new HttpError(400, 'about'); }
    this.active++;
    this.recent.push(now);
    try {
      if (Number(req.headers['content-length']) > PHOTO_BYTES) throw new HttpError(413, 'too-large');
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) { size += (chunk as Buffer).length; if (size > PHOTO_BYTES) throw new HttpError(413, 'too-large'); chunks.push(chunk as Buffer); }
      const bytes = Buffer.concat(chunks);
      if (bytes.length < 100 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new HttpError(400, 'invalid-photo');
      if (this.done.has(upload)) { this.send(res, 200, { id: this.done.get(upload) }); return; }
      const { id } = this.deps.addPhoto(bytes, cleanAbout(raw));
      this.done.set(upload, id);
      this.send(res, 200, { id });
    } finally { this.active--; }
  }
}
