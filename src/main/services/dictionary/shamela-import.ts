/**
 * BagLib — biography and subject dictionaries from the user's own Shamela 4 library (KEY-233).
 *
 * Read-only: Shamela's files are never written, and nothing is fetched. A book becomes one BagLib dictionary (StarDict
 * files in the profile, so no new table), one entry per heading, each with its volume and page. Shamela's author notes
 * become one biography dictionary. The text is kept as it is; only Shamela's markup is removed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { luceneDocuments } from './lucene-stored-fields';
import { normalizeArabicLetters, stripArabicDiacritics } from '../../../shared/utils/lookup-candidates';
import type { ShamelaBook, ShamelaLibrary } from '../../../shared/types/dictionary';

const MAX_ENTRY = 60_000;
const MIN_ENTRY = 30;
const MAX_SAME_NAME = 25;
/** Honorifics, not names. */
const HONORIFIC = /^(?:ال(?:إمام|امام|قاضي|شيخ|حافظ|أمير|امير|ملك|سلطان|وزير|خليفة|صاحب|سيد|سيدة|فقيه|أستاذ|استاذ|شريف|زاهد|محدث|مقرئ|علامة|أستاذ|حاجب|قائد))$/u;
const MIN_HEADINGS = 100;
export const SHAMELA_AUTHORS = 'authors';
const BIOGRAPHY_CATEGORY = /تراجم|طبقات|أنساب/u;
const LEXICON_CATEGORY = /معاجم|غريب/u;

/** Shamela's `database` folder under a chosen folder, or null. */
export function shamelaDatabase(folder: string): string | null {
  for (const candidate of [folder, path.join(folder, 'database')]) {
    try { if (fs.statSync(path.join(candidate, 'master.db')).isFile() && fs.statSync(path.join(candidate, 'store', 'page')).isDirectory()) return candidate; } catch { /* not here */ }
  }
  return null;
}

/** The usual places: a shamela4 folder at the root of a drive or in the program folders. */
export function findShamela(): string | null {
  const places: string[] = [];
  if (process.platform === 'win32') {
    for (let code = 67; code <= 90; code++) for (const name of ['shamela4', 'Shamela4', 'المكتبة الشاملة']) places.push(path.join(`${String.fromCharCode(code)}:\\`, name));
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]) if (base) places.push(path.join(base, 'shamela4'));
  } else places.push(path.join(os.homedir(), 'shamela4'));
  for (const place of places) { const found = shamelaDatabase(place); if (found) return found; }
  return null;
}

