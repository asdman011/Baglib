/**
 * KEY-640: the phone as a scanner over home Wi-Fi.
 *
 * While the scanner's phone panel is open, BagLib serves one small page on the home network. The phone opens it from
 * a QR code (`http://<address>:<port>/p/<token>`), takes cover photos with its own camera app and sends them straight
 * into the open scan batch; the status of each scan comes back live. No internet is needed.
 *
 * Safety (docs/features/feature - Physical Book Scanner.md §13):
 * - listens only on the one home-network address chosen, never on every network; a random port;
 * - every path needs the 256-bit token, compared in constant time; anything else is a bare 404;
 * - photos are raw JPEG bodies (a cross-site form cannot send that type), Origin must match when present,
 *   15 MB per photo, at most 2 uploads at once and 120 a minute; a retry with the same upload id never adds a second scan;
 * - strict CSP with per-page nonces, no referrer (the token is in the address), nothing cached;
 * - it stops after 30 minutes without use, and stopping closes the socket and every open stream.
 */
import http from 'node:http';
import os from 'node:os';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { LanAddress, ScanItem, ScanStatus } from '../../../shared/book-scanner';

export type { LanAddress };

export const PHONE_MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const PHONE_IDLE_MS = 30 * 60 * 1000;
const MAX_PARALLEL_UPLOADS = 2;
const MAX_UPLOADS_PER_MINUTE = 120;
const MAX_STREAMS = 8;
const UPLOAD_ID = /^[A-Za-z0-9_-]{8,64}$/u;
const ITEM_ID = /^[A-Za-z0-9_-]{1,80}$/u;

/** Per-book options chosen on the phone before the shot. */
export interface PhoneScanOptions { seriesTitle?: string; volumeNumber?: string; totalVolumes?: number }

/** What the phone sees of a scan: no file paths, nothing from other batches. */
export interface PhoneItem { id: string; status: ScanStatus; title?: string; author?: string; seriesTitle?: string; volumeNumber?: string; readBy?: 'ocr' | 'gemini'; hasImprint: boolean }

export interface PhoneLinkDeps {
  /** The page for this phone (already localized); `nonce` goes on its one script and one style element. */
  page(nonce: string, acceptLanguage: string | undefined): string;
  sessionName(): string;
  addPhoto(bytes: Buffer, options: PhoneScanOptions): ScanItem;
  addImprint(itemId: string, bytes: Buffer): ScanItem;
  getItem(itemId: string): ScanItem | undefined;
  /** Subscribes to scan changes of the linked batch; returns the unsubscribe. */
  onChange(listener: (item: ScanItem) => void): () => void;
  /** Called when the link stops by itself (idle). */
  onStopped?(): void;
}

const VIRTUAL_ADAPTER = /vethernet|hyper-v|wsl|virtualbox|vmware|vmnet|docker|tailscale|zerotier|hamachi|vpn|tap-|tun|wireguard|loopback|bluetooth|local area connection\*|wi-fi direct|npcap/iu;
const PHYSICAL_ADAPTER = /wi-?fi|wlan|wireless|ethernet|eth\d|en\d|wl/iu;
const isPrivate = (address: string) => /^10\./u.test(address) || /^192\.168\./u.test(address) || /^172\.(1[6-9]|2\d|3[01])\./u.test(address);

/** Home-network IPv4 addresses, the likely one first: private, physical Wi-Fi or Ethernet, not virtual or link-local. */
export function lanAddresses(interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): LanAddress[] {
  const found: Array<LanAddress & { score: number }> = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal || entry.address.startsWith('169.254.')) continue;
      let score = 0;
      if (isPrivate(entry.address)) score += 4;
      if (PHYSICAL_ADAPTER.test(name)) score += 2;
      if (/wi-?fi|wlan|wireless/iu.test(name)) score += 1;
      if (VIRTUAL_ADAPTER.test(name)) score -= 8;
      found.push({ address: entry.address, name, preferred: false, score });
    }
  }
  found.sort((a, b) => b.score - a.score);
  return found.map(({ score, ...entry }, index) => ({ ...entry, preferred: index === 0 && score > 0 }));
}

