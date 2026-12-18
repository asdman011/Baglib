import type { CheerioAPI } from 'cheerio';
import { loadCheerio } from '../../../lazy-libs';
import { isValidHttpUrl, type SelectorConfig } from '../../../../shared/feed';
import type { FeedItemInput } from '../feed-db';
import { conditionalFetchText, type FeedFetcher } from '../http-fetch';
import { isListingOrHomeUrl } from '../listing-guard';
import type { AdapterFetchResult } from './rss.adapter';

const UTILITY_PATH_REGEX =
  /^\/?(account|login|signin|sign-in|signup|sign-up|register|subscribe|newsletters?|privacy|terms|cookies|help|about|contact|search|follow)(\/|$)/i;
const NAV_NOISE_REGEX =
  /^(home|about|contact|login|sign\s?in|sign\s?up|subscribe|search|privacy|terms|menu|rss|feed|archive|tags?|categories?|settings|newsletters?)$/i;

function resolveUrl(href: string | undefined, baseUrl: string): string {
  if (!href) return '';
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('javascript:')) return '';
  try {
    return new URL(trimmed, baseUrl).href;
  } catch {
    return '';
  }
}

function cleanText(raw: string | undefined | null): string {
  return raw ? raw.replace(/\s+/g, ' ').trim() : '';
}

function findFirstMatchTextByPriority(
  $node: ReturnType<CheerioAPI>,
  selectorList: string | undefined,
): string {
  if (!selectorList) return '';
  const parts = selectorList
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const part of parts) {
    try {
      const matched = $node.find(part);
      for (let i = 0; i < matched.length; i += 1) {
        const text = cleanText(matched.eq(i).text());
        if (text.length >= 4 && !NAV_NOISE_REGEX.test(text)) {
          return text;
        }
      }
    } catch {
      // Ignore malformed single selector token
    }
  }
  return '';
}

function isUtilityOrRootUrl(resolvedUrl: string, pageUrl: string): boolean {
  try {
    const parsed = new URL(resolvedUrl);
    if (parsed.pathname === '/' || resolvedUrl === pageUrl) return true;
    return UTILITY_PATH_REGEX.test(parsed.pathname);
  } catch {
    return true;
  }
}

export function extractItemsWithSelector(
  html: string,
  pageUrl: string,
  config: SelectorConfig,
): { pageTitle?: string; items: FeedItemInput[] } {
  const $ = loadCheerio().load(html);
  $('script, style, noscript, template').remove();

  const pageTitle = cleanText($('title').first().text()) || undefined;
  const items: FeedItemInput[] = [];
  const seenUrls = new Set<string>();
  const allowChromeRegions = /\b(header|nav|footer)\b/i.test(config.itemSelector || '');

  $(config.itemSelector).each((_idx, el) => {
    const node = $(el);
    if (!allowChromeRegions && node.closest('header, nav, footer').length > 0) {
      return;
    }
    // Skip section/grid wrappers that contain multiple nested items matching the same selector
    try {
      if (node.find(config.itemSelector).length >= 2) {
        return;
      }
    } catch {
      // Ignore compound selector edge cases
    }

    const linkEl = config.linkSelector
      ? node.find(config.linkSelector).first()
      : node.is('a')
        ? node
        : node.find('a[href]').first();
    const fallbackEl = linkEl.length ? linkEl : node.is('a') ? node : node.find('a[href]').first();
    const rawHref = fallbackEl.attr('href') || (node.is('a') ? node.attr('href') : undefined);
    const url = resolveUrl(rawHref, pageUrl);
    if (!url || seenUrls.has(url) || isUtilityOrRootUrl(url, pageUrl) || isListingOrHomeUrl(url, pageUrl)) return;

    const explicitTitle = findFirstMatchTextByPriority(node, config.titleSelector);
    const semanticTitle = findFirstMatchTextByPriority(node, '[class*="headline"], h1, h2, h3, h4');
    const linkTitle =
      cleanText(fallbackEl.attr('aria-label')) ||
      cleanText(fallbackEl.attr('title')) ||
      cleanText(fallbackEl.text());
    const title = explicitTitle || semanticTitle || linkTitle || cleanText(node.text());
    if (!title || title.length < 3 || NAV_NOISE_REGEX.test(title)) return;

    seenUrls.add(url);

    let publishedAt: string | null = null;
    if (config.dateSelector) {
      const dateEl = node.find(config.dateSelector).first();
      const dtAttr = dateEl.attr('datetime') || dateEl.text();
      const rawDate = cleanText(dtAttr);
      if (rawDate) {
        const parsed = Date.parse(rawDate);
        publishedAt = Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
      }
    }

    const author = config.authorSelector
      ? cleanText(node.find(config.authorSelector).first().text()) || null
      : null;

    const rawSummary = config.summarySelector
      ? cleanText(node.find(config.summarySelector).first().text()).slice(0, 600)
      : '';
    const summary = rawSummary && rawSummary !== title ? rawSummary : '';

    const pdfRaw = config.pdfLinkSelector ? node.find(config.pdfLinkSelector).first().attr('href') : undefined;
    const pdfUrl = resolveUrl(pdfRaw, pageUrl) || null;

    const thumbEl = config.thumbnailSelector ? node.find(config.thumbnailSelector).first() : node.find('img').first();
    const thumbRaw = thumbEl.attr('src') || thumbEl.attr('data-src');
    const thumbnailUrl = resolveUrl(thumbRaw, pageUrl) || null;

    items.push({
      guid: url,
      title,
      author,
      publishedAt,
      url,
      summary,
      mediaUrl: pdfUrl,
      mediaType: pdfUrl ? 'pdf_paper' : 'article',
      thumbnailUrl,
    });
  });

  return { pageTitle, items };
}

