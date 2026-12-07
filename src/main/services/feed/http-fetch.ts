import { app, net, session } from 'electron';
import { FEED_PARTITION, isValidHttpUrl } from '../../../shared/feed';
import { BrowserExtensionLoader } from '../browser/extension-loader';
import { fetchViaHiddenBrowserWindow } from './hidden-fetch-window';

export type FeedFetcher = (url: string, init?: RequestInit) => Promise<Response>;

export interface ConditionalFetchOptions {
  etag?: string | null;
  lastModified?: string | null;
  accept?: string;
  timeoutMs?: number;
  maxBytes?: number;
  fetcher?: FeedFetcher;
  allowHiddenBrowserFallback?: boolean;
  bypassExtensions?: boolean;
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
  'text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/feed+json,application/xml;q=0.9,*/*;q=0.8';

export const DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

export function buildDesktopHeaders(
  accept: string,
  extra?: { etag?: string | null; lastModified?: string | null; referer?: string },
): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': DESKTOP_USER_AGENT,
    Accept: accept,
    'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8',
    'Cache-Control': 'no-cache',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Upgrade-Insecure-Requests': '1',
  };
  if (extra?.referer) headers['Referer'] = extra.referer;
  if (extra?.etag) headers['If-None-Match'] = extra.etag;
  if (extra?.lastModified) headers['If-Modified-Since'] = extra.lastModified;
  return headers;
}

export function defaultFeedFetcher(url: string, init?: RequestInit): Promise<Response> {
  if (typeof session?.fromPartition === 'function' && app?.isReady?.()) {
    try {
      return session.fromPartition(FEED_PARTITION).fetch(url, init);
    } catch {
      // Fallback if session is unavailable
    }
  }
  if (net && typeof net.fetch === 'function') {
    return net.fetch(url, init);
  }
  return globalThis.fetch(url, init);
}

function bypassExtensionsFetcher(url: string, init?: RequestInit): Promise<Response> {
  if (typeof session !== 'undefined' && session.defaultSession && typeof session.defaultSession.fetch === 'function') {
    return session.defaultSession.fetch(url, init);
  }
  if (net && typeof net.fetch === 'function') {
    return net.fetch(url, init);
  }
  return globalThis.fetch(url, init);
}

/** True when `to` is the same resource as `from`, only moved to https and/or to or from the `www.` host. */
export function isCanonicalMove(from: string, to: string): boolean {
  try {
    const a = new URL(from);
    const b = new URL(to);
    const bare = (host: string) => host.toLowerCase().replace(/^www\./, '');
    const protocolOk = a.protocol === b.protocol || (a.protocol === 'http:' && b.protocol === 'https:');
    const trim = (p: string) => p.replace(/\/+$/, '') || '/';
    return protocolOk && bare(a.hostname) === bare(b.hostname) && trim(a.pathname) === trim(b.pathname) && a.search === b.search;
  } catch {
    return false;
  }
}

function isBotChallengeResponse(status: number, bodyText: string): boolean {
  if (status === 403 || status === 406 || status === 429 || status === 503) return true;
  const head = bodyText.slice(0, 8000);
  return /(Just a moment\.\.\.|cf-browser-verification|Checking your browser before accessing|Attention Required! \| Cloudflare)/i.test(
    head,
  );
}

/**
 * Fetches URL text with full HTTP redirect handling (`redirect: 'follow'` for Electron `net.fetch`
 * to prevent `Redirect was cancelled` errors), realistic Chromium headers, conditional caching,
 * and hidden Chromium BrowserWindow fallback on HTTP 403 / JS bot challenges.
 */
export async function conditionalFetchText(
  url: string,
  options: ConditionalFetchOptions = {},
): Promise<ConditionalFetchResult> {
  if (!isValidHttpUrl(url)) throw new Error('invalid-url');
  const timeoutMs = options.timeoutMs ?? 20_000;
  const maxBytes = options.maxBytes ?? 8 * 1024 * 1024;
  const hasCustomFetcher = typeof options.fetcher === 'function';
  const extensionsReady = !hasCustomFetcher && !options.bypassExtensions && app?.isReady?.()
    ? BrowserExtensionLoader.getInstance().getSystemInfo().feedReady
    : false;
  const fetcher = options.fetcher ?? (!extensionsReady ? bypassExtensionsFetcher : defaultFeedFetcher);

  const headers = buildDesktopHeaders(options.accept ?? DEFAULT_FEED_ACCEPT, {
    etag: options.etag,
    lastModified: options.lastModified,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let currentUrl = url;
  let permanentRedirectUrl: string | null = null;
  const maxHops = 5;

  try {
    let response: Response | null = null;

    if (!hasCustomFetcher) {
      // Electron net.fetch rejects `redirect: 'manual'` with "Redirect was cancelled";
      // use `redirect: 'follow'` and normalize the resulting final URL cleanly.
      try {
        response = await fetcher(currentUrl, {
          method: 'GET',
          headers,
          signal: controller.signal,
          redirect: 'follow',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/redirect was cancelled|err_too_many_redirects/i.test(msg)) {
          response = await globalThis.fetch(currentUrl, {
            method: 'GET',
            headers,
            signal: controller.signal,
            redirect: 'follow',
          });
        } else {
          throw err;
        }
      }

      if (response.url && isValidHttpUrl(response.url) && response.url !== currentUrl) {
        // A followed redirect hides whether it was permanent (301/308) or temporary (302/307, e.g. a consent
        // wall, geo redirect or signed CDN link), so only the same address moved to https or to/from www is kept.
        if (isCanonicalMove(currentUrl, response.url)) permanentRedirectUrl = response.url;
        currentUrl = response.url;
      }
    } else {
      // Custom injected fetcher (tests): follow 3xx explicitly up to maxHops so 301/308 redirects stay observable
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
    }

    if (!response) throw new Error('fetch-failed');
    if (response.status === 304) {
      return { status: 304, finalUrl: currentUrl, permanentRedirectUrl };
    }

    const declaredLen = Number(response.headers.get('content-length') || 0);
    if (declaredLen > maxBytes) throw new Error('response-too-large');

    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error('response-too-large');
    const text = new TextDecoder('utf-8', { fatal: false }).decode(buf);

    // Fallback to hidden Chromium session on 403 / JS bot challenges when Electron runtime is active
    if (
      !hasCustomFetcher &&
      options.allowHiddenBrowserFallback !== false &&
      app?.isReady?.() &&
      isBotChallengeResponse(response.status, text)
    ) {
      try {
        const rendered = await fetchViaHiddenBrowserWindow(currentUrl, Math.min(timeoutMs, 15_000), {
          bypassExtensions: options.bypassExtensions,
        });
        return {
          status: 200,
          text: rendered.htmlOrXml,
          contentType: rendered.isXml ? 'application/xml; charset=utf-8' : 'text/html; charset=utf-8',
          etag: null,
          lastModified: null,
          finalUrl: rendered.finalUrl,
          permanentRedirectUrl,
        };
      } catch (fallbackErr) {
        const detail = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
        throw new Error(`http-${response.status}:${detail}`);
      }
    }

    if (!response.ok) {
      throw new Error(`http-${response.status}`);
    }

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
