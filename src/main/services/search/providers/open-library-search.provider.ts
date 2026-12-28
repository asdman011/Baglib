import type { OpenLibrarySearchDoc } from '../../../../shared/types/catalog-responses';
import { errorMessage } from '../../../../shared/errors';
/**
 * Baglib — Open Library Search Provider
 *
 * Implements ISearchProvider for querying Open Library's open search API.
 * Maps open bibliographic records, covers, and subjects into UnifiedSearchResult.
 */

import {
  ISearchProvider,
  SearchProviderId,
  UnifiedSearchQuery,
  UnifiedSearchResult,
} from '../../../../shared/types/search';
import { openLibraryClient } from '../../metadata/http-client';

export class OpenLibrarySearchProvider implements ISearchProvider {
  public readonly id: SearchProviderId = 'openlibrary';
  public readonly name = 'Open Library';
  public readonly nameAr = 'المكتبة المفتوحة (Open Library)';
  public readonly description = 'World catalog of millions of public book records and cover art';
  public readonly descriptionAr = 'فهرس عالمي مفتوح يضم ملايين سجلات الكتب وأغلفتها';
  public readonly icon = 'globe';
  public readonly supportsDownload = false;
  public readonly supportsFullText = false;

  private enabled = true;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public async search(query: UnifiedSearchQuery, signal?: AbortSignal): Promise<UnifiedSearchResult[]> {
    if (signal?.aborted) return [];

    const rawTerm = (query.query || '').trim();
    const title = (query.title || '').trim();
    const author = (query.author || '').trim();
    const isbn = (query.isbn || '').trim();

    if (!rawTerm && !title && !author && !isbn) {
      return [];
    }

    try {
      const params = new URLSearchParams();
      if (isbn) {
        const cleanIsbn = isbn.replace(/[^0-9X]/gi, '');
        if (cleanIsbn.length >= 10) {
          params.append('isbn', cleanIsbn);
        } else if (rawTerm) {
          params.append('q', rawTerm);
        }
      } else {
        if (title) params.append('title', title);
        if (author) params.append('author', author);
        if (rawTerm && !title) params.append('q', rawTerm);
      }

      // If no searchable parameter was added, do not call Open Library (avoids HTTP 422 Unprocessable Content)
      if (!params.has('isbn') && !params.has('title') && !params.has('author') && !params.has('q')) {
        return [];
      }

      const limit = Math.min(query.limit || 20, 50);
      params.append('limit', String(limit));
      params.append('fields', 'key,title,author_name,first_publish_year,cover_i,isbn,publisher,language');
      if (query.page && query.page > 1) {
        params.append('page', String(query.page));
      }

      const url = `/search.json?${params.toString()}`;
      const data = await openLibraryClient.getJson<{ docs?: OpenLibrarySearchDoc[] }>(
        url,
        signal ? { signal } : {}
      );

      if (signal?.aborted || !data?.docs || !Array.isArray(data.docs)) {
        return [];
      }

      const results: UnifiedSearchResult[] = [];

      for (const doc of data.docs) {
        const rawKey = doc.key ? String(doc.key).replace('/works/', '') : '';
        const id = `openlibrary:${rawKey || doc.cover_edition_key || Math.random().toString(36).slice(2, 9)}`;

        const authors: string[] = Array.isArray(doc.author_name)
          ? doc.author_name
          : typeof doc.author_name === 'string'
          ? [doc.author_name]
          : [];

        const isbns: string[] = Array.isArray(doc.isbn)
          ? doc.isbn
          : typeof doc.isbn === 'string'
          ? [doc.isbn]
          : [];

        const primaryIsbn = isbns[0];
        const publishYear = doc.first_publish_year || (Array.isArray(doc.publish_year) ? doc.publish_year[0] : undefined);

        let coverUrl: string | undefined;
        let thumbnailUrl: string | undefined;
        if (doc.cover_i) {
          coverUrl = `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`;
          thumbnailUrl = `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`;
        }

        results.push({
          id,
          providerId: 'openlibrary',
          providerName: this.name,
          title: doc.title || 'Untitled',
          author: authors.length > 0 ? authors.join(', ') : 'Unknown Author',
          authors: authors.length > 0 ? authors : undefined,
          publisher: Array.isArray(doc.publisher) ? doc.publisher[0] : doc.publisher,
          publishYear: typeof publishYear === 'number' ? publishYear : undefined,
          language: Array.isArray(doc.language) ? doc.language[0] : doc.language,
          isbn: primaryIsbn,
          coverUrl,
          thumbnailUrl,
          subjects: Array.isArray(doc.subject) ? doc.subject.slice(0, 6) : undefined,
          sourceUrl: doc.key ? `https://openlibrary.org${doc.key}` : undefined,
          score: 0.8,
        });
      }

      return results;
    } catch (err: unknown) {
      if (signal?.aborted) return [];
      if (String(errorMessage(err) || err).includes('422')) {
        return [];
      }
      console.warn('[baglib:openlibrary-search] Provider search error:', errorMessage(err) || err);
      throw err instanceof Error ? err : new Error(String(err));
    }
  }
}
