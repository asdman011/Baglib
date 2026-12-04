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

const COMMON_PROBE_PATHS = [
  '/feed',
  '/feed/',
  '/rss',
  '/rss/',
  '/rss.xml',
  '/atom.xml',
  '/feed.xml',
  '/index.xml',
  '/feed.json',
];

const ECONOMIST_KNOWN_SECTIONS = new Set([
  'latest',
  'the-world-this-week',
  'leaders',
  'briefing',
  'united-states',
  'the-americas',
  'asia',
  'china',
  'middle-east-and-africa',
  'europe',
  'britain',
  'international',
  'business',
  'finance-and-economics',
  'science-and-technology',
  'culture',
  'graphic-detail',
  'obituary',
  'economic-and-financial-indicators',
  'special-report',
  'technology-quarterly',
]);

const ECONOMIST_DEFAULT_SECTIONS: { slug: string; title: string }[] = [
  { slug: 'latest', title: 'The Economist — Latest' },
  { slug: 'the-world-this-week', title: 'The Economist — The World This Week' },
  { slug: 'leaders', title: 'The Economist — Leaders' },
  { slug: 'science-and-technology', title: 'The Economist — Science & Technology' },
  { slug: 'international', title: 'The Economist — International' },
  { slug: 'finance-and-economics', title: 'The Economist — Finance & Economics' },
  { slug: 'business', title: 'The Economist — Business' },
  { slug: 'middle-east-and-africa', title: 'The Economist — Middle East & Africa' },
];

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

function isCommentsFeedCandidate(cand: FeedDiscoveryCandidate): boolean {
  const text = `${cand.feedUrl} ${cand.title}`.toLowerCase();
  return /\/comments\/feed\b|\bcomments\s+feed\b|\/comments\.xml\b/.test(text);
}

/**
 * Autonomous Stage 2.5 non-RSS article list detector: scans repeating containers (`article`, `li`, `tr`, or card lists)
 * and emits a validated multi-article `SelectorConfig` when a site genuinely lacks RSS/Atom/JSON feeds.
 */
