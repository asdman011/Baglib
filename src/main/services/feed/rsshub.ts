import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { FeedDiscoveryCandidate } from '../../../shared/feed';
import { conditionalFetchText, type FeedFetcher } from './http-fetch';

/**
 * RSSHub (KEY-615): follow sites that publish no feed of their own.
 *
 * RSSHub (https://docs.rsshub.app, MIT) turns ~1,600 sites into feeds. Its "radar rules" map a site's page address
 * to an RSSHub route; the same rules power its browser extension. BagLib reads them to offer an RSSHub feed when a
 * pasted site has none. The main public server (rsshub.app) sits behind a bot challenge, which BagLib never tries
 * to pass, so feeds go through public mirrors that answer normally, or through the user's own RSSHub server. A
 * source stores an ordinary feed address on one server; when that server fails, the same route is tried on the
 * others and the working one is kept.
 */

export const RSSHUB_RADAR_RULES_URL = 'https://rsshub.js.org/build/radar-rules.json';
export const RSSHUB_RULES_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Public mirrors checked to answer with feeds on 2026-12-11 (rsshub.app itself shows a bot challenge). */
export const RSSHUB_DEFAULT_INSTANCES: readonly string[] = [
  'https://rsshub.rssforever.com',
  'https://rsshub.ktachibana.party',
  'https://rsshub.woodland.cafe',
];

interface RadarRule {
  title?: string;
  docs?: string;
  source?: string[] | string;
  target?: unknown;
}
type RadarDomain = { _name?: string } & Record<string, RadarRule[] | string | undefined>;
export type RadarRules = Record<string, RadarDomain>;

export interface RssHubRoute {
  siteName: string;
  title: string;
  route: string;
}

