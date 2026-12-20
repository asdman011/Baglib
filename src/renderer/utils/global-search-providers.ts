/**
 * BagLib — Global Grouped Search Source Providers (KEY-581)
 *
 * Reuses BagLib's existing search engines (`searchSlashDatasets`, `searchCorpus`,
 * `searchLibraryFullText`, `searchSettings`, `searchAppCommands`, `manuscripts.search`,
 * `feed.listItems`) and adapts each into an independent parallel source for
 * `runGlobalGroupedSearch`.
 */

import {
  scoreMatchExactBeforeFolded,
  type GlobalSearchProviders,
  type GlobalSearchResult,
  type GlobalSearchSourceOutput,
} from '../../shared/global-search';
import { bookCfiTarget, bookStudyTarget, parseQuranTarget, studyLinkText, type StudyNote } from '../../shared/study-notes';
import { extractPassages } from '../../shared/passage-extract';
import { SURAH_NAMES_AR, SURAH_NAMES_EN } from '../../shared/quran-wird';
import type { KnowledgeItemDTO } from '../../shared/types/knowledge';
import type { LibraryFtsResult } from '../../shared/types/full-text-search';
import type { TranslationKey } from '../translations';
import { getLoadedLocale, translateLoaded } from '../locales/loader';
import { searchCorpus } from './corpus-lookup';
import { collectionKeys } from './sunnah-collections';
import { searchSlashDatasets, slashResultInsert, type SlashBook, type SlashResult } from './slash-search';
import { quotePassage } from './slash-material';
import { SETTINGS_GROUPS, searchSettings } from '../components/layout/settings-directory-model';
import { searchAppCommands } from '../components/layout/command-items';
import { isSearchScopeEnabledByAddons, type AddonEnabledMap } from '../../shared/addons';

export interface GlobalSearchProviderContext {
  lang: 'ar' | 'en';
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  books: SlashBook[];
  notes: StudyNote[];
  highlights?: KnowledgeItemDTO[];
  researchEditorAvailable: boolean;
  enabledAddons?: AddonEnabledMap;
}

const FETCH_LIMIT = 20;

/** Extracts plain text body from a markdown blockquote produced by `corpus-lookup` / `slash-search`. */
function extractPlainFromQuote(quote: string | undefined, fallback: string): string {
  if (!quote) return fallback;
  const lines = quote
    .split(/\r?\n/u)
    .map(line => line.replace(/^>\s?/u, '').trim())
    .filter(line => line && !/^—\s*/u.test(line) && !/^\[\[.+\]\]$/u.test(line));
  const joined = lines.join(' ').replace(/^[﴿«"]|[﴾»"]$/gu, '').trim();
  return joined || fallback;
}

