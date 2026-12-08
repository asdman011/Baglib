/**
 * BagLib — Global Grouped Search (KEY-581)
 *
 * Pure shared logic for multi-source grouped search:
 * - Parallel streaming search coordination with stale-query cancellation
 * - Empty-group & failed-source omission
 * - Exact-before-folded Arabic & multilingual ranking (preserving ة/ه & hamza precedence)
 * - Snippet highlighting with Arabic diacritic preservation
 * - Localized citation formatting for Copy with Citation
 * - Strict IPC action validation for the standalone search window (?widget=search)
 */

import { SURAH_NAMES_AR, SURAH_NAMES_EN } from './quran-wird';
import { foldForSearch, foldWithMap, ftsSnippet, parseFtsQuery, type SnippetPart } from './utils/fts-query';
import { stripArabicDiacritics } from './utils/text-normalizer';

export type GlobalSearchSourceId =
  | 'library'
  | 'insideBooks'
  | 'quran'
  | 'sunnah'
  | 'poetry'
  | 'dictionary'
  | 'notes'
  | 'lectures'
  | 'people'
  | 'manuscripts'
  | 'feed'
  | 'settings'
  | 'commands';

export const GLOBAL_SEARCH_BASE_ORDER: readonly GlobalSearchSourceId[] = [
  'library',
  'insideBooks',
  'quran',
  'sunnah',
  'poetry',
  'dictionary',
  'notes',
  'lectures',
  'people',
  'manuscripts',
  'feed',
  'settings',
  'commands',
] as const;

export const GLOBAL_SEARCH_PREVIEW_LIMIT = 4;

export type GlobalSearchCitation =
  | { kind: 'quran'; surah: number; from: number; to?: number }
  | { kind: 'sunnah'; collection: string; hadithNumber: string | number }
  | { kind: 'book'; title: string; author?: string; page?: number }
  | { kind: 'poetry'; title: string; poet?: string }
  | { kind: 'dictionary'; dictionary: string; headword: string }
  | { kind: 'note'; title: string }
  | { kind: 'lecture'; title: string; timestamp?: string }
  | { kind: 'manuscript'; title: string }
  | { kind: 'feed'; title: string; sourceTitle?: string }
  | { kind: 'person'; name: string; detail?: string }
  | { kind: 'setting'; label: string }
  | { kind: 'command'; label: string };

export interface GlobalSearchResult {
  id: string;
  source: GlobalSearchSourceId;
  title: string;
  snippet: string;
  meta?: string;
  target: string;
  copyText: string;
  citation?: GlobalSearchCitation;
  insertText?: string;
  score: number;
  exactMatch?: boolean;
  wholeQueryMatch?: boolean;
  actionPayload?: Record<string, string | number | boolean | undefined>;
}

export interface GlobalSearchGroup {
  source: GlobalSearchSourceId;
  items: GlobalSearchResult[];
  totalCount: number;
  hasMore?: boolean;
}

export type GlobalSearchMainAction =
  | { type: 'open-target'; target: string; title?: string }
  | { type: 'open-setting'; action: string }
  | { type: 'run-command'; commandId: string }
  | { type: 'open-manuscript'; id: string }
  | { type: 'open-dictionary'; word: string }
  | { type: 'open-feed'; itemId: string; url?: string; title?: string }
  | { type: 'insert-note'; text: string }
  | { type: 'show-all'; source: GlobalSearchSourceId; query: string };

export interface GlobalSearchSourceOutput {
  items: GlobalSearchResult[];
  totalCount?: number;
  hasMore?: boolean;
}

export type GlobalSearchSourceFn = (
  query: string,
  context: { requestId: string; stale: () => boolean }
) => Promise<GlobalSearchResult[] | GlobalSearchSourceOutput>;

export type GlobalSearchProviders = Partial<Record<GlobalSearchSourceId, GlobalSearchSourceFn>>;

export interface GlobalSearchRunOptions {
  requestId: string;
  stale: () => boolean;
  onUpdate: (groups: GlobalSearchGroup[], pending: GlobalSearchSourceId[]) => void;
  onSourceError?: (source: GlobalSearchSourceId, error: unknown) => void;
}

/**
 * Strips Arabic diacritics and tatweel, lowercases Latin, and collapses whitespace
 * WITHOUT folding orthographic letters (preserves ة vs ه, أ/إ/آ vs ا, ى vs ي, ؤ vs و, ئ vs ي).
 */
export function strictNormalizeForRanking(text: string): string {
  if (!text) return '';
  return stripArabicDiacritics(text)
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim();
}