export function toPhoneItem(item: ScanItem): PhoneItem {
  return {
    id: item.id, status: item.status, title: item.fields.title, author: item.fields.authors?.[0], seriesTitle: item.fields.seriesTitle,
    volumeNumber: item.fields.volumeNumber, readBy: item.readBy, hasImprint: Boolean(item.imprint),
  };
}

const cleanText = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim().slice(0, max) || undefined : undefined;

/** Options from the phone, trimmed and bounded; anything else is dropped. */
export function cleanPhoneOptions(raw: unknown): PhoneScanOptions {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const seriesTitle = cleanText(value.seriesTitle, 300);
  const volume = cleanText(typeof value.volumeNumber === 'number' ? String(value.volumeNumber) : value.volumeNumber, 20);
  const total = typeof value.totalVolumes === 'number' ? value.totalVolumes : Number(cleanText(value.totalVolumes, 5));
  const options: PhoneScanOptions = {};
  if (seriesTitle) options.seriesTitle = seriesTitle;
  if (volume && /^[\p{N}\p{L} /-]{1,20}$/u.test(volume)) options.volumeNumber = volume;
  if (Number.isInteger(total) && total >= 1 && total <= 999) options.totalVolumes = total;
  return options;
}

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }

export class PhoneLink {
  private server: http.Server | null = null;
  private token = '';
  private origin = '';
  private idleTimer: NodeJS.Timeout | null = null;
  private unsubscribe: (() => void) | null = null;
  private readonly streams = new Set<http.ServerResponse>();
  private readonly uploads = new Map<string, string>();
  private readonly itemIds: string[] = [];
  private readonly recent: number[] = [];
  private active = 0;

  constructor(private readonly deps: PhoneLinkDeps, private readonly idleMs = PHONE_IDLE_MS) {}

  get running(): boolean { return Boolean(this.server?.listening); }
  get url(): string { return this.running ? `${this.origin}/p/${this.token}` : ''; }
  /** The scans this phone link has sent, in order. */
  get sentItems(): readonly string[] { return this.itemIds; }

