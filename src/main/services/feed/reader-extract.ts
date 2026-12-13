import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { extractYouTubeVideoId, type FeedItem } from '../../../shared/feed';
import type { FeedItemInput, FeedRepository } from './feed-db';
import { conditionalFetchText, type FeedFetcher } from './http-fetch';
import { ensureFeedExtensionsReady, waitAtMost } from '../browser/extension-loader';
import { extractCoverImageUrl, isLikelyTruncatedContent, sanitizeReaderHtml } from './reader-sanitize';
import { isListingOrHomeUrl, looksLikeListingHtml } from './listing-guard';

export { extractCoverImageUrl, isLikelyTruncatedContent, isSafeVideoEmbed, sanitizeReaderHtml } from './reader-sanitize';

export interface ReaderExtractionResult {
  contentHtml: string;
  contentMarkdown: string;
  title?: string;
  author?: string;
  coverImageUrl?: string | null;
  cached: boolean;
  /** The site could not be reached, so this is only the feed's own text; opening it again fetches the page. */
  partial?: boolean;
}

export interface ReadableArticle {
  cleanHtml: string;
  markdown: string;
  title: string;
  author: string;
  coverImageUrl: string | null;
}

const READER_WORKER_TIMEOUT_MS = 20_000;
let readerWorker: Worker | null = null;
let readerSeq = 0;
const readerPending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();

function failAllReaderRequests(error: Error): void {
  for (const [id, entry] of readerPending) {
    clearTimeout(entry.timer);
    entry.reject(error);
    readerPending.delete(id);
  }
  readerWorker = null;
}

function getReaderWorker(): Worker | null {
  if (readerWorker) return readerWorker;
  const file = path.join(__dirname, 'feed-reader-worker.js');
  if (!fs.existsSync(file)) return null;
  const worker = new Worker(file);
  worker.on('message', (reply: { id: number; ok: boolean; data?: unknown; error?: string }) => {
    const entry = readerPending.get(reply.id);
    if (!entry) return;
    readerPending.delete(reply.id);
    clearTimeout(entry.timer);
    if (reply.ok && reply.data) entry.resolve(reply.data);
    else entry.reject(new Error(reply.error || 'reader-extract-failed'));
  });
  worker.on('error', (error) => failAllReaderRequests(error instanceof Error ? error : new Error(String(error))));
  worker.on('exit', () => failAllReaderRequests(new Error('reader-worker-exited')));
  worker.unref();
  readerWorker = worker;
  return worker;
}

/** Same work as the worker, in this thread: used where the worker file is not built (unit tests). */
async function extractReadableHere(html: string, url: string, thumbnailUrl: string | null): Promise<ReadableArticle> {
  const mod = await import('defuddle/node');
  const parsed = await mod.Defuddle(html, url || undefined, { separateMarkdown: true });
  return {
    cleanHtml: sanitizeReaderHtml(parsed.content || '', url),
    markdown: (parsed.contentMarkdown || '').trim(),
    title: parsed.title || '',
    author: parsed.author || '',
    coverImageUrl: thumbnailUrl || extractCoverImageUrl(html, url, parsed.image || null),
  };
}

/** Turns a fetched page into Clean Reader's article, in the reader worker so BagLib does not freeze meanwhile. */
export function extractReadable(html: string, url: string, thumbnailUrl: string | null): Promise<ReadableArticle> {
  return askReaderWorker('extract', html, url, thumbnailUrl);
}

/** Cleans HTML the feed already stored (and finds its cover), also in the reader worker. */
async function sanitizeStored(html: string, url: string, thumbnailUrl: string | null): Promise<{ cleanHtml: string; coverImageUrl: string | null }> {
  if (!html) return { cleanHtml: '', coverImageUrl: thumbnailUrl };
  try {
    const result = await askReaderWorker('sanitize', html, url, thumbnailUrl);
    return { cleanHtml: result.cleanHtml, coverImageUrl: result.coverImageUrl ?? null };
  } catch {
    // Worker gone or timed out: clean here rather than show nothing.
    const cleanHtml = sanitizeReaderHtml(html, url);
    return { cleanHtml, coverImageUrl: thumbnailUrl || extractCoverImageUrl(cleanHtml, url) };
  }
}

function askReaderWorker(op: 'extract' | 'sanitize', html: string, url: string, thumbnailUrl: string | null): Promise<ReadableArticle> {
  if (!getReaderWorker()) {
    if (op === 'extract') return extractReadableHere(html, url, thumbnailUrl);
    const cleanHtml = sanitizeReaderHtml(html, url);
    return Promise.resolve({ cleanHtml, markdown: '', title: '', author: '', coverImageUrl: thumbnailUrl || extractCoverImageUrl(cleanHtml, url) });
  }
  return postToReaderWorker<ReadableArticle>({ op, html, url, thumbnailUrl });
}

function postToReaderWorker<T>(payload: Record<string, unknown>): Promise<T> {
  const worker = getReaderWorker();
  if (!worker) return Promise.reject(new Error('reader-worker-unavailable'));
  const id = ++readerSeq;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      readerPending.delete(id);
      reject(new Error('reader-extract-timeout'));
    }, READER_WORKER_TIMEOUT_MS);
    readerPending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
    worker.postMessage({ id, ...payload });
  });
}