export interface ExactFoldedScore {
  matched: boolean;
  exactMatch: boolean;
  wholeQueryMatch: boolean;
  score: number;
}

/**
 * Scores a candidate against a search query so exact (unfolded) matches ALWAYS outrank
 * folded matches (such as ة→ه, أ→ا, ى→ي).
 */
export function scoreMatchExactBeforeFolded(
  query: string,
  title: string,
  body = ''
): ExactFoldedScore {
  const strictQuery = strictNormalizeForRanking(query);
  const foldedQuery = foldForSearch(query).replace(/\s+/gu, ' ').trim();
  if (!strictQuery && !foldedQuery) {
    return { matched: false, exactMatch: false, wholeQueryMatch: false, score: 0 };
  }

  const strictTitle = strictNormalizeForRanking(title);
  const strictBody = strictNormalizeForRanking(body);
  const foldedTitle = foldForSearch(title).replace(/\s+/gu, ' ').trim();
  const foldedBody = foldForSearch(body).replace(/\s+/gu, ' ').trim();

  const strictTokens = strictQuery.split(/\s+/u).filter(Boolean);
  const foldedTokens = foldedQuery.split(/\s+/u).filter(Boolean);

  // Tier 1: Whole-query strict match on title
  if (strictTitle === strictQuery) {
    return { matched: true, exactMatch: true, wholeQueryMatch: true, score: 4000 };
  }

  // Tier 2: Whole-query folded match on title (still exact whole-query, e.g. settings/commands)
  if (foldedTitle === foldedQuery && foldedQuery.length > 0) {
    return { matched: true, exactMatch: false, wholeQueryMatch: true, score: 2600 };
  }

  // Check strict (unfolded) matches in title or body
  const strictTitleStarts = strictQuery.length > 0 && strictTitle.startsWith(strictQuery);
  const strictTitleIncludes = strictQuery.length > 0 && strictTitle.includes(strictQuery);
  const strictBodyIncludes = strictQuery.length > 0 && strictBody.includes(strictQuery);
  const strictAllInTitle = strictTokens.length > 0 && strictTokens.every(tok => strictTitle.includes(tok));
  const strictAllInCombined =
    strictTokens.length > 0 && strictTokens.every(tok => strictTitle.includes(tok) || strictBody.includes(tok));

  if (strictTitleStarts) {
    const wholeWord = strictTitle.length === strictQuery.length || /^[\s.,:;!?()[\]{}،؛\-–—]/u.test(strictTitle.slice(strictQuery.length));
    return { matched: true, exactMatch: true, wholeQueryMatch: wholeWord, score: 3400 };
  }
  if (strictTitleIncludes) {
    return { matched: true, exactMatch: true, wholeQueryMatch: false, score: 3100 };
  }
  if (strictAllInTitle) {
    return { matched: true, exactMatch: true, wholeQueryMatch: false, score: 2900 };
  }
  if (strictBodyIncludes) {
    return { matched: true, exactMatch: true, wholeQueryMatch: false, score: 2400 };
  }
  if (strictAllInCombined) {
    return { matched: true, exactMatch: true, wholeQueryMatch: false, score: 2100 };
  }

  // Folded matches (always strictly below any strict/unfolded match tier: < 2000)
  const foldedTitleStarts = foldedQuery.length > 0 && foldedTitle.startsWith(foldedQuery);
  const foldedTitleIncludes = foldedQuery.length > 0 && foldedTitle.includes(foldedQuery);
  const foldedBodyIncludes = foldedQuery.length > 0 && foldedBody.includes(foldedQuery);
  const foldedAllInTitle = foldedTokens.length > 0 && foldedTokens.every(tok => foldedTitle.includes(tok));
  const foldedAllInCombined =
    foldedTokens.length > 0 && foldedTokens.every(tok => foldedTitle.includes(tok) || foldedBody.includes(tok));

  if (foldedTitleStarts) {
    return { matched: true, exactMatch: false, wholeQueryMatch: false, score: 1500 };
  }
  if (foldedTitleIncludes) {
    return { matched: true, exactMatch: false, wholeQueryMatch: false, score: 1300 };
  }
  if (foldedAllInTitle) {
    return { matched: true, exactMatch: false, wholeQueryMatch: false, score: 1100 };
  }
  if (foldedBodyIncludes) {
    return { matched: true, exactMatch: false, wholeQueryMatch: false, score: 900 };
  }
  if (foldedAllInCombined) {
    return { matched: true, exactMatch: false, wholeQueryMatch: false, score: 700 };
  }

  // Check Arabic particle/prefix forms via parseFtsQuery
  const ftsTerms = parseFtsQuery(query);
  if (ftsTerms.length > 0) {
    const combinedFolded = `${foldedTitle} ${foldedBody}`;
    const allParticleMatch = ftsTerms.every(term =>
      term.forms.some(form => combinedFolded.includes(form.join(' ')))
    );
    if (allParticleMatch) {
      return { matched: true, exactMatch: false, wholeQueryMatch: false, score: 500 };
    }
  }

  return { matched: false, exactMatch: false, wholeQueryMatch: false, score: 0 };
}

