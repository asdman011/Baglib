import { isValidHttpUrl, type FeedSavePageResult } from '../../../shared/feed';
import type { FeedRepository } from './feed-db';
import { conditionalFetchText, type FeedFetcher } from './http-fetch';
import { isListingOrHomeUrl, looksLikeListingHtml } from './listing-guard';
import { extractReadable } from './reader-extract';

export const SAVED_BROWSER_SOURCE_PREFIX = 'baglib://saved-browser/';

const TRACKING_PARAMS = new Set([
  'at_medium',
  'at_campaign',
  'traffic_source',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'ocid',
  'ref',
]);

function hostKey(raw: string): string {
  try {
    return new URL(raw).hostname.toLowerCase().replace(/^(www|m|amp)\./, '');
  } catch {
    return '';
  }
}

/** Normalizes an article URL for duplicate detection (strips hash, tracking params, trailing slash, www/m/amp). */
export function normalizeArticleUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    const host = u.hostname.toLowerCase().replace(/^(www|m|amp)\./, '');
    const pathname = u.pathname.replace(/\/+$/, '') || '/';
    const kept: [string, string][] = [];
    u.searchParams.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_PARAMS.has(lower)) return;
      kept.push([key, value]);
    });
    kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    const search = kept.length ? `?${new URLSearchParams(kept).toString()}` : '';
    return `${host}${pathname}${search}`;
  } catch {
    return '';
  }
}

function summarizeMarkdown(markdown: string, fallbackTitle: string): string {
  const plain = markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return fallbackTitle.slice(0, 300);
  return plain.slice(0, 360);
}

function extractSiteName(html: string, fallbackHost: string): string {
  const og =
    html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i)?.[1];
  if (og && og.trim().length >= 2) return og.trim().slice(0, 100);
  return fallbackHost;
}

export interface SaveBrowserPageInput {
  url: string;
  title?: string;
  html?: string;
  fetcher?: FeedFetcher;
}

/**
 * KEY-661: turns the currently open integrated-browser page into a Feed article in Read later,
 * using the same extraction as Feed articles and the KEY-660 listing/homepage guard.
 */
export async function saveBrowserPageAsArticle(
  repo: FeedRepository,
  input: SaveBrowserPageInput,
): Promise<FeedSavePageResult> {
  const initialUrl = (input.url || '').trim();
  if (!isValidHttpUrl(initialUrl)) {
    return { ok: false, reason: 'invalid_url' };
  }

  const targetHost = hostKey(initialUrl);
  const matchedSource = targetHost ? repo.findSourceByHost(hostKey, targetHost) : null;

  if (isListingOrHomeUrl(initialUrl, matchedSource?.url)) {
    return { ok: false, reason: 'listing_page' };
  }

  // Dedupe before doing any extraction/network work when the URL is already known.
  const existingBefore = repo.findItemByNormalizedUrl(initialUrl, normalizeArticleUrl);
  if (existingBefore) {
    if (existingBefore.isSavedLater && !existingBefore.isHidden) {
      return { ok: true, status: 'already_saved', item: existingBefore };
    }
    const updated = repo.updateItemFlags(existingBefore.id, { isSavedLater: true, isHidden: false }) ?? existingBefore;
    if (!updated.contentHtml && input.html) {
      try {
        const parsed = await extractReadable(input.html, initialUrl, updated.thumbnailUrl || null);
        if ((parsed.cleanHtml.trim() || parsed.markdown.trim()) && !looksLikeListingHtml(parsed.cleanHtml)) {
          const enriched = repo.saveExtractedContent(
            updated.id,
            parsed.cleanHtml,
            parsed.markdown || updated.summary,
            parsed.coverImageUrl,
          );
          return { ok: true, status: 'saved', item: enriched ?? updated };
        }
      } catch {
        // Keep the existing item saved in Read later even if re-extraction fails
      }
    }
    return { ok: true, status: 'saved', item: updated };
  }

  let rawHtml = (input.html || '').trim();
  let finalUrl = initialUrl;

  if (!rawHtml) {
    try {
      const fetched = await conditionalFetchText(initialUrl, {
        fetcher: input.fetcher,
        bypassExtensions: Boolean(matchedSource?.bypassExtensions),
        timeoutMs: 15_000,
      });
      if (fetched.status === 200 && fetched.text) {
        rawHtml = fetched.text;
        finalUrl = fetched.finalUrl || initialUrl;
      }
    } catch (error) {
      return {
        ok: false,
        reason: 'extract_failed',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  if (!rawHtml) {
    return { ok: false, reason: 'extract_failed' };
  }

  const finalHost = hostKey(finalUrl);
  const finalMatchedSource = finalHost ? repo.findSourceByHost(hostKey, finalHost) : matchedSource;

  if (isListingOrHomeUrl(finalUrl, finalMatchedSource?.url)) {
    return { ok: false, reason: 'listing_page' };
  }

  if (finalUrl !== initialUrl) {
    const existingAfterRedirect = repo.findItemByNormalizedUrl(finalUrl, normalizeArticleUrl);
    if (existingAfterRedirect) {
      if (existingAfterRedirect.isSavedLater && !existingAfterRedirect.isHidden) {
        return { ok: true, status: 'already_saved', item: existingAfterRedirect };
      }
      const updated =
        repo.updateItemFlags(existingAfterRedirect.id, { isSavedLater: true, isHidden: false }) ?? existingAfterRedirect;
      return { ok: true, status: 'saved', item: updated };
    }
  }

  let parsed;
  try {
    parsed = await extractReadable(rawHtml, finalUrl, null);
  } catch (error) {
    return {
      ok: false,
      reason: 'extract_failed',
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (
    looksLikeListingHtml(parsed.cleanHtml) ||
    (looksLikeListingHtml(rawHtml) && parsed.markdown.trim().length < 400)
  ) {
    return { ok: false, reason: 'listing_page' };
  }

  if (!parsed.cleanHtml.trim() && !parsed.markdown.trim()) {
    return { ok: false, reason: 'extract_failed' };
  }

  const parsedUrl = new URL(finalUrl);
  const siteHost = finalHost || parsedUrl.hostname.toLowerCase();
  const source =
    finalMatchedSource ??
    repo.upsertSource({
      title: extractSiteName(rawHtml, siteHost),
      url: parsedUrl.origin,
      feedUrl: `${SAVED_BROWSER_SOURCE_PREFIX}${siteHost}`,
      sourceType: 'web_selector',
      domainPillar: 'dunya',
      categorySlug: 'saved',
      enabled: false,
      origin: 'user_custom',
      isDismissed: false,
    });

  const title = (parsed.title || input.title || finalUrl).trim();
  const item = repo.saveClippedArticle(source.id, {
    guid: normalizeArticleUrl(finalUrl) || finalUrl,
    title,
    author: parsed.author || null,
    publishedAt: new Date().toISOString(),
    url: finalUrl,
    summary: summarizeMarkdown(parsed.markdown, title),
    contentHtml: parsed.cleanHtml,
    contentMarkdown: parsed.markdown,
    mediaType: 'article',
    thumbnailUrl: parsed.coverImageUrl,
  });

  return { ok: true, status: 'saved', item };
}
