import { extractFromJson, extractFromXml, type FeedData, type FeedEntry } from '@extractus/feed-extractor';
import type { FeedMediaType } from '../../../../shared/feed';
import type { FeedItemInput } from '../feed-db';
import { conditionalFetchText, type FeedFetcher } from '../http-fetch';

export interface AdapterFetchResult {
  notModified: boolean;
  feedTitle?: string;
  items: FeedItemInput[];
  etag: string | null;
  lastModified: string | null;
  permanentRedirectUrl: string | null;
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractEntryExtras(rawEntry: Record<string, unknown>): Record<string, unknown> {
  const extras: Record<string, unknown> = {};
  if (rawEntry.author && typeof rawEntry.author === 'object') {
    const a = rawEntry.author as Record<string, unknown>;
    if (typeof a.name === 'string') extras.author = a.name;
  } else if (typeof rawEntry.author === 'string') {
    extras.author = rawEntry.author;
  } else if (typeof rawEntry['dc:creator'] === 'string') {
    extras.author = rawEntry['dc:creator'];
  }

  if (typeof rawEntry['content:encoded'] === 'string') {
    extras.contentHtml = rawEntry['content:encoded'];
  } else if (rawEntry.content && typeof rawEntry.content === 'string') {
    extras.contentHtml = rawEntry.content;
  }

  const enclosure = rawEntry.enclosure as Record<string, unknown> | undefined;
  if (enclosure && typeof enclosure.url === 'string') {
    extras.enclosureUrl = enclosure.url;
    extras.enclosureType = typeof enclosure.type === 'string' ? enclosure.type : '';
  }

  const mediaGroup = rawEntry['media:group'] as Record<string, unknown> | undefined;
  const mediaThumb = (rawEntry['media:thumbnail'] || mediaGroup?.['media:thumbnail']) as Record<string, unknown> | undefined;
  if (mediaThumb && typeof mediaThumb['@_url'] === 'string') {
    extras.thumbnailUrl = mediaThumb['@_url'];
  } else if (mediaThumb && typeof mediaThumb.url === 'string') {
    extras.thumbnailUrl = mediaThumb.url;
  }
  const mediaContent = (rawEntry['media:content'] || mediaGroup?.['media:content']) as Record<string, unknown> | undefined;
  if (mediaContent && typeof mediaContent['@_url'] === 'string') {
    extras.mediaContentUrl = mediaContent['@_url'];
    extras.mediaContentType = typeof mediaContent['@_type'] === 'string' ? mediaContent['@_type'] : '';
  }

  if (typeof rawEntry['yt:videoId'] === 'string') {
    extras.ytVideoId = rawEntry['yt:videoId'];
  }
  return extras;
}

export function parseFeedPayload(bodyText: string, baseUrl: string, contentType = ''): { title?: string; items: FeedItemInput[] } {
  const trimmed = bodyText.trim();
  const isJson = contentType.includes('json') || trimmed.startsWith('{');

  const data: FeedData = isJson
    ? extractFromJson(trimmed, {
        normalization: true,
        useISODateFormat: true,
        descriptionMaxLen: 600,
        baseUrl,
        getExtraEntryFields: extractEntryExtras,
      })
    : extractFromXml(trimmed, {
        normalization: true,
        useISODateFormat: true,
        descriptionMaxLen: 600,
        baseUrl,
        getExtraEntryFields: extractEntryExtras,
      });

  const entries: FeedEntry[] = Array.isArray(data.entries) ? data.entries : [];
  const items: FeedItemInput[] = [];

  for (const entry of entries) {
    const link = typeof entry.link === 'string' && entry.link.trim() ? entry.link.trim() : baseUrl;
    const guid = (typeof entry.id === 'string' && entry.id.trim()) || link || entry.title || '';
    const title = stripTags(String(entry.title || 'Untitled'));
    if (!guid || !title) continue;

    const enclosureUrl = typeof entry.enclosureUrl === 'string' ? entry.enclosureUrl : null;
    const enclosureType = typeof entry.enclosureType === 'string' ? entry.enclosureType.toLowerCase() : '';
    const mediaContentUrl = typeof entry.mediaContentUrl === 'string' ? entry.mediaContentUrl : null;
    const mediaContentType = typeof entry.mediaContentType === 'string' ? entry.mediaContentType.toLowerCase() : '';
    const ytVideoId = typeof entry.ytVideoId === 'string' ? entry.ytVideoId : null;

    let mediaType: FeedMediaType = 'article';
    let mediaUrl: string | null = enclosureUrl || mediaContentUrl;

    if (ytVideoId || /youtube\.com|youtu\.be/i.test(link)) {
      mediaType = 'video';
      mediaUrl = link;
    } else if (enclosureType.includes('pdf') || /\.pdf(?:[?#]|$)/i.test(mediaUrl || '')) {
      mediaType = 'pdf_paper';
    } else if (enclosureType.startsWith('audio/') || mediaContentType.startsWith('audio/')) {
      mediaType = 'audio';
    } else if (enclosureType.startsWith('video/') || mediaContentType.startsWith('video/')) {
      mediaType = 'video';
    }

    let thumbnailUrl = typeof entry.thumbnailUrl === 'string' ? entry.thumbnailUrl : null;
    if (!thumbnailUrl && ytVideoId) {
      thumbnailUrl = `https://i.ytimg.com/vi/${ytVideoId}/hqdefault.jpg`;
    }
    if (!thumbnailUrl && enclosureUrl && enclosureType.startsWith('image/')) {
      thumbnailUrl = enclosureUrl;
    }

    const rawContentHtml = typeof entry.contentHtml === 'string' ? entry.contentHtml : null;
    const summary = stripTags(String(entry.description || rawContentHtml || '')).slice(0, 600);

    items.push({
      guid,
      title,
      author: typeof entry.author === 'string' ? entry.author.trim() : null,
      publishedAt: typeof entry.published === 'string' ? entry.published : null,
      url: link,
      summary,
      contentHtml: rawContentHtml,
      mediaUrl,
      mediaType,
      thumbnailUrl,
    });
  }

  return { title: data.title, items };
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
  const parsed = parseFeedPayload(res.text, res.finalUrl, res.contentType);
  return {
    notModified: false,
    feedTitle: parsed.title,
    items: parsed.items,
    etag: res.etag,
    lastModified: res.lastModified,
    permanentRedirectUrl: res.permanentRedirectUrl,
  };
}
