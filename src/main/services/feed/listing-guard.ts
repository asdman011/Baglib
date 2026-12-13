/**
 * KEY-660: keeps a site's homepage, section, tag or other listing page from being saved as a Feed article.
 * Shared by the sync (feed items), the reader extraction (an article that redirects to the homepage) and the
 * integrated browser's "Save page as article" (KEY-661). Pure functions, no I/O.
 */

/** Path segments that mark an index of many articles rather than one article. */
const LISTING_SEGMENTS = new Set([
  'tag', 'tags', 'topic', 'topics', 'category', 'categories', 'section', 'sections', 'subject', 'subjects',
  'where', 'author', 'authors', 'search', 'page', 'archive', 'archives', 'latest', 'live-news', 'program',
  'programmes', 'programs', 'index', 'home', 'feed', 'rss', 'sitemap',
]);

/** Query keys that identify a single article or video (?p=123, ?id=…, ?v=…). */
const ARTICLE_QUERY_KEYS = ['p', 'id', 'v', 'article', 'articleid', 'story', 'storyid', 'post'];

const SOUNDCLOUD_CHANNEL_TABS = new Set([
  'tracks', 'albums', 'sets', 'reposts', 'popular-tracks', 'likes', 'following', 'followers',
]);

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function parseHttpUrl(raw: string | null | undefined): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(String(raw).trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

function hostKey(url: URL): string {
  return url.hostname.toLowerCase().replace(/^(www|m|amp)\./, '');
}

function pathSegments(url: URL): string[] {
  return url.pathname
    .split('/')
    .map((s) => safeDecode(s).trim().toLowerCase())
    .filter(Boolean);
}

/** Last segment with a dot and a file extension (.mp3, .m4a, .mp4, .pdf, .epub, .html, etc.), excluding index pages. */
function hasFileExtension(segment: string): boolean {
  if (!/^[^.].*\.(?=.*[a-z])[a-z0-9]{2,8}$/.test(segment)) return false;
  return !/^(index|default)\.(html?|php|aspx?|shtml|jsp)$/.test(segment);
}

/**
 * Classifies URLs on known video/audio hosts.
 * Returns 'media' for individual videos/episodes/tracks, 'listing' for bare home/channel pages, or null for other hosts.
 */
function classifyMediaHostUrl(parsed: URL): 'media' | 'listing' | null {
  const host = hostKey(parsed);
  const segments = pathSegments(parsed);

  if (host === 'youtu.be') {
    return segments.length === 0 ? 'listing' : 'media';
  }

  if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
    const first = segments[0] ?? '';
    if (first === 'watch' && (Boolean(parsed.searchParams.get('v')) || segments.length >= 2)) return 'media';
    if ((first === 'shorts' || first === 'live' || first === 'embed') && segments.length >= 2) return 'media';
    return 'listing';
  }

  if (host === 'vimeo.com' || host.endsWith('.vimeo.com')) {
    if (segments.length === 0) return 'listing';
    const first = segments[0] ?? '';
    if ((first === 'channels' || first === 'user' || first === 'groups') && segments.length <= 2) return 'listing';
    if (segments.length === 1 && !/^\d+$/.test(first)) return 'listing';
    return 'media';
  }

  if (host === 'spotify.com' || host.endsWith('.spotify.com')) {
    if (segments.length === 0) return 'listing';
    const first = segments[0] ?? '';
    if (segments.length === 1) return 'listing';
    if (segments.length === 2 && (first === 'show' || first === 'artist' || first === 'user')) return 'listing';
    if (first === 'pod' && segments[1] === 'show' && segments.length <= 3) return 'listing';
    return 'media';
  }

  if (host === 'on.soundcloud.com') {
    return segments.length === 0 ? 'listing' : 'media';
  }

  if (host === 'soundcloud.com' || host.endsWith('.soundcloud.com')) {
    if (segments.length <= 1) return 'listing';
    if (segments.length === 2 && SOUNDCLOUD_CHANNEL_TABS.has(segments[1] ?? '')) return 'listing';
    return 'media';
  }

  if (host === 'podcasts.apple.com') {
    if (parsed.searchParams.get('i')) return 'media';
    if (segments.length <= 1) return 'listing';
    if (segments[0] === 'channel' || segments[1] === 'channel') return 'listing';
    if (segments.includes('browse') || segments.includes('charts')) return 'listing';
    return 'media';
  }

  return null;
}

