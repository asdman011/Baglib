import { createPublicKey, verify } from 'node:crypto';
import { settingsRepository, type ISettingsRepository } from '../database/repositories/settings.repository';
import { FEED_ADDRESSES, FEED_PUBLIC_KEY } from '../../shared/source-feed-key';
import { FEED_MAX_BYTES, parseFeedEnvelope, validFeedPayload, validHttpsUrl, type SourceFeedEnvelope, type SourceFeedPayload, type SourceFeedState } from '../../shared/source-feed';

const FEED_KEY = 'sources.feed.v1';
const AUTO_KEY = 'sources.feed.auto.v1';
const CHECK_KEY = 'sources.feed.checked.v1';
const TIMEOUT_MS = 15000;

export interface FeedOptions { publicKey?: string; addresses?: readonly string[]; allowLocal?: boolean }

/** Keeps the newest signed links file. The stored copy is checked again on every start, so editing it does nothing. */
export class SourceFeed {
  private current: SourceFeedPayload | null | undefined;
  private running: Promise<boolean> | null = null;
  private readonly publicKey: string;
  private readonly addresses: readonly string[];
  private readonly allowLocal: boolean;
  constructor(private settings: ISettingsRepository = settingsRepository, private request: typeof fetch = fetch, options: FeedOptions = {}) {
    this.publicKey = options.publicKey ?? FEED_PUBLIC_KEY;
    this.addresses = options.addresses ?? FEED_ADDRESSES;
    this.allowLocal = options.allowLocal ?? false;
  }

  /** Throws unless the maintainer's key signed exactly these bytes. */
  open(envelope: SourceFeedEnvelope): SourceFeedPayload {
    if (!this.publicKey) throw new Error('feed-not-configured');
    const bytes = Buffer.from(envelope.payload, 'base64');
    const key = createPublicKey({ key: Buffer.from(this.publicKey, 'base64'), format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ed25519' || !verify(null, bytes, key, Buffer.from(envelope.signature, 'base64'))) throw new Error('feed-signature');
    let value: unknown;
    try { value = JSON.parse(bytes.toString('utf8')); } catch { throw new Error('invalid-source-feed'); }
    return validFeedPayload(value, this.allowLocal);
  }

  payload(): SourceFeedPayload | null {
    if (this.current !== undefined) return this.current;
    try { const stored = this.settings.get<SourceFeedEnvelope>(FEED_KEY); this.current = stored ? this.open(stored) : null; } catch { this.current = null; }
    return this.current;
  }

  /** Accepts a newer file only: an old signed copy cannot be played back. */
  accept(text: string): boolean {
    const envelope = parseFeedEnvelope(text);
    const payload = this.open(envelope);
    if (payload.serial <= (this.payload()?.serial ?? 0)) return false;
    this.settings.set(FEED_KEY, envelope);
    this.current = payload;
    return true;
  }

  automatic(): boolean { return this.settings.get<boolean>(AUTO_KEY) !== false; }
  setAutomatic(value: boolean): void { this.settings.set(AUTO_KEY, value); }
  state(): SourceFeedState {
    const payload = this.payload();
    const checked = this.settings.get<{ at: string; failed: boolean }>(CHECK_KEY);
    return { configured: Boolean(this.publicKey && this.places().length), automatic: this.automatic(), serial: payload?.serial ?? 0, updated: payload?.updated ?? null, checkedAt: checked?.at ?? null, failed: checked?.failed === true };
  }
  private places(): string[] { return [...new Set([...(this.payload()?.addresses ?? []), ...this.addresses])]; }

  /** Tries the known addresses in turn. Resolves true when a newer file was taken. */
  check(): Promise<boolean> { return this.running ??= this.run().finally(() => { this.running = null; }); }
  private async run(): Promise<boolean> {
    const places = this.publicKey ? this.places() : [];
    if (!places.length) return false;
    let reached = false, changed = false;
    for (const place of places) {
      try {
        const response = await this.request(validHttpsUrl(place, this.allowLocal), { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error', credentials: 'omit', headers: { Accept: 'application/json' } });
        if (!response.ok || Number(response.headers.get('content-length') ?? 0) > FEED_MAX_BYTES) continue;
        const text = await response.text();
        changed = this.accept(text);
        reached = true;
        break;
      } catch { /* the next address */ }
    }
    this.settings.set(CHECK_KEY, { at: new Date().toISOString(), failed: !reached });
    return changed;
  }
}
