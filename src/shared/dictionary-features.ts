/**
 * Baglib — dictionary lookup features (KEY-414): multi-word search, prefix suggestions, the user's
 * dictionary order, lookup history. Pure helpers shared
 * by the main process and the renderer; nothing here touches storage.
 */

export const DICTIONARY_ORDER_SETTING = 'dictionary.order.v1';
export const DICTIONARY_HISTORY_SETTING = 'dictionary.history.v1';

export const MAX_LOOKUP_WORDS = 12;
export const MAX_LOOKUP_WORD_LENGTH = 64;
export const MAX_SUGGESTIONS = 10;
export const MAX_HISTORY = 100;

export const OPEN_DICTIONARY_EVENT = 'baglib:open-dictionary';

/** Splits typed or pasted text into lookup words (spaces, commas, semicolons, new lines), unique, at most 12. */
export function splitLookupWords(text: unknown): string[] {
  if (typeof text !== 'string') return [];
  const seen = new Set<string>();
  const words: string[] = [];
  for (const raw of text.split(/[\s,،;؛]+/u)) {
    const word = raw.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '').slice(0, MAX_LOOKUP_WORD_LENGTH);
    const key = suggestionKey(word);
    if (!word || seen.has(key)) continue;
    seen.add(key);
    words.push(word);
    if (words.length === MAX_LOOKUP_WORDS) break;
  }
  return words;
}

/**
 * The comparison form for suggestions (AGENTS.md Arabic search rules): tashkeel and tatweel removed,
 * alef forms unified, final ى read as ي, Latin lower-cased. ة and ه stay apart, to avoid false matches.
 */
export function suggestionKey(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/gu, '')
    .replace(/[أإآٱ]/gu, 'ا')
    .replace(/ى/gu, 'ي')
    .toLowerCase()
    .trim();
}

/** Sorts items by the user's order (a list of ids). Ids not in the order keep their place, after the ordered ones. */
export function applyDictionaryOrder<T extends { id: string }>(items: readonly T[], order: readonly string[]): T[] {
  const rank = new Map(order.map((id, index) => [id, index]));
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (rank.get(a.item.id) ?? order.length + a.index) - (rank.get(b.item.id) ?? order.length + b.index))
    .map(({ item }) => item);
}

/** A stored order, cleaned: strings only, unique, at most 500 ids. */
export function cleanDictionaryOrder(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 200))].slice(0, 500);
}

export interface LookupHistoryEntry {
  word: string;
  /** ISO time of the lookup. */
  at: string;
  /** Title of the dictionary that answered first, if any. */
  dictionary?: string;
}

/** A stored history, cleaned: valid entries only, newest first, at most 100. */
export function cleanHistory(value: unknown): LookupHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  const out: LookupHistoryEntry[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const word = typeof entry.word === 'string' ? entry.word.trim().slice(0, MAX_LOOKUP_WORD_LENGTH) : '';
    const at = typeof entry.at === 'string' && !Number.isNaN(Date.parse(entry.at)) ? entry.at : '';
    if (!word || !at || seen.has(suggestionKey(word))) continue;
    seen.add(suggestionKey(word));
    out.push({ word, at, ...(typeof entry.dictionary === 'string' && entry.dictionary ? { dictionary: entry.dictionary.slice(0, 200) } : {}) });
    if (out.length === MAX_HISTORY) break;
  }
  return out;
}

/** Adds a lookup at the top; looking the same word up again moves it up instead of repeating it. */
export function addToHistory(history: readonly LookupHistoryEntry[], entry: LookupHistoryEntry): LookupHistoryEntry[] {
  const key = suggestionKey(entry.word);
  return cleanHistory([entry, ...history.filter(item => suggestionKey(item.word) !== key)]);
}

export function removeFromHistory(history: readonly LookupHistoryEntry[], word: string): LookupHistoryEntry[] {
  const key = suggestionKey(word);
  return history.filter(item => suggestionKey(item.word) !== key);
}

/** Revision cards take at most 10,000 characters of meaning; long lexicon entries are cut at a word, with "…". */
export const MAX_REVISION_MEANING = 4000;
export function revisionMeaning(text: string): string {
  const clean = text.replace(/\s+/gu, ' ').trim();
  if (clean.length <= MAX_REVISION_MEANING) return clean;
  const cut = clean.slice(0, MAX_REVISION_MEANING);
  const space = cut.lastIndexOf(' ');
  return `${(space > MAX_REVISION_MEANING * 0.8 ? cut.slice(0, space) : cut).trim()} …`;
}
