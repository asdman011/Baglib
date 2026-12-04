import * as cheerio from 'cheerio';
import type { FeedItem } from '../../../shared/feed';
import type { FeedRepository } from './feed-db';
import { conditionalFetchText, type FeedFetcher } from './http-fetch';

/** Strip dangerous markup/scripts while keeping clean scholarly article structure and math. */
export function sanitizeReaderHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  const $ = cheerio.load(rawHtml, null, false);
  $('script, style, object, embed, form, input, button, textarea, select, noscript, iframe').remove();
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

export interface ReaderExtractionResult {
  contentHtml: string;
  contentMarkdown: string;
  title?: string;
  author?: string;
  cached: boolean;
}

/**
 * Extracts distraction-free clean article HTML + Markdown via Obsidian's `defuddle/node` (`linkedom`)
 * and caches the result back into `baglib_feed.sqlite`.
 */
export async function extractArticleContent(
  repo: FeedRepository,
  item: FeedItem,
  options?: { fetcher?: FeedFetcher; forceRefresh?: boolean },
): Promise<ReaderExtractionResult> {
  if (!options?.forceRefresh && item.contentHtml && item.contentHtml.trim().length > 40) {
    return {
      contentHtml: sanitizeReaderHtml(item.contentHtml),
      contentMarkdown: item.contentMarkdown || '',
      title: item.title,
      author: item.author ?? undefined,
      cached: true,
    };
  }

  let htmlToParse = '';
  if (item.url) {
    try {
      const fetched = await conditionalFetchText(item.url, {
        fetcher: options?.fetcher,
        timeoutMs: 18000,
      });
      if (fetched.status === 200 && fetched.text) {
        htmlToParse = fetched.text;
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
      const parsed = await mod.Defuddle(htmlToParse, item.url || undefined, {
        separateMarkdown: true,
      });
      const cleanHtml = sanitizeReaderHtml(parsed.content || '');
      const markdown = (parsed.contentMarkdown || '').trim();
      if (cleanHtml.trim().length > 0 || markdown.length > 0) {
        repo.saveExtractedContent(item.id, cleanHtml, markdown || item.summary);
        return {
          contentHtml: cleanHtml,
          contentMarkdown: markdown,
          title: parsed.title || item.title,
          author: parsed.author || item.author || undefined,
          cached: false,
        };
      }
    } catch {
      // Fallback safely to feed-provided HTML/summary if Defuddle cannot parse document
    }
  }

  const fallbackHtml = sanitizeReaderHtml(
    item.contentHtml || (item.summary ? `<p>${item.summary.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c))}</p>` : ''),
  );
  const fallbackMd = item.contentMarkdown || item.summary || '';
  if (fallbackHtml) {
    repo.saveExtractedContent(item.id, fallbackHtml, fallbackMd);
  }
  return {
    contentHtml: fallbackHtml,
    contentMarkdown: fallbackMd,
    title: item.title,
    author: item.author ?? undefined,
    cached: false,
  };
}
