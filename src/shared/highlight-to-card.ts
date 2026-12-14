/**
 * BagLib — Highlight to review card helpers (KEY-651).
 *
 * Pure logic for:
 * - Intl.Segmenter word tokenization (keeps Arabic tashkeel on its word, handles mixed Arabic/Latin)
 * - Cloze blank toggling, phrase-drag merging, and Anki {{c1::...}} syntax generation
 * - Preview segmentation with <bdi> isolation for blanks and Latin words
 * - Default deck resolution (book deck else default memorization deck)
 * - Deriving which highlights already have a saved review card (no database schema change)
 */

import type { DeckTreeNode } from './srs';
import type { KnowledgeCard } from './types/knowledge-cards';

export const BASIC_BACK_HINT_THRESHOLD = 200;
export const CLOZE_BLANKS_HINT_THRESHOLD = 3;

export interface ClozeToken {
  index: number;
  text: string;
  isWord: boolean;
  isLatin: boolean;
}

export interface ClozeRange {
  /** Inclusive start token index. */
  start: number;
  /** Inclusive end token index. */
  end: number;
}

export interface PreviewSegment {
  kind: 'text' | 'latin' | 'blank' | 'revealed';
  text: string;
}

export interface DeckOption {
  id: string;
  name: string;
  label: string;
  depth: number;
}