/** Works on a copy of one small database, so Shamela's own file is never opened for longer than the copy. */
export function withCopy<Value>(file: string, read: (db: Database.Database) => Value): Value {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-shamela-'));
  try {
    const copy = path.join(directory, 'copy.db');
    fs.copyFileSync(file, copy);
    const db = new Database(copy, { readonly: true, fileMustExist: true });
    try { db.pragma('trusted_schema = OFF'); return read(db); } finally { db.close(); }
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}

export const bookFile = (database: string, id: number) => path.join(database, 'book', String(id % 1000).padStart(3, '0'), `${id}.db`);

/** The downloaded books that are made of many headings, biographies first. */
export function shamelaLibrary(database: string): ShamelaLibrary {
  const rows = withCopy(path.join(database, 'master.db'), db => db.prepare(`SELECT b.book_id AS id, b.book_name AS title, c.category_name AS category, (SELECT author_name FROM author WHERE author_id = b.main_author) AS author
    FROM book b JOIN category c ON c.category_id = b.book_category WHERE b.major_ondisk > 0 ORDER BY b.book_name`).all() as { id: number; title: string; category: string; author: string | null }[]);
  const books: ShamelaBook[] = [];
  for (const row of rows) {
    const file = bookFile(database, row.id);
    if (!fs.existsSync(file)) continue;
    let headings = 0;
    try { headings = withCopy(file, db => (db.prepare('SELECT COUNT(*) AS c FROM title').get() as { c: number }).c); } catch { continue; }
    const kind = BIOGRAPHY_CATEGORY.test(row.category) ? 'biography' : LEXICON_CATEGORY.test(row.category) ? 'lexicon' : 'other';
    if (headings >= MIN_HEADINGS) books.push({ id: String(row.id), title: row.title, author: row.author ?? '', category: row.category, headings, kind });
  }
  const rank = { biography: 0, lexicon: 1, other: 2 };
  books.sort((first, second) => rank[first.kind] - rank[second.kind] || second.headings - first.headings);
  return { folder: database, books, authors: fs.existsSync(path.join(database, 'store', 'author')) };
}

const plain = (html: string) => html.replace(/<[^>]*>/gu, '').replace(/&nbsp;/gu, ' ').replace(/&lt;/gu, '‹').replace(/&gt;/gu, '›').replace(/&quot;/gu, '"').replace(/&amp;/gu, '&').replace(/\r\n?|\n/gu, '\n').replace(/[ \t]+\n/gu, '\n').replace(/\n{3,}/gu, '\n\n').trim();

/** The heading without its number and the letters that stand for the books that cite the narrator. */
export function cleanHeading(heading: string): string {
  return plain(heading).replace(/\s+/gu, ' ')
    .replace(/^[\s\d٠-٩]+\s*[-–—ـ.:)]+\s*/u, '').replace(/^[\d٠-٩]+\s+/u, '')
    .replace(/\s*[-–—]?\s*[([][^)\]]{0,30}[)\]]\s*\.?$/u, '')
    .replace(/(?:[\s،,:]+(?:ع|خ|م|د|ت|س|ق|٤|4|بخ|مد|تم|سي|خت|عخ|فق|كن|قد|خد|ص|عس|صد|مق))+[\s.:]*$/u, '')
    .replace(/[\s:.،,-]+$/u, '').trim();
}

const key = (text: string) => normalizeArabicLetters(stripArabicDiacritics(text.trim().toLowerCase())).replace(/\s+/gu, ' ');