/**
 * Parses a fetched RSS/Atom/JSON feed in the feed worker; on a refresh of several feeds this took a few hundred
 * milliseconds of the main process. Falls back to parsing here when the worker is missing (unit tests) or fails.
 */
export async function parseFeedOffMain(
  text: string,
  url: string,
  contentType: string,
): Promise<{ title?: string; items: FeedItemInput[] }> {
  if (getReaderWorker()) {
    try {
      return await postToReaderWorker<{ title?: string; items: FeedItemInput[] }>({ op: 'parse-feed', html: text, url, contentType });
    } catch {
      // parse below
    }
  }
  const { parseFeedPayload } = await import('./adapters/rss-parse');
  return parseFeedPayload(text, url, contentType);
}

/** Stops the reader worker (app shutdown). */
export function disposeReaderWorker(): void {
  const worker = readerWorker;
  failAllReaderRequests(new Error('reader-worker-disposed'));
  void worker?.terminate();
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
    const { cleanHtml: cleanExisting } = await sanitizeStored(
      item.contentHtml ||
        (item.summary
          ? `<p>${item.summary.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c))}</p>`
          : ''),
      item.url,
      null,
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
    const cached = await sanitizeStored(item.contentHtml, item.url, item.thumbnailUrl || null);
    return {
      contentHtml: cached.cleanHtml,
      contentMarkdown: item.contentMarkdown || '',
      title: item.title,
      author: item.author ?? undefined,
      coverImageUrl: cached.coverImageUrl,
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
  let htmlToParse = '';
  let fetchedPage = false;
  let fetchedAnswer = false;
  let resolvedUrl = item.url;
  if (item.url) {
    try {
      const source = repo.getSource(item.sourceId);
      const bypassExtensions = Boolean(source?.bypassExtensions);
      if (!options?.fetcher && !bypassExtensions) {
        await waitAtMost(ensureFeedExtensionsReady(), 3000);
      }
      // A cold first fetch (network and extensions just starting) can time out; try once more before falling back
      // to the feed's summary, so the first click shows the whole article (KEY-613).
      for (let attempt = 0; attempt < 2 && !htmlToParse; attempt += 1) {
        try {
          const fetched = await conditionalFetchText(item.url, {
            fetcher: options?.fetcher,
            bypassExtensions,
            timeoutMs: attempt === 0 ? 10_000 : 15_000,
          });
          if (fetched.status === 200 && fetched.text) {
            const finalUrl = fetched.finalUrl || item.url;
            // KEY-660: a removed article, consent wall or paywall that redirects to the homepage or a section is
            // not this article; keep the feed's own text instead of saving the front page.
            if (finalUrl !== item.url && isListingOrHomeUrl(finalUrl, source?.url) && !isListingOrHomeUrl(item.url, source?.url)) {
              fetchedAnswer = true;
              break;
            }
            htmlToParse = fetched.text;
            resolvedUrl = finalUrl;
            fetchedPage = true;
          } else if (fetched.status >= 400 && fetched.status < 500) {
            fetchedAnswer = true;
            break;
          }
        } catch {
          // network error or timeout: try again once
        }
      }
    } catch {
      // Fall back to RSS summary/contentHtml below
    }
  }

  // Only a real answer from the site counts as an attempt; after a timeout the next open tries again instead of
  // showing the summary for ten minutes.
  if (fetchedPage || fetchedAnswer) attemptedExtractionTimestamps.set(item.id, Date.now());
  else attemptedExtractionTimestamps.delete(item.id);

  if (!htmlToParse && item.contentHtml) {
    htmlToParse = item.contentHtml;
  }

  if (htmlToParse) {
    try {
      const parsed = await extractReadable(htmlToParse, resolvedUrl, item.thumbnailUrl || null);
      const { cleanHtml, markdown, coverImageUrl } = parsed;

      if ((cleanHtml.trim().length > 0 || markdown.length > 0) && !looksLikeListingHtml(cleanHtml)) {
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

  const fallback = await sanitizeStored(
    item.contentHtml ||
      (item.summary
        ? `<p>${item.summary.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c))}</p>`
        : ''),
    resolvedUrl,
    item.thumbnailUrl || null,
  ).catch(() => ({ cleanHtml: '', coverImageUrl: item.thumbnailUrl || null }));
  const fallbackHtml = fallback.cleanHtml;
  const fallbackMd = item.contentMarkdown || item.summary || '';
  const fallbackCover = fallback.coverImageUrl;
  if (fallbackHtml && (fetchedPage || fetchedAnswer)) {
    repo.saveExtractedContent(item.id, fallbackHtml, fallbackMd, fallbackCover);
  }
  return {
    contentHtml: fallbackHtml,
    contentMarkdown: fallbackMd,
    title: item.title,
    author: item.author ?? undefined,
    coverImageUrl: fallbackCover,
    cached: false,
    partial: !fetchedPage && !fetchedAnswer,
  };
}
