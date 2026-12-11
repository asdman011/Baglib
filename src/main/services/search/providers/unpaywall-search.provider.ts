import { errorMessage } from '../../../../shared/errors';
import type { ISearchProvider, SearchProviderId, UnifiedSearchQuery, UnifiedSearchResult } from '../../../../shared/types/search';
import { HttpClient } from '../../metadata/http-client';

/**
 * Open-access papers (Unpaywall data), KEY-617.
 *
 * Unpaywall retired its title search on 2026-09-18 and points to OpenAlex, which runs on the same database. This
 * provider searches OpenAlex for works that have a free legal copy and returns that copy as the download. No key is
 * used: OpenAlex then allows a small shared daily budget per network, which is ample for searches typed by a person.
 * Under heavy load OpenAlex briefly pauses searches without a key (HTTP 503); the client retries, then gives up quietly.
 */
interface OpenAlexWork {
  id?: string;
  doi?: string | null;
  display_name?: string | null;
  publication_year?: number | null;
  language?: string | null;
  authorships?: { author?: { display_name?: string | null } }[];
  primary_location?: { landing_page_url?: string | null; source?: { display_name?: string | null } | null } | null;
  best_oa_location?: { pdf_url?: string | null; landing_page_url?: string | null; license?: string | null; version?: string | null } | null;
  open_access?: { oa_url?: string | null } | null;
}

export class UnpaywallSearchProvider implements ISearchProvider {
  public readonly id: SearchProviderId = 'unpaywall';
  public readonly name = 'Unpaywall (open-access papers)';
  public readonly nameAr = 'Unpaywall (أوراق علمية مجانية)';
  public readonly description = 'Scholarly papers that have a free, legal copy, found through Unpaywall and OpenAlex';
  public readonly descriptionAr = 'أوراق علمية لها نسخة مجانية قانونية، يجدها Unpaywall وOpenAlex';
  public readonly icon = 'unlock';
  public readonly supportsDownload = true;
  public readonly supportsFullText = false;
  private enabled = true;
  private readonly client: HttpClient;

  constructor(client?: HttpClient) {
    this.client = client || new HttpClient({
      baseUrl: 'https://api.openalex.org',
      timeoutMs: 10000,
      requestsPerSecond: 5,
      maxRetries: 2,
      defaultHeaders: { 'User-Agent': 'BagLib-Desktop/1.0 (+https://github.com/asdman011/Baglib)' },
    });
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public async search(query: UnifiedSearchQuery, signal?: AbortSignal): Promise<UnifiedSearchResult[]> {
    if (signal?.aborted) return [];
    const term = [query.title, query.author, query.query].map((v) => (v || '').trim()).filter(Boolean).join(' ').trim();
    if (!term || query.isbn) return [];
    const limit = Math.min(Math.max(query.limit || 20, 1), 25);
    const page = query.page && query.page > 1 ? query.page : 1;
    const select = 'id,doi,display_name,publication_year,language,authorships,primary_location,best_oa_location,open_access';
    try {
      const data = await this.client.getJson<{ results?: OpenAlexWork[] }>(
        `/works?search=${encodeURIComponent(term)}&filter=is_oa:true&per_page=${limit}&page=${page}&select=${select}`,
        signal ? { signal } : {},
      );
      if (signal?.aborted || !Array.isArray(data?.results)) return [];
      return data.results.map((w, idx) => mapOpenAlexWork(w, idx)).filter((r): r is UnifiedSearchResult => Boolean(r));
    } catch (err: unknown) {
      if (signal?.aborted) return [];
      console.warn('[baglib:unpaywall-search] Provider search error:', errorMessage(err) || err);
      // Reported as failed (not as "no results"), so the hub can say the service is busy.
      throw err instanceof Error ? err : new Error(String(err));
    }
  }
}

export function mapOpenAlexWork(w: OpenAlexWork, idx = 0): UnifiedSearchResult | null {
  if (!w?.display_name) return null;
  const authors = (w.authorships || []).map((a) => a.author?.display_name || '').filter(Boolean).slice(0, 8);
  const pdf = w.best_oa_location?.pdf_url || null;
  const landing = w.best_oa_location?.landing_page_url || w.open_access?.oa_url || w.primary_location?.landing_page_url || w.doi || undefined;
  const workId = (w.id || '').replace(/^https?:\/\/openalex\.org\//u, '') || String(idx);
  return {
    id: `unpaywall:${workId}`,
    providerId: 'unpaywall',
    providerName: 'Unpaywall',
    title: w.display_name,
    author: authors.length ? authors.join(', ') : 'Unknown Author',
    authors: authors.length ? authors : undefined,
    publisher: w.primary_location?.source?.display_name || undefined,
    publishYear: w.publication_year || undefined,
    language: w.language || undefined,
    sourceUrl: landing || undefined,
    downloadUrl: pdf || undefined,
    availableFormats: pdf ? ['PDF'] : undefined,
    description: w.doi ? `DOI: ${w.doi.replace(/^https?:\/\/doi\.org\//u, '')}` : undefined,
    score: Math.max(0.5, 0.8 - idx * 0.01),
  };
}
