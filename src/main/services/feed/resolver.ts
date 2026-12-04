import * as cheerio from 'cheerio';
import {
  extractYouTubePlaylistId,
  isValidHttpUrl,
  type FeedDiscoveryCandidate,
  type FeedResolveResult,
  type SelectorConfig,
} from '../../../shared/feed';
import { conditionalFetchText, type FeedFetcher } from './http-fetch';
import { fetchRssAdapter } from './adapters/rss.adapter';
import { normalizeYouTubeUrl } from './adapters/youtube.adapter';
import { normalizeOjsRssUrl } from './adapters/ojs.adapter';
import { extractItemsWithSelector } from './adapters/web-selector.adapter';
import type { FeedItemInput } from './feed-db';
import { findRecipeForUrl, loadBundledManifests } from './registry';

const COMMON_PROBE_PATHS = ['/feed', '/rss', '/rss.xml', '/atom.xml', '/index.xml', '/feed.json'];

function normalizeInputUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

function dedupeCandidates(candidates: FeedDiscoveryCandidate[]): FeedDiscoveryCandidate[] {
  const seen = new Set<string>();
  const unique: FeedDiscoveryCandidate[] = [];
  for (const cand of candidates) {
    const key = `${cand.sourceType}:${cand.feedUrl}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(cand);
  }
  return unique;
}

/** Stage 1: Fast platform URL normalizers before network HTML discovery. */
async function resolvePlatformCandidates(
  normalizedUrl: string,
  fetcher?: FeedFetcher,
): Promise<FeedDiscoveryCandidate[]> {
  const candidates: FeedDiscoveryCandidate[] = [];
  const parsed = new URL(normalizedUrl);
  const host = parsed.hostname.toLowerCase();

  // 1a. YouTube playlists, channels, @handles
  if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/i.test(host)) {
    const listId = extractYouTubePlaylistId(normalizedUrl);
    if (listId) {
      candidates.push({
        title: `YouTube Playlist (${listId})`,
        url: normalizedUrl,
        feedUrl: `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(listId)}`,
        sourceType: 'youtube_playlist',
        via: 'platform',
        youtubePlaylistId: listId,
        excludeShorts: true,
      });
    } else {
      try {
        const yt = await normalizeYouTubeUrl(normalizedUrl, { fetcher, excludeShorts: true });
        if (yt) {
          candidates.push({
            title: yt.title || 'YouTube Channel / Feed',
            url: normalizedUrl,
            feedUrl: yt.feedUrl,
            sourceType: 'youtube_playlist',
            via: 'platform',
            youtubePlaylistId: yt.playlistId,
            excludeShorts: true,
          });
        }
      } catch {
        // Fall through to HTML discovery
      }
    }
    return candidates;
  }

  // 1b. Open Journal Systems (OJS) pattern URLs
  if (/\/index\.php\//i.test(parsed.pathname) || /\/issue\/(archive|view|current)/i.test(parsed.pathname)) {
    const ojsInfo = normalizeOjsRssUrl(normalizedUrl);
    if (ojsInfo) {
      const { recipes } = loadBundledManifests();
      const ojsRecipe = recipes.recipes.find((r) => r.recipe_id === 'ojs-issue-archive');
      candidates.push({
        title: `${parsed.hostname} (OJS Journal)`,
        url: normalizedUrl,
        feedUrl: ojsInfo.rssUrl,
        sourceType: 'ojs_journal',
        via: 'platform',
        selectorConfig: ojsRecipe?.selector_config,
      });
    }
  }

  // 1c. arXiv subject listings (e.g. arxiv.org/list/math.NT/recent)
  const arxivMatch = parsed.pathname.match(/^\/list\/([^/]+)\//i);
  if (/(^|\.)arxiv\.org$/i.test(host) && arxivMatch) {
    const category = arxivMatch[1];
    candidates.push({
      title: `arXiv (${category})`,
      url: normalizedUrl,
      feedUrl: `https://rss.arxiv.org/rss/${category}`,
      sourceType: 'rss',
      via: 'platform',
    });
  }

  // 1d. Substack blogs
  if (/\.substack\.com$/i.test(host)) {
    candidates.push({
      title: parsed.hostname,
      url: parsed.origin,
      feedUrl: `${parsed.origin}/feed`,
      sourceType: 'rss',
      via: 'platform',
    });
  }

  // 1e. GitHub repository releases
  const ghMatch = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/?$/);
  if (host === 'github.com' && ghMatch) {
    candidates.push({
      title: `${ghMatch[1]}/${ghMatch[2]} Releases`,
      url: normalizedUrl,
      feedUrl: `https://github.com/${ghMatch[1]}/${ghMatch[2]}/releases.atom`,
      sourceType: 'rss',
      via: 'platform',
    });
  }

  // 1f. Reddit subreddit
  const redditMatch = parsed.pathname.match(/^\/r\/([^/]+)/i);
  if (/(^|\.)reddit\.com$/i.test(host) && redditMatch) {
    candidates.push({
      title: `r/${redditMatch[1]}`,
      url: normalizedUrl,
      feedUrl: `https://www.reddit.com/r/${redditMatch[1]}/.rss`,
      sourceType: 'rss',
      via: 'platform',
    });
  }

  return candidates;
}