/**
 * Re-ranks results within a single group so exact (unfolded) matches ALWAYS come before
 * folded-only matches (e.g., ة vs ه), preserving each source's internal score within the same tier.
 */
export function rerankExactBeforeFolded(
  items: readonly GlobalSearchResult[],
  query: string
): GlobalSearchResult[] {
  const trimmed = query.trim();
  if (!trimmed || items.length <= 1) return [...items];

  const decorated = items.map((item, idx) => {
    const ranked = scoreMatchExactBeforeFolded(trimmed, item.title, `${item.snippet} ${item.copyText}`);
    const exactMatch = item.exactMatch ?? ranked.exactMatch;
    const wholeQueryMatch = item.wholeQueryMatch ?? ranked.wholeQueryMatch;
    return {
      item: { ...item, exactMatch, wholeQueryMatch },
      exactTier: exactMatch ? 1 : 0,
      wholeTier: wholeQueryMatch ? 1 : 0,
      combinedScore: ranked.score + item.score,
      idx,
    };
  });

  decorated.sort((a, b) => {
    if (b.exactTier !== a.exactTier) return b.exactTier - a.exactTier;
    if (b.wholeTier !== a.wholeTier) return b.wholeTier - a.wholeTier;
    if (b.combinedScore !== a.combinedScore) return b.combinedScore - a.combinedScore;
    return a.idx - b.idx;
  });

  return decorated.map(entry => entry.item);
}

/**
 * Highlights matched query terms inside a text snippet while preserving original Arabic diacritics.
 * Uses `ftsSnippet` first (word/particle-aware) and falls back to folded substring matching
 * for partial/prefix queries (e.g., "the" matching "Theme").
 */
export function highlightSnippetParts(
  content: string,
  query: string,
  radius = 75
): SnippetPart[] {
  if (!content) return [];
  const trimmed = query.trim();
  if (!trimmed) return [{ text: content.replace(/\s+/gu, ' ').trim(), hit: false }];

  const terms = parseFtsQuery(trimmed);
  if (terms.length > 0) {
    const parts = ftsSnippet(content, terms, radius);
    if (parts.some(p => p.hit)) return parts;
  }

  // Substring fallback using foldWithMap so prefix/partial matches highlight with diacritics intact
  const { folded, map } = foldWithMap(content);
  const tokens = foldForSearch(trimmed)
    .split(/\s+/u)
    .map(t => t.trim())
    .filter(Boolean);
  if (!tokens.length || !folded) {
    const clean = content.replace(/\s+/gu, ' ').trim();
    return [{ text: clean.length > radius * 2 ? `${clean.slice(0, radius * 2)}…` : clean, hit: false }];
  }

  const spans: Array<{ start: number; end: number }> = [];
  for (const token of tokens) {
    let fromIdx = 0;
    while (fromIdx < folded.length) {
      const idx = folded.indexOf(token, fromIdx);
      if (idx === -1) break;
      spans.push({ start: idx, end: idx + token.length });
      fromIdx = idx + token.length;
      if (spans.length > 100) break;
    }
  }

  if (!spans.length) {
    const clean = content.replace(/\s+/gu, ' ').trim();
    return [{ text: clean.length > radius * 2 ? `${clean.slice(0, radius * 2)}…` : clean, hit: false }];
  }

  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span.start <= last.end) {
      last.end = Math.max(last.end, span.end);
    } else {
      merged.push({ ...span });
    }
  }

  const rawIndex = (at: number) => (at < map.length ? map[at] : content.length);
  const rawEnd = (end: number) => {
    let at = rawIndex(end - 1) + 1;
    while (at < content.length && /[\p{M}ـ]/u.test(content[at])) at++;
    return at;
  };

  const firstRaw = rawIndex(merged[0].start);
  const winStart = Math.max(0, firstRaw - radius);
  const winEnd = Math.min(content.length, firstRaw + radius * 2.5);
  const tidy = (s: string) => s.replace(/\s+/gu, ' ');

  const parts: SnippetPart[] = [];
  if (winStart > 0) parts.push({ text: '…', hit: false });
  let cursor = winStart;
  for (const span of merged) {
    const s = rawIndex(span.start);
    const e = rawEnd(span.end);
    if (s < cursor || e > winEnd) continue;
    if (s > cursor) parts.push({ text: tidy(content.slice(cursor, s)), hit: false });
    parts.push({ text: tidy(content.slice(s, e)), hit: true });
    cursor = e;
  }
  if (cursor < winEnd) parts.push({ text: tidy(content.slice(cursor, winEnd)), hit: false });
  if (winEnd < content.length) parts.push({ text: '…', hit: false });
  return parts;
}

