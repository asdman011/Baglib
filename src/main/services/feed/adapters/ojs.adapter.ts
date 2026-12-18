import { loadCheerio } from '../../../lazy-libs';
import type { SelectorConfig } from '../../../../shared/feed';
import type { FeedItemInput } from '../feed-db';
import { conditionalFetchText, type FeedFetcher } from '../http-fetch';
import { fetchRssAdapter, type AdapterFetchResult } from './rss.adapter';
import { extractItemsWithSelector } from './web-selector.adapter';

const DEFAULT_OJS_SELECTOR: SelectorConfig = {
  itemSelector: '.obj_article_summary, .article-summary, li.article_summary',
  titleSelector: '.title a, h3 a, h4 a, a',
  linkSelector: ".title a, h3 a, a[href*='/article/view/']",
  dateSelector: '.published, .date, time',
  authorSelector: '.authors, .meta .authors',
  summarySelector: '.abstract, p',
  pdfLinkSelector: "a.obj_galley_link.pdf, a.galley-link[href*='/article/view/'], a[href$='.pdf']",
};

export function normalizeOjsRssUrl(inputUrl: string): { archiveUrl: string; rssUrl: string } | null {
  try {
    const u = new URL(inputUrl);
    if (u.pathname.includes('WebFeedGatewayPlugin')) {
      const base = inputUrl.replace(/\/gateway\/plugin\/WebFeedGatewayPlugin\/.*$/i, '');
      return { archiveUrl: `${base}/issue/archive`, rssUrl: inputUrl };
    }
    const match = u.pathname.match(/^(.*?\/index\.php\/[^/]+)(?:\/|$)/i) || u.pathname.match(/^(.*?)\/issue\/archive\/?$/i);
    if (match || /\/issue\/archive\/?$/i.test(u.pathname)) {
      const journalRoot = match ? `${u.origin}${match[1]}` : `${u.origin}${u.pathname.replace(/\/issue\/archive\/?$/i, '')}`;
      return {
        archiveUrl: `${journalRoot}/issue/archive`,
        rssUrl: `${journalRoot}/gateway/plugin/WebFeedGatewayPlugin/rss2`,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function extractLatestOjsIssueUrls(archiveHtml: string, archiveUrl: string, maxIssues = 2): string[] {
  const $ = loadCheerio().load(archiveHtml);
  const issueUrls: string[] = [];
  const seen = new Set<string>();
  $("a[href*='/issue/view/']").each((_i, el) => {
    const href = $(el).attr('href');
    if (!href) return;
    try {
      const full = new URL(href, archiveUrl).href;
      if (!seen.has(full)) {
        seen.add(full);
        issueUrls.push(full);
      }
    } catch {
      // ignore invalid URL
    }
  });
  return issueUrls.slice(0, maxIssues);
}

function normalizeOjsItems(items: FeedItemInput[]): FeedItemInput[] {
  return items.map(item => {
    // Convert OJS article/view/<id>/<galleyId> PDF galley links to direct PDF download if appropriate
    let mediaUrl = item.mediaUrl ?? null;
    if (mediaUrl && /\/article\/view\/\d+\/\d+\/?$/i.test(mediaUrl)) {
      mediaUrl = mediaUrl.replace('/article/view/', '/article/download/');
    }
    return {
      ...item,
      mediaUrl: mediaUrl || item.mediaUrl,
      mediaType: mediaUrl ? 'pdf_paper' : item.mediaType,
    };
  });
}

export async function fetchOjsAdapter(
  sourceUrl: string,
  feedUrl: string,
  selectorConfig?: SelectorConfig | null,
  options: { etag?: string | null; lastModified?: string | null; fetcher?: FeedFetcher; bypassExtensions?: boolean } = {},
): Promise<AdapterFetchResult> {
  // 1. Try native OJS RSS gateway first
  try {
    const rssTarget = feedUrl || normalizeOjsRssUrl(sourceUrl)?.rssUrl || sourceUrl;
    const rssRes = await fetchRssAdapter(rssTarget, options);
    if (rssRes.notModified || rssRes.items.length > 0) {
      return {
        ...rssRes,
        items: rssRes.items.map(it => ({
          ...it,
          mediaType: it.mediaUrl || /\.pdf$/i.test(it.url) ? 'pdf_paper' : it.mediaType,
        })),
      };
    }
  } catch {
    // Fall back to cheerio HTML scraping on the issue archive
  }

  // 2. HTML issue-archive fallback
  const archiveUrl = normalizeOjsRssUrl(sourceUrl)?.archiveUrl || sourceUrl;
  const archiveRes = await conditionalFetchText(archiveUrl, {
    fetcher: options.fetcher,
    bypassExtensions: options.bypassExtensions,
    accept: 'text/html,application/xhtml+xml',
  });
  if (archiveRes.status === 304) {
    return {
      notModified: true,
      items: [],
      etag: options.etag ?? null,
      lastModified: options.lastModified ?? null,
      permanentRedirectUrl: archiveRes.permanentRedirectUrl,
    };
  }

  const cfg = selectorConfig || DEFAULT_OJS_SELECTOR;
  const directExtract = extractItemsWithSelector(archiveRes.text, archiveRes.finalUrl, cfg);
  if (directExtract.items.length > 0) {
    return {
      notModified: false,
      feedTitle: directExtract.pageTitle,
      items: normalizeOjsItems(directExtract.items),
      etag: archiveRes.etag,
      lastModified: archiveRes.lastModified,
      permanentRedirectUrl: archiveRes.permanentRedirectUrl,
    };
  }

  // Scrape latest issue pages listed in /issue/archive
  const issueUrls = extractLatestOjsIssueUrls(archiveRes.text, archiveRes.finalUrl, 2);
  const aggregated: FeedItemInput[] = [];
  let pageTitle = directExtract.pageTitle;
  for (const issueUrl of issueUrls) {
    try {
      const issueRes = await conditionalFetchText(issueUrl, {
        fetcher: options.fetcher,
        bypassExtensions: options.bypassExtensions,
        accept: 'text/html,application/xhtml+xml',
      });
      if (issueRes.status === 200) {
        const extracted = extractItemsWithSelector(issueRes.text, issueRes.finalUrl, cfg);
        if (!pageTitle && extracted.pageTitle) pageTitle = extracted.pageTitle;
        aggregated.push(...extracted.items);
      }
    } catch {
      // continue to next issue
    }
  }

  return {
    notModified: false,
    feedTitle: pageTitle,
    items: normalizeOjsItems(aggregated),
    etag: archiveRes.etag,
    lastModified: archiveRes.lastModified,
    permanentRedirectUrl: archiveRes.permanentRedirectUrl,
  };
}
