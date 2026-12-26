/**
 * KEY-819: a source in a note reads as a citation: the passage, then a dash and where it is from ("— Al-Fatihah 1:4",
 * "— المتنبي", "— al-Faruqi, Al Tawhid, p. 31"). The note itself is kept as before, with its `[[target|label]]` link, so
 * folders, links between notes, search and exports go on reading it, and notes written before change by themselves.
 */
import { commentaryTarget } from './note-targets';
import { SURAH_NAMES_AR, SURAH_NAMES_EN } from './quran-wird';
import { parseBookTarget, parsePoetryTarget, parseQuranTarget, splitRelation, studyLinks, validStudyTarget } from './study-notes';
import { normalizeArabicText } from './utils/text-normalizer';

export type CitationLang = 'ar' | 'en';
/** What is known of a source beyond its link: the poet, the hadith's number, the book's author. */
export interface SourceFacts {
  /** The words of the source itself. */
  passage?: string;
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

/** The one word a target is about: as its label says it, or as it stands in the passage. */
const wordOf = (word: number | undefined, label: string, passage = '') => word ? / · ([^·]+)$/u.exec(label)?.[1].trim() || passage.split(/\s+/u).filter(Boolean)[word - 1] || '' : '';
const withWord = (where: string, word: string) => word ? `${where} · ${word}` : where;

/** Where a passage is from, without the dash. `label` is what the link was given when it was written. */
export function citation(target: string, label: string, lang: CitationLang, facts: SourceFacts = {}): string {
  const said = label && label !== target ? label.trim() : '';
  const quran = parseQuranTarget(target);
  if (quran) {
    const name = (lang === 'ar' ? SURAH_NAMES_AR : SURAH_NAMES_EN)[quran.surah - 1] ?? String(quran.surah);
    const range = quran.to > quran.from ? `${digits(quran.from, lang)}–${digits(quran.to, lang)}` : digits(quran.from, lang);
    return withWord(lang === 'ar' ? `${name}: ${range}` : `${name} ${quran.surah}:${range}`, wordOf(quran.word, said, facts.passage));
  }
  if (target.startsWith('sunnah:') && facts.collection && facts.number) return lang === 'ar' ? `${facts.collection}: ${digits(facts.number, lang)}` : `${facts.collection} ${facts.number}`;
  if (target.startsWith('poetry:') && facts.author) return withWord(facts.author.trim(), wordOf(parsePoetryTarget(target)?.word, said));
  const book = parseBookTarget(target);
  if (book && (facts.title || facts.author)) {
    const page = book.page ? lang === 'ar' ? `ص ${digits(book.page, lang)}` : `p. ${book.page}` : '';
    return [facts.author?.trim(), facts.title && shortTitle(facts.title), page].filter(Boolean).join(lang === 'ar' ? '، ' : ', ');
  }
  return said || target;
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
    const words = plain(next[1]), whole = plain(passage);
    if (words && whole && (whole === words || ` ${whole} `.includes(` ${words} `))) { said = next[1].replace(/^>\s?/gmu, '').trim(); at += next[0].length; }
  }
  const gap = /^(?:[ \t]*\n)*/u.exec(content.slice(at))![0].length;
  return { target: link.target, label: link.label, passage: said, lead: content.slice(0, at).trimEnd(), body: content.slice(at + gap) };
}
/** Where a comment in a book stands: `{"page":5,"text":"…"}`, or `{"cfi":"…","text":"…"}` in a book without pages. */
function bookPlace(sourceRef: string, workId: string): { target: string; passage: string } | null {
  if (!sourceRef.startsWith('{')) return null;
  try {
    const at = JSON.parse(sourceRef) as { page?: unknown; cfi?: unknown; text?: unknown }, said = typeof at.text === 'string' ? at.text.replace(/\s+/gu, ' ').trim() : '';
    // Some PDF files name their letters by signs of their own, which no font can show; such words are not quoted.
    const passage = /\p{Co}/u.test(said) ? '' : said;
    const place = typeof at.cfi === 'string' && at.cfi ? `#cfi=${encodeURIComponent(at.cfi)}` : Number.isSafeInteger(at.page) && Number(at.page) > 0 ? `#p=${at.page}` : '';
    const exact = `book:${workId}${place}`;
    return { target: isSourceTarget(exact) ? exact : `book:${workId}`, passage };
  } catch { return null; }
}
/**
 * KEY-836: what a comment is about. A comment on an ayah or on words of a book is kept beside them and its text has no link,
 * so in Notes it stood there without saying which ayah, or which words of the book, it was on.
 */
export function commentSource(note: { content: string; sourceRef?: string; workId?: string }): NoteSource | null {
  const book = note.workId && note.sourceRef ? bookPlace(note.sourceRef, note.workId) : null;
  if (book) return isSourceTarget(book.target) ? { ...book, label: book.target, lead: '', body: note.content } : null;
  const target = commentaryTarget(note.sourceRef) ?? (/^poetry:ashaar:\d+:\d+:\d+$/u.test(note.sourceRef ?? '') ? note.sourceRef : null);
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
