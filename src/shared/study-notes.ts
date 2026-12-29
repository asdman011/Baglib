import { SUNNAH_COLLECTION_IDS, SUNNAH_SOURCE_BOOK_IDS } from './types/sunnah';
import { picturesAsWords, replacePictures } from './note-pictures';
import { passageTarget, wordsOfTarget, type WordSpan } from './passage-words';
import { normalizeArabicText } from './utils/text-normalizer';

export function normalizeStudySearchText(value: string): string {
  return normalizeArabicText(value, { normalizeTaaMarbuta: false }).toLowerCase();
}

export function tokenizeStudyQuery(query: string): string[] {
  return normalizeStudySearchText(query).split(/\s+/u).filter(Boolean);
}

export function matchesStudyQuery(text: string, query: string): boolean {
  const tokens = tokenizeStudyQuery(query);
  if (tokens.length === 0) return true;
  const haystack = normalizeStudySearchText(text);
  return tokens.every(term => haystack.includes(term));
}

interface StudyNoteSearchCacheEntry {
  base: string;
  extraKey: string;
  full: string;
}

const studyNoteSearchCache = new WeakMap<StudyNote, StudyNoteSearchCacheEntry>();

/**
 * Returns the pre-cleaned, diacritic-stripped search string for a StudyNote.
 * Recomputes the note body only when the StudyNote object changes, and refreshes
 * the optional extra suffix only when the linked book title or voice transcript changes.
 */
export function getNormalizedStudyNoteSearchText(
  note: StudyNote,
  extra?: { bookTitle?: string; voiceText?: string },
): string {
  const voiceText = extra?.voiceText || '';
  const bookTitle = extra?.bookTitle || '';
  const extraKey = voiceText || bookTitle ? `${voiceText}\0${bookTitle}` : '';

  let entry = studyNoteSearchCache.get(note);
  if (!entry) {
    const base = normalizeStudySearchText(
      `${note.title} ${note.content} ${note.aliases.join(' ')} ${note.tags.join(' ')}`,
    );
    const full = extraKey
      ? `${base} ${normalizeStudySearchText(`${voiceText} ${bookTitle}`)}`
      : base;
    entry = { base, extraKey, full };
    studyNoteSearchCache.set(note, entry);
    return full;
  }

  if (entry.extraKey === extraKey) {
    return entry.full;
  }

  entry.extraKey = extraKey;
  entry.full = extraKey
    ? `${entry.base} ${normalizeStudySearchText(`${voiceText} ${bookTitle}`)}`
    : entry.base;
  return entry.full;
}

export function matchesStudyNoteTokens(
  note: StudyNote,
  tokens: readonly string[],
  extra?: { bookTitle?: string; voiceText?: string },
): boolean {
  if (tokens.length === 0) return true;
  const haystack = getNormalizedStudyNoteSearchText(note, extra);
  for (let i = 0; i < tokens.length; i++) {
    if (!haystack.includes(tokens[i])) return false;
  }
  return true;
}

export interface StudyNote {
  kind?: string;
  sourceRef?: string;
  /** A comment on a hadith: its place as it is stored, by the hadith's number; `sourceRef` has the hadith's own address. */
  commentRef?: string;
  revision?: number;
  id: string;
  title: string;
  content: string;
  aliases: string[];
  tags: string[];
  workId?: string;
  knowledgeId?: string;
  createdAt: string;
  updatedAt: string;
}
export type StudyNoteInput = Pick<StudyNote, 'title' | 'content' | 'aliases' | 'tags'> & { id?: string; workId?: string; expectedRevision?: number };
export interface StudyNotesAPI {
  list(): Promise<StudyNote[]>;
  save(note: StudyNoteInput): Promise<StudyNote>;
  remove(id: string): Promise<void>;
  /** KEY-715: the note's canvas, kept beside its Markdown once the canvas has been used. */
  canvas?: StudyNoteCanvasAPI;
}

/** KEY-715: a note's canvas (the edgeless view of the same note), with the hash of the Markdown it matches. */
export type StudyNoteCanvasMode = 'page' | 'edgeless';
export interface StudyNoteCanvas { snapshot: string; markdownHash: string; mode: StudyNoteCanvasMode; updatedAt: string }
export interface StudyNoteCanvasAPI {
  get(noteId: string): Promise<StudyNoteCanvas | null>;
  save(noteId: string, value: { snapshot: string; markdownHash: string; mode: StudyNoteCanvasMode }): Promise<void>;
  /** KEY-736: the notes that have a canvas. */
  ids?(): Promise<string[]>;
}
/** The largest canvas kept (pictures are stored apart, so this is text and shapes only). */
export const MAX_NOTE_CANVAS_BYTES = 8_000_000;

