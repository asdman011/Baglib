/**
 * KEY-626..KEY-628, KEY-633: the physical-library scanner.
 *
 * Cover photos go into a scan inbox (files under the user-data folder, never the database) until the reader files them.
 * This module holds the shared shapes and the pure rules: reading a cover's lines, judging a match, choosing a cover.
 * Nothing here invents a value: a field the evidence does not give stays empty and the scan asks for a look.
 */
import { normalizeArabicText } from './utils/text-normalizer';

export type ScanStatus = 'queued' | 'reading' | 'searching' | 'ready' | 'review' | 'failed' | 'filed' | 'skipped';
export type CoverChoice = 'online' | 'photo';

/** Why a scan needs a look. Each maps to a translated sentence. */
export type ScanReason =
  | 'no-text'
  | 'no-title'
  | 'no-match'
  | 'weak-match'
  | 'duplicate'
  | 'same-volume-owned'
  | 'invalid-volume'
  | 'read-failed';

/** The fields a filed book gets. Every one is optional: empty means the evidence did not give it. */
export interface ScanFields {
  title?: string;
  subtitle?: string;
  authors?: string[];
  muhaqqiq?: string;
  translators?: string[];
  publisher?: string;
  /** As printed, e.g. «الطبعة الثانية» or "2nd edition". */
  edition?: string;
  editionNumber?: number;
  /** Gregorian year, only when the evidence gives it with certainty. */
  publicationYear?: number;
  /** The year exactly as printed, e.g. «١٤٢٥هـ». */
  yearLabel?: string;
  language?: string;
  isbn?: string;
  seriesTitle?: string;
  volumeNumber?: string;
  totalVolumes?: number;
  description?: string;
  pagesCount?: number;
  workTypeId?: string;
  categoryId?: string;
}

export type ScanField = keyof ScanFields;

/** The fields a reader expects on every physical book; an empty one is shown as missing. */
export const EXPECTED_FIELDS: readonly ScanField[] = ['title', 'authors', 'publisher', 'edition', 'publicationYear', 'language', 'isbn'];

export interface ImageSize { width: number; height: number }

export interface ScanCover {
  /** Absolute path of a cached picture. */
  path: string;
  size?: ImageSize;
  /** Where an online cover came from, e.g. "Open Library". */
  source?: string;
}

export interface ScanDuplicate {
  workId: string;
  title: string;
  /** The library copy is already a physical (or physical and digital) book. */
  physical: boolean;
  volumeNumber?: string;
  how: 'isbn' | 'title';
}

export interface DigitalCandidate {
  id: string;
  provider: 'shamela' | 'internetarchive' | 'gutenberg' | 'openlibrary' | 'other';
  providerName: string;
  title: string;
  author?: string;
  year?: number;
  format?: string;
  /** Shamela book number, when the provider is Shamela. */
  shamelaId?: number;
  downloadUrl?: string;
  sourceUrl?: string;
  score: number;
}

export interface ScanItem {
  id: string;
  /** The cover photo as kept by the scanner (already turned upright and reduced). */
  photo: ScanCover;
  /** A high-contrast black-on-white copy made for OCR (light print on dark covers reads badly otherwise). */
  ocrPath?: string;
  /** An optional second photo of the title or rights page. */
  imprint?: ScanCover;
  /** The original file name, for the reader's orientation. */
  name: string;
  addedAt: string;
  status: ScanStatus;
  reasons: ScanReason[];
  /** What the cover itself said (OCR), kept so the reader can compare. */
  readLines?: string[];
  engine?: string;
  fields: ScanFields;
  /** Fields the reader typed; a re-search never overwrites them. */
  edited?: ScanField[];
  onlineCover?: ScanCover;
  /** Unset means the session default. */
  coverChoice?: CoverChoice;
  matchedBy?: 'isbn' | 'catalogue' | 'shamela' | 'none';
  matchProvider?: string;
  confidence: number;
  duplicate?: ScanDuplicate;
  /** When the reader chose to add a copy anyway. */
  keepDuplicate?: boolean;
  filedWorkId?: string;
  digital?: { candidates: DigitalCandidate[]; searchedAt: string; attached?: string; error?: string };
  error?: string;
  /** Who read the cover: the local OCR engine or Gemini (KEY-629). */
  readBy?: 'ocr' | 'gemini';
  /** Why Gemini could not read this cover (an AI error code); local OCR was used instead. */
  visionError?: string;
}

export interface ScanStamp { room?: string; bookcase?: string; shelf?: string; shelfSection?: string }

export interface ScanSession {
  id: string;
  name: string;
  createdAt: string;
  stamp: ScanStamp;
  /** The cover a new scan uses unless the reader switches it: the online one by default. */
  defaultCover: CoverChoice;
  /** KEY-629: covers are read by Gemini with the reader's own key; local OCR stays the fallback. */
  vision?: boolean;
  items: ScanItem[];
}

