import * as cheerio from 'cheerio';
import type { SelectorConfig } from '../../../../shared/feed';
import type { FeedItemInput } from '../feed-db';
import { conditionalFetchText, type FeedFetcher } from '../http-fetch';
import type { AdapterFetchResult } from './rss.adapter';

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

export function extractItemsWithSelector(
  html: string,
  pageUrl: string,
  config: SelectorConfig,
): { pageTitle?: string; items: FeedItemInput[] } {
  const $ = cheerio.load(html);
  const pageTitle = $('title').first().text().trim() || undefined;
  const items: FeedItemInput[] = [];
  const seenUrls = new Set<string>();

  $(config.itemSelector).each((_idx, el) => {
    const node = $(el);

    const linkEl = config.linkSelector
      ? node.find(config.linkSelector).first()
      : node.is('a')
        ? node
        : node.find('a[href]').first();
    const fallbackEl = linkEl.length ? linkEl : node.is('a') ? node : node.find('a[href]').first();
    const rawHref = fallbackEl.attr('href') || (node.is('a') ? node.attr('href') : undefined);
    const url = resolveUrl(rawHref, pageUrl);
    if (!url || seenUrls.has(url)) return;

    const titleNode = config.titleSelector ? node.find(config.titleSelector).first() : fallbackEl;
    const title = (titleNode.text() || fallbackEl.text() || node.text()).replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3) return;

    seenUrls.add(url);

    let publishedAt: string | null = null;
    if (config.dateSelector) {
      const dateEl = node.find(config.dateSelector).first();
      const dtAttr = dateEl.attr('datetime') || dateEl.text();
      const rawDate = dtAttr.replace(/\s+/g, ' ').trim();
      if (rawDate) {
        const parsed = Date.parse(rawDate);
        publishedAt = Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
      }
    }

    const author = config.authorSelector
      ? node.find(config.authorSelector).first().text().replace(/\s+/g, ' ').trim() || null
      : null;

    const summary = config.summarySelector
      ? node.find(config.summarySelector).first().text().replace(/\s+/g, ' ').trim().slice(0, 600)
      : '';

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

export async function fetchWebSelectorAdapter(
  pageUrl: string,
  config: SelectorConfig,
  options: { etag?: string | null; lastModified?: string | null; fetcher?: FeedFetcher } = {},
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
  const parsed = extractItemsWithSelector(res.text, res.finalUrl, config);
  return {
    notModified: false,
    feedTitle: parsed.pageTitle,
    items: parsed.items,
    etag: res.etag,
    lastModified: res.lastModified,
    permanentRedirectUrl: res.permanentRedirectUrl,
  };
}
