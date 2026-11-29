/**
 * Baglib — Full-Text Search Engine Contracts (KEY-140)
 *
 * Defines contracts for morphology-aware In-Book search and
 * library-wide SQLite FTS5 search across all indexed books.
 */

export interface InBookSearchQuery {
  query: string;
  caseSensitive?: boolean;
  matchWholeWord?: boolean;
  normalizeArabic?: boolean;
}

export interface InBookSearchMatch {
  id: string;
  pageNumber: number;
  locationCfiOrPage: string;
  chapterTitle?: string;
  preContext: string;
  matchText: string;
  postContext: string;
  fullSnippet: string;
  characterIndex: number;
}

export interface InBookSearchProgress {
  currentSection: number;
  totalSections: number;
  matchesCount: number;
  matches: InBookSearchMatch[];
  isComplete: boolean;
}

export interface InBookSearchOptions {
  caseSensitive?: boolean;
  matchWholeWord?: boolean;
  normalizeArabic?: boolean;
  contextRadius?: number;
  signal?: AbortSignal;
  onProgress?: (progress: InBookSearchProgress) => void;
}

export interface IndexedBookPage {
  pageNumber: number;
  locationCfiOrPage?: string;
  chapterTitle?: string;
  content: string;
}

export interface LibraryFtsQuery {
  query: string;
  bookId?: string;
  scope?: 'books' | 'lectures';
  workType?: 'book' | 'lecture';
  limit?: number;
  offset?: number;
  requestId?: string;
}

export interface LibraryFtsResult {
  bookId: string;
  bookTitle?: string;
  bookAuthor?: string;
  workType?: 'book' | 'lecture';
  pageNumber: number;
  locationCfiOrPage: string;
  chapterTitle?: string;
  content?: string;
  /** With <mark> round what was found; `parts` is the same for showing it. */
  snippet: string;
  parts?: import('../utils/fts-query').SnippetPart[];
  rank: number;
}

/** How much of the library's PDF text can be searched. */
export interface SearchIndexStatus {
  books: number; searchable: number; withoutText: number; waiting: number;
  all: boolean; running: boolean; left: number; title: string | null;
}
