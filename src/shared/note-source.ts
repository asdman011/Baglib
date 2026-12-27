/**
 * KEY-819: a source in a note reads as a citation: the passage, then a dash and where it is from ("— Al-Fatihah 1:4",
 * "— المتنبي", "— al-Faruqi, Al Tawhid, p. 31"). The note itself is kept as before, with its `[[target|label]]` link, so
 * folders, links between notes, search and exports go on reading it, and notes written before change by themselves.
 */
import { commentaryTarget } from './note-targets';
import { findWords, markWords, sameWords, wordsOfTarget, type MarkedPassage } from './passage-words';
import { SURAH_NAMES_AR, SURAH_NAMES_EN } from './quran-wird';
import { parseBookTarget, parseQuranTarget, splitRelation, studyLinks, studyNoteHeading, validStudyTarget } from './study-notes';
import { normalizeArabicText } from './utils/text-normalizer';

export type CitationLang = 'ar' | 'en';
/** What is known of a source beyond its link: the poet, the hadith's number, the book's author. */
export interface SourceFacts {
  /** The words of the source itself. */
  passage?: string;
  /** Where the words that the target names stand in them. */
  words?: { from: number; to: number };
  author?: string;
  title?: string;
  /** The hadith's collection and number. */
  collection?: string;
  number?: string;
}

const digits = (value: string | number, lang: CitationLang) => lang === 'ar' ? String(value).replace(/\d/gu, digit => '٠١٢٣٤٥٦٧٨٩'[+digit]) : String(value);

