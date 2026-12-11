import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { extractYouTubeVideoId, type FeedItem } from '../../../shared/feed';
import type { FeedRepository } from './feed-db';
import { conditionalFetchText, type FeedFetcher } from './http-fetch';
import { ensureFeedExtensionsReady } from '../browser/extension-loader';
import { extractCoverImageUrl, isLikelyTruncatedContent, sanitizeReaderHtml } from './reader-sanitize';

export { extractCoverImageUrl, isLikelyTruncatedContent, isSafeVideoEmbed, sanitizeReaderHtml } from './reader-sanitize';

export interface ReaderExtractionResult {
  contentHtml: string;
  contentMarkdown: string;
  title?: string;
  author?: string;
  coverImageUrl?: string | null;
  cached: boolean;
}

interface ReadableArticle {
  cleanHtml: string;
  markdown: string;
  title: string;
  author: string;
  coverImageUrl: string | null;
}

const READER_WORKER_TIMEOUT_MS = 20_000;
let readerWorker: Worker | null = null;
let readerSeq = 0;
const readerPending = new Map<number, { resolve: (v: ReadableArticle) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();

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
  worker.on('message', (reply: { id: number; ok: boolean; data?: ReadableArticle; error?: string }) => {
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
function extractReadable(html: string, url: string, thumbnailUrl: string | null): Promise<ReadableArticle> {
  const worker = getReaderWorker();
  if (!worker) return extractReadableHere(html, url, thumbnailUrl);
  const id = ++readerSeq;
  return new Promise<ReadableArticle>((resolve, reject) => {
    const timer = setTimeout(() => {
      readerPending.delete(id);
      reject(new Error('reader-extract-timeout'));
    }, READER_WORKER_TIMEOUT_MS);
    readerPending.set(id, { resolve, reject, timer });
    worker.postMessage({ id, html, url, thumbnailUrl });
  });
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
      const parsed = await extractReadable(htmlToParse, resolvedUrl, item.thumbnailUrl || null);
      const { cleanHtml, markdown, coverImageUrl } = parsed;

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
