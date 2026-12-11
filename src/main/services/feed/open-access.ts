import { conditionalFetchText, type FeedFetcher } from './http-fetch';

/**
 * Unpaywall (KEY-617): finds a legal free copy of a paper from its DOI (https://unpaywall.org/products/api).
 * Unpaywall requires an email on each call and refuses example addresses; BagLib sends a fixed app address, never
 * the user's. Only free copies hosted by publishers or repositories (green/gold/hybrid/bronze) are returned.
 */
export const UNPAYWALL_EMAIL = 'baglib-app@users.noreply.github.com';
const DOI_PATTERN = /\b(10\.\d{4,9}\/[^\s"'<>]+)/iu;

export interface OpenAccessCopy {
  doi: string;
  title: string | null;
  pdfUrl: string | null;
  landingUrl: string | null;
  version: string | null;
  license: string | null;
  hostType: string | null;
}

/** The first DOI in a text or address, without trailing punctuation. */
export function extractDoi(text: string | null | undefined): string | null {
  if (!text) return null;
  let decoded = text;
  try {
    decoded = decodeURIComponent(text);
  } catch {
    decoded = text;
  }
  const match = DOI_PATTERN.exec(decoded);
  if (!match) return null;
  const doi = match[1].replace(/[).,;:\]}>]+$/u, '').replace(/\/(?:full|abstract|pdf|epdf|html)$/iu, '');
  return doi.length >= 7 ? doi.toLowerCase() : null;
}

/** A page's own DOI: scholarly meta tags first (citation_doi, dc.identifier, prism.doi), then doi.org links. */
export function findDoiInPage(html: string): string | null {
  const metaRe = /<meta\b[^>]*>/giu;
  let m: RegExpExecArray | null;
  while ((m = metaRe.exec(html))) {
    const tag = m[0];
    const name = /\b(?:name|property)\s*=\s*["']([^"']+)["']/iu.exec(tag)?.[1]?.toLowerCase();
    if (!name || !['citation_doi', 'dc.identifier', 'prism.doi', 'bepress_citation_doi', 'dc.identifier.doi'].includes(name)) continue;
    const doi = extractDoi(/\bcontent\s*=\s*["']([^"']+)["']/iu.exec(tag)?.[1]);
    if (doi) return doi;
  }
  const link = /https?:\/\/(?:dx\.)?doi\.org\/(10\.[^\s"'<>]+)/iu.exec(html);
  return link ? extractDoi(link[1]) : null;
}

const cache = new Map<string, { at: number; value: OpenAccessCopy | null }>();
const CACHE_MS = 6 * 60 * 60 * 1000;

/** Looks a DOI up on Unpaywall. Null when it has no free copy, is unknown, or Unpaywall can't be reached. */
export async function lookupOpenAccess(doi: string, options: { fetcher?: FeedFetcher } = {}): Promise<OpenAccessCopy | null> {
  const key = doi.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  let value: OpenAccessCopy | null = null;
  try {
    const res = await conditionalFetchText(
      `https://api.unpaywall.org/v2/${encodeURIComponent(key).replace(/%2F/gu, '/')}?email=${encodeURIComponent(UNPAYWALL_EMAIL)}`,
      { fetcher: options.fetcher, accept: 'application/json', timeoutMs: 12_000, bypassExtensions: true, allowHiddenBrowserFallback: false },
    );
    if (res.status === 200 && res.text) {
      const json = JSON.parse(res.text) as {
        is_oa?: boolean;
        title?: string;
        best_oa_location?: { url_for_pdf?: string | null; url?: string | null; url_for_landing_page?: string | null; version?: string | null; license?: string | null; host_type?: string | null } | null;
      };
      const best = json.best_oa_location;
      if (json.is_oa && best && (best.url_for_pdf || best.url || best.url_for_landing_page)) {
        value = {
          doi: key,
          title: json.title ?? null,
          pdfUrl: best.url_for_pdf || null,
          landingUrl: best.url_for_landing_page || best.url || null,
          version: best.version ?? null,
          license: best.license ?? null,
          hostType: best.host_type ?? null,
        };
      }
    }
  } catch {
    return null;
  }
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** DOI of a Feed item from its address, summary or content, or (when `fetchPage`) from its page's meta tags. */
export async function findDoiForItem(
  item: { url?: string | null; summary?: string | null; contentHtml?: string | null; mediaUrl?: string | null },
  options: { fetcher?: FeedFetcher; pageHtml?: string | null; fetchPage?: boolean } = {},
): Promise<string | null> {
  const direct = extractDoi(item.url) || extractDoi(item.mediaUrl) || (item.contentHtml ? findDoiInPage(item.contentHtml) : null) || extractDoi(item.summary);
  if (direct) return direct;
  let html = options.pageHtml ?? null;
  if (!html && options.fetchPage && item.url) {
    try {
      const page = await conditionalFetchText(item.url, { fetcher: options.fetcher, timeoutMs: 12_000, allowHiddenBrowserFallback: false });
      if (page.status === 200) html = page.text;
    } catch {
      html = null;
    }
  }
  return html ? findDoiInPage(html) : null;
}
