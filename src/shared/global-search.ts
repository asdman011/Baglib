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
import { foldForSearch, parseFtsQuery, type SnippetPart } from './utils/fts-query';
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
  'feed',
  'settings',
  'commands',
] as const;

export const GLOBAL_SEARCH_PREVIEW_LIMIT = 4;
/** One page of a single source's results in the "show all" view. */
export const GLOBAL_SEARCH_PAGE_SIZE = 50;

export type GlobalSearchCitation =
  | { kind: 'quran'; surah: number; from: number; to?: number }
  | { kind: 'sunnah'; collection: string; hadithNumber: string | number }
  | { kind: 'book'; title: string; author?: string; page?: number }
  | { kind: 'poetry'; title: string; poet?: string }
  | { kind: 'dictionary'; dictionary: string; headword: string }
  | { kind: 'note'; title: string }
  | { kind: 'lecture'; title: string; timestamp?: string }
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
  titleMatch?: boolean;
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
  | { type: 'open-book-ocr'; workId: string; title?: string }
  | { type: 'open-setting'; action: string }
  | { type: 'run-command'; commandId: string }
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
  /** `limit` / `offset` page through one source when the user opens all of its results (KEY-595). */
  context: { requestId: string; stale: () => boolean; limit?: number; offset?: number }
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
  /** The title is the query itself, not only a part of it. */
  titleMatch?: boolean;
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
    return { matched: true, exactMatch: true, wholeQueryMatch: true, score: 4000, titleMatch: true };
  }

  // Tier 2: Whole-query folded match on title (still exact whole-query, e.g. settings/commands)
  if (foldedTitle === foldedQuery && foldedQuery.length > 0) {
    return { matched: true, exactMatch: false, wholeQueryMatch: true, score: 2600, titleMatch: true };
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

const DAGGER_ALEF = '\u0670';
const DAGGER_SENTINEL = '\uE000';
const SNIPPET_IGNORED_MARK = /[\u0610-\u061A\u064B-\u065F\u0640\u06D6-\u06ED]/u;
const TRAILING_COMBINING_MARK = /[\p{M}\u0640\u06D6-\u06ED]/u;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/**
 * Snippet-only folding stream that preserves original character indices, ignores
 * Arabic diacritics and Quranic marks (U+06D6–U+06ED), and keeps U+0670 (dagger alef)
 * as a sentinel so it can match either an alef ("الإيمان" → "ٱلْإِيمَٰنِ") or nothing
 * ("هذا" → "هَٰذَا") without touching `foldForSearch` / `FTS_FOLD_VERSION`.
 */
function buildSnippetFoldStream(content: string): { stream: string; map: number[] } {
  const pieces: string[] = [];
  const map: number[] = [];

  for (let at = 0; at < content.length; at++) {
    let char = content[at];
    const start = at;
    const code = content.charCodeAt(at);
    if (code >= 0xd800 && code < 0xdc00 && at + 1 < content.length) {
      char += content[++at];
    }

    if (char === DAGGER_ALEF) {
      pieces.push(DAGGER_SENTINEL);
      map.push(start);
      continue;
    }

    if (SNIPPET_IGNORED_MARK.test(char)) {
      continue;
    }

    const folded = foldForSearch(char);
    if (!folded) continue;
    for (let k = 0; k < folded.length; k++) {
      map.push(start);
    }
    pieces.push(folded);
  }

  return { stream: pieces.join(''), map };
}

/** Builds a regex fragment for a folded word that matches Uthmani dagger alef as alef or empty. */
function foldedWordToSnippetPattern(word: string): string {
  const chars = [...word];
  return chars
    .map(ch => (ch === 'ا' ? `[ا${DAGGER_SENTINEL}]` : escapeRegex(ch)))
    .join(`${DAGGER_SENTINEL}?`);
}

/** English endings and the Arabic article dropped to find a word's relatives ("foods" → "food", "الإيمان" → "ايمان"). */
function relativeStems(token: string): string[] {
  const stems = new Set<string>();
  if (/^[a-z]+$/u.test(token) && token.length >= 5) {
    for (const ending of ['ing', 'ies', 'es', 'ed', 's']) {
      if (token.endsWith(ending) && token.length - ending.length >= 3) stems.add(ending === 'ies' ? `${token.slice(0, -3)}y` : token.slice(0, -ending.length));
    }
  }
  if (/^ال[\u0621-\u064A]{3,}$/u.test(token)) stems.add(token.slice(2));
  return [...stems];
}

/**
 * Where the query stands in a folded stream: whole words with their Arabic particle forms first, then the
 * same letters inside longer words ("food" in "seafood", «الله» in «عبدالله») and close relatives
 * ("foods" → "food", «الإيمان» → «إيمانهم»). Parts shorter than three letters are not looked for inside
 * words, or «ال» would light up half of every Arabic line.
 */
function collectSnippetHits(stream: string, query: string): Array<{ start: number; end: number; term: number }> {
  const hits: Array<{ start: number; end: number; term: number }> = [];
  const terms = parseFtsQuery(query);
  terms.forEach((term, index) => {
    if (term.not) return;
    const forms = [...term.forms]
      .sort((a, b) => b.join('').length - a.join('').length)
      .map(form => form.map(foldedWordToSnippetPattern).join(`[^\\p{L}\\p{N}${DAGGER_SENTINEL}]+`));
    if (!forms.length) return;
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}${DAGGER_SENTINEL}])(?:${forms.join('|')})${term.prefix ? `[\\p{L}\\p{N}${DAGGER_SENTINEL}]*` : ''}(?![\\p{L}\\p{N}${DAGGER_SENTINEL}])`,
      'gu'
    );
    for (const match of stream.matchAll(pattern)) {
      if (typeof match.index !== 'number' || !match[0]) continue;
      hits.push({ start: match.index, end: match.index + match[0].length, term: index });
      if (hits.length > 400) return;
    }
  });
  const tokens = foldForSearch(query).split(/\s+/u).map(token => token.trim()).filter(Boolean);
  tokens.forEach((token, index) => {
    const pieces = [token, ...relativeStems(token)].filter(piece => [...piece].length >= 3 || (tokens.length === 1 && hits.length === 0 && piece === token));
    for (const piece of pieces) {
      const pattern = new RegExp(foldedWordToSnippetPattern(piece), 'gu');
      for (const match of stream.matchAll(pattern)) {
        if (typeof match.index !== 'number' || !match[0]) continue;
        hits.push({ start: match.index, end: match.index + match[0].length, term: index });
        if (hits.length > 600) return;
      }
    }
  });
  return hits;
}

function snapStartToWordBoundary(content: string, pos: number, limitPos: number): number {
  if (pos <= 0) return 0;
  // Walk forward to next whitespace within a small margin so we never start mid-word,
  // while guaranteeing we never pass the hit itself.
  const maxStep = Math.min(limitPos, pos + 16);
  for (let i = pos; i < maxStep; i++) {
    if (/\s/u.test(content[i])) {
      let next = i + 1;
      while (next < limitPos && /\s/u.test(content[next])) next++;
      return next;
    }
  }
  return pos;
}

function snapEndToWordBoundary(content: string, pos: number, minPos: number): number {
  if (pos >= content.length) return content.length;
  const minStep = Math.max(minPos, pos - 16);
  for (let i = pos; i > minStep; i--) {
    if (/\s/u.test(content[i])) {
      return i;
    }
  }
  return pos;
}

/**
 * Highlights matched query terms inside a text snippet while preserving original
 * characters, Arabic diacritics, and Uthmani Quranic marks, centred on the match
 * so the visible window always contains the hit when one exists anywhere in `content`.
 */
export function highlightSnippetParts(
  content: string,
  query: string,
  radius = 50
): SnippetPart[] {
  if (!content) return [];
  const tidy = (s: string) => s.replace(/\s+/gu, ' ');
  const trimmed = query.trim();
  if (!trimmed) {
    const clean = tidy(content).trim();
    return [{ text: clean.length > radius * 3 ? `${clean.slice(0, radius * 3)}…` : clean, hit: false }];
  }

  const { stream, map } = buildSnippetFoldStream(content);
  if (!stream) {
    const clean = tidy(content).trim();
    return [{ text: clean.length > radius * 3 ? `${clean.slice(0, radius * 3)}…` : clean, hit: false }];
  }

  const hits = collectSnippetHits(stream, trimmed);

  if (!hits.length) {
    const clean = tidy(content).trim();
    const maxLen = Math.max(radius * 3, 140);
    return [{ text: clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean, hit: false }];
  }

  hits.sort((a, b) => a.start - b.start || b.end - a.end);

  // Merge overlapping stream spans while tracking distinct matched term count for window centering
  const rawIndex = (at: number) => (at < map.length ? map[at] : content.length);
  const rawEnd = (end: number) => {
    let at = rawIndex(end - 1) + 1;
    while (at < content.length && TRAILING_COMBINING_MARK.test(content[at])) at++;
    return at;
  };

  // Pick the densest hit cluster in raw coordinates
  const windowSpan = Math.max(radius * 3, 150);
  let bestHit = hits[0];
  let bestDistinct = 0;
  for (const hit of hits) {
    const hStart = rawIndex(hit.start);
    const distinct = new Set(
      hits
        .filter(other => {
          const oStart = rawIndex(other.start);
          const oEnd = rawEnd(other.end);
          return oStart >= hStart && oEnd <= hStart + windowSpan;
        })
        .map(other => other.term)
    ).size;
    if (distinct > bestDistinct) {
      bestDistinct = distinct;
      bestHit = hit;
    }
  }

  const focusStart = rawIndex(bestHit.start);
  const focusEnd = rawEnd(bestHit.end);

  // Centre tightly enough before the hit so line-clamp-2 always shows the highlighted term
  const beforeBudget = Math.min(radius, 45);
  const afterBudget = Math.max(radius * 2, 110);
  const rawWinStart = Math.max(0, focusStart - beforeBudget);
  const winStart = snapStartToWordBoundary(content, rawWinStart, focusStart);
  const rawWinEnd = Math.min(content.length, Math.max(focusEnd, focusStart + afterBudget));
  const winEnd = snapEndToWordBoundary(content, rawWinEnd, focusEnd);

  // Collect and merge raw hit ranges inside [winStart, winEnd]
  const rawSpans: Array<{ start: number; end: number }> = [];
  for (const hit of hits) {
    const s = rawIndex(hit.start);
    const e = rawEnd(hit.end);
    if (e <= winStart || s >= winEnd) continue;
    const clampedStart = Math.max(winStart, s);
    const clampedEnd = Math.min(winEnd, e);
    const prev = rawSpans.at(-1);
    if (prev && clampedStart <= prev.end) {
      prev.end = Math.max(prev.end, clampedEnd);
    } else {
      rawSpans.push({ start: clampedStart, end: clampedEnd });
    }
  }

  const parts: SnippetPart[] = [];
  const pushPart = (text: string, hit: boolean) => {
    if (!text) return;
    const cleaned = tidy(text);
    if (!cleaned) return;
    parts.push({ text: cleaned, hit });
  };

  if (winStart > 0) parts.push({ text: '…', hit: false });
  let cursor = winStart;
  for (const span of rawSpans) {
    const between = content.slice(cursor, span.start);
    const last = parts.at(-1);
    if (last?.hit && /^\s+$/u.test(between)) {
      last.text += tidy(between) + tidy(content.slice(span.start, span.end));
    } else {
      pushPart(between, false);
      pushPart(content.slice(span.start, span.end), true);
    }
    cursor = span.end;
  }
  pushPart(content.slice(cursor, winEnd), false);
  if (winEnd < content.length) parts.push({ text: '…', hit: false });

  return parts;
}

/**
 * Highlights all matched query terms across an entire short inline string
 * (such as a book title or author line) without cropping or adding ellipses.
 */
export function highlightInlineText(text: string, query: string): SnippetPart[] {
  if (!text) return [];
  const trimmed = query.trim();
  if (!trimmed) return [{ text, hit: false }];

  const { stream, map } = buildSnippetFoldStream(text);
  if (!stream) return [{ text, hit: false }];

  const hits = collectSnippetHits(stream, trimmed);

  if (!hits.length) return [{ text, hit: false }];

  const rawIndex = (at: number) => (at < map.length ? map[at] : text.length);
  const rawEnd = (end: number) => {
    let at = rawIndex(end - 1) + 1;
    while (at < text.length && TRAILING_COMBINING_MARK.test(text[at])) at++;
    return at;
  };

  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const hit of hits) {
    const s = rawIndex(hit.start);
    const e = rawEnd(hit.end);
    const prev = merged.at(-1);
    if (prev && s <= prev.end) {
      prev.end = Math.max(prev.end, e);
    } else {
      merged.push({ start: s, end: e });
    }
  }

  const parts: SnippetPart[] = [];
  let cursor = 0;
  for (const span of merged) {
    if (span.start > cursor) parts.push({ text: text.slice(cursor, span.start), hit: false });
    parts.push({ text: text.slice(span.start, span.end), hit: true });
    cursor = span.end;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), hit: false });
  return parts;
}

/**
 * Orders non-empty groups in the fixed base order, omitting all empty groups.
 * Exact-match-heavy groups (`settings` and `commands`) are promoted to the top
 * when they have a whole-query match. A place with exactly this name comes first, and then the texts:
 * the settings stay at their own place (TOP-05).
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

  const place = groupMap.get('commands');
  if (query.trim() && place?.items.some(item => item.titleMatch)) return [place, ...nonEmpty.filter(group => group !== place)];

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
    case 'open-book-ocr': {
      const workId = str('workId', 200);
      if (!workId) return null;
      return { type: 'open-book-ocr', workId, title: optStr('title', 400) };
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