export function detectArticleListSelector(
  html: string,
  baseUrl: string,
): { selectorConfig: SelectorConfig; sampleCount: number } | null {
  if (!html || !isValidHttpUrl(baseUrl)) return null;
  const $ = cheerio.load(html);
  const baseHost = (() => {
    try {
      return new URL(baseUrl).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();

  const navNoiseRegex = /^(home|about|contact|login|sign\s?in|sign\s?up|subscribe|search|privacy|terms|menu|rss|feed|archive|tags?|categories?)$/i;

  const tryConfig = (cfg: SelectorConfig): { selectorConfig: SelectorConfig; sampleCount: number } | null => {
    const res = extractItemsWithSelector(html, baseUrl, cfg);
    const valid = res.items.filter((item) => {
      if (!item.url || item.title.trim().length < 10 || navNoiseRegex.test(item.title.trim())) return false;
      try {
        const u = new URL(item.url);
        if (u.pathname === '/' || u.href === baseUrl) return false;
        return !baseHost || u.hostname.toLowerCase() === baseHost || u.hostname.toLowerCase().endsWith(`.${baseHost}`);
      } catch {
        return false;
      }
    });
    if (valid.length >= 3) {
      return { selectorConfig: cfg, sampleCount: valid.length };
    }
    return null;
  };

  // 1. Standard semantic article / card containers inside main content first
  const presetSelectors: SelectorConfig[] = [
    { itemSelector: 'main article', titleSelector: 'h1, h2, h3, h4, a[href]', linkSelector: 'a[href]', summarySelector: 'p' },
    { itemSelector: 'article', titleSelector: 'h1, h2, h3, h4, a[href]', linkSelector: 'a[href]', summarySelector: 'p' },
    { itemSelector: 'main ul li', titleSelector: 'a[href], h2, h3, h4', linkSelector: 'a[href]' },
    { itemSelector: 'main ol li', titleSelector: 'a[href], h2, h3, h4', linkSelector: 'a[href]' },
  ];

  let best: { selectorConfig: SelectorConfig; sampleCount: number } | null = null;
  for (const preset of presetSelectors) {
    const hit = tryConfig(preset);
    if (hit && (!best || hit.sampleCount > best.sampleCount)) {
      best = hit;
    }
  }
  if (best && best.sampleCount >= 4) return best;

  // 2. Fallback scan for classic HTML archives / table lists (e.g., paulgraham.com/articles.html)
  const genericListSelectors: SelectorConfig[] = [
    { itemSelector: 'table tr', titleSelector: 'a[href]', linkSelector: 'a[href]' },
    { itemSelector: 'ul li', titleSelector: 'a[href]', linkSelector: 'a[href]' },
    { itemSelector: 'ol li', titleSelector: 'a[href]', linkSelector: 'a[href]' },
  ];
  for (const cfg of genericListSelectors) {
    if ($('header, nav, footer').find(cfg.itemSelector).length === $(cfg.itemSelector).length) continue;
    const hit = tryConfig(cfg);
    if (hit && (!best || hit.sampleCount > best.sampleCount)) {
      best = hit;
    }
  }

  return best;
}

/** Stage 1: Fast platform URL normalizers before network HTML discovery. */
async function resolvePlatformCandidates(
  normalizedUrl: string,
  fetcher?: FeedFetcher,
): Promise<FeedDiscoveryCandidate[]> {
  const candidates: FeedDiscoveryCandidate[] = [];
  const parsed = new URL(normalizedUrl);
  const host = parsed.hostname.toLowerCase();
  const pathSegments = parsed.pathname.split('/').filter(Boolean);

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

  // 1c. The Economist official section/edition RSS feeds
  if (/(^|\.)economist\.com$/i.test(host)) {
    if (/\.xml$/i.test(parsed.pathname)) {
      candidates.push({
        title: `The Economist (${pathSegments[0] || 'RSS'})`,
        url: normalizedUrl,
        feedUrl: normalizedUrl,
        sourceType: 'rss',
        via: 'platform',
      });
      return candidates;
    }
    if (pathSegments.length >= 1) {
      const section = pathSegments[0].toLowerCase();
      if (ECONOMIST_KNOWN_SECTIONS.has(section)) {
        candidates.push({
          title: `The Economist — ${section.replace(/-/g, ' ')}`,
          url: `https://www.economist.com/${section}`,
          feedUrl: `https://www.economist.com/${section}/rss.xml`,
          sourceType: 'rss',
          via: 'platform',
        });
      }
    }
    if (candidates.length === 0) {
      for (const sec of ECONOMIST_DEFAULT_SECTIONS) {
        candidates.push({
          title: sec.title,
          url: `https://www.economist.com/${sec.slug}`,
          feedUrl: `https://www.economist.com/${sec.slug}/rss.xml`,
          sourceType: 'rss',
          via: 'platform',
        });
      }
    }
    return candidates;
  }

  // 1d. Medium profiles, publications & custom subdomains
  if (host === 'medium.com') {
    if (pathSegments.length >= 1 && pathSegments[0] !== 'feed') {
      const slug = pathSegments[0];
      candidates.push({
        title: `Medium (${slug})`,
        url: `${parsed.origin}/${slug}`,
        feedUrl: `${parsed.origin}/feed/${slug}`,
        sourceType: 'rss',
        via: 'platform',
      });
    }
  } else if (/\.medium\.com$/i.test(host)) {
    candidates.push({
      title: parsed.hostname,
      url: parsed.origin,
      feedUrl: `${parsed.origin}/feed`,
      sourceType: 'rss',
      via: 'platform',
    });
  }

  // 1e. arXiv subject listings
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

  // 1f. Newsletter & blogging platforms (Substack, Beehiiv, Ghost, WordPress, Blogspot)
  if (/\.substack\.com$/i.test(host)) {
    candidates.push({
      title: parsed.hostname,
      url: parsed.origin,
      feedUrl: `${parsed.origin}/feed`,
      sourceType: 'rss',
      via: 'platform',
    });
  } else if (/\.beehiiv\.com$/i.test(host)) {
    candidates.push({
      title: parsed.hostname,
      url: parsed.origin,
      feedUrl: `${parsed.origin}/feed`,
      sourceType: 'rss',
      via: 'platform',
    });
  } else if (/\.ghost\.io$/i.test(host)) {
    candidates.push({
      title: parsed.hostname,
      url: parsed.origin,
      feedUrl: `${parsed.origin}/rss/`,
      sourceType: 'rss',
      via: 'platform',
    });
  } else if (/\.wordpress\.com$/i.test(host)) {
    candidates.push({
      title: parsed.hostname,
      url: parsed.origin,
      feedUrl: `${parsed.origin}/feed/`,
      sourceType: 'rss',
      via: 'platform',
    });
  } else if (/\.blogspot\.com$/i.test(host)) {
    candidates.push({
      title: parsed.hostname,
      url: parsed.origin,
      feedUrl: `${parsed.origin}/feeds/posts/default`,
      sourceType: 'rss',
      via: 'platform',
    });
  }

  // 1g. GitHub repository releases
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

  // 1h. Reddit subreddit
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
 * Autonomous 4-Stage Universal Feed Source Resolver:
 * Stage 1: Platform URL normalizers (YouTube, Economist, Medium, Substack, Beehiiv, Ghost, OJS, arXiv, GitHub, Reddit)
 * Stage 2: Direct feed parse OR HTML `<link rel="alternate">` + anchor RSS links + recipe match (ranking articles ahead of comments)
 * Stage 3: Fast parallel path probing across common RSS/Atom/JSON endpoints
 * Stage 4: Autonomous article-list CSS detector (`detectArticleListSelector`) before manual visual picker fallback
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
  let lastHtmlText = '';
  let lastFinalUrl = normalizedUrl;
  let lastPageTitle = new URL(normalizedUrl).hostname;

  // Stage 1
  const platformCands = await resolvePlatformCandidates(normalizedUrl, fetcher);
  candidates.push(...platformCands);

  // Check recipe match immediately for known non-RSS sites (like tafsir.net/articles)
  const matchedRecipe = findRecipeForUrl(recipes, normalizedUrl);
  if (matchedRecipe && matchedRecipe.source_type === 'web_selector') {
    candidates.push({
      title: lastPageTitle,
      url: normalizedUrl,
      feedUrl: normalizedUrl,
      sourceType: 'web_selector',
      via: 'web_selector',
      selectorConfig: matchedRecipe.selector_config,
    });
  }

  // Stage 2: Fetch target URL (could already be XML/JSON feed OR an HTML page with alternate/anchor links)
  if (candidates.length === 0 || platformCands.every((c) => c.sourceType === 'ojs_journal')) {
    try {
      const response = await conditionalFetchText(normalizedUrl, { fetcher, timeoutMs: 8_000 });
      const fetchedText = response.status === 200 ? response.text : '';
      const contentType = (response.status === 200 ? response.contentType || '' : '').toLowerCase();
      const trimmed = fetchedText.trim();
      lastFinalUrl = response.finalUrl || normalizedUrl;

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
            title: parsedDirect.feedTitle || lastPageTitle,
            url: normalizedUrl,
            feedUrl: lastFinalUrl,
            sourceType: 'rss',
            via: 'html_link',
          });
        } catch {
          // Not a valid XML/JSON feed despite sniffed prefix; continue to HTML parsing
        }
      }

      if (trimmed.length > 0 && !trimmed.startsWith('<?xml') && !trimmed.startsWith('<rss') && !trimmed.startsWith('<feed')) {
        lastHtmlText = trimmed;
        const $ = cheerio.load(trimmed);
        lastPageTitle = $('title').first().text().trim() || lastPageTitle;
        const generator = $('meta[name="generator"]').attr('content') || '';
        const isOjsPage = /open journal systems/i.test(generator);

        $('link[rel~="alternate"]').each((_, el) => {
          const type = ($(el).attr('type') || '').toLowerCase();
          const href = ($(el).attr('href') || '').trim();
          const title = ($(el).attr('title') || '').trim();
          if (!href) return;
          const isFeedLink =
            type.includes('rss+xml') ||
            type.includes('atom+xml') ||
            type.includes('feed+json') ||
            type.includes('rdf+xml') ||
            (type.includes('application/xml') && /feed|rss|atom/i.test(`${href} ${title}`));
          if (isFeedLink) {
            try {
              const resolvedFeed = new URL(href, lastFinalUrl).toString();
              candidates.push({
                title: title || lastPageTitle,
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

        // Also detect explicit RSS/Atom anchor links when newsletters expose <a href="...rss...">
        if (candidates.length === 0) {
          $(
            'a[href*="rss.beehiiv.com/feeds/"], a[href$="/feed"], a[href$="/feed/"], a[href$="/rss"], a[href$="/rss/"], a[href$=".rss"], a[href$="/rss.xml"], a[href$="/feed.xml"], a[href$="/atom.xml"]',
          ).each((_, el) => {
            const href = ($(el).attr('href') || '').trim();
            if (!href) return;
            try {
              const resolvedFeed = new URL(href, lastFinalUrl).toString();
              if (!isValidHttpUrl(resolvedFeed)) return;
              candidates.push({
                title: lastPageTitle,
                url: normalizedUrl,
                feedUrl: resolvedFeed,
                sourceType: 'rss',
                via: 'html_link',
              });
            } catch {
              // Ignore invalid href
            }
          });
        }

        if (isOjsPage && !candidates.some((c) => c.sourceType === 'ojs_journal')) {
          const ojsInfo = normalizeOjsRssUrl(lastFinalUrl);
          const ojsRecipe = recipes.recipes.find((r) => r.recipe_id === 'ojs-issue-archive');
          if (ojsInfo) {
            candidates.push({
              title: lastPageTitle,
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
      // Allow parallel fallback probing below
    }
  }

  // Stage 3: Fast parallel path probing when no non-comment feed candidates were found yet
  if (candidates.length === 0 || candidates.every(isCommentsFeedCandidate)) {
    const origin = new URL(normalizedUrl).origin;
    const probeResults = await Promise.allSettled(
      COMMON_PROBE_PATHS.map(async (suffix) => {
        const probeUrl = `${origin}${suffix}`;
        const probeRes = await conditionalFetchText(probeUrl, {
          fetcher,
          timeoutMs: 4_500,
          allowHiddenBrowserFallback: false,
        });
        if (probeRes.status !== 200 || !probeRes.text) return null;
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
          return {
            title: parsedProbe.feedTitle || lastPageTitle,
            url: origin,
            feedUrl: probeRes.finalUrl || probeUrl,
            sourceType: 'rss' as const,
            via: 'probe' as const,
          };
        }
        return null;
      }),
    );

    for (const res of probeResults) {
      if (res.status === 'fulfilled' && res.value) {
        candidates.push(res.value);
      }
    }
  }

  // Stage 4: Autonomous article-list selector detection for non-RSS blogs/archives (no manual picker needed)
  if (candidates.length === 0 && lastHtmlText) {
    const autoList = detectArticleListSelector(lastHtmlText, lastFinalUrl);
    if (autoList) {
      candidates.push({
        title: lastPageTitle,
        url: lastFinalUrl,
        feedUrl: lastFinalUrl,
        sourceType: 'web_selector',
        via: 'web_selector',
        selectorConfig: autoList.selectorConfig,
      });
    }
  }

  // Drop WordPress comment feeds whenever at least one real content feed exists, and rank primary feeds first
  const dedupedRaw = dedupeCandidates(candidates);
  const nonComment = dedupedRaw.filter((c) => !isCommentsFeedCandidate(c));
  const finalCandidates = nonComment.length > 0 ? nonComment : dedupedRaw;

  return {
    inputUrl,
    normalizedUrl,
    candidates: finalCandidates,
    requiresCustomSelector: finalCandidates.length === 0,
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
  const res = await conditionalFetchText(normalizedUrl, { fetcher, timeoutMs: 8_000 });
  if (res.status !== 200 || !res.text) {
    return { items: [], count: 0 };
  }
  const { items } = extractItemsWithSelector(res.text, res.finalUrl || normalizedUrl, selectorConfig);
  return { items, count: items.length };
}