/**
 * Orders non-empty groups in the fixed base order, omitting all empty groups.
 * Exact-match-heavy groups (`settings` and `commands`) are promoted to the top
 * when they have a whole-query match.
 */
export function orderGlobalSearchGroups(
  groupMap: ReadonlyMap<GlobalSearchSourceId, GlobalSearchGroup>,
  query: string
): GlobalSearchGroup[] {
  const nonEmpty: GlobalSearchGroup[] = [];
  for (const source of GLOBAL_SEARCH_BASE_ORDER) {
    const group = groupMap.get(source);
    if (group && group.items.length > 0) {
      nonEmpty.push(group);
    }
  }
  if (!nonEmpty.length) return [];

  const trimmed = query.trim();
  const promotedSources = new Set<GlobalSearchSourceId>();
  if (trimmed) {
    for (const source of ['settings', 'commands'] as const) {
      const group = groupMap.get(source);
      if (group && group.items.some(item => item.wholeQueryMatch)) {
        promotedSources.add(source);
      }
    }
  }

  if (promotedSources.size === 0) return nonEmpty;

  const promoted: GlobalSearchGroup[] = [];
  const rest: GlobalSearchGroup[] = [];
  for (const group of nonEmpty) {
    if (promotedSources.has(group.source)) promoted.push(group);
    else rest.push(group);
  }
  return [...promoted, ...rest];
}

/**
 * Formats the citation suffix for a search result (no bidi isolate control characters
 * so pasted text is clean in external applications).
 */
export function formatGlobalSearchCitation(citation: GlobalSearchCitation, lang: 'ar' | 'en'): string {
  switch (citation.kind) {
    case 'quran': {
      const surahName =
        (lang === 'ar' ? SURAH_NAMES_AR : SURAH_NAMES_EN)[citation.surah - 1] ??
        (lang === 'ar' ? `سورة ${citation.surah}` : `Surah ${citation.surah}`);
      const range =
        citation.to && citation.to !== citation.from
          ? `${citation.surah}:${citation.from}-${citation.to}`
          : `${citation.surah}:${citation.from}`;
      return `${surahName} ${range}`;
    }
    case 'sunnah':
      return `${citation.collection} ${citation.hadithNumber}`.trim();
    case 'book': {
      const parts = [citation.title.trim()];
      if (citation.author?.trim()) parts.push(citation.author.trim());
      if (typeof citation.page === 'number' && citation.page > 0) {
        parts.push(lang === 'ar' ? `ص ${citation.page}` : `p. ${citation.page}`);
      }
      return parts.filter(Boolean).join(lang === 'ar' ? '، ' : ', ');
    }
    case 'poetry':
      return [citation.poet?.trim(), citation.title.trim()].filter(Boolean).join(lang === 'ar' ? '، ' : ', ');
    case 'dictionary':
      return [citation.dictionary.trim(), citation.headword.trim()].filter(Boolean).join(': ');
    case 'note':
      return citation.title.trim();
    case 'lecture':
      return citation.timestamp
        ? `${citation.title.trim()} (${citation.timestamp})`
        : citation.title.trim();
    case 'manuscript':
      return citation.title.trim();
    case 'feed':
      return citation.sourceTitle?.trim()
        ? `${citation.title.trim()} (${citation.sourceTitle.trim()})`
        : citation.title.trim();
    case 'person':
      return [citation.name.trim(), citation.detail?.trim()].filter(Boolean).join(' — ');
    case 'setting':
    case 'command':
      return citation.label.trim();
  }
}

/**
 * Formats a result as quoted text + localized citation for clipboard copy.
 * Canonical text stays intact.
 */
export function formatCopyWithCitation(
  result: Pick<GlobalSearchResult, 'copyText' | 'title' | 'citation'>,
  lang: 'ar' | 'en'
): string {
  const body = (result.copyText || result.title || '').trim();
  const cite = result.citation ? formatGlobalSearchCitation(result.citation, lang) : result.title.trim();
  if (!body) return cite;
  if (!cite || body === cite) return body;
  return lang === 'ar' ? `«${body}» — ${cite}` : `"${body}" — ${cite}`;
}