/** Names a person may be looked up by, the full heading first. Single common names alone are never used. */
export function personNames(heading: string): string[] {
  const full = cleanHeading(heading);
  const names = new Set<string>([full]);
  const head = full.split(/[،,:؛(]/u)[0].trim();
  if (head) names.add(head);
  const words = head.split(' ');
  const ibn = /^(?:بن|ابن|بنت)$/u;
  // "س بن ص", then "س بن ص بن ع": stop after each complete part.
  const first = words.findIndex(word => ibn.test(word));
  if (first > 0) {
    let parts = 0;
    for (let i = first; i < words.length; i++) {
      if (!ibn.test(words[i])) continue;
      let end = i + 2;
      if (/^(?:أبي|ابي|عبد|أبو|ابو)$/u.test(words[i + 1] ?? '')) end++;
      if (end > words.length) break;
      names.add(words.slice(0, end).join(' '));
      if (++parts === 3) break;
    }
  }
  const kunya = head.match(/^(?:أبو|ابو|أم|ام)\s+\S+(?:\s+\S+)?/u)?.[0];
  if (kunya) { names.add(kunya); }
  // A well-known name that opens the heading: "الشافعي محمد بن إدريس", "ابن حزم".
  for (const word of words.slice(0, first > 0 ? Math.min(first, 5) : 5)) if (words.length > 1 && /^ال[^\s]{3,}$/u.test(word) && !HONORIFIC.test(word)) names.add(word);
  if (/^ابن$/u.test(words[0] ?? '') && words[1]) names.add(words.slice(0, /^(?:أبي|ابي|عبد)$/u.test(words[1]) ? 3 : 2).join(' '));
  // Famous name after a comma: "محمد بن إدريس، الشافعي".
  for (const part of full.split(/[،,]/u).slice(1, 4)) { const name = part.trim(); if (/^(?:أبو|ابو|ابن|أم)\s+\S+/u.test(name) && name.split(' ').length <= 3) names.add(name); }
  return [...names].filter(name => name.length >= 4 && name.length <= 120);
}

export interface ShamelaEntry { heading: string; names: string[]; text: string; cite: string }

interface Title { id: number; page: number }

/** One entry per heading: the text from its place in the page to the next heading. */
export function bookEntries(titles: readonly Title[], names: ReadonlyMap<number, string>, pages: ReadonlyMap<number, string>, cites: ReadonlyMap<number, string>, person: boolean): ShamelaEntry[] {
  const ordered = [...titles].sort((first, second) => first.page - second.page || first.id - second.id);
  const numbers = [...pages.keys()].sort((first, second) => first - second);
  const at = (title: Title): { start: number; end: number } | null => {
    const body = pages.get(title.page);
    if (body === undefined) return null;
    const found = body.match(new RegExp(`<span[^>]*\\bid=["']?toc-${title.id}["']?[^>]*>[\\s\\S]*?</span>`, 'u'));
    return found ? { start: found.index!, end: found.index! + found[0].length } : { start: 0, end: 0 };
  };
  const entries: ShamelaEntry[] = [];
  let from = 0;
  ordered.forEach((title, index) => {
    const heading = cleanHeading(names.get(title.id) ?? '');
    const place = at(title);
    if (!heading || !place) return;
    const next = ordered[index + 1];
    const stop = next ? at(next) : null;
    let text = '';
    while (from < numbers.length && numbers[from] < title.page) from++;
    for (let i = from; i < numbers.length; i++) {
      const page = numbers[i];
      if (next && page > next.page) break;
      const body = pages.get(page)!;
      const begin = page === title.page ? place.end : 0;
      const end = next && page === next.page ? Math.max(begin, stop?.start ?? 0) : body.length;
      text += `${text ? '\n' : ''}${body.slice(begin, end)}`;
      if (text.length > MAX_ENTRY * 2) break;
    }
    // Leftovers of the heading's line: a bullet, or the letters and numbers of the books that cite the narrator.
    const clean = plain(text).replace(/^(?:[\s\-–*:.¬"]|[([][^)\]]{0,12}[)\]])+/u, '');
    if (clean.length < MIN_ENTRY) return;
    entries.push({ heading, names: person ? personNames(names.get(title.id) ?? '') : [heading], text: clean.length > MAX_ENTRY ? `${clean.slice(0, MAX_ENTRY)}…` : clean, cite: cites.get(title.page) ?? '' });
  });
  return entries;
}

const breathe = () => new Promise<void>(resolve => setImmediate(resolve));

/** Reads a book's text and turns it into entries. */
export async function readShamelaBook(database: string, id: string, title: string, person: boolean): Promise<ShamelaEntry[]> {
  if (!/^\d{1,9}$/u.test(id)) throw new Error('invalid-request');
  const { titles, cites } = withCopy(bookFile(database, Number(id)), db => ({
    titles: db.prepare('SELECT id, page FROM title ORDER BY page, id').all() as Title[],
    cites: new Map((db.prepare('SELECT id, part, page FROM page').all() as { id: number; part: string | null; page: number | null }[])
      .map(row => [row.id, `${title}${row.part ? `، ${/^\d+$/u.test(row.part) ? `ج ${row.part}` : row.part}` : ''}${row.page ? `، ص ${row.page}` : ''}`] as const)),
  }));
  const names = new Map<number, string>();
  const pages = new Map<number, string>();
  const prefix = `${id}-`;
  let seen = 0;
  for (const [store, target] of [['title', names], ['page', pages]] as const) {
    for (const document of luceneDocuments(path.join(database, 'store', store), new Set(['id', 'body']))) {
      if (++seen % 1500 === 0) await breathe();
      const key = String(document.id ?? '');
      if (key.startsWith(prefix) && typeof document.body === 'string') target.set(Number(key.slice(prefix.length)), document.body);
    }
  }
  return bookEntries(titles, names, pages, cites, person);
}

/** Shamela's notes about its authors. */
export async function readShamelaAuthors(database: string): Promise<ShamelaEntry[]> {
  const authors = new Map((withCopy(path.join(database, 'master.db'), db => db.prepare('SELECT author_id AS id, author_name AS name, death_text AS death FROM author').all() as { id: number; name: string; death: string | null }[])).map(row => [String(row.id), row]));
  const entries: ShamelaEntry[] = [];
  for (const document of luceneDocuments(path.join(database, 'store', 'author'), new Set(['id', 'body_store']))) {
    if (entries.length % 500 === 0) await breathe();
    const author = authors.get(String(document.id ?? ''));
    const text = typeof document.body_store === 'string' ? plain(document.body_store) : '';
    if (!author || text.length < MIN_ENTRY) continue;
    const names = new Set([...personNames(author.name), author.name.trim()]);
    // The note often opens with the fuller name on a line of its own.
    const second = text.split('\n').map(line => line.trim()).filter(Boolean)[1];
    if (second && second.length < 120 && / بن /u.test(second)) for (const name of personNames(second).slice(1)) names.add(name);
    entries.push({ heading: author.name.trim(), names: [...names].filter(name => name.length >= 3), text: text.slice(0, MAX_ENTRY), cite: `المكتبة الشاملة، ترجمة المؤلف${author.death ? ` (ت ${author.death} هـ)` : ''}` });
  }
  return entries;
}

/** StarDict files (.ifo, .idx, .dict). A name shared by several people lists them; by very many, it is left out. */
export function writeStarDict(directory: string, base: string, title: string, entries: readonly ShamelaEntry[]): { ifo: string; words: number } {
  fs.mkdirSync(directory, { recursive: true });
  const parts: Buffer[] = [];
  let offset = 0;
  const add = (text: string) => { const data = Buffer.from(text, 'utf8'); parts.push(data); const place = { offset, size: data.length }; offset += data.length; return place; };
  const byName = new Map<string, { name: string; entries: number[] }>();
  const places = entries.map((entry, index) => {
    for (const name of entry.names) { const k = key(name); if (!k) continue; const found = byName.get(k) ?? { name, entries: [] }; if (!found.entries.includes(index)) found.entries.push(index); byName.set(k, found); }
    return add(`${entry.heading}${entry.cite ? `\n— ${entry.cite}` : ''}\n\n${entry.text}`);
  });
  const words: { word: string; offset: number; size: number }[] = [];
  for (const { name, entries: found } of byName.values()) {
    if (found.length === 1) words.push({ word: name, ...places[found[0]] });
    else if (found.length <= MAX_SAME_NAME) words.push({ word: name, ...add(`${name}\n\n${found.map(index => `• ${entries[index].heading}${entries[index].cite ? ` — ${entries[index].cite}` : ''}`).join('\n')}`) });
  }
  // The order StarDict readers search by.
  const fold = (text: string) => text.toLowerCase();
  words.sort((first, second) => fold(first.word) < fold(second.word) ? -1 : fold(first.word) > fold(second.word) ? 1 : 0);
  const index = Buffer.concat(words.flatMap(({ word, offset: start, size }) => {
    const numbers = Buffer.alloc(9);
    numbers.writeUInt32BE(start, 1); numbers.writeUInt32BE(size, 5);
    return [Buffer.from(word, 'utf8'), numbers];
  }));
  fs.writeFileSync(path.join(directory, `${base}.dict`), Buffer.concat(parts));
  fs.writeFileSync(path.join(directory, `${base}.idx`), index);
  const ifo = path.join(directory, `${base}.ifo`);
  fs.writeFileSync(ifo, `StarDict's dict ifo file\nversion=2.4.2\nwordcount=${words.length}\nidxfilesize=${index.length}\nbookname=${title.replace(/[\r\n]/gu, ' ')}\nsametypesequence=m\n`);
  return { ifo, words: words.length };
}