/** One path segment that only an article has: a file extension, a long number, a date part, or a word slug. */
function isArticleSegment(segment: string, index: number, all: string[]): boolean {
  if (index === all.length - 1 && hasFileExtension(segment)) return true;
  if (/\d{4,}/.test(segment)) return true; // ids (2412345-…, 12345678) and years (/2026/12/13/)
  if (/^\d+$/.test(segment)) {
    // numeric item id (/articles/10, /essays/1), but not pagination (/page/2) or tag/category pages
    return index > 0 && !all.slice(0, index).some((s) => LISTING_SEGMENTS.has(s));
  }
  if (/\.(html?|php|aspx?|shtml)$/.test(segment) && !/^index\./.test(segment)) return true;
  if (segment.split('-').filter(Boolean).length >= 3) {
    // a word slug is an article unless it sits under a tag/topic/category segment
    return !all.slice(0, index).some((s) => LISTING_SEGMENTS.has(s));
  }
  // Opaque ids: BBC /news/articles/c0abc123xyz, /news/live/c1x2y3z4w5
  if (segment.length >= 8 && /^[a-z0-9_]+$/.test(segment) && /[a-z]/.test(segment) && /\d/.test(segment)) return true;
  return false;
}

function hasArticleSegmentInParsed(parsed: URL): boolean {
  for (const key of ARTICLE_QUERY_KEYS) {
    if (parsed.searchParams.get(key)) return true;
  }
  const segments = pathSegments(parsed);
  return segments.some((s, i, all) => isArticleSegment(s, i, all));
}

function isSameHost(a: URL, rawB: string | null | undefined): boolean {
  const b = parseHttpUrl(rawB);
  return Boolean(b && hostKey(a) === hostKey(b));
}

function isSamePathOnSameHost(a: URL, rawB: string | null | undefined): boolean {
  const b = parseHttpUrl(rawB);
  if (!b || hostKey(a) !== hostKey(b)) return false;
  return pathSegments(a).join('/') === pathSegments(b).join('/');
}

/** True when a source is a podcast or video source whose items should skip the URL listing check. */
export function isMediaSource(
  source: { sourceType?: string | null; categorySlug?: string | null } | null | undefined,
): boolean {
  if (!source) return false;
  if (source.sourceType === 'youtube_playlist') return true;
  const cat = (source.categorySlug || '').toLowerCase();
  return /\b(podcast|podcasts|audio|video|videos|youtube)\b/.test(cat);
}

/**
 * True when the link points at a homepage, a section, a tag/topic page or another listing, not at one article.
 * `sourceUrl` is the source's own site URL; a link equal to it is always a listing.
 */
export function isListingOrHomeUrl(url: string | null | undefined, sourceUrl?: string | null): boolean {
  const parsed = parseHttpUrl(url);
  if (!parsed) return false; // not a web link (e.g. a feed guid): nothing to judge

  for (const key of ARTICLE_QUERY_KEYS) {
    if (parsed.searchParams.get(key)) return false;
  }

  if (isSamePathOnSameHost(parsed, sourceUrl)) return true;

  const mediaHost = classifyMediaHostUrl(parsed);
  if (mediaHost === 'media') return false;
  if (mediaHost === 'listing') return true;

  const segments = pathSegments(parsed);
  if (segments.length === 0) return true; // the homepage itself

  if (segments.some((s, i, all) => isArticleSegment(s, i, all))) return false;

  // No article-looking part at all: a section ("/news/world", "/middle-east/") or a tag/topic index.
  if (segments.some((s) => LISTING_SEGMENTS.has(s))) return true;
  if (segments.length > 3) return false;
  const last = segments[segments.length - 1] as string;
  // Single words ("/news/world", "/sport", "/politics/") are sections; a two-word name is a section only at the
  // top level ("/middle-east/"), so a short blog slug like "/posts/hello-world" is still kept as an article.
  return !last.includes('-') || segments.length === 1;
}

