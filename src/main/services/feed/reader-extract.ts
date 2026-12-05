import * as cheerio from 'cheerio';
import {
  extractYouTubeVideoId,
  isValidHttpUrl,
  type FeedItem,
} from '../../../shared/feed';
import type { FeedRepository } from './feed-db';
import { conditionalFetchText, type FeedFetcher } from './http-fetch';
import { ensureFeedExtensionsReady } from '../browser/extension-loader';

function resolveMaybeRelativeUrl(raw: string | undefined, baseUrl?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /^\s*(javascript|vbscript|data:text\/html)/i.test(trimmed)) return null;
  if (/^data:image\//i.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (!baseUrl || !isValidHttpUrl(baseUrl)) return null;
  try {
    return new URL(trimmed, baseUrl).href;
  } catch {
    return null;
  }
}

function pickBestFromSrcset(srcset: string | undefined, baseUrl?: string): string | null {
  if (!srcset) return null;
  const candidates = srcset
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  let bestUrl: string | null = null;
  let bestScore = -1;
  for (const cand of candidates) {
    const parts = cand.split(/\s+/);
    const rawUrl = parts[0];
    const descriptor = parts[1] || '';
    const resolved = resolveMaybeRelativeUrl(rawUrl, baseUrl);
    if (!resolved) continue;
    let score = 0;
    if (descriptor.endsWith('w')) score = parseInt(descriptor, 10) || 0;
    else if (descriptor.endsWith('x')) score = Math.round((parseFloat(descriptor) || 1) * 1000);
    if (score >= bestScore) {
      bestScore = score;
      bestUrl = resolved;
    }
  }
  return bestUrl;
}

/**
 * Strip dangerous markup/scripts while keeping clean scholarly article structure,
 * resolving relative image/link URLs against `baseUrl`, and promoting lazy-loaded images.
 */
export function sanitizeReaderHtml(rawHtml: string, baseUrl?: string): string {
  if (!rawHtml) return '';
  const $ = cheerio.load(rawHtml, null, false);
  $('script, style, object, embed, form, input, button, textarea, select, noscript, iframe').remove();

  // Promote <picture><source srcset> into enclosed <img> before attribute cleanup
  $('picture').each((_, picEl) => {
    const pic = $(picEl);
    const img = pic.find('img').first();
    if (!img.length) return;
    if (!img.attr('src') || /^data:image\/svg|placeholder|blank/i.test(img.attr('src') || '')) {
      const sourceSrc =
        pickBestFromSrcset(pic.find('source[srcset]').first().attr('srcset'), baseUrl) ||
        pickBestFromSrcset(pic.find('source[data-srcset]').first().attr('data-srcset'), baseUrl);
      if (sourceSrc) img.attr('src', sourceSrc);
    }
  });

  // Promote lazy-loaded image attributes and normalize relative src URLs
  $('img').each((_, el) => {
    const img = $(el);
    const currentSrc = img.attr('src') || '';
    const isPlaceholder = !currentSrc || /^(data:image\/(svg|gif);|about:blank)/i.test(currentSrc);
    const lazyCandidate =
      img.attr('data-src') ||
      img.attr('data-lazy-src') ||
      img.attr('data-original') ||
      img.attr('data-actualsrc') ||
      img.attr('data-url') ||
      pickBestFromSrcset(img.attr('data-srcset'), baseUrl) ||
      pickBestFromSrcset(img.attr('srcset'), baseUrl);

    const chosen =
      (isPlaceholder && lazyCandidate ? resolveMaybeRelativeUrl(lazyCandidate, baseUrl) : null) ||
      resolveMaybeRelativeUrl(currentSrc, baseUrl) ||
      (lazyCandidate ? resolveMaybeRelativeUrl(lazyCandidate, baseUrl) : null);

    if (chosen) {
      img.attr('src', chosen);
    } else {
      img.remove();
      return;
    }

    img.removeAttr('srcset');
    img.removeAttr('data-srcset');
    img.removeAttr('data-src');
    img.removeAttr('data-lazy-src');
    img.removeAttr('data-original');
    img.removeAttr('sizes');
    img.removeAttr('style');
    img.attr('loading', 'lazy');
    img.attr('referrerpolicy', 'no-referrer');
  });

  // Resolve relative links cleanly
  $('a[href]').each((_, el) => {
    const link = $(el);
    const resolved = resolveMaybeRelativeUrl(link.attr('href'), baseUrl);
    if (resolved) link.attr('href', resolved);
    else link.removeAttr('href');
  });

  $('*').each((_, el) => {
    const element = el as unknown as { attribs?: Record<string, string> };
    const attribs = element.attribs;
    if (!attribs) return;
    for (const attr of Object.keys(attribs)) {
      const lower = attr.toLowerCase();
      if (lower.startsWith('on')) {
        $(el).removeAttr(attr);
        continue;
      }
      if ((lower === 'href' || lower === 'src') && /^\s*(javascript|vbscript|data:text\/html)/i.test(attribs[attr])) {
        $(el).removeAttr(attr);
      }
    }
  });
  return $.html();
}