/** "Al Tawhid: Its Implications for Thought and Life (Issues in …)" is cited as "Al Tawhid"; the whole title is in the hint. */
export function shortTitle(title: string): string {
  const whole = title.replace(/\s+/gu, ' ').trim();
  const cut = whole.split(/\s*[:：(（[؛]|\s+[-–—]\s+/u)[0].trim();
  return cut.length >= 4 ? cut : whole;
}

/** The words a target is about, in short: as its label says them, or as they stand in the passage. */
const wordsOf = (target: string, label: string, facts: SourceFacts) => {
  if (!wordsOfTarget(target)) return '';
  const words = / · ([^·]+)$/u.exec(label)?.[1].trim() || markWords(facts.passage ?? '', facts.words ?? null).marked;
  return words.length > 48 ? `${words.slice(0, 44).replace(/\s+\S*$/u, '')} …` : words;
};
const withWord = (where: string, word: string) => word ? `${where} · ${word}` : where;
/** The label of a link without the words it names, for a place where the words themselves are seen. */
export const labelWithoutWords = (target: string, label: string): string => wordsOfTarget(target) ? label.replace(/ · [^·]+$/u, '') : label;

const pageName = (page: number, lang: CitationLang) => lang === 'ar' ? `صفحة ${digits(page, lang)}` : `Page ${page}`;
const KINDS: [RegExp, string, string][] = [[/^book:/u, 'كتاب', 'A book'], [/^media:/u, 'محاضرة', 'A lecture'], [/^sunnah:/u, 'حديث', 'A hadith'], [/^poetry:/u, 'بيت من الشعر', 'A verse of poetry']];
/** Until BagLib knows the source, or when it is gone: what it is, never its address. */
function unnamed(target: string, lang: CitationLang): string {
  const page = parseBookTarget(target)?.page, kind = KINDS.find(([start]) => start.test(target));
  return page ? pageName(page, lang) : kind ? kind[lang === 'ar' ? 1 : 2] : target;
}

/** A comment on a page itself says the page and the book, and nothing else. */
export function pageCitation(target: string, lang: CitationLang, facts: SourceFacts = {}, apart: (name: string) => string = name => name): string {
  const book = parseBookTarget(target);
  if (!book?.page || !facts.title) return citation(target, target, lang, facts, apart);
  return `${pageName(book.page, lang)} · ${apart(shortTitle(facts.title))}`;
}

/** Where a passage is from, without the dash. `label` is what the link was given when it was written. */
export function citation(target: string, label: string, lang: CitationLang, facts: SourceFacts = {}, apart: (name: string) => string = name => name): string {
  const said = label && label !== target ? label.trim() : '';
  const quran = parseQuranTarget(target);
  if (quran) {
    const name = (lang === 'ar' ? SURAH_NAMES_AR : SURAH_NAMES_EN)[quran.surah - 1] ?? String(quran.surah);
    const range = quran.to > quran.from ? `${digits(quran.from, lang)}–${digits(quran.to, lang)}` : digits(quran.from, lang);
    return withWord(lang === 'ar' ? `${name}: ${range}` : `${name} ${quran.surah}:${range}`, wordsOf(target, said, facts));
  }
  if (target.startsWith('sunnah:') && facts.collection && facts.number) return withWord(lang === 'ar' ? `${facts.collection}: ${digits(facts.number, lang)}` : `${facts.collection} ${facts.number}`, wordsOf(target, said, facts));
  if (target.startsWith('poetry:') && facts.author) return withWord(facts.author.trim(), wordsOf(target, said, facts));
  const book = parseBookTarget(target);
  if (book && (facts.title || facts.author)) {
    const page = book.page ? lang === 'ar' ? `ص ${digits(book.page, lang)}` : `p. ${book.page}` : '';
    return [facts.author && apart(facts.author.trim()), facts.title && apart(shortTitle(facts.title)), page].filter(Boolean).join(lang === 'ar' ? '، ' : ', ');
  }
  return said || unnamed(target, lang);
}

const CITED = /^(?:quran|sunnah|poetry|book|media):/u;
/** A passage or a page, and not another note, a recording or a person. */
export const isSourceTarget = (target: string) => CITED.test(target) && validStudyTarget(target);

export interface NoteSource {
  target: string;
  label: string;
  /** The source's words as they stand in the note, when the note has them. */
  passage: string;
  /** What the note begins with: the link and those words. The rest is the reader's own. */
  lead: string;
  body: string;
  /** The sentence of a book around the words, as it was kept with the comment on them. */
  around?: { before: string; after: string };
  /** The colour the comment has in the book. */
  color?: string;
  /** A comment on a page itself: no words were chosen. */
  pageOnly?: boolean;
}

/**
 * KEY-838: the passage as it is read over a note, parted at the words the note is about: they are marked in their own
 * ayah, hadith, verse or sentence. `facts` is what BagLib knows of the source; without it the words stand alone.
 */
export function quotedPassage(source: Pick<NoteSource, 'target' | 'passage' | 'around'>, facts: SourceFacts = {}): MarkedPassage {
  const { passage: said, around } = source;
  if (around && said) return { before: around.before, marked: said, after: around.after };
  const whole = facts.passage ?? '';
  if (!whole) return { before: said, marked: '', after: '' };
  // The words as they were kept decide, when the text of a source was numbered otherwise at that time.
  const named = facts.words ? markWords(whole, facts.words) : null;
  if (named && (!said || !named.marked || sameWords(named.marked, said))) return named;
  const found = said ? findWords(whole, said) : null;
  return found ? markWords(whole, found) : named ?? markWords(whole, null);
}

/** The source's words as they begin a note: a quotation, so that they are not taken for the reader's. */
export const quotation = (text = ''): string => text.trim().split('\n').map(line => `> ${line}`.trimEnd()).join('\n').replace(/^>$/u, '');

/** Is this title only the note's first words, or its source? A title that the reader gave is neither. */
export function titleIsDerived(title: string, content: string, names: readonly string[] = [], source: Pick<NoteSource, 'body'> | null = noteSource(content)): boolean {
  const said = title.trim();
  return !!said && (said === studyNoteHeading(content).trim() || said === ownHeading(content, source).trim() || names.some(name => name.trim() === said));
}
/** The first words of the reader's own in a note, without the source over them and a quotation from it. */
export function ownHeading(content: string, source: Pick<NoteSource, 'body'> | null = noteSource(content)): string {
  return studyNoteHeading(source ? source.body.replace(/^\s*(?:>[^\n]*(?:\n|$))+/u, '') : content);
}

const plain = (text: string) => normalizeArabicText(text.replace(/[*_>«»“”"﴿﴾]/gu, ' ').replace(/\p{M}|ـ/gu, ''), { normalizeTaaMarbuta: false }).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();

/**
 * The source a note stands under: a link alone on its first line. The paragraph after it belongs to it as well when it
 * holds the source's words (`passage`, as BagLib has them), or a part of them: that is how a note begun from a selection
 * was written. Anything else is the reader's.
 */
export function noteSource(content: string, passage = ''): NoteSource | null {
  const first = /^\s*(\[\[[^\]\n]+\]\])[ \t]*(?:\n|$)/u.exec(content);
  if (!first) return null;
  const link = studyLinks(first[1])[0];
  if (!link || link.embed || link.relation || !isSourceTarget(link.target)) return null;
  let at = first[0].length, said = '';
  const next = /^(?:[ \t]*\n)*([^\n]+(?:\n(?![ \t]*\n)[^\n]+)*)/u.exec(content.slice(at));
  if (next && passage) {
    // Ayahs chosen together are kept without the numbers that stand between them in the passage.
    const words = plain(next[1]), whole = plain(passage), holds = (text: string, part: string) => !!part && ` ${text} `.includes(` ${part} `);
    if (words && whole && (holds(whole, words) || holds(whole.replace(/(?<= )\p{N}+(?: |$)/gu, ''), words.replace(/(?<= )\p{N}+(?: |$)/gu, '').trim()))) { said = next[1].replace(/^>\s?/gmu, '').trim(); at += next[0].length; }
  }
  // A quotation straight under a link to words is those words; and BagLib has no text of a page or a lecture to compare with.
  if (!said && next && (/^(?:book|media):/u.test(link.target) || wordsOfTarget(link.target)) && next[1].split('\n').every(line => /^>\s?/u.test(line))) { said = next[1].replace(/^>\s?/gmu, '').trim(); at += next[0].length; }
  const gap = /^(?:[ \t]*\n)*/u.exec(content.slice(at))![0].length;
  return { target: link.target, label: link.label, passage: said, lead: content.slice(0, at).trimEnd(), body: content.slice(at + gap) };
}
/** Where a comment in a book stands: `{"page":5,"text":"…"}`, or `{"cfi":"…","text":"…"}` in a book without pages; `before` and `after` are its sentence. */
function bookPlace(sourceRef: string, workId: string): Pick<NoteSource, 'target' | 'passage' | 'around' | 'color' | 'pageOnly'> | null {
  if (!sourceRef.startsWith('{')) return null;
  try {
    const at = JSON.parse(sourceRef) as Record<'page' | 'cfi' | 'text' | 'before' | 'after' | 'color', unknown>, said = typeof at.text === 'string' ? at.text.replace(/\s+/gu, ' ').trim() : '';
    const beside = (text: unknown) => typeof text === 'string' && !/\p{Co}/u.test(text) ? text.slice(0, 400) : '', before = beside(at.before), after = beside(at.after);
    // Some PDF files name their letters by signs of their own, which no font can show; such words are not quoted.
    const passage = /\p{Co}/u.test(said) ? '' : said;
    const place = typeof at.cfi === 'string' && at.cfi ? `#cfi=${encodeURIComponent(at.cfi)}` : Number.isSafeInteger(at.page) && Number(at.page) > 0 ? `#p=${at.page}` : '';
    const exact = `book:${workId}${place}`;
    return { target: isSourceTarget(exact) ? exact : `book:${workId}`, passage, ...(passage && (before || after) ? { around: { before, after } } : {}), ...(typeof at.color === 'string' ? { color: at.color } : {}), ...(!said && place.startsWith('#p=') ? { pageOnly: true } : {}) };
  } catch { return null; }
}
/**
 * KEY-836: what a comment is about. A comment on an ayah or on words of a book is kept beside them and its text has no link,
 * so in Notes it stood there without saying which ayah, or which words of the book, it was on.
 */
export function commentSource(note: { content: string; sourceRef?: string; workId?: string }): NoteSource | null {
  const book = note.workId && note.sourceRef ? bookPlace(note.sourceRef, note.workId) : null;
  if (book) return isSourceTarget(book.target) ? { ...book, label: book.target, lead: '', body: note.content } : null;
  const target = commentaryTarget(note.sourceRef) ?? (/^poetry:ashaar:\d+:\d+:\d+(?:#w\d+(?:-\d+)?)?$/u.test(note.sourceRef ?? '') ? note.sourceRef : null);
  return target && isSourceTarget(target) ? { target, label: target, passage: '', lead: '', body: note.content } : null;
}
/** The note again, with other words of the reader's own. */
export const withSource = (source: Pick<NoteSource, 'lead'> | null, body: string): string => source ? body.trim() ? `${source.lead}\n\n${body.replace(/^\n+/u, '')}` : source.lead : body;

/** A note's text for reading elsewhere (a message, a document): each link is its citation, alone on a line after a dash. */
export function readableNote(content: string, cite: (target: string, label: string) => string): string {
  return content.split('\n').map(line => {
    const links = studyLinks(line);
    if (!links.length) return line;
    const alone = links.length === 1 && !line.replace(line.slice(links[0].start, links[0].end), '').trim();
    let text = line;
    for (const link of links.reverse()) text = text.slice(0, link.start) + (alone && isSourceTarget(link.target) ? '— ' : '') + cite(link.target, link.label) + text.slice(link.end);
    return text;
  }).join('\n');
}

/**
 * In the block editor a link is its citation, and carries this address: the link as it is written in the note, and the words
 * shown for it. When those words are still there on saving, the link goes back exactly as it was; when the reader changed
 * them, they are its new label. The address travels with a canvas, so this holds after BagLib is closed.
 */
const LINK_SCHEME = 'baglib-link:';
export interface EditorDelta { insert?: unknown; attributes?: Record<string, unknown> }
type Cite = (target: string, label: string) => string;

/** The target a citation in the editor opens, or null for another address. */
export function editorLinkTarget(href: string): string | null {
  return readAddress(href)?.target ?? null;
}
function readAddress(href: unknown): { inner: string; shown: string; target: string; label: string } | null {
  if (typeof href !== 'string' || !href.startsWith(LINK_SCHEME)) return null;
  try {
    const [inner, shown] = JSON.parse(decodeURIComponent(href.slice(LINK_SCHEME.length))) as [string, string];
    const parts = linkParts(inner);
    return parts && typeof shown === 'string' ? { inner, shown, target: parts.target, label: parts.label } : null;
  } catch { return null; }
}
/** The parts of a `[[…]]` the editor can show as a citation; null for what it keeps as written, such as a recording. A `!` first: put in whole. */
function linkParts(inner: string): { head: string; target: string; label: string } | null {
  if (PARAGRAPH_NAME.test(inner)) return { head: inner, target: inner, label: '' };
  const [head, ...rest] = inner.replace(/^!/u, '').split('|');
  const { target } = splitRelation(head);
  if (!validStudyTarget(target) || target.startsWith('voice:')) return null;
  return { head, target, label: rest.join('|') || target };
}
function cited(inner: string, alone: boolean, cite: Cite, attributes: Record<string, unknown> = {}, passage?: Passage): EditorDelta | null {
  const parts = linkParts(inner);
  if (!parts || PARAGRAPH_NAME.test(inner)) return null;
  // Put in whole (KEY-836): the words themselves, and under them where they are from.
  const words = alone && inner.startsWith('!') ? passage?.(parts.target)?.trim() : '';
  const shown = (words ? words + '\n' : '') + (alone && isSourceTarget(parts.target) ? '— ' : '') + cite(parts.target, parts.label);
  return { insert: shown, attributes: { ...attributes, link: LINK_SCHEME + encodeURIComponent(JSON.stringify([inner, shown])) } };
}
const LINK = /(!?)\[\[([^\]\n]+)\]\]/gu;
/** The name of a paragraph, as a link to it was written (`note-paragraphs.ts`); the reader sees a small sign for it. */
const PARAGRAPH_NAME = /^\^[a-z0-9]{6}$/u, NAMED = /[ \t](\^[a-z0-9]{6})[ \t]*$/u, NAME_SIGN = '¶';
type Passage = (target: string) => string;

/** The links of one line as citations. A line shown before (kept with a canvas) is told again, in the language of now. */
export function showLinks(delta: EditorDelta[], cite: Cite, passage?: Passage): EditorDelta[] {
  const line = delta.map(part => typeof part.insert === 'string' ? part.insert : '\uFFFC').join('');
  const only = /^\s*!?\[\[[^\]\n]+\]\]\s*$/u.test(line);
  const last = delta[delta.length - 1], named = last && typeof last.insert === 'string' && !last.attributes?.code && !last.attributes?.link && NAMED.exec(last.insert);
  if (named) {
    const before = String(last.insert).slice(0, named.index);
    const sign = { insert: NAME_SIGN, attributes: { link: LINK_SCHEME + encodeURIComponent(JSON.stringify([named[1], NAME_SIGN])) } };
    return [...showLinks([...delta.slice(0, -1), ...(before ? [{ ...last, insert: before }] : [])], cite, passage), { insert: ' ' }, sign];
  }
  return delta.flatMap((part): EditorDelta[] => {
    if (typeof part.insert !== 'string' || part.attributes?.code) return [part];
    const known = readAddress(part.attributes?.link);
    if (known) return part.insert === known.shown ? [cited(known.inner, /(?:^|\n)— /u.test(known.shown), cite, part.attributes, passage) ?? part] : [part];
    if (part.attributes?.link || !part.insert.includes('[[')) return [part];
    const out: EditorDelta[] = [];
    let at = 0;
    for (const found of part.insert.matchAll(LINK)) {
      const shown = cited(found[1] + found[2], only, cite, part.attributes, passage);
      if (!shown) continue;
      if (found.index > at) out.push({ ...part, insert: part.insert.slice(at, found.index) });
      out.push(shown);
      at = found.index + found[0].length;
    }
    if (!at) return [part];
    if (at < part.insert.length) out.push({ ...part, insert: part.insert.slice(at) });
    return out;
  });
}
/** The citations of one line as links again. A link the reader formatted in part is one link still. */
export function writeLinks(delta: EditorDelta[]): EditorDelta[] {
  const out: EditorDelta[] = [];
  for (let at = 0; at < delta.length; at++) {
    const link = delta[at].attributes?.link, known = readAddress(link);
    if (!known) { out.push(delta[at]); continue; }
    let text = String(delta[at].insert ?? '');
    // A format on the whole link (bold) stays on it.
    let { link: _link, ...formats } = delta[at].attributes!;
    while (at + 1 < delta.length && delta[at + 1].attributes?.link === link) {
      const part = delta[++at];
      text += String(part.insert ?? '');
      formats = Object.fromEntries(Object.entries(formats).filter(([name, value]) => JSON.stringify(part.attributes![name]) === JSON.stringify(value)));
    }
    const push = (insert: string) => { out.push(Object.keys(formats).length ? { insert, attributes: formats } : { insert }); };
    if (PARAGRAPH_NAME.test(known.inner)) { push(text.replace(NAME_SIGN, known.inner)); continue; }
    const label = text.replace(/^\s*—\s*/u, '').replace(/[[\]|\r\n]/gu, ' ').trim(), whole = known.inner.startsWith('!');
    if (label) push(whole ? `![[${known.inner.slice(1)}]]` : text === known.shown ? `[[${known.inner}]]` : `[[${known.inner.split('|')[0]}|${label}]]`);
  }
  return out;
}
/** The citations of one line as plain words, for a page or a document outside BagLib. */
export const plainLinks = (delta: EditorDelta[]): EditorDelta[] => delta.map(part => {
  if (!readAddress(part.attributes?.link)) return part;
  const { link: _link, ...attributes } = part.attributes!;
  return { ...part, attributes };
});
/** Every line of a document as the block editor keeps it: paragraphs, lists, and the cells of tables. */
export function eachLine(value: unknown, change: (delta: EditorDelta[]) => EditorDelta[], skip: (value: Record<string, unknown>) => boolean = () => false): void {
  if (Array.isArray(value)) { for (const item of value) eachLine(item, change, skip); return; }
  if (!value || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  if (skip(record)) return;
  if (Array.isArray(record.delta)) { record.delta = change(record.delta as EditorDelta[]); return; }
  for (const item of Object.values(record)) eachLine(item, change, skip);
}