const VALID_SOURCES = new Set<string>(GLOBAL_SEARCH_BASE_ORDER);

/**
 * Validates an action payload sent over IPC from the standalone search window to the main window.
 */
export function validateGlobalSearchMainAction(input: unknown): GlobalSearchMainAction | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const type = raw.type;
  if (typeof type !== 'string') return null;

  const str = (key: string, maxLen = 2000): string | null => {
    const val = raw[key];
    return typeof val === 'string' && val.length > 0 && val.length <= maxLen ? val : null;
  };
  const optStr = (key: string, maxLen = 2000): string | undefined => {
    const val = raw[key];
    return typeof val === 'string' && val.length <= maxLen ? val : undefined;
  };

  switch (type) {
    case 'open-target': {
      const target = str('target', 1000);
      if (!target) return null;
      return { type: 'open-target', target, title: optStr('title', 400) };
    }
    case 'open-setting': {
      const action = str('action', 120);
      if (!action) return null;
      return { type: 'open-setting', action };
    }
    case 'run-command': {
      const commandId = str('commandId', 120);
      if (!commandId) return null;
      return { type: 'run-command', commandId };
    }
    case 'open-manuscript': {
      const id = str('id', 200);
      if (!id) return null;
      return { type: 'open-manuscript', id };
    }
    case 'open-dictionary': {
      const word = str('word', 400);
      if (!word) return null;
      return { type: 'open-dictionary', word };
    }
    case 'open-feed': {
      const itemId = str('itemId', 200);
      if (!itemId) return null;
      return { type: 'open-feed', itemId, url: optStr('url', 2000), title: optStr('title', 400) };
    }
    case 'insert-note': {
      const text = str('text', 20_000);
      if (!text) return null;
      return { type: 'insert-note', text };
    }
    case 'show-all': {
      const source = str('source', 60);
      const query = typeof raw.query === 'string' && raw.query.length <= 400 ? raw.query : null;
      if (!source || !VALID_SOURCES.has(source) || query === null) return null;
      return { type: 'show-all', source: source as GlobalSearchSourceId, query };
    }
    default:
      return null;
  }
}

/**
 * Fires every registered search source independently in parallel and streams ordered,
 * non-empty groups via `onUpdate` as each source finishes.
 * - Slow sources never block fast ones.
 * - Empty or failed sources produce no group and no error header.
 * - Stale queries are ignored immediately and never overwrite newer results.
 */
export async function runGlobalGroupedSearch(
  query: string,
  providers: GlobalSearchProviders,
  options: GlobalSearchRunOptions
): Promise<GlobalSearchGroup[]> {
  const trimmed = query.trim();
  const { requestId, stale, onUpdate, onSourceError } = options;

  if (!trimmed || stale()) {
    if (!stale()) onUpdate([], []);
    return [];
  }

  const activeSources = GLOBAL_SEARCH_BASE_ORDER.filter(
    source => typeof providers[source] === 'function'
  );
  if (!activeSources.length) {
    if (!stale()) onUpdate([], []);
    return [];
  }

  const groupMap = new Map<GlobalSearchSourceId, GlobalSearchGroup>();
  const pending = new Set<GlobalSearchSourceId>(activeSources);

  onUpdate([], [...pending]);

  const tasks = activeSources.map(async source => {
    const fn = providers[source]!;
    try {
      const output = await fn(trimmed, { requestId, stale });
      if (stale()) return;

      const rawItems = Array.isArray(output) ? output : output.items;
      const totalCount = Array.isArray(output)
        ? rawItems.length
        : Math.max(output.totalCount ?? rawItems.length, rawItems.length);
      const hasMore = Array.isArray(output) ? false : Boolean(output.hasMore);

      const ranked = rerankExactBeforeFolded(rawItems, trimmed);
      if (ranked.length > 0) {
        groupMap.set(source, {
          source,
          items: ranked,
          totalCount,
          hasMore,
        });
      }
    } catch (error) {
      if (!stale()) {
        onSourceError?.(source, error);
      }
    } finally {
      pending.delete(source);
      if (!stale()) {
        onUpdate(orderGlobalSearchGroups(groupMap, trimmed), [...pending]);
      }
    }
  });

  await Promise.allSettled(tasks);
  if (stale()) return [];
  return orderGlobalSearchGroups(groupMap, trimmed);
}