/** Heuristic detector for 1-paragraph RSS snippets (e.g., Quanta Magazine) needing full extraction. */
export function isLikelyTruncatedContent(
  contentHtml: string | null | undefined,
  contentMarkdown: string | null | undefined,
): boolean {
  if (!contentHtml || !contentHtml.trim()) return true;
  if (!contentMarkdown || !contentMarkdown.trim()) return true;

  const plain = cheerio
    .load(contentHtml, null, false)
    .text()
    .replace(/\s+/g, ' ')
    .trim();

  if (plain.length < 900) return true;
  if (/(?:Source|Continue reading|Read more|اقرأ المزيد|\[\.\.\.\]|\[\u2026\]|\.\.\.|\u2026)\s*$/i.test(plain)) {
    return true;
  }
  return false;
}

/** Extracts the best cover image URL from full page HTML, Defuddle image, sanitized body, or YouTube URL. */
export function extractCoverImageUrl(
  rawHtml: string,
  baseUrl?: string,
  defuddleImage?: string | null,
): string | null {
  if (baseUrl) {
    const ytId = extractYouTubeVideoId(baseUrl);
    if (ytId) {
      return `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
    }
  }

  if (rawHtml) {
    const $ = cheerio.load(rawHtml);
    const metaCandidates = [
      $('meta[property="og:image:secure_url"]').attr('content'),
      $('meta[property="og:image"]').attr('content'),
      $('meta[name="twitter:image:src"]').attr('content'),
      $('meta[name="twitter:image"]').attr('content'),
      $('link[rel="image_src"]').attr('href'),
    ];
    for (const raw of metaCandidates) {
      const resolved = resolveMaybeRelativeUrl(raw, baseUrl);
      if (resolved) return resolved;
    }
  }

  if (defuddleImage) {
    const resolved = resolveMaybeRelativeUrl(defuddleImage, baseUrl);
    if (resolved) return resolved;
  }

  if (rawHtml) {
    const $ = cheerio.load(rawHtml, null, false);
    const firstImg = $('img[src]').first().attr('src');
    const resolved = resolveMaybeRelativeUrl(firstImg, baseUrl);
    if (resolved) return resolved;
  }

  return null;
}

export interface ReaderExtractionResult {
  contentHtml: string;
  contentMarkdown: string;
  title?: string;
  author?: string;
  coverImageUrl?: string | null;
  cached: boolean;
}

const EXTRACTION_ATTEMPT_TTL_MS = 10 * 60 * 1000;
const inFlightExtractions = new Map<string, Promise<ReaderExtractionResult>>();
const attemptedExtractionTimestamps = new Map<string, number>();

/**
 * Extracts distraction-free full article HTML + Markdown via `defuddle/node` (`linkedom`),
 * preserving and resolving images and caching the complete body + hero cover in `baglib_feed.sqlite`.
 * Deduplicates concurrent clicks, short-circuits YouTube watch URLs, and caches failed/short retries for 10 min.
 */
export async function extractArticleContent(
  repo: FeedRepository,
  item: FeedItem,
  options?: { fetcher?: FeedFetcher; forceRefresh?: boolean },
): Promise<ReaderExtractionResult> {
  // Fast short-circuit for YouTube items: embed player renders video directly; avoid fetching YouTube HTML
  const ytVideoId = extractYouTubeVideoId(item.url);
  if (ytVideoId) {
    const cleanExisting = sanitizeReaderHtml(
      item.contentHtml ||
        (item.summary
          ? `<p>${item.summary.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c))}</p>`
          : ''),
      item.url,
    );
    return {
      contentHtml: cleanExisting,
      contentMarkdown: item.contentMarkdown || item.summary || '',
      title: item.title,
      author: item.author ?? undefined,
      coverImageUrl: item.thumbnailUrl || `https://i.ytimg.com/vi/${ytVideoId}/hqdefault.jpg`,
      cached: true,
    };
  }

  const lastAttempt = attemptedExtractionTimestamps.get(item.id) ?? 0;
  const recentlyAttempted = !options?.forceRefresh && Date.now() - lastAttempt < EXTRACTION_ATTEMPT_TTL_MS;
  const needsFullFetch =
    Boolean(options?.forceRefresh) ||
    (!recentlyAttempted && isLikelyTruncatedContent(item.contentHtml, item.contentMarkdown));

  if (!needsFullFetch && item.contentHtml) {
    const cleanCached = sanitizeReaderHtml(item.contentHtml, item.url);
    return {
      contentHtml: cleanCached,
      contentMarkdown: item.contentMarkdown || '',
      title: item.title,
      author: item.author ?? undefined,
      coverImageUrl: item.thumbnailUrl || extractCoverImageUrl(cleanCached, item.url),
      cached: true,
    };
  }

  if (!options?.forceRefresh && !options?.fetcher) {
    const existingFlight = inFlightExtractions.get(item.id);
    if (existingFlight) return existingFlight;
  }

  const work = runArticleExtraction(repo, item, options);
  if (!options?.fetcher) {
    inFlightExtractions.set(item.id, work);
    void work.finally(() => {
      if (inFlightExtractions.get(item.id) === work) {
        inFlightExtractions.delete(item.id);
      }
    });
  }
  return work;
}

