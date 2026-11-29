/**
 * Text as it is kept and looked for in the full-text index (KEY-504). The text itself is never changed: only the
 * second, searched copy is folded, and a query is folded in the same way.
 */

/** Raise it when folding changes: the searched copy of every page is then written again in the background. */
export const FTS_FOLD_VERSION = 2;

const LETTERS: Record<string, string> = {
  'ٱ': 'ا', 'ة': 'ه', 'ى': 'ي', 'ی': 'ي', 'ې': 'ي', 'ک': 'ك', 'ھ': 'ه', 'ہ': 'ه', 'ە': 'ه', 'ـ': '',
  // Signs of scholarly transliteration: Qurʾān, ʿAlī.
  'ʾ': '', 'ʿ': '', 'ʼ': '', 'ʻ': '', 'ʽ': '', '­': '', '‌': '', '‍': '', '‎': '', '‏': '',
};
const APOSTROPHE = /['’‘`´]/u;
const LATIN = /\p{Script=Latin}/u;
const cache = new Map<string, string>();

function foldChar(char: string): string {
  const known = cache.get(char);
  if (known !== undefined) return known;
  let folded = '';
  for (const letter of char.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')) {
    const digit = /\p{Nd}/u.test(letter) ? digitOf(letter) : null;
    folded += digit ?? LETTERS[letter] ?? letter;
  }
  if (cache.size > 20_000) cache.clear();
  cache.set(char, folded);
  return folded;
}

function digitOf(letter: string): string | null {
  const code = letter.codePointAt(0)!;
  if (code >= 0x660 && code <= 0x669) return String(code - 0x660);
  if (code >= 0x6f0 && code <= 0x6f9) return String(code - 0x6f0);
  return null;
}

/** An apostrophe inside a word that stands for a letter (Qur'an, Ka'ba), not one that joins two words (don't, it's). */
function insideWord(text: string, at: number): boolean {
  const before = /\p{L}+\p{M}*$/u.exec(text.slice(Math.max(0, at - 24), at))?.[0] ?? '';
  const after = /^[\p{L}\p{M}]+/u.exec(text.slice(at + 1, at + 25))?.[0] ?? '';
  return before.length >= 2 && after !== '' && LATIN.test(after) && !/^(?:s|t|re|ll|ve|d|m)$/iu.test(after);
}

/** The folded text, with the place each of its signs comes from. */
export function foldWithMap(text: string): { folded: string; map: number[] } {
  const pieces: string[] = [];
  const map: number[] = [];
  const apostrophes = APOSTROPHE.test(text);
  for (let at = 0; at < text.length; at++) {
    let char = text[at];
    const start = at, code = text.charCodeAt(at);
    if (code >= 0xd800 && code < 0xdc00 && at + 1 < text.length) char += text[++at];
    const value = cache.get(char) ?? foldChar(char);
    if (value === '' || apostrophes && APOSTROPHE.test(char) && insideWord(text, start)) continue;
    for (let k = 0; k < value.length; k++) map.push(start);
    pieces.push(value);
  }
  return { folded: pieces.join(''), map };
}

export const foldForSearch = (text: string): string => foldWithMap(text).folded;

/** One thing looked for: any of `forms`, each one or more words in a row. */
interface Term { forms: string[][]; prefix: boolean; not: boolean; or: boolean }

const words = (text: string): string[] => foldForSearch(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Arabic writes the article and some particles into the word, so «جهاد» is also looked for as «الجهاد», «والجهاد»...
 * Short words are left as they are typed: too many others would begin with them.
 */
function arabicForms(word: string): string[] {
  if (!/^[ء-ي]+$/u.test(word) || word.length < 3) return [word];
  const bare = word.startsWith('ال') && word.length >= 5 ? word.slice(2) : word;
  if (bare === word && word.startsWith('ال')) return [word, ...['و', 'ف', 'ب', 'ك'].map(particle => particle + word), 'ل' + word.slice(1)];
  return ['', 'ال', 'و', 'وال', 'ف', 'فال', 'ب', 'بال', 'ك', 'كال', 'ل', 'لل', 'ول', 'ولل', 'وب', 'وبال'].map(particle => particle + bare);
}

export function parseFtsQuery(query: string): Term[] {
  const terms: Term[] = [];
  let not = false, or = false;
  for (const match of query.matchAll(/["“”]([^"“”]*)["“”]|«([^»]*)»|(\S+)/gu)) {
    const quoted = match[1] ?? match[2];
    const word = match[3];
    if (word === 'AND') { not = false; or = false; continue; }
    if (word === 'OR') { or = terms.length > 0; not = false; continue; }
    if (word === 'NOT') { not = terms.length > 0; or = false; continue; }
    const parts = words(quoted ?? word);
    if (!parts.length) continue;
    const prefix = quoted === undefined && /\*$/u.test(word);
    const forms = quoted !== undefined || prefix || parts.length > 1 ? [parts] : arabicForms(parts[0]).map(form => [form]);
    terms.push({ forms, prefix, not, or });
    not = false; or = false;
  }
  return terms;
}

/** The query in FTS5's language, or null when nothing can be looked for. */
export function ftsMatch(terms: readonly Term[]): string | null {
  let query = '';
  for (const term of terms) {
    const any = term.forms.map(form => `"${form.join(' ')}"${term.prefix ? ' *' : ''}`).join(' OR ');
    const one = term.forms.length > 1 ? `(${any})` : any;
    query = query ? `${query} ${term.not ? 'NOT' : term.or ? 'OR' : 'AND'} ${one}` : one;
  }
  return query || null;
}

export interface SnippetPart { text: string; hit: boolean }

/** The words of a page round what was looked for, where most of it stands together. */
export function ftsSnippet(content: string, terms: readonly Term[], radius = 70): SnippetPart[] {
  const { folded, map } = foldWithMap(content);
  const hits: { start: number; end: number; term: number }[] = [];
  terms.forEach((term, index) => {
    if (term.not) return;
    const any = [...term.forms].sort((a, b) => b.join('').length - a.join('').length).map(form => form.join('[^\\p{L}\\p{N}]+')).join('|');
    for (const match of folded.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])(?:${any})${term.prefix ? '[\\p{L}\\p{N}]*' : ''}(?![\\p{L}\\p{N}])`, 'gu'))) {
      hits.push({ start: match.index, end: match.index + match[0].length, term: index });
      if (hits.length > 400) break;
    }
  });
  const tidy = (text: string) => text.replace(/\s+/gu, ' ');
  if (!hits.length) return [{ text: tidy(content.slice(0, radius * 2)).trim() + (content.length > radius * 2 ? '…' : ''), hit: false }];
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const span = radius * 2.5;
  let first = hits[0], most = 0;
  for (const hit of hits) {
    const near = new Set(hits.filter(other => other.start >= hit.start && other.end <= hit.start + span).map(other => other.term)).size;
    if (near > most) { most = near; first = hit; }
  }
  const raw = (at: number) => at < map.length ? map[at] : content.length;
  const ends = (end: number) => { let at = raw(end - 1) + 1; while (at < content.length && /[\p{M}ـ]/u.test(content[at])) at++; return at; };
  const from = Math.max(0, raw(first.start) - radius);
  const to = Math.min(content.length, raw(first.start) + span);
  const parts: SnippetPart[] = [];
  const add = (text: string, hit: boolean) => { if (text) parts.push({ text: tidy(text), hit }); };
  let at = from;
  if (from > 0) parts.push({ text: '…', hit: false });
  for (const hit of hits) {
    const start = raw(hit.start), end = ends(hit.end);
    if (start < at || end > to) continue;
    const between = content.slice(at, start), last = parts.at(-1);
    // Words found side by side are shown as one.
    if (last?.hit && /^\s+$/u.test(between)) last.text += tidy(between) + tidy(content.slice(start, end));
    else { add(between, false); add(content.slice(start, end), true); }
    at = end;
  }
  add(content.slice(at, to), false);
  if (to < content.length) parts.push({ text: '…', hit: false });
  return parts;
}