  async start(host: string, port = 0): Promise<string> {
    await this.stop();
    this.token = randomBytes(32).toString('base64url');
    const server = http.createServer((req, res) => { void this.handle(req, res); });
    server.headersTimeout = 20_000;
    server.requestTimeout = 120_000;
    server.keepAliveTimeout = 5_000;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen({ host, port, exclusive: true }, () => { server.off('error', reject); resolve(); });
    });
    this.server = server;
    const bound = server.address() as AddressInfo;
    this.origin = `http://${host.includes(':') ? `[${host}]` : host}:${bound.port}`;
    this.unsubscribe = this.deps.onChange(item => this.push(item));
    this.touch();
    return this.url;
  }

  async stop(): Promise<void> {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    // Tell open pages first, so the phone shows "the computer closed the link" instead of retrying forever.
    for (const stream of this.streams) stream.end('event: stopped\ndata: {}\n\n');
    this.streams.clear();
    const server = this.server;
    this.server = null;
    this.token = '';
    this.uploads.clear();
    this.itemIds.length = 0;
    if (!server) return;
    server.closeAllConnections?.();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }

  private touch(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => { void this.stop().then(() => this.deps.onStopped?.()); }, this.idleMs);
    this.idleTimer.unref?.();
  }

  private push(item: ScanItem): void {
    if (!this.itemIds.includes(item.id)) return;
    const message = `event: item\ndata: ${JSON.stringify(toPhoneItem(item))}\n\n`;
    for (const stream of this.streams) stream.write(message);
  }

  private headers(res: http.ServerResponse, type: string, nonce?: string): void {
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', nonce
      ? `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
      : "default-src 'none'; frame-ancestors 'none'");
  }

  private send(res: http.ServerResponse, status: number, body: unknown): void {
    if (res.headersSent) { res.end(); return; }
    this.headers(res, 'application/json; charset=utf-8');
    res.statusCode = status;
    res.end(JSON.stringify(body));
  }

  private tokenMatches(candidate: string): boolean {
    const expected = Buffer.from(this.token);
    const given = Buffer.from(candidate);
    return this.token.length > 0 && given.length === expected.length && timingSafeEqual(given, expected);
  }

  private async readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) throw new HttpError(413, 'too-large');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > limit) throw new HttpError(413, 'too-large');
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks);
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      const url = new URL(req.url ?? '/', 'http://phone.invalid');
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts[0] !== 'p' || !parts[1] || !this.tokenMatches(parts[1])) { res.statusCode = 404; this.headers(res, 'text/plain; charset=utf-8'); res.end(); return; }
      this.touch();
      const route = parts.slice(2);
      const method = req.method ?? 'GET';
      if (method === 'POST') {
        const origin = req.headers.origin;
        if (origin !== undefined && origin !== this.origin) throw new HttpError(403, 'origin');
      }

      if (method === 'GET' && route.length === 0) {
        const nonce = randomBytes(16).toString('base64');
        this.headers(res, 'text/html; charset=utf-8', nonce);
        res.end(this.deps.page(nonce, req.headers['accept-language']));
        return;
      }
      if (method === 'GET' && route[0] === 'state' && route.length === 1) {
        const items = this.itemIds.map(id => this.deps.getItem(id)).filter((item): item is ScanItem => Boolean(item)).map(toPhoneItem);
        this.send(res, 200, { session: this.deps.sessionName(), items });
        return;
      }
      if (method === 'GET' && route[0] === 'events' && route.length === 1) {
        if (this.streams.size >= MAX_STREAMS) throw new HttpError(429, 'busy');
        this.headers(res, 'text/event-stream; charset=utf-8');
        res.setHeader('Connection', 'keep-alive');
        res.statusCode = 200;
        res.write('retry: 3000\n\n');
        this.streams.add(res);
        const beat = setInterval(() => res.write(': keep-alive\n\n'), 25_000);
        beat.unref?.();
        req.on('close', () => { clearInterval(beat); this.streams.delete(res); });
        return;
      }
      if (method === 'POST' && (route[0] === 'photo' && route.length === 1 || route[0] === 'imprint' && route.length === 2)) {
        await this.upload(req, res, route);
        return;
      }
      throw new HttpError(404, 'not-found');
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 413) { res.setHeader('Connection', 'close'); res.once('finish', () => req.destroy()); }
      if (!(error instanceof HttpError)) console.warn('[phone-link] request failed:', error);
      this.send(res, status, { error: error instanceof HttpError ? error.message : 'failed' });
    }
  }

  private async upload(req: http.IncomingMessage, res: http.ServerResponse, route: string[]): Promise<void> {
    const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (type !== 'image/jpeg') throw new HttpError(415, 'jpeg-only');
    const uploadId = String(req.headers['x-upload-id'] ?? '');
    if (!UPLOAD_ID.test(uploadId)) throw new HttpError(400, 'upload-id');
    const known = this.uploads.get(uploadId);
    if (known) {
      req.resume();
      const item = this.deps.getItem(known);
      this.send(res, 200, item ? toPhoneItem(item) : { id: known });
      return;
    }
    const now = Date.now();
    while (this.recent.length && now - this.recent[0] > 60_000) this.recent.shift();
    if (this.active >= MAX_PARALLEL_UPLOADS || this.recent.length >= MAX_UPLOADS_PER_MINUTE) { req.resume(); throw new HttpError(429, 'busy'); }
    this.active++;
    this.recent.push(now);
    try {
      const bytes = await this.readBody(req, PHONE_MAX_PHOTO_BYTES);
      if (bytes.length < 100 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new HttpError(400, 'invalid-photo');
      let item: ScanItem;
      if (route[0] === 'photo') {
        let options: unknown = {};
        try { options = JSON.parse(decodeURIComponent(String(req.headers['x-scan-options'] ?? '%7B%7D'))); } catch { throw new HttpError(400, 'options'); }
        try { item = this.deps.addPhoto(bytes, cleanPhoneOptions(options)); } catch (error) { throw new HttpError(409, error instanceof Error ? error.message : 'failed'); }
        this.itemIds.push(item.id);
      } else {
        const itemId = route[1];
        if (!ITEM_ID.test(itemId) || !this.itemIds.includes(itemId)) throw new HttpError(404, 'not-found');
        try { item = this.deps.addImprint(itemId, bytes); } catch (error) { throw new HttpError(409, error instanceof Error ? error.message : 'failed'); }
      }
      this.uploads.set(uploadId, item.id);
      this.send(res, 200, toPhoneItem(item));
    } finally {
      this.active--;
    }
  }
}
