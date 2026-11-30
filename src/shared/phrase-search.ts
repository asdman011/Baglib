/**
 * Phrase search (KEY-531): what stands in a place of a phrase, and how often, in the Quran, the hadith and the poetry.
 * `?` is one word, `...` is any words (up to GAP of them), `[a b]` is one of these words.
 */
export const MAX_PHRASE = 160;
export const MAX_SLOTS = 12;
export const GAP = 6;
export const MAX_GROUPS = 60;
export const EXAMPLES = 4;

export type PhraseSlot = { kind: 'word'; words: string[] } | { kind: 'one' } | { kind: 'gap' };
export interface PhraseQuery { text: string; language: 'ar' | 'en' }
export interface PhraseExample { target: string; text: string; from: number; to: number; place: string; note?: string }
export interface PhraseGroup { key: string; label: string; count: number; examples: PhraseExample[] }
export interface PhraseResult { total: number; places: { name: string; count: number }[]; groups: PhraseGroup[]; more: boolean; partial: boolean }

/** For comparing words: marks and the alef forms are folded; ة, ه, ى and ي stay what they are. */
export function foldWord(word: string): string {
  return word.normalize('NFKC').replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/gu, '').replace(/[أإآٱ]/gu, 'ا').toLowerCase();
}

export interface TextWord { text: string; from: number; to: number; forms: readonly string[] }
export function textWords(text: string): TextWord[] {
  return [...text.matchAll(/[\p{L}\p{M}\p{N}ـ'’]+/gu)].map(match => ({ text: match[0], from: match.index, to: match.index + match[0].length, forms: [foldWord(match[0]).replace(/^['’]+|['’]+$/gu, '')] })).filter(word => word.forms[0]);
}

/** Null when there is nothing to look for: a phrase needs a word of its own, and not too many places. */
export function parsePhrase(query: string): PhraseSlot[] | null {
  if (typeof query !== 'string' || query.length > MAX_PHRASE) return null;
  const slots: PhraseSlot[] = [];
  for (const part of query.replace(/…/gu, '...').replace(/؟/gu, '?').matchAll(/\[([^\]]*)\]|\.{2,}|\?|[\p{L}\p{M}\p{N}ـ'’]+/gu)) {
    if (part[1] !== undefined) {
      const words = textWords(part[1]).map(word => word.forms[0]);
      if (words.length) slots.push({ kind: 'word', words: [...new Set(words)].slice(0, 12) });
    } else if (part[0] === '?') slots.push({ kind: 'one' });
    else if (part[0].startsWith('..')) { if (slots.at(-1)?.kind !== 'gap') slots.push({ kind: 'gap' }); }
    else slots.push({ kind: 'word', words: [foldWord(part[0])] });
  }
  // Any words at an end would say nothing: the next or the last word is asked for with "?".
  while (slots[0]?.kind === 'gap') slots.shift();
  while (slots.at(-1)?.kind === 'gap') slots.pop();
  const words = slots.filter(slot => slot.kind === 'word');
  return words.length && slots.length <= MAX_SLOTS ? slots : null;
}

/** Whether the phrase asks a question, or only counts itself. */
export const asksFor = (slots: readonly PhraseSlot[]): boolean => slots.some(slot => slot.kind !== 'word' || slot.words.length > 1);

export interface PhraseMatch { from: number; to: number; free: number[] }
/** Where the phrase stands in the words; `free` are the words in its open places. One match for each first word, the shortest. */
export function matchPhrase(words: readonly TextWord[], slots: readonly PhraseSlot[]): PhraseMatch[] {
  const found: PhraseMatch[] = [];
  const at = (slot: number, word: number, free: number[]): PhraseMatch | null => {
    if (slot === slots.length) return { from: 0, to: word - 1, free };
    const current = slots[slot];
    if (current.kind === 'gap') {
      for (let skip = 0; skip <= GAP && word + skip <= words.length; skip++) {
        const rest = at(slot + 1, word + skip, [...free, ...Array.from({ length: skip }, (_, i) => word + i)]);
        if (rest) return rest;
      }
      return null;
    }
    if (word >= words.length) return null;
    if (current.kind === 'one') return at(slot + 1, word + 1, [...free, word]);
    const hit = words[word].forms.some(form => current.words.includes(form));
    return hit ? at(slot + 1, word + 1, current.words.length > 1 ? [...free, word] : free) : null;
  };
  for (let start = 0; start < words.length; start++) {
    const match = at(0, start, []);
    if (match) found.push({ ...match, from: start });
  }
  return found;
}

/** Puts the matches together by what stands in the open places. */
export class PhraseCounter {
  private groups = new Map<string, PhraseGroup>();
  private byPlace = new Map<string, number>();
  private total = 0;
  constructor(private slots: readonly PhraseSlot[], private display: (words: readonly TextWord[]) => string = words => words.map(word => word.forms[0]).join(' ')) {}

  /** `place` names where it is, for counts by place. */
  add(text: string, words: readonly TextWord[], example: { target: string | (() => string); place: string; note?: string }): void {
    let first = true;
    const here = new Set<string>();
    for (const match of matchPhrase(words, this.slots)) {
      const open = match.free.map(index => words[index]);
      const key = open.map(word => word.forms[0]).join(' ');
      const group = this.groups.get(key) ?? { key, label: this.display(open), count: 0, examples: [] };
      group.count++;
      this.total++;
      if (first) { this.byPlace.set(example.place, (this.byPlace.get(example.place) ?? 0) + 1); first = false; }
      if (group.examples.length < EXAMPLES && !here.has(key)) { here.add(key); group.examples.push({ ...example, target: typeof example.target === 'string' ? example.target : example.target(), ...excerpt(text, words[match.from].from, words[match.to].to) }); }
      this.groups.set(key, group);
    }
  }

  result(partial: boolean): PhraseResult {
    const groups = [...this.groups.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key, 'ar'));
    const places = [...this.byPlace].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    return { total: this.total, places: places.slice(0, 20), groups: groups.slice(0, MAX_GROUPS), more: groups.length > MAX_GROUPS, partial };
  }
}

const AROUND = 90;
/** The phrase with what is around it, cut between words. */
export function excerpt(text: string, from: number, to: number): { text: string; from: number; to: number } {
  let start = Math.max(0, from - AROUND), end = Math.min(text.length, to + AROUND);
  if (start > 0) { const space = text.indexOf(' ', start); start = space >= 0 && space < from ? space + 1 : from; }
  if (end < text.length) { const space = text.lastIndexOf(' ', end); end = space > to ? space : to; }
  const before = start > 0 ? '… ' : '';
  return { text: before + text.slice(start, end) + (end < text.length ? ' …' : ''), from: from - start + before.length, to: to - start + before.length };
}

/** What an index is asked for, in its own spelling: words next to each other as one phrase where the index keeps their order. */
export function phraseIndexQuery(slots: readonly PhraseSlot[], fold: (word: string) => string, adjacent: boolean): string {
  const quote = (value: string) => `"${value.replace(/"/gu, '""')}"`;
  const parts: string[] = [];
  let run: string[] = [];
  const flush = () => { if (run.length) parts.push(quote(run.join(' '))); run = []; };
  for (const slot of slots) {
    if (slot.kind === 'word' && slot.words.length === 1) { if (adjacent) run.push(fold(slot.words[0])); else parts.push(quote(fold(slot.words[0]))); continue; }
    flush();
    if (slot.kind === 'word') parts.push('(' + slot.words.map(word => quote(fold(word))).join(' OR ') + ')');
  }
  flush();
  return parts.join(' AND ');
}

export function validPhraseQuery(value: unknown): value is PhraseQuery {
  const query = value as { text?: unknown; language?: unknown } | null;
  return !!query && typeof query === 'object' && typeof query.text === 'string' && (query.language === 'ar' || query.language === 'en') && parsePhrase(query.text) !== null;
}