function countMatches(html: string, re: RegExp): number {
  return (html.match(re) || []).length;
}

/**
 * Content check for a page that is a listing even though its link looked like an article (a redirect to the
 * homepage, a consent wall over the front page). Works on HTML: many headings and links, little body text.
 */
export function looksLikeListingHtml(html: string | null | undefined): boolean {
  if (!html) return false;
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ');
  const headings = countMatches(body, /<h[2-4]\b/gi);
  const links = countMatches(body, /<a\b[^>]*href=/gi);
  const articles = countMatches(body, /<article\b/gi);
  const paragraphText = (body.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || [])
    .map((p) => p.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((t) => t.length >= 80) // real sentences, not teaser captions
    .reduce((sum, t) => sum + t.length, 0);

  const cards = Math.max(headings, articles);
  if (cards < 6 || links < 12) return false;
  // An article has paragraphs of text around its headings; a listing has only short teasers per heading.
  return paragraphText / cards < 220;
}

/** Both checks together: the final page URL, the source's site and the page's HTML. */
export function isListingPage(input: { url: string; sourceUrl?: string | null; html?: string | null }): boolean {
  return isListingOrHomeUrl(input.url, input.sourceUrl) || looksLikeListingHtml(input.html);
}

/**
 * Sync-time guard for incoming feed items:
 * - Podcast/video sources and audio/video items skip the URL check entirely.
 * - Drops items whose URL is a listing/homepage/feed URL.
 * - Applies `looksLikeListingHtml` only when the item's URL is ALSO on the same host as the source and has no
 *   article-looking segment, so newsletters and digest articles with many short sections are kept.
 */
export function shouldDropSyncedItem(
  item: { url: string | null | undefined; contentHtml?: string | null; mediaType?: string | null },
  source: { url?: string | null; feedUrl?: string | null; sourceType?: string | null; categorySlug?: string | null },
): boolean {
  if (isMediaSource(source) || item.mediaType === 'audio' || item.mediaType === 'video') {
    return false;
  }

  if (isListingOrHomeUrl(item.url, source.url) || isListingOrHomeUrl(item.url, source.feedUrl)) {
    return true;
  }

  if (item.contentHtml) {
    const parsed = parseHttpUrl(item.url);
    if (
      parsed &&
      (isSameHost(parsed, source.url) || isSameHost(parsed, source.feedUrl)) &&
      !hasArticleSegmentInParsed(parsed) &&
      looksLikeListingHtml(item.contentHtml)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Conservative predicate for the one-time profile cleanup (`hideListingItemsOnce`):
 * Hides only items on the source's own host whose URL equals the source's homepage or feed URL,
 * or is a pure section path with no article segment. Never hides podcast/video sources or audio/video items.
 */
export function isCleanupListingItem(item: {
  url: string | null | undefined;
  mediaType?: string | null;
  sourceUrl?: string | null;
  sourceFeedUrl?: string | null;
  sourceType?: string | null;
  categorySlug?: string | null;
}): boolean {
  if (isMediaSource({ sourceType: item.sourceType, categorySlug: item.categorySlug })) return false;
  if (item.mediaType === 'audio' || item.mediaType === 'video') return false;

  const parsed = parseHttpUrl(item.url);
  if (!parsed) return false;

  if (!isSameHost(parsed, item.sourceUrl) && !isSameHost(parsed, item.sourceFeedUrl)) {
    return false;
  }

  for (const key of ARTICLE_QUERY_KEYS) {
    if (parsed.searchParams.get(key)) return false;
  }

  const segments = pathSegments(parsed);
  if (segments.length === 0) return true;
  if (isSamePathOnSameHost(parsed, item.sourceUrl) || isSamePathOnSameHost(parsed, item.sourceFeedUrl)) {
    return true;
  }

  const mediaHost = classifyMediaHostUrl(parsed);
  if (mediaHost === 'media') return false;
  if (hasArticleSegmentInParsed(parsed)) return false;

  return isListingOrHomeUrl(item.url, item.sourceUrl);
}
