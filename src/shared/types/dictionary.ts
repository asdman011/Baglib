/**
 * Baglib — Dictionary and Encyclopedia Domain Types (KEY-142)
 */

import type { EnglishToArabicWord } from '../english-to-arabic';

export type DictionaryFormat = 'mdict' | 'stardict' | 'bgl' | 'slob' | 'dictzip' | 'arabic-lexicons';

export interface DictionaryItem {
  id: string;
  title: string;
  format: DictionaryFormat;
  sourcePath: string;
  sourceLang?: string;
  targetLang?: string;
  entryCount: number;
  isEnabled: boolean;
  createdAt: string;
  /** A category id, or BIOGRAPHY_SCIENCE. Empty for a general dictionary. */
  science?: string;
  /** Attribution line (author & death date), populated for built-in/pack dictionaries. */
  attribution?: string;
}

/** KEY-233: a book in the user's own Shamela library that can become a dictionary. */
export interface ShamelaBook {
  id: string;
  title: string;
  author: string;
  category: string;
  headings: number;
  kind: 'biography' | 'lexicon' | 'other';
}
export interface ShamelaLibrary { folder: string; books: ShamelaBook[]; authors: boolean }
export interface ShamelaImportProgress { current: number; total: number; title: string; done: boolean }
export interface ShamelaImportResult { added: { title: string; entries: number }[]; failed: string[] }

export interface DictionaryRootFamilyMember {
  id: number;
  word: string;
  isRoot: boolean;
}

export interface DictionaryRootFamily {
  dictId: string;
  rootId: number | null;
  rootWord: string | null;
  members: DictionaryRootFamilyMember[];
}

export interface ArabicLexiconsImportProgress {
  stage: 'reading' | 'unzipping' | 'validating' | 'indexing' | 'done';
  current?: number;
  total?: number;
  dictId?: string;
}

/** A dictionary of people, consulted alongside any science. */
export const BIOGRAPHY_SCIENCE = 'biography';

export interface HeadwordRecord {
  id?: number;
  dictId: string;
  headword: string;
  normalizedHeadword: string;
  offset?: number;
  size?: number;
  snippet?: string;
}

export interface DictionaryLookupCandidate {
  token: string;
  type: 'exact' | 'normalized' | 'stripped_diacritics' | 'stem' | 'arabic_root' | 'lemma';
  weight: number;
}

export interface DictionaryEntryMatch {
  dictId: string;
  dictTitle: string;
  dictFormat: DictionaryFormat;
  headword: string;
  matchedCandidate: string;
  definitionHtml: string;
  definitionText: string;
  audioUrl?: string;
  alternates?: string[];
  attribution?: string;
  entryId?: number;
  rootFamily?: DictionaryRootFamily;
  science?: string;
}

export interface WikipediaSummaryCard {
  title: string;
  displayTitle: string;
  extract: string;
  extractHtml?: string;
  description?: string;
  thumbnailUrl?: string;
  articleUrl: string;
  lang: string;
  dir: 'rtl' | 'ltr';
}

export interface AggregateDictionaryLookupResult {
  query: string;
  candidates: DictionaryLookupCandidate[];
  entries: DictionaryEntryMatch[];
  wikipedia?: WikipediaSummaryCard | null;
  /** SEA-08: for an English word, the Arabic words that mean it, from the Arabic–English dictionary. */
  arabicWords?: EnglishToArabicWord[];
  durationMs: number;
}

export interface ImportDictionaryOptions {
  sourcePath: string;
  title?: string;
  sourceLang?: string;
  targetLang?: string;
  companionFiles?: string[];
}

export interface WikipediaSearchArticle {
  title: string;
  summary: string;
  url: string;
  lang: 'ar' | 'en';
}

export type WikipediaSearchResult =
  | { ok: true; lang: 'ar' | 'en'; items: WikipediaSearchArticle[] }
  | { ok: false; error: 'offline' | 'invalid-request' | 'failed'; lang: 'ar' | 'en'; items: [] };

/** What BagLib knows of a person whose link was pressed (KEY-868). */
export interface PersonDetail {
  name: string;
  role: 'scholar' | 'narrator';
  /** Years, or what the card says, in the order of the card. */
  lines: { label?: string; text: string }[];
  /** The person's works in the library. */
  works: string[];
}

export interface PersonSearchItem {
  id: string;
  target: string;
  name: string;
  role: 'scholar' | 'narrator';
  detail?: string;
}