/**
 * 4-Stage Universal Feed Source Resolver:
 * Stage 1: Platform URL normalizers (YouTube, OJS, arXiv, Substack, GitHub, Reddit)
 * Stage 2: Direct feed parse OR HTML <link rel="alternate"> + recipe match + path probing
 * Stage 3: Custom CSS selector fallback preview (`previewWebSelector`)
 */
export async function resolveFeedSource(
  inputUrl: string,
  options?: { fetcher?: FeedFetcher },
): Promise<FeedResolveResult> {
  const normalizedUrl = normalizeInputUrl(inputUrl);
  if (!isValidHttpUrl(normalizedUrl)) {
    return {
      inputUrl,
      normalizedUrl,
      candidates: [],
      requiresCustomSelector: false,
      error: 'Invalid HTTP/HTTPS URL',
    };
  }

  const fetcher = options?.fetcher;
  const candidates: FeedDiscoveryCandidate[] = [];
  const { recipes } = loadBundledManifests();

  // Stage 1
  const platformCands = await resolvePlatformCandidates(normalizedUrl, fetcher);
  candidates.push(...platformCands);

  // Check recipe match immediately for known non-RSS sites (like tafsir.net/articles)
  const matchedRecipe = findRecipeForUrl(recipes, normalizedUrl);
  if (matchedRecipe && matchedRecipe.source_type === 'web_selector') {
    candidates.push({
      title: new URL(normalizedUrl).hostname,
      url: normalizedUrl,
      feedUrl: normalizedUrl,
      sourceType: 'web_selector',
      via: 'web_selector',
      selectorConfig: matchedRecipe.selector_config,
    });
  }

  // Stage 2: Fetch target URL (could already be XML/JSON feed OR an HTML page with alternate links)
  if (candidates.length === 0 || platformCands.every((c) => c.sourceType === 'ojs_journal')) {
    try {
      const response = await conditionalFetchText(normalizedUrl, { fetcher, timeoutMs: 12000 });
      const fetchedText = response.status === 200 ? response.text : '';
      const contentType = (response.status === 200 ? response.contentType || '' : '').toLowerCase();
      const trimmed = fetchedText.trim();

      const looksLikeDirectFeed =
        contentType.includes('xml') ||
        contentType.includes('rss') ||
        contentType.includes('atom') ||
        contentType.includes('feed+json') ||
        trimmed.startsWith('<?xml') ||
        trimmed.startsWith('<rss') ||
        trimmed.startsWith('<feed') ||
        trimmed.startsWith('{');

      if (looksLikeDirectFeed && trimmed.length > 0) {
        try {
          const parsedDirect = await fetchRssAdapter(normalizedUrl, {
            fetcher: async () =>
              new Response(fetchedText, {
                status: 200,
                headers: { 'content-type': contentType || 'application/xml' },
              }),
          });
          candidates.unshift({
            title: parsedDirect.feedTitle || new URL(normalizedUrl).hostname,
            url: normalizedUrl,
            feedUrl: response.finalUrl || normalizedUrl,
            sourceType: 'rss',
            via: 'html_link',
          });
        } catch {
          // Not a valid XML/JSON feed despite sniffed prefix; continue to HTML parsing
        }
      }

      if (trimmed.length > 0 && !trimmed.startsWith('<?xml')) {
        const $ = cheerio.load(trimmed);
        const pageTitle = $('title').first().text().trim() || new URL(normalizedUrl).hostname;
        const generator = $('meta[name="generator"]').attr('content') || '';
        const isOjsPage = /open journal systems/i.test(generator);

        $('link[rel~="alternate"]').each((_, el) => {
          const type = ($(el).attr('type') || '').toLowerCase();
          const href = ($(el).attr('href') || '').trim();
          if (!href) return;
          if (
            type.includes('rss+xml') ||
            type.includes('atom+xml') ||
            type.includes('feed+json') ||
            type.includes('rdf+xml')
          ) {
            try {
              const resolvedFeed = new URL(href, response.finalUrl || normalizedUrl).toString();
              candidates.push({
                title: ($(el).attr('title') || pageTitle).trim(),
                url: normalizedUrl,
                feedUrl: resolvedFeed,
                sourceType: isOjsPage ? 'ojs_journal' : 'rss',
                via: 'html_link',
              });
            } catch {
              // Ignore invalid link URL
            }
          }
        });

        if (isOjsPage && !candidates.some((c) => c.sourceType === 'ojs_journal')) {
          const ojsInfo = normalizeOjsRssUrl(response.finalUrl || normalizedUrl);
          const ojsRecipe = recipes.recipes.find((r) => r.recipe_id === 'ojs-issue-archive');
          if (ojsInfo) {
            candidates.push({
              title: pageTitle,
              url: normalizedUrl,
              feedUrl: ojsInfo.rssUrl,
              sourceType: 'ojs_journal',
              via: 'platform',
              selectorConfig: ojsRecipe?.selector_config,
            });
          }
        }
      }
    } catch {
      // Allow fallback probing below
    }
  }

  // Probe common feed paths only when no feed candidates were found yet
  if (candidates.length === 0) {
    const origin = new URL(normalizedUrl).origin;
    for (const suffix of COMMON_PROBE_PATHS) {
      const probeUrl = `${origin}${suffix}`;
      try {
        const probeRes = await conditionalFetchText(probeUrl, { fetcher, timeoutMs: 7000 });
        if (probeRes.status !== 200 || !probeRes.text) continue;
        const probeBody = probeRes.text;
        const probeType = probeRes.contentType || 'application/xml';
        const parsedProbe = await fetchRssAdapter(probeUrl, {
          fetcher: async () =>
            new Response(probeBody, {
              status: 200,
              headers: { 'content-type': probeType },
            }),
        });
        if (parsedProbe.items.length > 0 || parsedProbe.feedTitle) {
          candidates.push({
            title: parsedProbe.feedTitle || new URL(origin).hostname,
            url: origin,
            feedUrl: probeRes.finalUrl || probeUrl,
            sourceType: 'rss',
            via: 'probe',
          });
          break;
        }
      } catch {
        // Try next common path
      }
    }
  }

  const deduped = dedupeCandidates(candidates);
  return {
    inputUrl,
    normalizedUrl,
    candidates: deduped,
    requiresCustomSelector: deduped.length === 0,
  };
}

/** Stage 3: Live preview of CSS selector config against target web page. */
export async function previewWebSelector(
  pageUrl: string,
  selectorConfig: SelectorConfig,
  fetcher?: FeedFetcher,
): Promise<{ items: FeedItemInput[]; count: number }> {
  const normalizedUrl = normalizeInputUrl(pageUrl);
  if (!isValidHttpUrl(normalizedUrl)) {
    return { items: [], count: 0 };
  }
  const res = await conditionalFetchText(normalizedUrl, { fetcher, timeoutMs: 15000 });
  if (res.status !== 200 || !res.text) {
    return { items: [], count: 0 };
  }
  const { items } = extractItemsWithSelector(res.text, res.finalUrl || normalizedUrl, selectorConfig);
  return { items, count: items.length };
}