/** Stable hash of a note's Markdown (FNV-1a, 32-bit, hex), so a canvas knows whether the text changed elsewhere. */
export function noteMarkdownHash(markdown: string): string {
  let h = 0x811c9dc5;
  const text = markdown.replace(/\s+$/u, '');
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${text.length.toString(16)}-${(h >>> 0).toString(16)}`;
}
/**
 * A link may name how the note relates to its target, inside the link text (decision S4):
 * `[[supports::note:abc|label]]` or, in Arabic, `[[يؤيد::quran:hafs:2:153|…]]`. Known names map to one key;
 * any other single word is kept as written, so a reader can coin their own relationship.
 */
export interface StudyLink { target: string; label: string; embed: boolean; start: number; end: number; relation?: string }
export const STUDY_RELATIONS = ['supports', 'refutes', 'explains', 'answers', 'example', 'contrasts', 'questions'] as const;
export type StudyRelation = typeof STUDY_RELATIONS[number];
const RELATION_NAMES: Record<string, StudyRelation> = {
  supports: 'supports', support: 'supports', 'يؤيد': 'supports', 'يدعم': 'supports',
  refutes: 'refutes', refute: 'refutes', 'يرد': 'refutes', 'ينقض': 'refutes',
  explains: 'explains', explain: 'explains', 'يشرح': 'explains', 'يفسر': 'explains',
  answers: 'answers', answer: 'answers', 'يجيب': 'answers',
  example: 'example', 'مثال': 'example',
  contrasts: 'contrasts', contrast: 'contrasts', 'يخالف': 'contrasts',
  questions: 'questions', question: 'questions', 'يسأل': 'questions',
};
const RELATION_WORD = /^[\p{L}\p{M}\p{N}_-]{1,24}$/u;
// Matching ignores case, tashkeel and hamza/alef forms, the same way note search does.
const relationKey = (value: string) => normalizeArabicText(value.trim(), { normalizeTaaMarbuta: false }).toLowerCase();
const RELATION_LOOKUP = new Map(Object.entries(RELATION_NAMES).map(([name, key]) => [relationKey(name), key]));
/** The key for a typed relationship name: a known one in English or Arabic, or the word itself as written. */
export function studyRelation(name: string): string | undefined {
  const word = name.trim();
  if (!RELATION_WORD.test(word)) return undefined;
  return RELATION_LOOKUP.get(relationKey(word)) ?? word;
}
/** Known relationship names that start with what was typed (for suggestions after `[[`). */
export function matchingStudyRelations(typed: string): StudyRelation[] {
  const word = relationKey(typed);
  if (!word) return [...STUDY_RELATIONS];
  return STUDY_RELATIONS.filter(key => [...RELATION_LOOKUP].some(([name, value]) => value === key && name.startsWith(word)));
}
/** Splits `relation::target` into its parts; a target without a relation comes back as is. */
export function splitRelation(head: string): { relation?: string; target: string } {
  const match = /^([^:\s|\[\]]{1,24})::([\s\S]*)$/u.exec(head);
  const relation = match ? studyRelation(match[1]) : undefined;
  return match && relation ? { relation, target: match[2] } : { target: head };
}

/** The same link with its relationship set, changed or removed (`relation` undefined); null if `raw` is not a link. */
export function withLinkRelation(raw: string, relation?: string): string | null {
  const match = /^(!?)\[\[([^\]\n]+)\]\]$/u.exec(raw);
  if (!match) return null;
  const [head, ...label] = match[2].split('|');
  const { target } = splitRelation(head);
  if (!validStudyTarget(target)) return null;
  const named = relation ? studyRelation(relation) : undefined;
  return `${match[1]}[[${named ? `${named}::` : ''}${target}${label.length ? `|${label.join('|')}` : ''}]]`;
}

export function validStudyTarget(target: string): boolean {
  if (target.startsWith('poetry:')) return !!parsePoetryTarget(target);
  if (/^note:[^\s\[\]|:#]{1,180}$/u.test(target)) return true;
  if (parseBoardTarget(target)) return true;
  if (target.startsWith('book:')) return !!parseBookTarget(target);
  if (parseNoteTarget(target)?.anchor) return true;
  if (/^media:[0-9a-f-]{36}:\d{1,6}(?::[0-9a-f-]{36})?$/u.test(target)) return true;
  if (/^voice:[0-9a-f-]{36}$/iu.test(target)) return true;
  if (target.startsWith('quran:')) return !!parseQuranTarget(target);
  if (target.startsWith('person:')) return !!parsePersonTarget(target);
  return !!parseSunnahTarget(target);
}

/** `sunnah:<collection>:<chapter>:<id>`, a hadith, or some of its words, `sunnah:…#w3-5` (KEY-838). */
export function parseSunnahTarget(target: string): { collection: string; chapter: number; id: string; words: WordSpan | null } | null {
  const sunnah = /^sunnah:([^:]+):(\d+):([^\s\[\]|#]{1,180})$/u.exec(passageTarget(target));
  if (!sunnah || ![...SUNNAH_COLLECTION_IDS, ...SUNNAH_SOURCE_BOOK_IDS, 'MuwattaMalik', 'MusnadAhmad', 'SunanDarimi'].includes(sunnah[1]) || +sunnah[2] > 1000) return null;
  const words = wordsOfTarget(target);
  return words && words.to < words.from ? null : { collection: sunnah[1], chapter: +sunnah[2], id: sunnah[3], words };
}

/** `person:scholar:<id>`, `person:author:<id>`, `person:narrator:<id>`, or `person:card:<id>`. */
export function parsePersonTarget(target: string): { kind: 'scholar' | 'author' | 'narrator' | 'card'; id: string } | null {
  const match = /^person:(scholar|author|narrator|card):([^\s\[\]|:#]{1,180})$/u.exec(target);
  return match ? { kind: match[1] as 'scholar' | 'author' | 'narrator' | 'card', id: match[2] } : null;
}

/** `poetry:ashaar:<poem>:<from>:<to>`, some lines of a poem, or words of them, `poetry:ashaar:<poem>:<from>:<to>#w3` or `#w3-5` (KEY-821, KEY-838). */
export function parsePoetryTarget(target: string): { poem: number; from: number; to: number; word?: number; lastWord?: number } | null {
  const match = /^poetry:ashaar:(\d+):(\d+):(\d+)(?:#w([1-9]\d{0,3})(?:-([1-9]\d{0,3}))?)?$/u.exec(target);
  if (!match) return null;
  const [poem, from, to] = [+match[1], +match[2], +match[3]];
  if (match[5] && +match[5] < +match[4]) return null;
  return Number.isSafeInteger(poem) && poem > 0 && to >= from && to <= 100000 ? { poem, from, to, ...(match[4] ? { word: +match[4] } : {}), ...(match[5] ? { lastWord: +match[5] } : {}) } : null;
}

/**
 * `quran:hafs:2:255`, a range in one surah, `quran:hafs:2:255-257`, or words: one, `quran:hafs:2:255#w3`, some of an ayah,
 * `quran:hafs:2:255#w3-5`, or from a word of the first ayah to one of the last, `quran:hafs:2:255-256#w3-5` (KEY-838).
 */
export function parseQuranTarget(target: string): { profile: 'hafs' | 'warsh'; surah: number; from: number; to: number; word?: number; lastWord?: number } | null {
  const match = /^quran:(hafs|warsh):(\d{1,3}):(\d{1,3})(?:-(\d{1,3}))?(?:#w([1-9]\d{0,2})(?:-([1-9]\d{0,2}))?)?$/u.exec(target);
  if (!match) return null;
  const surah = +match[2], from = +match[3], to = match[4] ? +match[4] : from;
  if (surah < 1 || surah > 114 || from < 1 || to < from || to > 300) return null;
  if (match[5] && (to > from ? !match[6] : match[6] && +match[6] < +match[5])) return null;
  return { profile: match[1] as 'hafs' | 'warsh', surah, from, to, ...(match[5] ? { word: +match[5] } : {}), ...(match[6] ? { lastWord: +match[6] } : {}) };
}

/** The ayah of a note that holds nothing but a link to it: how saving an ayah was kept before lists (KEY-817). */
export function savedAyahNote(content: string): string | null {
  const only = /^!?\[\[(quran:(?:hafs|warsh):\d{1,3}:\d{1,3}(?:-\d{1,3})?)(?:\|[^\[\]]*)?\]\]$/u.exec(content.trim());
  return only && parseQuranTarget(only[1]) ? only[1] : null;
}

/** `board:<id>` for links to a study board (or its migrated research-canvas document). */
export function parseBoardTarget(target: string): { id: string } | null {
  const match = /^board:([A-Za-z0-9-]{1,64})$/u.exec(target);
  return match ? { id: match[1] } : null;
}

/** `note:<id>` or a paragraph in it, `note:<id>#^<anchor>`. */
export function parseNoteTarget(target: string): { id: string; anchor?: string } | null {
  const match = /^note:([^\s\[\]|:#]{1,180})(?:#\^([A-Za-z0-9-]{1,64}))?$/u.exec(target);
  return match ? (match[2] ? { id: match[1], anchor: match[2] } : { id: match[1] }) : null;
}

/** A work, optionally tied to its source and page. IDs retain the existing 180-character limit. */
export function parseBookTarget(target: string): { id: string; sourceId?: string; page?: number; cfi?: string } | null {
  const cfiMatch = /^book:([^\s\[\]|:#@]{1,180})(?:@([^\s\[\]|:#@]{1,180}))?#cfi=(.{1,2000})$/u.exec(target);
  if (cfiMatch) {
    try {
      const cfi = decodeURIComponent(cfiMatch[3]);
      const location = /^epubcfi\(\/6\/(\d{1,7})(?:\[[^\]\s]*\])?!\/4\/2(?:\/1:(\d{1,9})|,\/1:(\d{1,9}),\/1:(\d{1,9}))\)$/u.exec(cfi);
      if (!location || +location[1] < 2 || +location[1] % 2 !== 0 || (location[4] && +location[4] < +location[3])) return null;
      return { id: cfiMatch[1], ...(cfiMatch[2] ? { sourceId: cfiMatch[2] } : {}), cfi };
    } catch { return null; }
  }
  const match = /^book:([^\s\[\]|:#@]{1,180})(?:@([^\s\[\]|:#@]{1,180}))?(?:#p=(\d{1,6}))?$/u.exec(target);
  if (!match || (match[3] !== undefined && +match[3] < 1)) return null;
  return { id: match[1], ...(match[2] ? { sourceId: match[2] } : {}), ...(match[3] ? { page: +match[3] } : {}) };
}

/** Build references from the source identity carried with the open file. */
export function bookStudyTarget(book: { id: string; sourceId?: string }, page?: number): string {
  return `book:${book.id}${book.sourceId ? `@${book.sourceId}` : ''}${page === undefined ? '' : `#p=${page}`}`;
}

/** EPUB locations keep their CFI instead of a synthetic PDF page. */
export function bookCfiTarget(book: { id: string; sourceId?: string }, cfi: string): string {
  const target = bookStudyTarget(book) + '#cfi=' + encodeURIComponent(cfi);
  if (!parseBookTarget(target) || target.length > 500) throw new Error('invalid-reference');
  return target;
}

export function studyLinks(content: string): StudyLink[] {
  const links: StudyLink[] = [];
  // Code spans/blocks are examples, not relationships.
  const pattern = /```[^]*?```|`[^`\n]*`|(!?)\[\[([^\]\n]+)\]\]/gu;
  for (const match of content.matchAll(pattern)) {
    if (match[2] === undefined) continue;
    const [head, ...label] = match[2].split('|');
    const { relation, target } = splitRelation(head);
    if (!validStudyTarget(target)) continue;
    links.push({ target, label: label.join('|') || target, embed: match[1] === '!', start: match.index!, end: match.index! + match[0].length, ...(relation ? { relation } : {}) });
  }
  return links;
}

export function studyBacklinks(notes: StudyNote[], target: string): StudyNote[] {
  const book = parseBookTarget(target);
  return notes.filter(note => {
    if (`note:${note.id}` === target) return false;
    if (book && !book.sourceId && !book.page && !book.cfi && note.workId === book.id) return true;
    return studyLinks(note.content).some(link => {
      if (link.target === target) return true;
      if (book && !book.page && !book.cfi) {
        const linked = parseBookTarget(link.target);
        return linked?.id === book.id && (!book.sourceId || linked.sourceId === book.sourceId);
      }
      return target.startsWith('note:') && link.target.startsWith(`${target}#`);
    });
  });
}

export function studyNoteHeading(content: string): string {
  const lines = replacePictures(content, picture => picture.caption).split('\n').map(line => line.trim()).filter(Boolean);
  // Prefer the user's thought over a leading citation or embed.
  const line = lines.find(line => {
    let text = line;
    for (const link of studyLinks(line).reverse()) text = text.slice(0, link.start) + text.slice(link.end);
    return text.trim();
  }) || lines[0] || '';
  let heading = line;
  for (const link of studyLinks(line).reverse()) heading = heading.slice(0, link.start) + link.label + heading.slice(link.end);
  return heading.replace(/[ \t]\^[A-Za-z0-9-]{1,64}[ \t]*$/u, '').replace(/<\/?(?:u|sup|sub|mark)>/giu, '').replace(/^#{1,6}\s*|^>\s*|^[*-]\s+/u, '').replace(/[*`]/gu, '').slice(0, 100);
}

/** What is left when a "/" was typed for the menu and given up: no note (NOT-18). */
export const isOnlySlash = (content: string): boolean => /^\s*\/[\p{L}\p{M}]{0,24}\s*$/u.test(content);

/** A plain-text preview for note lists: link labels instead of link markup, no paragraph anchors or Markdown marks. */
export function studyNoteExcerpt(content: string, max = 240): string {
  const text = studyNoteLines(content).join(' ').replace(/\s+/gu, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The lines of a note as they are read: without the signs of links, formats, lists and paragraph names. */
export function studyNoteLines(content: string): string[] {
  return picturesAsWords(content).split('\n').map(line => {
    // The rule of a table, a line across the page and the fence of a piece of code are signs, not words.
    if (/^\s*(?:\|[\s:|-]*-[\s:|-]*|[\s:|-]*-{3}[\s:|-]*|\*{3,}|_{3,}|(?:```|~~~).*|\$\$)\s*$/u.test(line)) return '';
    let text = line;
    for (const link of studyLinks(line).reverse()) text = text.slice(0, link.start) + link.label + text.slice(link.end);
    // A row of a table is read as what stands in its cells.
    if (/^\s*\|.*\|\s*$/u.test(text)) text = text.trim().slice(1, -1).split(/(?<!\\)\|/u).map(cell => cell.replace(/\\\|/gu, '|').trim()).filter(Boolean).join(' · ');
    return text
      .replace(/(?<!!)\[([^\]\n]*)\]\((?:https?|quran|sunnah|poetry|book|note|media|person):[^)\s]*\)/gu, '$1')
      .replace(/[ \t]\^[A-Za-z0-9-]{1,64}[ \t]*$/u, '')
      .replace(/^\s*(?:#{1,6}(?:\s+|$)|>\s?|[*-](?:\s+|$)|\d+\.\s+)(?:\[[ xX]\]\s+)?/u, '')
      .replace(/<\/?(?:u|sup|sub|mark)>/giu, '')
      .replace(/(?<!=)==(?=[^\s=])([^\n]*?[^\s=])==(?!=)/gu, '$1')
      .replace(/~~([^~\n]+)~~/gu, '$1')
      .replace(/(?<![\\$\w])\$(?=\S)([^$\n]*?\S)\$(?![\w$])/gu, '$1')
      .replace(/\[!\w+\]\s*/gu, '')
      .replace(/\[\^[^\]\s]+\]:?/gu, '')
      .replace(/[*`]/gu, '')
      .trim();
  }).filter(Boolean);
}

export function studyLinkText(target: string, label: string, embed = false, relation?: string): string {
  if (!validStudyTarget(target)) return '';
  const named = relation ? studyRelation(relation) : undefined;
  return `${embed ? '!' : ''}[[${named ? `${named}::` : ''}${target}|${label.replace(/[\[\]|\r\n]/gu, ' ').trim()}]]`;
}

/** `#tag` (not a heading): letters, digits, _ or -, in any script. */
export const HASHTAG_PATTERN = /(^|[\s(،,])#([\p{L}\p{N}_-]{1,60})/gu;

/** The hashtags in a note, without the #, in first-seen order, without duplicates. */
export function noteHashtags(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (/^\s*#{1,6}\s/u.test(line)) continue; // a heading line's own marks
    for (const match of line.matchAll(HASHTAG_PATTERN)) {
      const tag = match[2]!;
      const key = tag.toLocaleLowerCase();
      if (!seen.has(key)) { seen.add(key); out.push(tag); }
    }
  }
  return out;
}