function parsePageFromLocation(location?: string): number | undefined {
  if (!location) return undefined;
  const match = /(?:^|#|p=)(\d+)/u.exec(location);
  if (!match) return undefined;
  const n = Number(match[1]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function splitSunnahLabel(label: string): { collection: string; hadithNumber: string } {
  const match = /^(.+?)\s+(\S+)$/u.exec(label.trim());
  if (!match) return { collection: label.trim(), hadithNumber: '' };
  return { collection: match[1].trim(), hadithNumber: match[2].trim() };
}

function splitPoetryLabel(label: string): { poet?: string; title: string } {
  const parts = label.split(/\s+—\s+/u);
  if (parts.length >= 2) {
    return { poet: parts[0].trim(), title: parts.slice(1).join(' — ').trim() };
  }
  return { title: label.trim() };
}

export function createGlobalSearchProviders(ctx: GlobalSearchProviderContext): GlobalSearchProviders {
  const { lang, t, books, notes, highlights = [], researchEditorAvailable, enabledAddons } = ctx;
  const scopeOn = (scope: keyof GlobalSearchProviders) => isSearchScopeEnabledByAddons(scope, enabledAddons);
  const collectionLabel = (id: keyof typeof collectionKeys) => t(collectionKeys[id]);
  const corpusFn: NonNullable<Parameters<typeof searchSlashDatasets>[0]['searchCorpus']> = (
    kinds,
    query,
    options
  ) =>
    searchCorpus(kinds, query, collectionLabel, options?.limit ?? FETCH_LIMIT, 'hafs', {
      ...options,
      unsplitNotice: t('sunnahUnsplitNotice'),
    });

  const bookMap = new Map(books.map(b => [b.id, b]));

  const runSlash = (
    scope: Parameters<typeof searchSlashDatasets>[0]['scope'],
    query: string,
    requestId: string,
    stale: () => boolean,
    extra: Partial<Parameters<typeof searchSlashDatasets>[0]> = {}
  ): Promise<SlashResult[]> =>
    searchSlashDatasets({
      scope,
      query,
      notes,
      books,
      searchCorpus: corpusFn,
      lang,
      limit: FETCH_LIMIT,
      offset: 0,
      requestId,
      stale,
      minQueryLength: 2,
      ...extra,
    });

  return {
    library: async (query, { requestId, stale, limit = FETCH_LIMIT, offset = 0 }): Promise<GlobalSearchSourceOutput> => {
      const hits = await runSlash('books', query, requestId, stale, { includeContent: false, limit, offset });
      const items: GlobalSearchResult[] = hits.map((hit, i) => ({
        id: `library:${hit.target}:${offset + i}`,
        source: 'library',
        title: hit.label,
        snippet: '',
        meta: hit.material?.author || hit.snippet || undefined,
        target: hit.target,
        copyText: [hit.label, hit.material?.author].filter(Boolean).join(' — '),
        citation: {
          kind: 'book',
          title: hit.material?.title || hit.label,
          author: hit.material?.author,
        },
        insertText: slashResultInsert(hit),
        score: hit.score,
      }));
      return { items, totalCount: items.length, hasMore: items.length >= limit };
    },

    insideBooks: async (query, { requestId, stale, limit = FETCH_LIMIT, offset = 0 }): Promise<GlobalSearchSourceOutput> => {
      if (query.trim().length < 2) return { items: [] };
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (!api?.searchLibraryFullText) return { items: [] };
      const [raw, total] = await Promise.all([
        api.searchLibraryFullText(query, { scope: 'books', limit, offset, requestId }) as Promise<LibraryFtsResult[]>,
        // The exact number of pages only where it is shown: the "show all" view.
        limit > FETCH_LIMIT && offset === 0 && api.searchLibraryFullTextCount ? api.searchLibraryFullTextCount(query, { scope: 'books' }) : Promise.resolve(undefined),
      ]);
      if (stale() || !Array.isArray(raw)) return { items: [] };

      const items: GlobalSearchResult[] = [];
      for (let i = 0; i < raw.length; i++) {
        const hit = raw[i];
        if (!hit.bookTitle) continue;
        const book = bookMap.get(hit.bookId) ?? {
          id: hit.bookId,
          title: hit.bookTitle,
          author: hit.bookAuthor,
          workType: hit.workType,
        };
        if (['lecture', 'podcast', 'video'].includes(book.workType || '')) continue;
        const passages = extractPassages(hit.content || hit.snippet, query, { limit: 1 });
        const passage = (passages[0]?.text || hit.snippet || '').trim();
        const target = hit.locationCfiOrPage?.startsWith('epubcfi(')
          ? bookCfiTarget(book, hit.locationCfiOrPage)
          : bookStudyTarget(book, hit.pageNumber);
        const pageMeta = hit.pageNumber > 0 ? `${t('page')} ${hit.pageNumber}` : undefined;
        const label = pageMeta ? `${book.title} · ${hit.pageNumber}` : book.title;
        items.push({
          id: `insideBooks:${hit.bookId}:${hit.pageNumber}:${offset + i}`,
          source: 'insideBooks',
          title: book.title,
          snippet: (hit.content || passage || hit.snippet || '').trim(),
          meta: [book.author, pageMeta].filter(Boolean).join(' · ') || undefined,
          target,
          copyText: passage,
          citation: {
            kind: 'book',
            title: book.title,
            author: book.author,
            page: hit.pageNumber > 0 ? hit.pageNumber : undefined,
          },
          insertText: quotePassage(passage, target, label),
          score: 500 - (hit.rank || 0),
        });
      }
      return { items, totalCount: total ?? items.length, hasMore: raw.length >= limit };
    },

    quran: async (query, { requestId, stale, limit = FETCH_LIMIT, offset = 0 }): Promise<GlobalSearchSourceOutput> => {
      if (!scopeOn('quran')) return { items: [] };
      const hits = await runSlash('quran', query, requestId, stale, { limit, offset });
      const items: GlobalSearchResult[] = hits.map((hit, i) => {
        const parsed = parseQuranTarget(hit.target);
        const surah = parsed?.surah ?? 1;
        const from = parsed?.from ?? 1;
        const to = parsed?.to ?? from;
        const surahName = (lang === 'ar' ? SURAH_NAMES_AR : SURAH_NAMES_EN)[surah - 1] ?? '';
        const ref = from === to ? `${surah}:${from}` : `${surah}:${from}-${to}`;
        const displayTitle = surahName ? `${surahName} ${ref}` : hit.label;
        const ayahText = extractPlainFromQuote(hit.quote, hit.snippet);
        return {
          id: `quran:${hit.target}:${offset + i}`,
          source: 'quran',
          title: displayTitle,
          snippet: ayahText,
          target: hit.target,
          copyText: ayahText,
          citation: { kind: 'quran', surah, from, to },
          insertText: slashResultInsert(hit),
          score: hit.score,
        };
      });
      return { items, totalCount: items.length, hasMore: items.length >= limit };
    },

    sunnah: async (query, { requestId, stale, limit = FETCH_LIMIT, offset = 0 }): Promise<GlobalSearchSourceOutput> => {
      if (!scopeOn('sunnah')) return { items: [] };
      const hits = await runSlash('sunnah', query, requestId, stale, { limit, offset });
      const items: GlobalSearchResult[] = hits.map((hit, i) => {
        const { collection, hadithNumber } = splitSunnahLabel(hit.label);
        const hadithText = extractPlainFromQuote(hit.quote, hit.snippet);
        return {
          id: `sunnah:${hit.target}:${offset + i}`,
          source: 'sunnah',
          title: hit.label,
          snippet: hadithText,
          target: hit.target,
          copyText: hadithText,
          citation: { kind: 'sunnah', collection, hadithNumber },
          insertText: slashResultInsert(hit),
          score: hit.score,
        };
      });
      return { items, totalCount: items.length, hasMore: items.length >= limit };
    },

    poetry: async (query, { requestId, stale, limit = FETCH_LIMIT, offset = 0 }): Promise<GlobalSearchSourceOutput> => {
      if (!scopeOn('poetry')) return { items: [] };
      const hits = await runSlash('albayan', query, requestId, stale, { limit, offset });
      const items: GlobalSearchResult[] = hits.map((hit, i) => {
        const { poet, title } = splitPoetryLabel(hit.label);
        const verseText = extractPlainFromQuote(hit.quote, hit.snippet);
        return {
          id: `poetry:${hit.target}:${offset + i}`,
          source: 'poetry',
          title: title || hit.label,
          snippet: verseText,
          meta: poet,
          target: hit.target,
          copyText: verseText,
          citation: { kind: 'poetry', title: title || hit.label, poet },
          insertText: slashResultInsert(hit),
          score: hit.score,
        };
      });
      return { items, totalCount: items.length, hasMore: items.length >= limit };
    },

    dictionary: async (query, { requestId, stale, limit = FETCH_LIMIT, offset = 0 }): Promise<GlobalSearchSourceOutput> => {
      // These lookups have no paging: the first page holds everything they return.
      if (offset > 0) return { items: [] };
      const hits = await runSlash('dictionary', query, requestId, stale, { limit, offset });
      const items: GlobalSearchResult[] = hits.map((hit, i) => {
        const dictTitle = hit.groupLabel || t('slashScopeDictionary');
        const definition = extractPlainFromQuote(hit.quote, hit.snippet);
        return {
          id: `dictionary:${hit.target}:${offset + i}`,
          source: 'dictionary',
          title: hit.label,
          snippet: definition,
          meta: dictTitle,
          target: hit.target,
          copyText: definition,
          citation: { kind: 'dictionary', dictionary: dictTitle, headword: hit.label },
          insertText: slashResultInsert(hit),
          score: hit.score,
          actionPayload: { word: hit.label },
        };
      });
      return { items, totalCount: items.length };
    },

    notes: async (query, { requestId, stale, limit = FETCH_LIMIT, offset = 0 }): Promise<GlobalSearchSourceOutput> => {
      const noteHits = await runSlash('notes', query, requestId, stale, { limit, offset });
      if (stale()) return { items: [] };

      const seenIds = new Set<string>();
      const items: GlobalSearchResult[] = [];
      for (const hit of noteHits) {
        const noteId = hit.target.startsWith('note:') ? hit.target.slice(5) : hit.target;
        seenIds.add(noteId);
        const fullNote = notes.find(n => n.id === noteId);
        const fullText = (fullNote?.content || hit.snippet || hit.label).trim();
        items.push({
          id: `notes:${noteId}`,
          source: 'notes',
          title: hit.label || t('navNotes'),
          snippet: fullText,
          target: hit.target,
          copyText: fullText,
          citation: { kind: 'note', title: hit.label || t('navNotes') },
          insertText: slashResultInsert(hit),
          score: hit.score,
        });
      }

      // Include book highlights & quotes alongside notes
      for (const item of highlights) {
        if (stale()) return { items: [] };
        if (seenIds.has(item.id)) continue;
        if (item.knowledgeType !== 'highlight' && item.knowledgeType !== 'quote') continue;
        const body = [item.quotedText || '', item.noteContent || ''].filter(Boolean).join(' — ');
        const book = item.workId ? bookMap.get(item.workId) : undefined;
        const title = item.title || book?.title || t('navNotes');
        const ranked = scoreMatchExactBeforeFolded(query, title, body);
        if (!ranked.matched) continue;

        const page = parsePageFromLocation(item.location);
        const target = book ? bookStudyTarget(book, page) : `note:${item.id}`;
        const copyText = (item.quotedText || item.noteContent || title).trim();
        items.push({
          id: `notes:hl:${item.id}`,
          source: 'notes',
          title,
          snippet: body,
          meta: page ? `${t('page')} ${page}` : book?.author,
          target,
          copyText,
          citation: book
            ? { kind: 'book', title: book.title, author: book.author, page }
            : { kind: 'note', title },
          insertText: book
            ? quotePassage(copyText, target, page ? `${book.title} · ${page}` : book.title)
            : studyLinkText(target, title),
          score: ranked.score,
          exactMatch: ranked.exactMatch,
          wholeQueryMatch: ranked.wholeQueryMatch,
        });
      }

      // Notes come paged from the slash search; highlights are all in memory, so they join on the first page only.
      return { items: offset > 0 ? items.filter(item => !item.id.startsWith('notes:hl:')) : items, totalCount: items.length, hasMore: noteHits.length >= limit };
    },

    lectures: async (query, { requestId, stale, limit = FETCH_LIMIT, offset = 0 }): Promise<GlobalSearchSourceOutput> => {
      if (!scopeOn('lectures')) return { items: [] };
      const hits = await runSlash('lectures', query, requestId, stale, { limit, offset });
      const items: GlobalSearchResult[] = hits.map((hit, i) => {
        const plain = extractPlainFromQuote(hit.quote, hit.snippet);
        const parts = hit.label.split(' · ');
        const lectureTitle = parts[0] || hit.label;
        const timestamp = parts.length > 1 ? parts[parts.length - 1] : undefined;
        return {
          id: `lectures:${hit.target}:${offset + i}`,
          source: 'lectures',
          title: lectureTitle,
          snippet: plain,
          meta: timestamp || hit.material?.author,
          target: hit.target,
          copyText: plain || lectureTitle,
          citation: { kind: 'lecture', title: lectureTitle, timestamp },
          insertText: slashResultInsert(hit),
          score: hit.score,
        };
      });
      return { items, totalCount: items.length, hasMore: items.length >= limit };
    },

    people: async (query, { requestId, stale, limit = FETCH_LIMIT, offset = 0 }): Promise<GlobalSearchSourceOutput> => {
      // These lookups have no paging: the first page holds everything they return.
      if (offset > 0) return { items: [] };
      const hits = await runSlash('people', query, requestId, stale, { limit, offset });
      const items: GlobalSearchResult[] = hits.map((hit, i) => ({
        id: `people:${hit.target}:${offset + i}`,
        source: 'people',
        title: hit.label,
        snippet: hit.snippet,
        meta:
          hit.role === 'narrator'
            ? t('slashPersonNarrator')
            : hit.role === 'scholar'
              ? t('slashPersonScholar')
              : undefined,
        target: hit.target,
        copyText: [hit.label, hit.snippet].filter(Boolean).join(' — '),
        citation: { kind: 'person', name: hit.label, detail: hit.snippet || undefined },
        insertText: slashResultInsert(hit),
        score: hit.score,
      }));
      return { items, totalCount: items.length };
    },

    manuscripts: async (query, { stale, limit = FETCH_LIMIT, offset = 0 }): Promise<GlobalSearchSourceOutput> => {
      if (!scopeOn('manuscripts')) return { items: [] };
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (!api?.manuscripts?.search || query.trim().length < 2) return { items: [] };
      const docs = await api.manuscripts.search(query);
      if (stale() || !Array.isArray(docs)) return { items: [] };
      const items: GlobalSearchResult[] = docs.slice(offset, offset + limit).map(doc => {
        const fullText = (doc.plain_text || '').trim();
        return {
          id: `manuscripts:${doc.id}`,
          source: 'manuscripts',
          title: doc.title,
          snippet: fullText,
          target: `manuscript:${doc.id}`,
          copyText: fullText.slice(0, 600) || doc.title,
          citation: { kind: 'manuscript', title: doc.title },
          insertText: fullText ? `> ${fullText.slice(0, 220)}\n> — ${doc.title}` : doc.title,
          score: 100,
          actionPayload: { id: doc.id },
        };
      });
      return { items, totalCount: docs.length, hasMore: docs.length > offset + limit };
    },

    feed: async (query, { stale, limit = FETCH_LIMIT, offset = 0 }): Promise<GlobalSearchSourceOutput> => {
      if (!scopeOn('feed')) return { items: [] };
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (!api?.feed?.listItems || !/[\p{L}\p{N}]/u.test(query) || query.trim().length < 2) {
        return { items: [] };
      }
      const rows = await api.feed.listItems({ smartView: 'all', search: query, limit, offset });
      if (stale() || !Array.isArray(rows)) return { items: [] };
      const items: GlobalSearchResult[] = [];
      for (const row of rows) {
        const body = [row.summary || '', row.author || '', row.sourceTitle || ''].filter(Boolean).join(' ');
        const ranked = scoreMatchExactBeforeFolded(query, row.title, body);
        if (!ranked.matched) continue;
        const snippet = (row.summary || row.sourceTitle || '').trim();
        items.push({
          id: `feed:${row.id}`,
          source: 'feed',
          title: row.title,
          snippet,
          meta: [row.sourceTitle, row.author].filter(Boolean).join(' · ') || undefined,
          target: `feed:${row.id}`,
          copyText: snippet ? `${row.title}\n${snippet}` : row.title,
          citation: { kind: 'feed', title: row.title, sourceTitle: row.sourceTitle },
          insertText: row.url ? `[${row.title}](${row.url})` : row.title,
          score: ranked.score,
          exactMatch: ranked.exactMatch,
          wholeQueryMatch: ranked.wholeQueryMatch,
          actionPayload: { itemId: row.id, url: row.url, title: row.title },
        });
      }
      return { items, totalCount: items.length, hasMore: rows.length >= limit };
    },

    settings: async (query, { offset = 0 } = { requestId: '', stale: () => false }): Promise<GlobalSearchSourceOutput> => {
      if (offset > 0) return { items: [] };
      const entries = searchSettings(query, enabledAddons);
      const otherLang = lang === 'ar' ? 'en' : 'ar';
      const primaryDict = getLoadedLocale(lang);
      const otherDict = getLoadedLocale(otherLang);
      const items: GlobalSearchResult[] = entries.map(entry => {
        const label = primaryDict?.[entry.label] ?? translateLoaded(lang, entry.label);
        const altLabel = otherDict?.[entry.label] ?? '';
        const description = primaryDict?.[entry.description] ?? translateLoaded(lang, entry.description);
        const group = SETTINGS_GROUPS.find(g => g.id === entry.group);
        const groupLabel = group ? (primaryDict?.[group.label] ?? translateLoaded(lang, group.label)) : '';
        const extraBody = [
          description,
          otherDict?.[entry.description] ?? '',
          groupLabel,
          group ? (otherDict?.[group.label] ?? '') : '',
        ].join(' ');

        const primaryScore = scoreMatchExactBeforeFolded(query, label, extraBody);
        const altScore = altLabel ? scoreMatchExactBeforeFolded(query, altLabel, extraBody) : { matched: false, score: 0, exactMatch: false, wholeQueryMatch: false };
        const best = primaryScore.score >= altScore.score ? primaryScore : altScore;

        return {
          id: `settings:${entry.id}`,
          source: 'settings',
          title: label,
          snippet: description,
          meta: groupLabel || undefined,
          target: `setting:${entry.action}`,
          copyText: `${label} — ${description}`,
          citation: { kind: 'setting', label },
          score: best.score,
          exactMatch: best.exactMatch,
          wholeQueryMatch: best.wholeQueryMatch,
          actionPayload: { action: entry.action, entryId: entry.id },
        };
      });
      return { items, totalCount: items.length };
    },

    commands: async (query, { offset = 0 } = { requestId: '', stale: () => false }): Promise<GlobalSearchSourceOutput> => {
      if (offset > 0) return { items: [] };
      const matches = searchAppCommands(query, researchEditorAvailable, lang, enabledAddons);
      const items: GlobalSearchResult[] = matches.map(({ def, score, exactMatch, wholeQueryMatch }) => {
        const label = translateLoaded(lang, def.titleKey);
        const subtitle = translateLoaded(lang, def.subtitleKey);
        return {
          id: `commands:${def.id}`,
          source: 'commands',
          title: label,
          snippet: subtitle,
          meta: def.shortcut,
          target: `command:${def.id}`,
          copyText: label,
          citation: { kind: 'command', label },
          score,
          exactMatch,
          wholeQueryMatch,
          actionPayload: { commandId: def.id },
        };
      });
      return { items, totalCount: items.length };
    },
  };
}