export interface ScanSessionSummary { id: string; name: string; createdAt: string; total: number; filed: number; review: number; ready: number; working: number }

export interface ScanCounts { total: number; ready: number; review: number; working: number; filed: number; failed: number; skipped: number }

export function countScans(items: readonly ScanItem[]): ScanCounts {
  const counts: ScanCounts = { total: items.length, ready: 0, review: 0, working: 0, filed: 0, failed: 0, skipped: 0 };
  for (const item of items) {
    if (item.status === 'ready') counts.ready++;
    else if (item.status === 'review') counts.review++;
    else if (item.status === 'filed') counts.filed++;
    else if (item.status === 'failed') counts.failed++;
    else if (item.status === 'skipped') counts.skipped++;
    else counts.working++;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

const EASTERN = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN = '۰۱۲۳۴۵۶۷۸۹';
export function latinDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/gu, digit => String(EASTERN.includes(digit) ? EASTERN.indexOf(digit) : PERSIAN.indexOf(digit)));
}

const clean = (text: string) => text.replace(/[‎‏‪-‮]/gu, '').replace(/\s+/gu, ' ').trim();
/** Punctuation and symbols only, or a lone number. */
const NOISE = /^[\p{P}\p{S}\p{N}\s]*$/u;

/** A comparison key: no tashkeel, one alef, no tatweel, Latin lower case, no punctuation. Never stored. */
export function matchKey(text: string | undefined): string {
  if (!text) return '';
  return normalizeArabicText(latinDigits(text), { normalizeTaaMarbuta: true })
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** Cover words that are not part of a title when searching a catalogue. */
const QUERY_NOISE = /^(?:كتاب|الكتاب|سلسلة|موسوعة)\s+/u;
export function queryTitle(title: string): string {
  return clean(title.replace(QUERY_NOISE, '').replace(/[«»"“”()[\]]/gu, ' '));
}

/** Word overlap of two titles, 0..1, on comparison keys, ignoring the article ال. */
export function titleSimilarity(first: string | undefined, second: string | undefined): number {
  const words = (text: string | undefined) => new Set(matchKey(text).split(' ').filter(word => word.length > 1).map(word => word.replace(/^ال(?=\S{2,})/u, '')));
  const a = words(first), b = words(second);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared / Math.min(a.size, b.size) * (2 * Math.min(a.size, b.size) / (a.size + b.size)) ** 0.5;
}

/**
 * How much of both titles the shared words cover, 0..1 (shared words over the longer title). A one-word reading never
 * "matches" a five-word catalogue title this way, which word overlap alone allowed.
 */
export function titleCoverage(first: string | undefined, second: string | undefined): number {
  const words = (text: string | undefined) => new Set(matchKey(text).split(' ').filter(word => word.length > 1).map(word => word.replace(/^ال(?=\S{2,})/u, '')));
  const cover = (one: Set<string>, other: Set<string>) => {
    if (!one.size || !other.size) return 0;
    let shared = 0;
    for (const word of one) if (other.has(word)) shared++;
    return shared / Math.max(one.size, other.size);
  };
  // A catalogue subtitle after ":" or " - " is not held against the cover.
  const main = (text: string | undefined) => text?.split(/\s*[:：؛]\s*|\s+[-–—]\s+/u)[0];
  return Math.max(cover(words(first), words(second)), cover(words(main(first)), words(main(second))));
}

/** A catalogue title close enough to the cover's to be the same book. */
export function sameTitle(read: string | undefined, found: string | undefined): boolean {
  return titleSimilarity(read, found) >= 0.6 && titleCoverage(read, found) >= 0.5;
}

// ---------------------------------------------------------------------------
// Numbers written as words
// ---------------------------------------------------------------------------

const ARABIC_ORDINALS: [RegExp, number][] = [
  [/^(?:الأول|الاول|الأولى|الاولى|أول|اول)$/u, 1], [/^(?:الثاني|الثانية|ثاني)$/u, 2], [/^(?:الثالث|الثالثة)$/u, 3],
  [/^(?:الرابع|الرابعة)$/u, 4], [/^(?:الخامس|الخامسة)$/u, 5], [/^(?:السادس|السادسة)$/u, 6], [/^(?:السابع|السابعة)$/u, 7],
  [/^(?:الثامن|الثامنة)$/u, 8], [/^(?:التاسع|التاسعة)$/u, 9], [/^(?:العاشر|العاشرة)$/u, 10],
  [/^(?:الحادي عشر|الحادية عشرة)$/u, 11], [/^(?:الثاني عشر|الثانية عشرة)$/u, 12], [/^(?:الثالث عشر|الثالثة عشرة)$/u, 13],
  [/^(?:الرابع عشر|الرابعة عشرة)$/u, 14], [/^(?:الخامس عشر|الخامسة عشرة)$/u, 15], [/^(?:العشرون|العشرين)$/u, 20],
];
const ARABIC_COUNTS: Record<string, number> = { 'مجلدين': 2, 'جزأين': 2, 'جزئين': 2, 'ثلاثة': 3, 'ثلاث': 3, 'أربعة': 4, 'اربعة': 4, 'أربع': 4, 'خمسة': 5, 'خمس': 5, 'ستة': 6, 'ست': 6, 'سبعة': 7, 'سبع': 7, 'ثمانية': 8, 'ثماني': 8, 'تسعة': 9, 'تسع': 9, 'عشرة': 10, 'عشر': 10 };
const ENGLISH_ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };

/** A number from digits (any script), an Arabic ordinal, an English word or a Roman numeral. */
export function wordNumber(raw: string): number | undefined {
  const text = latinDigits(clean(raw));
  if (/^\d{1,3}$/u.test(text)) return Number(text);
  for (const [pattern, value] of ARABIC_ORDINALS) if (pattern.test(text)) return value;
  const lower = text.toLowerCase();
  return ENGLISH_ORDINALS[lower] ?? ROMAN[lower];
}

// ---------------------------------------------------------------------------
// Reading a cover
// ---------------------------------------------------------------------------

export interface CoverLine { text: string; height: number; y: number }

const AUTHOR_MARK = /^(?:نظم\s+وشرح|نظمه\s+وشرحه|تأليف|تاليف|تصنيف|بقلم|إعداد|اعداد|جمع|جمعه|لمؤلفه|للإمام|للامام|للشيخ|للحافظ|للعلامة|للعلّامة|للقاضي|للأستاذ|للاستاذ|للدكتور|by|written by)(?=[\s:：]|$)\s*[:：]?\s*/iu;
const MUHAQQIQ_MARK = /^(?:(?:دراسة\s+و)?تحقيق(?:\s+وتعليق|\s+وتخريج|\s+ودراسة)?|حققه(?:\s+وعلق\s+عليه)?|حقّقه|اعتنى\s+به|اعتنى\s+بها|عني\s+به|عُني\s+به|ضبطه(?:\s+وصححه)?|ضبط\s+وتعليق|تخريج|edited\s+by|edited\s+and\s+annotated\s+by|ed\.)(?=[\s:：]|$)\s*[:：]?\s*/iu;
const TRANSLATOR_MARK = /^(?:ترجمة|ترجمه|ترجمها|تعريب|نقله\s+إلى\s+العربية|translated\s+by|translation\s+by|trans\.)(?=[\s:：]|$)\s*[:：]?\s*/iu;
const PUBLISHER_START = /^(?:دار|مكتبة|مكتبه|مؤسسة|مؤسسه|المكتب|منشورات|شركة|شركه|مطبعة|مطبعه|الناشر)\s/u;
const PUBLISHER_END = /\b(?:press|publishing|publishers|publisher|books|editions|verlag|house|ltd|inc)\.?$/iu;
const EDITION = /(?:^|\s)(?:الطبعة|الطبعه|ط\.?)\s+([^\s،,]+(?:\s+عشرة?)?)|\b(\d{1,2}|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)(?:st|nd|rd|th)?\s+(?:revised\s+)?edition\b/iu;
const VOLUME = /(?:^|\s)(?:الجزء|الجزؤ|الجزء رقم|المجلد|المجلّد|ج\.?|مج\.?)\s*[:：]?\s*([^\s،,)]+(?:\s+عشر[ة]?)?)|\b(?:volume|vol\.?|part|book)\s+([0-9ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten)\b/iu;
const TOTAL_VOLUMES = /(?:في|فى)\s+([^\s]+)\s+(?:مجلدات|مجلدا|أجزاء|اجزاء|مجلدين|جزأين|جزئين)|(\d+)\s*(?:مجلدات|أجزاء|اجزاء|مج)\b|\(?(\d+)\s*vols?\.?\)?|in\s+(\w+)\s+volumes/iu;
const HIJRI_YEAR = /(\d{3,4})\s*(?:هـ|ه\b|هجرية|هجري)/u;
const GREGORIAN_YEAR = /(?:^|\D)((?:1[89]|20)\d{2})\s*(?:م\b|م$|ميلادي|ad\b)?/iu;
const PUBLISHER_MARK = /^(?:الناشر|publisher)(?=[\s:：]|$)\s*[:：]?\s*/iu;
const TITLE_LEAD = /^(?:شرح|كتاب|مختصر|تفسير|حاشية|تهذيب|تحفة|تحقيق\s+كتاب|فتح|موسوعة)$/u;
const SERIES_MARK = /^(?:سلسلة|series)\s*[:：]?\s*/iu;
const ISBN_LINE = /\bisbn\b|ردمك|ر\.د\.م\.ك/iu;

function volumeFrom(text: string): string | undefined {
  const match = VOLUME.exec(text);
  if (!match) return undefined;
  const value = wordNumber(match[1] ?? match[2] ?? '');
  return value ? String(value) : undefined;
}

function totalFrom(text: string): number | undefined {
  const match = TOTAL_VOLUMES.exec(text);
  if (!match) return undefined;
  const raw = clean(match[1] ?? match[2] ?? match[3] ?? match[4] ?? '');
  if (/مجلدين|جزأين|جزئين/u.test(match[0]) && !raw.match(/\d/u)) return 2;
  return wordNumber(raw) ?? ARABIC_COUNTS[raw];
}

function editionFrom(text: string): { label: string; number?: number } | undefined {
  const match = EDITION.exec(text);
  if (!match) return undefined;
  const number = match[1] ? wordNumber(match[1]) : wordNumber(match[2] ?? '');
  const label = clean(match[0]);
  return { label, number };
}

/** The year as printed, and a Gregorian year only when the line gives one. */
export function yearFrom(text: string): { label?: string; gregorian?: number } {
  const latin = latinDigits(text);
  const hijri = HIJRI_YEAR.exec(latin);
  const gregorian = GREGORIAN_YEAR.exec(latin.replace(HIJRI_YEAR, ' '));
  const year = gregorian ? Number(gregorian[1]) : undefined;
  const valid = year !== undefined && year >= 1800 && year <= new Date().getFullYear() + 1 ? year : undefined;
  if (!hijri && !valid) return {};
  const label = hijri && valid ? `${hijri[1]}هـ - ${valid}م` : hijri ? `${hijri[1]}هـ` : String(valid);
  return { label, gregorian: valid };
}

export interface CoverReading {
  fields: ScanFields;
  /** All usable lines, top to bottom. */
  lines: string[];
}

/**
 * The details a cover (and, when given, its title or rights page) prints. The title is the largest print; marked lines
 * (تأليف, تحقيق, ترجمة, الطبعة, الجزء, a publisher's دار) fill their own fields and never join the title.
 */
export function readCover(raw: readonly CoverLine[], imprint: readonly CoverLine[] = []): CoverReading {
  const usable = (list: readonly CoverLine[]) => list
    .map(line => ({ ...line, text: clean(line.text) }))
    .filter(line => line.text.length > 1 && !NOISE.test(line.text))
    .sort((first, second) => first.y - second.y);
  const lines = usable(raw);
  const back = usable(imprint);
  const fields: ScanFields = {};
  const marked = new Set<CoverLine>();
  const after = (list: typeof lines, index: number, mark: RegExp) => {
    const rest = list[index].text.replace(mark, '').trim();
    if (rest) return rest;
    const next = list[index + 1];
    if (next) marked.add(next);
    return next?.text ?? '';
  };

  for (const list of [lines, back]) {
    list.forEach((line, index) => {
      const text = line.text;
      if (MUHAQQIQ_MARK.test(text)) { fields.muhaqqiq ??= after(list, index, MUHAQQIQ_MARK); marked.add(line); return; }
      if (TRANSLATOR_MARK.test(text)) { const name = after(list, index, TRANSLATOR_MARK); if (name) fields.translators ??= [name]; marked.add(line); return; }
      if (AUTHOR_MARK.test(text)) { const name = after(list, index, AUTHOR_MARK); if (name) fields.authors ??= [name]; marked.add(line); return; }
      if (PUBLISHER_MARK.test(text)) { const name = after(list, index, PUBLISHER_MARK); if (name) fields.publisher ??= name; marked.add(line); return; }
      if (SERIES_MARK.test(text)) { fields.seriesTitle ??= text.replace(SERIES_MARK, '').trim() || undefined; marked.add(line); return; }
      if (ISBN_LINE.test(text)) { marked.add(line); return; }
      const edition = editionFrom(text);
      if (edition) { fields.edition ??= edition.label; fields.editionNumber ??= edition.number; marked.add(line); }
      const volume = volumeFrom(text);
      if (volume) { fields.volumeNumber ??= volume; marked.add(line); }
      const total = totalFrom(text);
      if (total) { fields.totalVolumes ??= total; marked.add(line); }
      const year = yearFrom(text);
      if (year.label && (marked.has(line) || text.length <= 24 || /طبع|ط\.|©|copyright|printed/iu.test(text))) {
        fields.yearLabel ??= year.label;
        if (year.gregorian) fields.publicationYear ??= year.gregorian;
        marked.add(line);
      }
      if (PUBLISHER_START.test(text) || PUBLISHER_END.test(text)) {
        fields.publisher ??= text.replace(/^الناشر\s*[:：]?\s*/u, '').trim();
        marked.add(line);
      }
    });
  }

  // OCR noise from ornaments and calligraphy is never offered as a title or a name.
  const free = lines.filter(line => !marked.has(line) && plausibleText(line.text));
  if (free.length) {
    const tallest = Math.max(...free.map(line => line.height));
    const start = free.findIndex(line => line.height === tallest);
    const title = [free[start]];
    const near = (line: CoverLine) => line.height >= tallest * 0.78;
    for (let at = start + 1; at < free.length && near(free[at]) && free[at].y - (title[title.length - 1].y + title[title.length - 1].height) < tallest * 1.2; at++) title.push(free[at]);
    for (let at = start - 1; at >= 0 && near(free[at]) && title[0].y - (free[at].y + free[at].height) < tallest * 1.2; at--) title.unshift(free[at]);
    // A small lead word printed above the title belongs to it («شرح», «مختصر», «حاشية»…).
    const lead = lines[lines.indexOf(title[0]) - 1];
    if (lead && !marked.has(lead) && TITLE_LEAD.test(lead.text) && title[0].y - (lead.y + lead.height) < tallest * 1.2) title.unshift(lead);
    fields.title = title.map(line => line.text).join(' ');
    const rest = free.filter(line => !title.includes(line));
    // A subtitle sits right under the title in smaller print.
    const below = rest.find(line => line.y > title[title.length - 1].y && line.height >= tallest * 0.45);
    if (below && below.y - (title[title.length - 1].y + title[title.length - 1].height) < tallest * 1.5) fields.subtitle = below.text;
    if (!fields.authors) {
      // Without a marker, the author is the next largest line that is not the subtitle (a name, so short).
      const candidate = rest.filter(line => line !== below && line.text.split(' ').length <= 7).sort((first, second) => second.height - first.height)[0];
      if (candidate) fields.authors = [candidate.text];
    }
  }
  if (fields.title) fields.title = fields.title.replace(/[«»"“”]/gu, '').trim();
  const text = [...lines, ...back].map(line => line.text).join(' ');
  fields.language = /[؀-ۿ]/u.test(fields.title || text) ? 'العربية' : text.trim() ? 'English' : undefined;
  return { fields: dropEmpty(fields), lines: [...lines, ...back].map(line => line.text) };
}

/**
 * Whether OCR text looks like real words rather than noise: mostly letters, no stray bars or brackets, and words of
 * normal length. Arabic covers in calligraphy often come back as one- and two-letter fragments.
 */
export function plausibleText(text: string): boolean {
  const compact = text.replace(/\s+/gu, '');
  if (compact.length < 2) return false;
  const letters = (compact.match(/\p{L}/gu) ?? []).length;
  if (letters / compact.length < 0.75 || /[|<>{}[\]\\_“”"]/u.test(text)) return false;
  if (letters < 4) return false;
  // A lone digit or a stray single letter (other than و / a / I) is a sign of noise.
  if (text.split(/\s+/u).some(word => /^\p{N}+$/u.test(word) || (/^\p{L}$/u.test(word) && !/^[وaAI]$/u.test(word)))) return false;
  const words = text.split(/\s+/u).map(word => word.replace(/[^\p{L}]/gu, '')).filter(Boolean);
  if (!words.length) return false;
  const long = words.filter(word => word.length >= 3).length;
  const average = words.reduce((sum, word) => sum + word.length, 0) / words.length;
  return long / words.length >= 0.5 && average >= 2.6;
}

/** A catalogue name as printed on covers: "Lanen, William N., author" → "William N. Lanen". Arabic names stay as given. */
export function displayName(name: string): string {
  // Catalogue role words and life dates, wherever they sit: "Diamond, Jared M., author, 1937-" → "Jared M. Diamond".
  const plain = name.replace(/,?\s*\b(?:author|editor|translator|ed\.|trans\.)(?=[\s,.]|$)\.?/giu, '').replace(/,?\s*\d{4}-(?:\d{4})?\.?/gu, '').replace(/[\s,]+$/u, '').trim();
  const parts = plain.split(/\s*,\s*/u);
  return parts.length === 2 && /^[\p{Script=Latin}\s.'-]+$/u.test(plain.replace(/,/gu, '')) ? `${parts[1]} ${parts[0]}`.trim() : plain;
}

/** Names without repeats: "William N. Lanen" and "William N Lanen" are one person. */
/** Catalogue placeholders that are not names. */
const PLACEHOLDER_NAME = /^(?:unknown(?: author)?|author unknown|anonymous|n\/a|various|مجهول|غير معروف|مؤلف غير معروف)$/iu;
export function uniqueNames(names: readonly string[] | undefined): string[] | undefined {
  if (!names?.length) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of names) {
    const key = matchKey(displayName(name)).replace(/\b\p{L}\b/gu, '').replace(/\s+/gu, ' ').trim() || matchKey(name);
    if (!name.trim() || seen.has(key) || PLACEHOLDER_NAME.test(name.trim())) continue;
    seen.add(key);
    out.push(displayName(name));
  }
  return out.length ? out : undefined;
}

export function dropEmpty<T extends object>(value: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined || entry === null || entry === '' || (Array.isArray(entry) && entry.length === 0) || (typeof entry === 'number' && Number.isNaN(entry))) continue;
    out[key] = entry;
  }
  return out as T;
}

// ---------------------------------------------------------------------------
// Merging evidence and judging the scan
// ---------------------------------------------------------------------------

/**
 * Catalogue data fills what the cover left empty and corrects the spelling of a title the cover read badly, but a
 * field the reader typed always stays. Edition details come from the cover or rights page first: a catalogue often
 * describes another edition.
 */
/**
 * The cover's reading plus the catalogue's. OCR readings are rough, so a matched catalogue's title and names win;
 * a Gemini reading copies the print exactly, so with `coverWins` the catalogue only fills what the cover did not show.
 */
export function mergeFields(cover: ScanFields, catalogue: ScanFields, edited: readonly ScanField[] = [], current: ScanFields = {}, coverWins = false): ScanFields {
  const merged: ScanFields = { ...cover };
  const coverFirst: ScanField[] = ['edition', 'editionNumber', 'yearLabel', 'volumeNumber', 'totalVolumes', 'seriesTitle', 'muhaqqiq'];
  for (const key of Object.keys(catalogue) as ScanField[]) {
    const value = catalogue[key];
    if (value === undefined) continue;
    if ((coverWins || coverFirst.includes(key)) && merged[key] !== undefined) continue;
    (merged as Record<string, unknown>)[key] = value;
  }
  for (const key of edited) (merged as Record<string, unknown>)[key] = current[key];
  return dropEmpty(merged);
}

export interface Judgement { status: 'ready' | 'review'; reasons: ScanReason[]; confidence: number }

/**
 * Ready only when two independent pieces of evidence agree: an exact ISBN found in a catalogue, or the title the cover
 * printed matches the catalogue's title (and the author, when both have one). Everything else asks for a look.
 */
export function judgeScan(input: {
  readTitle?: string;
  readAuthor?: string;
  lineCount: number;
  matchedBy: ScanItem['matchedBy'];
  matchTitle?: string;
  matchAuthor?: string;
  duplicate?: ScanDuplicate;
  keepDuplicate?: boolean;
  volumeIssue?: boolean;
  fields: ScanFields;
}): Judgement {
  const reasons: ScanReason[] = [];
  let confidence = 0;
  if (!input.lineCount && !input.fields.isbn) reasons.push('no-text');
  if (!input.fields.title) reasons.push('no-title');
  if (input.matchedBy === 'isbn') confidence = 0.95;
  else if (input.matchedBy === 'catalogue' || input.matchedBy === 'shamela') {
    const title = titleSimilarity(input.readTitle, input.matchTitle);
    const author = input.readAuthor && input.matchAuthor ? titleSimilarity(input.readAuthor, input.matchAuthor) : 0.5;
    confidence = Math.min(0.9, title * 0.75 + author * 0.25);
    if (title < 0.6 || author < 0.34 || titleCoverage(input.readTitle, input.matchTitle) < 0.5) reasons.push('weak-match');
  } else if (input.fields.title) reasons.push('no-match');
  if (input.duplicate && !input.keepDuplicate) reasons.push(input.duplicate.physical ? 'same-volume-owned' : 'duplicate');
  if (input.volumeIssue) reasons.push('invalid-volume');
  const unique = [...new Set(reasons)];
  return { status: unique.length ? 'review' : 'ready', reasons: unique, confidence: Math.round(confidence * 100) / 100 };
}

/** Expected fields that are still empty, shown on the scan. */
export function missingFields(fields: ScanFields): ScanField[] {
  return EXPECTED_FIELDS.filter(key => {
    const value = fields[key];
    if (key === 'publicationYear') return value === undefined && !fields.yearLabel;
    return value === undefined || (Array.isArray(value) && !value.length);
  });
}

// ---------------------------------------------------------------------------
// Covers
// ---------------------------------------------------------------------------

/** A usable online cover: at least 300 px wide and shaped like a book (width/height 0.55..0.85). */
export function usableOnlineCover(size: ImageSize | undefined): boolean {
  if (!size || size.width < 300 || size.height <= 0) return false;
  const ratio = size.width / size.height;
  return ratio >= 0.55 && ratio <= 0.85;
}

/** The online cover is clearly worse than the reader's photo: fewer than half its pixels. */
export function onlineCoverWorse(online: ImageSize | undefined, photo: ImageSize | undefined): boolean {
  if (!online) return true;
  if (!photo) return false;
  return online.width * online.height < photo.width * photo.height * 0.5;
}

/** The cover a scan files with: the reader's choice, else the session default, else the photo when there is no online one. */
export function chosenCover(item: Pick<ScanItem, 'coverChoice' | 'onlineCover' | 'photo'>, defaultCover: CoverChoice): ScanCover {
  const choice = item.coverChoice ?? defaultCover;
  return choice === 'online' && item.onlineCover ? item.onlineCover : item.photo;
}

// ---------------------------------------------------------------------------
// Local Shamela catalogue
// ---------------------------------------------------------------------------

export interface ShamelaEntry { id: number; title: string; printed?: string; author: string; volumes: number; pages: number }

/** The best Shamela book for a title (and author), or null. Titles must share most words; the author breaks ties. */
export function matchShamela(title: string | undefined, author: string | undefined, books: readonly ShamelaEntry[]): { book: ShamelaEntry; score: number } | null {
  const key = matchKey(queryTitle(title ?? ''));
  if (key.length < 3) return null;
  const firstWord = key.split(' ').find(word => word.length > 2)?.replace(/^ال/u, '') ?? '';
  let best: { book: ShamelaEntry; score: number } | null = null;
  for (const book of books) {
    const names = [book.title, book.printed].filter(Boolean) as string[];
    if (firstWord && !names.some(name => matchKey(name).includes(firstWord))) continue;
    const titleScore = Math.max(...names.map(name => titleSimilarity(title, name)));
    if (titleScore < 0.6) continue;
    const authorScore = author ? titleSimilarity(author, book.author) : 0;
    const score = titleScore * 0.8 + authorScore * 0.2 + (author && authorScore === 0 ? -0.15 : 0);
    if (!best || score > best.score) best = { book, score };
  }
  return best && best.score >= 0.55 ? best : null;
}

/** Plain number from a Shamela-style or typed volume value, for comparing volumes. */
export function volumeKey(value: string | number | undefined): string {
  if (value === undefined || value === null) return '';
  const text = latinDigits(String(value)).trim();
  const number = wordNumber(text);
  return number !== undefined ? String(number) : matchKey(text);
}

/** Id safe for file names and inbox keys. */
export function scanId(): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return random.replace(/[^a-z0-9-]/giu, '');
}

// ---------------------------------------------------------------------------
// KEY-629: reading covers with Gemini
// ---------------------------------------------------------------------------

/** The answer Gemini must give (responseSchema). Every field may be empty; nothing is guessed. */
export const VISION_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    subtitle: { type: 'string' },
    authors: { type: 'array', items: { type: 'string' } },
    muhaqqiq: { type: 'string' },
    translators: { type: 'array', items: { type: 'string' } },
    publisher: { type: 'string' },
    edition: { type: 'string' },
    editionNumber: { type: 'integer' },
    yearAsPrinted: { type: 'string' },
    gregorianYear: { type: 'integer' },
    language: { type: 'string' },
    isbn: { type: 'string' },
    seriesTitle: { type: 'string' },
    volumeNumber: { type: 'string' },
    totalVolumes: { type: 'integer' },
  },
};

export const VISION_PROMPT = [
  'You read photos of printed book covers (and, when given, the title or rights page) for a home library catalogue.',
  'Copy text exactly as printed, in its own script and spelling. Never translate, never transliterate, never complete from memory.',
  'Leave a field empty when the photo does not show it. Do not guess a publisher, year, ISBN or author that is not printed.',
  'The photo may be tilted, rotated or upside down, blurred or partly shaded: read it anyway.',
  'title: the main title only; subtitle: the rest of the title. authors: the author(s) as printed, without words like "تأليف" or "by".',
  'The author is often printed under or above the title with no label (for a شرح, the شارح); names after تقديم / مقدمة are not authors.',
  'muhaqqiq: the editor marked تحقيق / حققه / دراسة وتحقيق / edited by. translators: marked ترجمة / translated by.',
  'edition: the edition statement as printed (e.g. «الطبعة الثانية», "2nd edition"); editionNumber: its number.',
  'yearAsPrinted: the year exactly as printed (e.g. «١٤٢٥هـ - ٢٠٠٤م»); gregorianYear only when a Gregorian year is printed.',
  'language: ISO 639-1 code of the title text. isbn: digits (and a final X) only, only when printed.',
  'seriesTitle, volumeNumber, totalVolumes: for multi-volume sets («الجزء الثالث», «المجلد ٢», "Volume 2 of 5").',
].join('\n');

/** The Gemini settings the scanner reads covers with: the saved Gemini key, whatever the main AI provider is. */
export interface VisionSettingsInput { enabled?: boolean; provider?: string; apiKey?: string; geminiApiKey?: string; geminiModel?: string; remoteConsent?: string; visionConsent?: string }
export function visionKey(settings: VisionSettingsInput): string {
  return (settings.geminiApiKey || (settings.provider === 'gemini' ? settings.apiKey : '') || '').trim();
}
/** Allowed when the reader said yes for the scanner, or already allowed Gemini as the main provider. */
export function visionConsented(settings: VisionSettingsInput): boolean {
  return settings.visionConsent === 'gemini' || (settings.provider === 'gemini' && settings.remoteConsent === 'gemini');
}
/** A saved model name that looks like one Gemini model; anything else falls back to the light model. */
export function visionModel(saved: string | undefined): string {
  const model = (saved || '').trim().replace(/^models\//u, '');
  return /^gemini-[\w.-]+$/u.test(model) && model.indexOf('gemini', 1) < 0 ? model : 'gemini-flash-lite-latest';
}

/** ISBN-10 or ISBN-13 with a valid check digit. */
export function validIsbn(raw: string | undefined): string | undefined {
  const isbn = latinDigits(raw ?? '').replace(/[^0-9Xx]/gu, '').toUpperCase();
  if (isbn.length === 13 && /^\d{13}$/u.test(isbn)) {
    const sum = [...isbn].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
    return sum % 10 === 0 ? isbn : undefined;
  }
  if (isbn.length === 10 && /^\d{9}[\dX]$/u.test(isbn)) {
    const sum = [...isbn].reduce((total, digit, index) => total + (digit === 'X' ? 10 : Number(digit)) * (10 - index), 0);
    return sum % 11 === 0 ? isbn : undefined;
  }
  return undefined;
}

const VOLUME_WORD = /^(?:ال)?(?:جزء|مجلد)\s+|^vol(?:ume|\.)?\s*/iu;
const LABEL_WORDS = /^(?:تأليف|تاليف|بقلم|إعداد|اعداد|تحقيق|ترجمة|by|edited by|translated by)\s*[:：]?\s*/iu;
const visionText = (value: unknown, max = 300): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const text = clean(value).replace(LABEL_WORDS, '');
  return text && text.length <= max && !NOISE.test(text) ? text : undefined;
};
const visionNames = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? uniqueNames(value.map(entry => visionText(entry, 120)).filter((entry): entry is string => Boolean(entry))) : undefined;
const visionNumber = (value: unknown, min: number, max: number): number | undefined => {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(latinDigits(value)) : NaN;
  return Number.isInteger(number) && number >= min && number <= max ? number : undefined;
};

/** Gemini's answer checked field by field: unknown keys dropped, bad ISBNs and impossible numbers removed. */
export function visionFields(raw: unknown): ScanFields {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const answer = raw as Record<string, unknown>;
  const language = visionText(answer.language, 8)?.toLowerCase();
  const volume = visionText(answer.volumeNumber, 20);
  return dropEmpty({
    title: visionText(answer.title),
    subtitle: visionText(answer.subtitle),
    authors: visionNames(answer.authors),
    muhaqqiq: visionText(answer.muhaqqiq, 120),
    translators: visionNames(answer.translators),
    publisher: visionText(answer.publisher, 160),
    edition: visionText(answer.edition, 80),
    editionNumber: visionNumber(answer.editionNumber, 1, 200),
    yearLabel: visionText(answer.yearAsPrinted, 60),
    publicationYear: visionNumber(answer.gregorianYear, 1450, new Date().getFullYear() + 1),
    language: language && /^[a-z]{2,3}$/u.test(language) ? language : undefined,
    isbn: validIsbn(typeof answer.isbn === 'string' ? answer.isbn : undefined),
    seriesTitle: visionText(answer.seriesTitle),
    volumeNumber: volume ? String(wordNumber(volume.replace(VOLUME_WORD, '')) ?? volume) : undefined,
    totalVolumes: visionNumber(answer.totalVolumes, 1, 500),
  });
}

/** What Gemini read, as short lines for the "read from the cover" list. */
export function visionLines(fields: ScanFields): string[] {
  return [fields.title, fields.subtitle, ...(fields.authors ?? []), fields.muhaqqiq, fields.publisher, fields.edition, fields.yearLabel, fields.isbn]
    .filter((line): line is string => Boolean(line));
}

/** KEY-640: one home-network address the phone link can listen on. */
export interface LanAddress { address: string; name: string; preferred: boolean }

/** KEY-640: the answer to starting the phone link. `qr.path` is an SVG path in a `0 0 size size` box. */
export type PhoneLinkStart =
  | { ok: true; url: string; address: string; addresses: LanAddress[]; qr: { path: string; size: number } }
  | { ok: false; reason: 'no-network' | 'start-failed'; addresses: LanAddress[] };