/**
 * Autonomous Stage 2.5 / Stage 4 non-RSS article list detector:
 * Scans semantic articles, modern news cards (`.container__item`, `[data-component-name="card"]`, etc.),
 * heading links, and repeating list/table containers while excluding nav/chrome noise.
 */
export function detectArticleListSelector(
  html: string,
  baseUrl: string,
): { selectorConfig: SelectorConfig; sampleCount: number } | null {
  if (!html || !isValidHttpUrl(baseUrl)) return null;
  const $ = loadCheerio().load(html);
  $('script, style, noscript, template').remove();

  const baseHost = (() => {
    try {
      return new URL(baseUrl).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();
  const rootDomain = baseHost.split('.').slice(-2).join('.');

  const evaluateCandidate = (
    cfg: SelectorConfig,
  ): { selectorConfig: SelectorConfig; sampleCount: number; score: number } | null => {
    const res = extractItemsWithSelector(html, baseUrl, cfg);
    const valid = res.items.filter((item) => {
      const title = cleanText(item.title);
      if (!item.url || title.length < 16 || NAV_NOISE_REGEX.test(title)) return false;
      try {
        const u = new URL(item.url);
        if (isUtilityOrRootUrl(u.href, baseUrl)) return false;
        const h = u.hostname.toLowerCase();
        return !baseHost || h === baseHost || h.endsWith(`.${baseHost}`) || (rootDomain.includes('.') && (h === rootDomain || h.endsWith(`.${rootDomain}`)));
      } catch {
        return false;
      }
    });
    if (valid.length < 3) return null;
    const totalLen = valid.reduce((sum, it) => sum + cleanText(it.title).length, 0);
    const avgLen = totalLen / valid.length;
    const score = valid.length + (avgLen >= 28 ? 25 : 0) + (valid.length >= 4 ? 10 : 0);
    return { selectorConfig: cfg, sampleCount: valid.length, score };
  };

  const primaryGroups: SelectorConfig[][] = [
    // 1. Semantic articles
    [
      { itemSelector: 'main article', titleSelector: 'h1, h2, h3, h4, [class*="headline"], a[href]', linkSelector: 'a[href]', summarySelector: 'p' },
      { itemSelector: 'article', titleSelector: 'h1, h2, h3, h4, [class*="headline"], a[href]', linkSelector: 'a[href]', summarySelector: 'p' },
    ],
    // 2. Modern news cards & story containers
    [
      { itemSelector: '[data-component-name="card"]', titleSelector: '[class*="headline"], h1, h2, h3, h4, a[href]', linkSelector: 'a[href]', summarySelector: 'p, [class*="description"], [class*="summary"]' },
      { itemSelector: '.container__item', titleSelector: '[class*="headline"], h1, h2, h3, h4, a[href]', linkSelector: 'a[href]', summarySelector: 'p, [class*="description"], [class*="summary"]' },
      { itemSelector: '[class*="card"]', titleSelector: '[class*="headline"], h1, h2, h3, h4, a[href]', linkSelector: 'a[href]', summarySelector: 'p, [class*="description"], [class*="summary"]' },
      { itemSelector: '[class*="story"]', titleSelector: '[class*="headline"], h1, h2, h3, h4, a[href]', linkSelector: 'a[href]', summarySelector: 'p, [class*="description"], [class*="summary"]' },
      { itemSelector: '[class*="article-item"], [class*="post-item"], [class*="teaser"]', titleSelector: '[class*="headline"], h1, h2, h3, h4, a[href]', linkSelector: 'a[href]', summarySelector: 'p, [class*="description"], [class*="summary"]' },
    ],
    // 3. Heading-wrapped links
    [
      { itemSelector: 'main h2, main h3, section h2, section h3', titleSelector: 'a[href]', linkSelector: 'a[href]' },
      { itemSelector: 'h2, h3', titleSelector: 'a[href]', linkSelector: 'a[href]' },
    ],
    // 4. Semantic main lists
    [
      { itemSelector: 'main ul li', titleSelector: 'a[href], h2, h3, h4', linkSelector: 'a[href]' },
      { itemSelector: 'main ol li', titleSelector: 'a[href], h2, h3, h4', linkSelector: 'a[href]' },
    ],
  ];

  let best: { selectorConfig: SelectorConfig; sampleCount: number; score: number } | null = null;
  for (const group of primaryGroups) {
    for (const cfg of group) {
      const hit = evaluateCandidate(cfg);
      if (hit && (!best || hit.score > best.score || (hit.score === best.score && hit.sampleCount > best.sampleCount))) {
        best = hit;
      }
    }
  }

  if (best) {
    return { selectorConfig: best.selectorConfig, sampleCount: best.sampleCount };
  }

  // 5. Generic fallback lists/tables only when primary categories 1-4 found nothing
  const genericFallbackSelectors: SelectorConfig[] = [
    { itemSelector: 'table tr', titleSelector: 'a[href]', linkSelector: 'a[href]' },
    { itemSelector: 'ul li', titleSelector: 'a[href]', linkSelector: 'a[href]' },
    { itemSelector: 'ol li', titleSelector: 'a[href]', linkSelector: 'a[href]' },
  ];
  for (const cfg of genericFallbackSelectors) {
    if ($('header, nav, footer').find(cfg.itemSelector).length === $(cfg.itemSelector).length) continue;
    const hit = evaluateCandidate(cfg);
    if (hit && (!best || hit.score > best.score || (hit.score === best.score && hit.sampleCount > best.sampleCount))) {
      best = hit;
    }
  }

  return best ? { selectorConfig: best.selectorConfig, sampleCount: best.sampleCount } : null;
}

export async function fetchWebSelectorAdapter(
  pageUrl: string,
  config: SelectorConfig,
  options: { etag?: string | null; lastModified?: string | null; fetcher?: FeedFetcher; bypassExtensions?: boolean } = {},
): Promise<AdapterFetchResult> {
  const res = await conditionalFetchText(pageUrl, {
    ...options,
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  });
  if (res.status === 304) {
    return {
      notModified: true,
      items: [],
      etag: options.etag ?? null,
      lastModified: options.lastModified ?? null,
      permanentRedirectUrl: res.permanentRedirectUrl,
    };
  }
  let parsed = extractItemsWithSelector(res.text, res.finalUrl, config);
  if (parsed.items.length === 0 && res.text) {
    const fallback = detectArticleListSelector(res.text, res.finalUrl);
    if (fallback) {
      parsed = extractItemsWithSelector(res.text, res.finalUrl, fallback.selectorConfig);
    }
  }
  return {
    notModified: false,
    feedTitle: parsed.pageTitle,
    items: parsed.items,
    etag: res.etag,
    lastModified: res.lastModified,
    permanentRedirectUrl: res.permanentRedirectUrl,
  };
}
