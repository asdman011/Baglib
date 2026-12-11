import type { FeedItemInput } from '../feed-db';
import { conditionalFetchText, type FeedFetcher } from '../http-fetch';
import { parseFeedOffMain } from '../reader-extract';
import { parseFeedPayload } from './rss-parse';

export { parseFeedPayload };

export interface AdapterFetchResult {
  notModified: boolean;
  feedTitle?: string;
  items: FeedItemInput[];
  etag: string | null;
  lastModified: string | null;
  permanentRedirectUrl: string | null;
}

export async function fetchRssAdapter(
  feedUrl: string,
  options: { etag?: string | null; lastModified?: string | null; fetcher?: FeedFetcher; bypassExtensions?: boolean } = {},
): Promise<AdapterFetchResult> {
  const res = await conditionalFetchText(feedUrl, options);
  if (res.status === 304) {
    return {
      notModified: true,
      items: [],
      etag: options.etag ?? null,
      lastModified: options.lastModified ?? null,
      permanentRedirectUrl: res.permanentRedirectUrl,
    };
  }
  const parsed = await parseFeedOffMain(res.text, res.finalUrl, res.contentType);
  return {
    notModified: false,
    feedTitle: parsed.title,
    items: parsed.items,
    etag: res.etag,
    lastModified: res.lastModified,
    permanentRedirectUrl: res.permanentRedirectUrl,
  };
}
