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

/** One path segment that only an article has: a long number, a date part, a file page or a word slug. */
function isArticleSegment(segment: string, index: number, all: string[]): boolean {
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

  const source = parseHttpUrl(sourceUrl);
  if (source && hostKey(source) === hostKey(parsed)) {
    const a = pathSegments(parsed).join('/');
    const b = pathSegments(source).join('/');
    if (a === b) return true;
  }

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
