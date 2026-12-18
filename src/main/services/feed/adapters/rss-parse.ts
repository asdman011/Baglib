import type { FeedData, FeedEntry } from '@extractus/feed-extractor';
import { extractFromJson, extractFromXml } from '../../../lazy-libs';
import type { FeedMediaType } from '../../../../shared/feed';
import type { FeedItemInput } from '../feed-db';

// RSS/Atom/JSON Feed parsing with no Electron imports, so it also runs in the feed worker (KEY-608): parsing a
// refresh's feeds on the main process held every BagLib window for a few hundred milliseconds.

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

function collectCategoryStrings(value: unknown, out: string[]): void {
  if (!value) return;
  if (typeof value === 'string') {
    const clean = stripTags(value);
    if (clean) out.push(clean);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectCategoryStrings(item, out);
    return;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const candidates = [obj['@_term'], obj.term, obj['@_label'], obj.label, obj['#text'], obj.value];
    for (const cand of candidates) {
      if (typeof cand === 'string') {
        const clean = stripTags(cand);
        if (clean) out.push(clean);
      }
    }
  }
}

function extractCategories(rawEntry: Record<string, unknown>): string[] {
  const raw: string[] = [];
  collectCategoryStrings(rawEntry.category, raw);
  collectCategoryStrings(rawEntry.categories, raw);
  collectCategoryStrings(rawEntry['dc:subject'], raw);
  collectCategoryStrings(rawEntry.tags, raw);

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const tag of raw) {
    // Some feeds pack comma-separated tags inside one <category> or <dc:subject>
    const parts = tag.includes(',') || tag.includes('،') ? tag.split(/[,،]/u) : [tag];
    for (const part of parts) {
      const clean = part.trim();
      if (!clean || clean.length > 80) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(clean);
    }
  }
  return unique;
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
  const categories = extractCategories(rawEntry);
  if (categories.length > 0) {
    extras.categories = categories;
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

    const rawCategories = Array.isArray((entry as Record<string, unknown>).categories)
      ? ((entry as Record<string, unknown>).categories as unknown[]).filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : undefined;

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
      categories: rawCategories && rawCategories.length > 0 ? rawCategories : undefined,
    });
  }

  return { title: data.title, items };
}
