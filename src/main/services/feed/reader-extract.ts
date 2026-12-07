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
  if (!trimmed || isScriptUrl(trimmed)) return null;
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

/** Video hosts whose players may stay in an article. Matched on the host name only, never anywhere in the URL. */
const SAFE_VIDEO_HOSTS = [
  'youtube.com', 'youtube-nocookie.com', 'youtu.be', 'vimeo.com', 'dailymotion.com', 'dai.ly', 'loom.com', 'ted.com',
  'streamable.com', 'wistia.com', 'wistia.net', 'brightcove.net', 'jwplayer.com', 'jwplatform.com', 'substack.com',
  'rumble.com', 'odysee.com', 'bitchute.com',
];

export function isSafeVideoEmbed(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return SAFE_VIDEO_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  } catch {
    return false;
  }
}

/**
 * Browsers drop tabs, newlines and other control characters inside URLs, so `java\tscript:` still runs.
 * Compare with those removed. Only plain raster images may use `data:`.
 */
function isScriptUrl(value: string): boolean {
  const compact = value.replace(/[\u0000- \u007f-\u009f]/g, '').toLowerCase();
  if (/^(javascript|vbscript|livescript):/.test(compact)) return true;
  return compact.startsWith('data:') && !/^data:image\/(png|jpe?g|gif|webp|avif|bmp)[;,]/.test(compact);
}

/** Attributes whose value the browser treats as an address. */
const URL_ATTRIBUTES = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'poster', 'background', 'data', 'cite', 'longdesc', 'ping']);
/** Attributes a player frame keeps; everything else (srcdoc, allow, name…) is dropped. */
const IFRAME_ATTRIBUTES = new Set(['src', 'title', 'width', 'height', 'allowfullscreen', 'loading', 'referrerpolicy']);

/**
 * Strip dangerous markup/scripts while keeping clean scholarly article structure,
 * resolving relative image/link/video URLs against `baseUrl`, and promoting lazy-loaded media.
 */
export function sanitizeReaderHtml(rawHtml: string, baseUrl?: string): string {
  if (!rawHtml) return '';
  const $ = cheerio.load(rawHtml, null, false);
  $(
    'script, style, object, embed, applet, form, input, button, textarea, select, noscript, meta, link, base, frame, frameset, template, svg, math, portal',
  ).remove();

  // Keep safe video iframes (YouTube, Vimeo, newsletters, etc.) and remove ad/tracker iframes
  $('iframe').each((_, el) => {
    const frame = $(el);
    const rawSrc = frame.attr('src') || frame.attr('data-src') || frame.attr('data-lazy-src');
    const resolved = resolveMaybeRelativeUrl(rawSrc, baseUrl);
    if (!resolved || !isSafeVideoEmbed(resolved)) {
      frame.remove();
      return;
    }
    // srcdoc would replace the player with markup that runs as BagLib itself, so keep only known attributes.
    for (const attr of Object.keys((el as unknown as { attribs?: Record<string, string> }).attribs ?? {})) {
      if (!IFRAME_ATTRIBUTES.has(attr.toLowerCase())) frame.removeAttr(attr);
    }
    frame.attr('src', resolved);
    frame.attr('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups');
    frame.attr('allowfullscreen', 'true');
    frame.attr('loading', 'lazy');
    frame.attr('referrerpolicy', 'no-referrer-when-downgrade');
    frame.removeAttr('data-src');
    frame.removeAttr('data-lazy-src');
    frame.removeAttr('style');
  });

  // Preserve <video> and <source> elements with resolved URLs
  $('video').each((_, el) => {
    const video = $(el);
    const poster = resolveMaybeRelativeUrl(video.attr('poster'), baseUrl);
    if (poster) video.attr('poster', poster);
    else video.removeAttr('poster');

    const directSrc = resolveMaybeRelativeUrl(video.attr('src') || video.attr('data-src'), baseUrl);
    if (directSrc) video.attr('src', directSrc);
    else video.removeAttr('src');

    let hasValidSource = Boolean(directSrc);
    video.find('source').each((__, srcEl) => {
      const source = $(srcEl);
      const resolvedSrc = resolveMaybeRelativeUrl(source.attr('src') || source.attr('data-src'), baseUrl);
      if (resolvedSrc) {
        source.attr('src', resolvedSrc);
        hasValidSource = true;
      } else {
        source.remove();
      }
    });

    if (!hasValidSource) {
      video.remove();
      return;
    }
    video.attr('controls', 'true');
    video.attr('playsinline', 'true');
    if (!video.attr('preload')) video.attr('preload', 'metadata');
    video.removeAttr('data-src');
    video.removeAttr('style');
  });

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
      // Inline styles go too: a fixed, full-window box could cover BagLib's own controls.
      if (lower.startsWith('on') || lower === 'style' || lower === 'srcdoc') {
        $(el).removeAttr(attr);
        continue;
      }
      if (URL_ATTRIBUTES.has(lower) && isScriptUrl(attribs[attr])) {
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
