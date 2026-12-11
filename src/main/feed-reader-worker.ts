import { parentPort } from 'node:worker_threads';
import { extractCoverImageUrl, sanitizeReaderHtml } from './services/feed/reader-sanitize';
import { parseFeedPayload } from './services/feed/adapters/rss-parse';

/**
 * Clean Reader's article extraction (Defuddle over linkedom, then BagLib's HTML cleaning) runs here, off the main
 * process: on a long page it took a few hundred milliseconds, and every BagLib window froze meanwhile.
 */
export interface ReaderWorkerRequest {
  id: number;
  /**
   * `extract` runs Defuddle then cleans; `sanitize` only cleans HTML the feed already stored; `parse-feed` parses a
   * fetched RSS/Atom/JSON feed (`html` holds the feed text).
   */
  op?: 'extract' | 'sanitize' | 'parse-feed';
  contentType?: string;
  html: string;
  url: string;
  thumbnailUrl: string | null;
}

parentPort!.on('message', async (request: ReaderWorkerRequest) => {
  try {
    if (request.op === 'parse-feed') {
      parentPort!.postMessage({ id: request.id, ok: true, data: parseFeedPayload(request.html, request.url, request.contentType || '') });
      return;
    }
    if (request.op === 'sanitize') {
      const cleanHtml = sanitizeReaderHtml(request.html, request.url);
      parentPort!.postMessage({
        id: request.id,
        ok: true,
        data: { cleanHtml, markdown: '', title: '', author: '', coverImageUrl: request.thumbnailUrl || extractCoverImageUrl(cleanHtml, request.url) },
      });
      return;
    }
    const mod = await import('defuddle/node');
    const parsed = await mod.Defuddle(request.html, request.url || undefined, { separateMarkdown: true });
    parentPort!.postMessage({
      id: request.id,
      ok: true,
      data: {
        cleanHtml: sanitizeReaderHtml(parsed.content || '', request.url),
        markdown: (parsed.contentMarkdown || '').trim(),
        title: parsed.title || '',
        author: parsed.author || '',
        coverImageUrl: request.thumbnailUrl || extractCoverImageUrl(request.html, request.url, parsed.image || null),
      },
    });
  } catch (error) {
    parentPort!.postMessage({ id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});
