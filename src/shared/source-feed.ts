import { FEATURE_IDS, type FeatureId, type FeaturePackage } from './features';
import { validSourceFile, type SourceUrlFile } from './source-urls';

/**
 * KEY-260: the links file the maintainer can change for every installed copy without a release.
 *
 * It is a small JSON document signed with the maintainer's private key (Ed25519), so it can be kept on any ordinary
 * https host: a copy that was altered, or an older one, is refused. `scripts/source-feed/feed.mjs` makes the key pair and
 * the signed file. Nothing about the user is sent; it is one plain download.
 */
export interface SourceFeedPayload extends SourceUrlFile {
  serial: number;
  /** Where to look next time, so the file can move to another host. */
  addresses: string[];
  features: Partial<Record<FeatureId, FeaturePackage>>;
  videos: Partial<Record<FeatureId, { ar?: string; en?: string }>>;
}
export interface SourceFeedEnvelope { payload: string; signature: string }

export interface SourceFeedState {
  /** A public key and at least one address are built in. */
  configured: boolean;
  automatic: boolean;
  serial: number;
  updated: string | null;
  checkedAt: string | null;
  failed: boolean;
}

export const FEED_MAX_BYTES = 256 * 1024;
const fail = (): never => { throw new Error('invalid-source-feed'); };

export function validHttpsUrl(value: unknown, allowLocal = false): string {
  let url: URL;
  try { url = new URL(String(value)); } catch { return fail(); }
  const local = allowLocal && url.protocol === 'http:' && url.hostname === '127.0.0.1';
  if ((!local && url.protocol !== 'https:') || url.username || url.password || url.hash) return fail();
  return url.href;
}

export function parseFeedEnvelope(text: string): SourceFeedEnvelope {
  if (text.length > FEED_MAX_BYTES) return fail();
  let value: unknown;
  try { value = JSON.parse(text); } catch { return fail(); }
  const envelope = value as SourceFeedEnvelope;
  if (!envelope || typeof envelope.payload !== 'string' || typeof envelope.signature !== 'string' || !/^[A-Za-z0-9+/=]+$/u.test(envelope.payload) || !/^[A-Za-z0-9+/=]{80,100}$/u.test(envelope.signature)) return fail();
  return { payload: envelope.payload, signature: envelope.signature };
}

export function validFeedPayload(value: unknown, allowLocal = false): SourceFeedPayload {
  const file = validSourceFile(value);
  const raw = value as Record<string, unknown>;
  if (!Number.isSafeInteger(raw.serial) || (raw.serial as number) < 1) return fail();
  const addresses = raw.addresses === undefined ? [] : raw.addresses;
  if (!Array.isArray(addresses) || addresses.length > 10) return fail();
  const payload: SourceFeedPayload = { ...file, serial: raw.serial as number, addresses: addresses.map(item => validHttpsUrl(item, allowLocal)), features: {}, videos: {} };
  const features = (raw.features ?? {}) as Record<string, unknown>;
  const videos = (raw.videos ?? {}) as Record<string, unknown>;
  for (const id of FEATURE_IDS) {
    const item = features[id] as Record<string, unknown> | undefined;
    if (item) {
      if (!Array.isArray(item.urls) || !item.urls.length || item.urls.length > 5 || !Number.isSafeInteger(item.bytes) || (item.bytes as number) < 1 || (item.bytes as number) > 8 * 1024 ** 3 || typeof item.sha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(item.sha256)) return fail();
      payload.features[id] = { urls: item.urls.map(url => validHttpsUrl(url, allowLocal)), bytes: item.bytes as number, sha256: item.sha256 };
    }
    const video = videos[id] as Record<string, unknown> | undefined;
    if (video) {
      const entry: { ar?: string; en?: string } = {};
      for (const language of ['ar', 'en'] as const) if (video[language] !== undefined) { if (typeof video[language] !== 'string' || !/^[\w-]{11}$/u.test(video[language])) return fail(); entry[language] = video[language]; }
      payload.videos[id] = entry;
    }
  }
  return payload;
}