/** Normalizes a server address the user typed: https only, no trailing slash, no path. */
export function normalizeRssHubInstance(raw: string): string | null {
  try {
    const url = new URL(raw.trim().includes('://') ? raw.trim() : `https://${raw.trim()}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

/** The servers to use, the user's own first, then the public mirrors, without duplicates. */
export function rssHubInstances(custom: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const raw of [...custom, ...RSSHUB_DEFAULT_INSTANCES]) {
    const norm = normalizeRssHubInstance(raw);
    if (norm && !out.includes(norm)) out.push(norm);
  }
  return out;
}

/** The RSSHub route of a feed address on one of the known servers, or null for any other address. */
export function rssHubRouteOf(feedUrl: string, instances: readonly string[]): string | null {
  try {
    const url = new URL(feedUrl);
    const origin = `${url.protocol}//${url.host}`;
    if (!instances.includes(origin)) return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

function matchPattern(pattern: string, pathname: string): Record<string, string> | null {
  const want = pattern.split('/').filter(Boolean);
  const have = pathname.split('/').filter(Boolean);
  const params: Record<string, string> = {};
  let i = 0;
  for (let j = 0; j < want.length; j += 1) {
    const seg = want[j];
    if (seg.startsWith('*')) {
      params[seg.slice(1)] = have.slice(i).join('/');
      return have.length > i ? params : null;
    }
    if (seg.startsWith(':')) {
      const optional = seg.endsWith('?');
      const name = seg.slice(1, optional ? -1 : undefined);
      if (i < have.length) {
        params[name] = decodeURIComponent(have[i]);
        i += 1;
      } else if (!optional) {
        return null;
      }
      continue;
    }
    if (have[i] !== seg) return null;
    i += 1;
  }
  return i === have.length ? params : null;
}

function fillTarget(target: string, params: Record<string, string>): string | null {
  let missing = false;
  const filled = target
    .split('/')
    .map((seg) => {
      if (!seg.startsWith(':')) return seg;
      const optional = seg.endsWith('?');
      const name = seg.slice(1, optional ? -1 : undefined);
      const value = params[name];
      if (value) return encodeURIComponent(value).replace(/%2F/giu, '/');
      if (!optional) missing = true;
      return '';
    })
    .filter((seg, idx) => idx === 0 || seg !== '')
    .join('/');
  return missing ? null : filled;
}

/** RSSHub routes that a page address maps to, best match first (the rules' own order), at most `limit`. */
export function matchRadarRules(rules: RadarRules, pageUrl: string, limit = 5): RssHubRoute[] {
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return [];
  }
  const labels = url.hostname.toLowerCase().split('.');
  const out: RssHubRoute[] = [];
  for (let k = 0; k < labels.length - 1 && out.length === 0; k += 1) {
    const domainKey = labels.slice(k).join('.');
    const domain = rules[domainKey];
    if (!domain) continue;
    const sub = labels.slice(0, k).join('.') || '.';
    const lists = [domain[sub], sub === 'www' ? domain['.'] : undefined, sub === '.' ? domain.www : undefined, domain['*']];
    const seen = new Set<string>();
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const rule of list) {
        if (typeof rule.target !== 'string' || !rule.target.startsWith('/')) continue;
        const sources = Array.isArray(rule.source) ? rule.source : rule.source ? [rule.source] : [];
        for (const source of sources) {
          const params = matchPattern(source, url.pathname);
          if (!params) continue;
          const route = fillTarget(rule.target, params);
          if (!route || seen.has(route)) continue;
          seen.add(route);
          out.push({ siteName: String(domain._name || domainKey), title: rule.title || route, route });
          break;
        }
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}

function cacheFile(): string {
  let dir = '';
  try {
    dir = app?.getPath?.('userData') || '';
  } catch {
    dir = '';
  }
  if (!dir) dir = process.env.BAGLIB_DATA_DIR || path.join(process.cwd(), '.baglib-data');
  return path.join(dir, 'feed-cache', 'rsshub-radar-rules.json');
}

let memoryRules: { rules: RadarRules; loadedAt: number } | null = null;

/**
 * The radar rules: kept in a cache file and fetched again (with its ETag) once a week. About 1.6 MB, fetched only
 * the first time a pasted site has no feed of its own. An old copy is used when the network fails.
 */
export async function loadRadarRules(options: { fetcher?: FeedFetcher; file?: string; now?: number } = {}): Promise<RadarRules | null> {
  const now = options.now ?? Date.now();
  if (memoryRules && !options.file && now - memoryRules.loadedAt < RSSHUB_RULES_MAX_AGE_MS) return memoryRules.rules;
  const file = options.file ?? cacheFile();
  let cached: { etag?: string | null; fetchedAt?: number; rules?: RadarRules } | null = null;
  try {
    cached = JSON.parse(await fs.promises.readFile(file, 'utf8'));
  } catch {
    cached = null;
  }
  if (cached?.rules && cached.fetchedAt && now - cached.fetchedAt < RSSHUB_RULES_MAX_AGE_MS) {
    if (!options.file) memoryRules = { rules: cached.rules, loadedAt: now };
    return cached.rules;
  }
  try {
    const res = await conditionalFetchText(RSSHUB_RADAR_RULES_URL, {
      fetcher: options.fetcher,
      etag: cached?.etag ?? null,
      accept: 'application/json',
      timeoutMs: 30_000,
      bypassExtensions: true,
    });
    let rules = cached?.rules ?? null;
    if (res.status === 200 && res.text) rules = JSON.parse(res.text) as RadarRules;
    if (rules) {
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await fs.promises.writeFile(file, JSON.stringify({ etag: ('etag' in res ? res.etag : null) ?? cached?.etag ?? null, fetchedAt: now, rules }), 'utf8');
      if (!options.file) memoryRules = { rules, loadedAt: now };
    }
    return rules;
  } catch {
    return cached?.rules ?? null;
  }
}

function looksLikeFeed(text: string): boolean {
  const head = text.trimStart().slice(0, 400);
  return /^<\?xml|^<rss|^<feed|^<rdf/iu.test(head) || /<rss[\s>]|<feed[\s>]/iu.test(head);
}

/**
 * Fetches an RSSHub route from the first server that answers with a feed. Returns the working address, or null when
 * none does (each server gets a short time limit, so one dead mirror does not hold the rest back).
 */
export async function findWorkingRssHubUrl(
  route: string,
  instances: readonly string[],
  options: { fetcher?: FeedFetcher; timeoutMs?: number } = {},
): Promise<string | null> {
  for (const instance of instances) {
    const url = `${instance}${route}`;
    try {
      const res = await conditionalFetchText(url, {
        fetcher: options.fetcher,
        timeoutMs: options.timeoutMs ?? 12_000,
        bypassExtensions: true,
        allowHiddenBrowserFallback: false,
      });
      if (res.status === 200 && res.text && looksLikeFeed(res.text)) return url;
    } catch {
      // next server
    }
  }
  return null;
}

/**
 * Feed candidates from RSSHub for a page with no feed of its own: each matched route is checked on the servers and
 * only routes that really return a feed are offered.
 */
export async function resolveRssHubCandidates(
  pageUrl: string,
  options: { fetcher?: FeedFetcher; instances?: readonly string[]; rules?: RadarRules | null; limit?: number } = {},
): Promise<FeedDiscoveryCandidate[]> {
  const rules = options.rules !== undefined ? options.rules : await loadRadarRules({ fetcher: options.fetcher });
  if (!rules) return [];
  const instances = options.instances ?? rssHubInstances();
  const routes = matchRadarRules(rules, pageUrl, options.limit ?? 3);
  const checked = await Promise.all(
    routes.map(async (r) => ({ r, url: await findWorkingRssHubUrl(r.route, instances, { fetcher: options.fetcher }) })),
  );
  return checked
    .filter((c): c is { r: RssHubRoute; url: string } => Boolean(c.url))
    .map(({ r, url }) => ({
      title: `${r.siteName} · ${r.title}`,
      url: pageUrl,
      feedUrl: url,
      sourceType: 'rss' as const,
      via: 'rsshub' as const,
    }));
}