export interface HighlightMarkRef {
  id: string;
  page?: number | null;
  cfi?: string | null;
  text: string;
}

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/u;
const LATIN_WORD_RE = /^[A-Za-z][A-Za-z0-9_'-]*$/u;
const COMBINING_ONLY_RE = /^\p{M}+$/u;

export function detectPassageLocale(text: string, fallbackLang = 'en'): string {
  if (ARABIC_RE.test(text)) return 'ar';
  return fallbackLang === 'ar' ? 'ar' : 'en';
}

export function isLatinWord(text: string): boolean {
  return LATIN_WORD_RE.test(text);
}

/**
 * Splits a passage into clickable tokens using Intl.Segmenter(lang, { granularity: 'word' }).
 * Never splits on spaces or code units; Arabic tashkeel and combining marks stay attached to their word.
 */
export function tokenizeForCloze(text: string, lang?: string): ClozeToken[] {
  if (!text) return [];
  const locale = lang ? (ARABIC_RE.test(text) ? 'ar' : lang) : detectPassageLocale(text);
  const segmenter = new Intl.Segmenter(locale, { granularity: 'word' });
  const raw: Array<{ text: string; isWord: boolean }> = [];

  for (const part of segmenter.segment(text)) {
    const seg = part.segment;
    if (!seg) continue;
    // Defensive guard: if a runtime ever splits a standalone combining mark, attach it to the previous token.
    if (COMBINING_ONLY_RE.test(seg) && raw.length > 0) {
      raw[raw.length - 1].text += seg;
      continue;
    }
    raw.push({ text: seg, isWord: Boolean(part.isWordLike) });
  }

  return raw.map((item, index) => ({
    index,
    text: item.text,
    isWord: item.isWord,
    isLatin: item.isWord && isLatinWord(item.text),
  }));
}

/** Sort and merge overlapping cloze ranges (keeping distinct neighbouring blanks separate unless explicitly dragged together). */
export function normalizeClozeRanges(ranges: readonly ClozeRange[]): ClozeRange[] {
  if (ranges.length <= 1) return ranges.map(r => ({ start: Math.min(r.start, r.end), end: Math.max(r.start, r.end) }));
  const sorted = ranges
    .map(r => ({ start: Math.min(r.start, r.end), end: Math.max(r.start, r.end) }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: ClozeRange[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

/** Click a word: removes the blank containing it, or adds a single-word blank. */
export function toggleWordInRanges(ranges: readonly ClozeRange[], tokenIndex: number): ClozeRange[] {
  const hitIndex = ranges.findIndex(r => tokenIndex >= r.start && tokenIndex <= r.end);
  if (hitIndex !== -1) {
    return ranges.filter((_, idx) => idx !== hitIndex);
  }
  return normalizeClozeRanges([...ranges, { start: tokenIndex, end: tokenIndex }]);
}

/** Drag across neighbouring words: wraps the word span [fromIndex..toIndex] into a single blank. */
export function addPhraseRange(
  ranges: readonly ClozeRange[],
  fromIndex: number,
  toIndex: number,
  tokens: readonly ClozeToken[],
): ClozeRange[] {
  let lo = Math.max(0, Math.min(fromIndex, toIndex));
  let hi = Math.min(tokens.length - 1, Math.max(fromIndex, toIndex));
  while (lo <= hi && !tokens[lo]?.isWord) lo++;
  while (hi >= lo && !tokens[hi]?.isWord) hi--;
  if (lo > hi) return [...ranges];
  return normalizeClozeRanges([...ranges, { start: lo, end: hi }]);
}

export function isTokenInRanges(ranges: readonly ClozeRange[], tokenIndex: number): boolean {
  return ranges.some(r => tokenIndex >= r.start && tokenIndex <= r.end);
}

/**
 * Turns chosen token ranges (single words and/or dragged phrases) into Anki cloze syntax:
 * each blank becomes `{{c1::exact text}}`, preserving exact characters and Arabic tashkeel.
 */
export function buildClozeText(tokens: readonly ClozeToken[], ranges: readonly ClozeRange[]): string {
  if (!tokens.length) return '';
  const normalized = normalizeClozeRanges(ranges);
  if (!normalized.length) return tokens.map(t => t.text).join('');

  let out = '';
  let rangeIdx = 0;
  let i = 0;
  while (i < tokens.length) {
    const activeRange = normalized[rangeIdx];
    if (activeRange && i === activeRange.start) {
      let body = '';
      while (i <= activeRange.end && i < tokens.length) {
        body += tokens[i].text;
        i++;
      }
      out += `{{c1::${body}}}`;
      rangeIdx++;
    } else {
      out += tokens[i].text;
      i++;
    }
  }
  return out;
}

const CLOZE_MARKER_RE = /\{\{c\d+(?:,\d+)*::([\s\S]*?)(?:::[\s\S]*?)?\}\}/gu;

export function stripClozeMarkup(text: string): string {
  return text.replace(CLOZE_MARKER_RE, '$1');
}

function splitTextWithLatinIsolation(text: string): PreviewSegment[] {
  if (!text) return [];
  // Only isolate Latin words with <bdi> when mixed with RTL/Arabic text, or always for standalone Latin runs.
  const segments: PreviewSegment[] = [];
  const regex = /([A-Za-z][A-Za-z0-9_'-]*)/gu;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      segments.push({ kind: 'text', text: text.slice(last, match.index) });
    }
    segments.push({ kind: 'latin', text: match[1] });
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    segments.push({ kind: 'text', text: text.slice(last) });
  }
  return segments;
}

/**
 * Produces structured preview segments so React renders blanks and Latin words inside <bdi>
 * without needing raw HTML injection.
 */
export function buildBidiPreviewSegments(
  text: string,
  mode: 'plain' | 'cloze-front' | 'cloze-back',
): PreviewSegment[] {
  if (!text) return [];
  if (mode === 'plain') {
    return splitTextWithLatinIsolation(text);
  }
  const out: PreviewSegment[] = [];
  const regex = /\{\{c\d+(?:,\d+)*::([\s\S]*?)(?:::([\s\S]*?))?\}\}/gu;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      out.push(...splitTextWithLatinIsolation(text.slice(last, match.index)));
    }
    const body = match[1];
    const hint = match[2];
    if (mode === 'cloze-front') {
      out.push({ kind: 'blank', text: hint ? `[${hint}]` : '[...]' });
    } else {
      out.push({ kind: 'revealed', text: body });
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    out.push(...splitTextWithLatinIsolation(text.slice(last)));
  }
  return out;
}

export function flattenDeckTree(nodes: readonly DeckTreeNode[], depth = 0): DeckOption[] {
  const out: DeckOption[] = [];
  for (const node of nodes) {
    if (node.kind === 'filtered') continue;
    const shortName = node.name.includes('::') ? node.name.split('::').pop() || node.name : node.name;
    const prefix = depth > 0 ? `${'  '.repeat(depth)}↳ ` : '';
    out.push({
      id: node.id,
      name: node.name,
      label: `${prefix}${shortName}`,
      depth,
    });
    if (node.children?.length) {
      out.push(...flattenDeckTree(node.children, depth + 1));
    }
  }
  return out;
}

export function pickDefaultDeckId(
  decks: readonly DeckOption[],
  bookTitle: string,
  preferredDeckId?: string | null,
): string {
  if (preferredDeckId && decks.some(d => d.id === preferredDeckId)) {
    return preferredDeckId;
  }
  const normTitle = bookTitle.trim().toLowerCase();
  if (normTitle) {
    const matched = decks.find(d => {
      const name = d.name.trim().toLowerCase();
      return name === normTitle || name.endsWith(`::${normTitle}`);
    });
    if (matched) return matched.id;
  }
  if (decks.some(d => d.id === 'memorization')) return 'memorization';
  return decks[0]?.id ?? 'memorization';
}

function normalizeForMatch(text: string): string {
  return text.replace(/\s+/gu, ' ').trim();
}

function parseBookRefPage(sourceRef: string | null | undefined): number | null {
  if (!sourceRef) return null;
  const match = /#p=(\d+)/u.exec(sourceRef);
  if (!match) return null;
  const page = Number.parseInt(match[1], 10);
  return Number.isFinite(page) ? page : null;
}

function parseBookRefCfi(sourceRef: string | null | undefined): string | null {
  if (!sourceRef) return null;
  const match = /#cfi=(.+)$/u.exec(sourceRef);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/**
 * Derives which highlights already have a review card from existing saved cards (no schema change).
 * Matches cards for the same book (`workId` or `book:<workId>` sourceRef) on the same page/CFI
 * whose Basic answer or Cloze text matches (or is shortened from) the highlight's text.
 */
export function deriveCardMarkIds(
  highlights: readonly HighlightMarkRef[],
  cards: readonly KnowledgeCard[],
  workId: string,
): Set<string> {
  const result = new Set<string>();
  if (!workId || !highlights.length || !cards.length) return result;

  const bookCards = cards.filter(
    card =>
      card.sourceKind === 'book' &&
      (card.workId === workId || (card.sourceRef?.startsWith(`book:${workId}`) ?? false)),
  );
  if (!bookCards.length) return result;

  const preparedCards = bookCards.map(card => {
    const page = parseBookRefPage(card.sourceRef);
    const cfi = parseBookRefCfi(card.sourceRef);
    const clozePlain = normalizeForMatch(stripClozeMarkup(card.front));
    const backPlain = normalizeForMatch(card.back);
    return { page, cfi, clozePlain, backPlain };
  });

  for (const h of highlights) {
    const normHighlight = normalizeForMatch(h.text);
    if (!normHighlight) continue;

    const matched = preparedCards.some(card => {
      // Location must match when both sides have one
      if (h.cfi && card.cfi) {
        if (h.cfi !== card.cfi) return false;
      } else if (h.page != null && card.page != null) {
        if (h.page !== card.page) return false;
      } else if (card.page != null || card.cfi != null) {
        return false;
      }

      // Check cloze text (front with cloze markers stripped) or basic back text
      for (const candidate of [card.backPlain, card.clozePlain]) {
        if (!candidate) continue;
        if (candidate === normHighlight) return true;
        if (candidate.length >= 8 && normHighlight.includes(candidate)) return true;
        if (normHighlight.length >= 8 && candidate.includes(normHighlight)) return true;
      }
      return false;
    });

    if (matched) result.add(h.id);
  }

  return result;
}
