import { net } from 'electron';
import { isValidHttpUrl } from '../../../shared/feed';

export type FeedFetcher = (url: string, init?: RequestInit) => Promise<Response>;

export interface ConditionalFetchOptions {
  etag?: string | null;
  lastModified?: string | null;
  accept?: string;
  timeoutMs?: number;
  maxBytes?: number;
  fetcher?: FeedFetcher;
}

export type ConditionalFetchResult =
  | { status: 304; finalUrl: string; permanentRedirectUrl: string | null }
  | {
      status: 200;
      text: string;
      contentType: string;
      etag: string | null;
      lastModified: string | null;
      finalUrl: string;
      permanentRedirectUrl: string | null;
    };

export const DEFAULT_FEED_ACCEPT =
  'application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml;q=0.9, text/html;q=0.8, */*;q=0.5';

export function defaultFeedFetcher(url: string, init?: RequestInit): Promise<Response> {
  if (net && typeof net.fetch === 'function') {
    return net.fetch(url, init);
  }
  return globalThis.fetch(url, init);
}

export async function conditionalFetchText(
  url: string,
  options: ConditionalFetchOptions = {},
): Promise<ConditionalFetchResult> {
  if (!isValidHttpUrl(url)) throw new Error('invalid-url');
  const timeoutMs = options.timeoutMs ?? 20_000;
  const maxBytes = options.maxBytes ?? 8 * 1024 * 1024;
  const fetcher = options.fetcher ?? defaultFeedFetcher;

  const headers: Record<string, string> = {
    Accept: options.accept ?? DEFAULT_FEED_ACCEPT,
    'User-Agent': 'BagLib/0.2 (+https://baglib.app; Scholarly Feed Reader)',
  };
  if (options.etag) headers['If-None-Match'] = options.etag;
  if (options.lastModified) headers['If-Modified-Since'] = options.lastModified;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let currentUrl = url;
  let permanentRedirectUrl: string | null = null;
  const maxHops = 5;

  try {
    let response: Response | null = null;
    for (let hop = 0; hop <= maxHops; hop++) {
      response = await fetcher(currentUrl, {
        method: 'GET',
        headers,
        signal: controller.signal,
        redirect: 'manual',
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) break;
        const resolved = new URL(location, currentUrl).href;
        if (!isValidHttpUrl(resolved)) throw new Error('invalid-redirect-url');
        if (response.status === 301 || response.status === 308) {
          permanentRedirectUrl = resolved;
        }
        currentUrl = resolved;
        continue;
      }
      break;
    }

    if (!response) throw new Error('fetch-failed');
    if (response.status === 304) {
      return { status: 304, finalUrl: currentUrl, permanentRedirectUrl };
    }
    if (!response.ok) {
      throw new Error(`http-${response.status}`);
    }

    const declaredLen = Number(response.headers.get('content-length') || 0);
    if (declaredLen > maxBytes) throw new Error('response-too-large');

    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error('response-too-large');

    const text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
    return {
      status: 200,
      text,
      contentType: (response.headers.get('content-type') || '').toLowerCase(),
      etag: response.headers.get('etag'),
      lastModified: response.headers.get('last-modified'),
      finalUrl: response.url && isValidHttpUrl(response.url) ? response.url : currentUrl,
      permanentRedirectUrl,
    };
  } finally {
    clearTimeout(timer);
  }
}