async function runArticleExtraction(
  repo: FeedRepository,
  item: FeedItem,
  options?: { fetcher?: FeedFetcher; forceRefresh?: boolean },
): Promise<ReaderExtractionResult> {
  attemptedExtractionTimestamps.set(item.id, Date.now());
  let htmlToParse = '';
  let resolvedUrl = item.url;
  if (item.url) {
    try {
      const source = repo.getSource(item.sourceId);
      const bypassExtensions = Boolean(source?.bypassExtensions);
      if (!options?.fetcher && !bypassExtensions) {
        await ensureFeedExtensionsReady();
      }
      const fetched = await conditionalFetchText(item.url, {
        fetcher: options?.fetcher,
        bypassExtensions,
        timeoutMs: 8_000,
      });
      if (fetched.status === 200 && fetched.text) {
        htmlToParse = fetched.text;
        resolvedUrl = fetched.finalUrl || item.url;
      }
    } catch {
      // Fall back to RSS summary/contentHtml below
    }
  }

  if (!htmlToParse && item.contentHtml) {
    htmlToParse = item.contentHtml;
  }

  if (htmlToParse) {
    try {
      const mod = await import('defuddle/node');
      const parsed = await mod.Defuddle(htmlToParse, resolvedUrl || undefined, {
        separateMarkdown: true,
      });
      const cleanHtml = sanitizeReaderHtml(parsed.content || '', resolvedUrl);
      const markdown = (parsed.contentMarkdown || '').trim();
      const coverImageUrl =
        item.thumbnailUrl || extractCoverImageUrl(htmlToParse, resolvedUrl, parsed.image || null);

      if (cleanHtml.trim().length > 0 || markdown.length > 0) {
        repo.saveExtractedContent(
          item.id,
          cleanHtml,
          markdown || item.summary,
          coverImageUrl,
        );
        return {
          contentHtml: cleanHtml,
          contentMarkdown: markdown,
          title: parsed.title || item.title,
          author: parsed.author || item.author || undefined,
          coverImageUrl,
          cached: false,
        };
      }
    } catch {
      // Fallback safely to feed-provided HTML/summary if Defuddle cannot parse document
    }
  }

  const fallbackHtml = sanitizeReaderHtml(
    item.contentHtml ||
      (item.summary
        ? `<p>${item.summary.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c))}</p>`
        : ''),
    resolvedUrl,
  );
  const fallbackMd = item.contentMarkdown || item.summary || '';
  const fallbackCover = item.thumbnailUrl || extractCoverImageUrl(fallbackHtml, resolvedUrl);
  if (fallbackHtml) {
    repo.saveExtractedContent(item.id, fallbackHtml, fallbackMd, fallbackCover);
  }
  return {
    contentHtml: fallbackHtml,
    contentMarkdown: fallbackMd,
    title: item.title,
    author: item.author ?? undefined,
    coverImageUrl: fallbackCover,
    cached: false,
  };
}
