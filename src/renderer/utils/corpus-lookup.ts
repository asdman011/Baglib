import { matchesStudyQuery, parseBookTarget, parseQuranTarget, parseSunnahTarget, studyLinkText, type StudyNote } from '../../shared/study-notes';
import { passageTarget, wordsOfTarget } from '../../shared/passage-words';
import { normalizeArabicForSearch } from '../../shared/poetry';
import type { SunnahCollectionId, SunnahIsnadScope } from '../../shared/types/sunnah';
import { picturesAsWords } from '../../shared/note-pictures';
import { findParagraph, parseNoteTarget, stripParagraphAnchors } from '../../shared/note-paragraphs';
import { splitSunnahPassage, sunnahWords } from '../libs/sunnah/text';
import type { BookItem } from '../../shared/types/work';
import type { SourceFacts } from '../../shared/note-source';

export type { SunnahIsnadScope };
export const SUNNAH_ISNAD_STORAGE_KEY = 'baglib:sunnah:isnad-scope';

export function getSunnahIsnadScope(): SunnahIsnadScope {
  if (typeof localStorage === 'undefined') return 'all';
  try {
    const saved = localStorage.getItem(SUNNAH_ISNAD_STORAGE_KEY);
    return saved === 'matn_only' ? 'matn_only' : 'all';
  } catch {
    return 'all';
  }
}

export function setSunnahIsnadScope(scope: SunnahIsnadScope): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SUNNAH_ISNAD_STORAGE_KEY, scope);
  } catch { /* ignore */ }
}

export type CorpusKind = 'quran' | 'hadith' | 'poem';
/** A Quran, hadith or poetry result: `link` is a study link; `quote` is a Markdown block with the text and that link. */
export interface CorpusSearchOptions {
  limit?: number; offset?: number; after?: number; requestId?: string;
  isnadScope?: SunnahIsnadScope;
  unsplitNotice?: string;
  stale?: () => boolean;
}
export interface CorpusOption { cursor?: number; kind: CorpusKind; target: string; label: string; snippet: string; link: string; quote: string }

const toLatinDigits = (value: string) => value.replace(/[٠-٩]/gu, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
const quoted = (text: string) => text.split(/\r?\n/u).map(line => `> ${line}`).join('\n');

async function quranScript(profile: 'hafs' | 'warsh' = 'hafs'): Promise<string | null> {
  const catalog = await window.electronAPI?.quran?.readerCatalog();
  return catalog?.ok ? catalog.data.sources.find(source => source.kind === 'script' && source.profile === profile)?.id ?? null : null;
}

async function ayahTexts(surah: number, from: number, to: number, profile: 'hafs' | 'warsh' = 'hafs'): Promise<{ number: number; text: string }[]> {
  const script = await quranScript(profile);
  if (!script) return [];
  const passage = await window.electronAPI.quran.read({ script, surah, from });
  if (!passage.ok) return [];
  return passage.data.ayahs.filter(ayah => ayah.number >= from && ayah.number <= to).map(ayah => ({ number: ayah.number, text: ayah.words.filter(word => !word.marker).map(word => word.text).join(' ') }));
}

function quranOption(surah: number, from: number, to: number, ayahs: { number: number; text: string }[], profile: 'hafs' | 'warsh' = 'hafs'): CorpusOption {
  const reference = from === to ? `${surah}:${from}` : `${surah}:${from}-${to}`;
  const target = `quran:${profile}:${reference}`;
  const text = ayahs.map(ayah => `${ayah.text} (${ayah.number})`).join(' ');
  const link = studyLinkText(target, reference);
  return { kind: 'quran', target, label: reference, snippet: text.slice(0, 120), link, quote: `${quoted(`﴿${text}﴾`)}\n> ${link}` };
}

/** Searches the installed Quran (by `2:255`, `2:255-257` or words), Sunnah and poetry. Missing data gives no results, not an error. */
export async function searchCorpus(kinds: CorpusKind[], query: string, collectionLabel: (id: SunnahCollectionId) => string, limit = 6, profile: 'hafs' | 'warsh' = 'hafs', options: CorpusSearchOptions = {}): Promise<CorpusOption[]> {
  const text = query.trim();
  if (text.length < 2) return [];
  const jobs: Promise<CorpusOption[]>[] = [];
  const { offset = 0, requestId, stale = () => false } = options;
  if (stale()) return [];
  limit = Math.max(1, Math.min(100, options.limit ?? limit));
  if (kinds.includes('quran')) jobs.push((async () => {
    const citation = /^(\d{1,3})\s*[:：]\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?$/u.exec(toLatinDigits(text));
    if (citation) {
      const surah = +citation[1], from = +citation[2], to = citation[3] ? +citation[3] : from;
      if (!parseQuranTarget(`quran:${profile}:${surah}:${from}${to !== from ? `-${to}` : ''}`)) return [];
      const ayahs = await ayahTexts(surah, from, to, profile);
      return ayahs.length ? [quranOption(surah, from, Math.min(to, ayahs.at(-1)!.number), ayahs, profile)] : [];
    }
    const catalog = await window.electronAPI.quran.readerCatalog();
    if (!catalog.ok) return [];
    const script = catalog.data.sources.find(source => source.kind === 'script' && source.profile === profile)?.id;
    if (!script) return [];
    const translations = catalog.data.sources.filter(source => source.kind === 'translation' && source.profile === profile).map(source => source.id);
    if (stale()) return [];
    const found = await window.electronAPI.quran.searchAyahs({ script, text, translations, limit, offset, ...(requestId ? { requestId } : {}) });
    return found.ok ? found.data.slice(0, limit).map(hit => quranOption(hit.surah, hit.ayah, hit.ayah, [{ number: hit.ayah, text: hit.text }], profile)) : [];
  })());
  if (kinds.includes('hadith')) jobs.push((async () => {
    const isnadScope = options.isnadScope ?? getSunnahIsnadScope();
    const found = await window.electronAPI?.sunnah?.search?.({ text, limit, offset, isnadScope, ...(requestId ? { requestId } : {}) });
    if (!found?.ok) return [];
    return found.data.slice(0, limit).map(hit => {
      const target = `sunnah:${hit.chapter.collection}:${hit.chapter.number}:${hit.hadith.id}`;
      const label = `${collectionLabel(hit.chapter.collection)} ${hit.hadith.number}`;
      const link = studyLinkText(target, label);
      const textAr = hit.hadith.text.ar;
      const matn = textAr.matn || textAr.full;
      let quoteText: string;
      if (isnadScope === 'matn_only') {
        const split = splitSunnahPassage(textAr);
        const hasCleanSplit = (Boolean(textAr.isnad) && Boolean(textAr.matn) && textAr.matn !== textAr.full) || split.segmented;
        if (hasCleanSplit) {
          quoteText = (split.matn || textAr.matn).trim();
        } else {
          const notice = options.unsplitNotice || 'نص الحديث كاملاً — الإسناد والمتن غير مفصولين في المصدر';
          const whole = textAr.full || textAr.matn;
          quoteText = `[${notice}]\n${whole.trim()}`;
        }
      } else {
        const whole = textAr.full || [textAr.isnad, textAr.matn].filter(Boolean).join(' ') || matn;
        quoteText = whole.trim();
      }
      return { kind: 'hadith' as const, target, label, snippet: matn.slice(0, 120), link, quote: `${quoted(quoteText)}\n> ${link}` };
    }).filter(option => option.link);
  })());
  if (kinds.includes('poem')) jobs.push((async () => {
    // Slash queries use service-ranked batches; keep title matches ahead within the bounded picker batch.
    const found = await window.electronAPI?.poetry?.search({ query: text, limit, after: options.after ?? 0, ...(requestId ? { offset: options.after ?? offset } : {}), ...(requestId ? { requestId } : {}) });
    if (!found?.ok) return [];
    const normQ = normalizeArabicForSearch(text).trim();
    const poemScore = (poem: typeof found.data.items[0]) => {
      const normTitle = normalizeArabicForSearch(poem.title);
      const normPoet = normalizeArabicForSearch(poem.poetName || '');
      const verseText = poem.match?.lines ? normalizeArabicForSearch(poem.match.lines.join(' ')) : '';
      let score = 0;
      if (verseText && normQ.length >= 3 && verseText.includes(normQ)) score += 1000;
      if (normTitle && normQ.length >= 3 && normTitle.includes(normQ)) score += 800;
      if (normPoet && normQ.length >= 3 && normPoet.includes(normQ)) score += 600;
      if (verseText && matchesStudyQuery(verseText, text)) score += 400;
      if (normTitle && matchesStudyQuery(normTitle, text)) score += 200;
      if (normPoet && matchesStudyQuery(normPoet, text)) score += 100;
      if (poem.match?.from === 0) score += 50;
      return score;
    };
    const ranked = [...found.data.items].sort((a, b) => poemScore(b) - poemScore(a));
    return ranked.slice(0, limit).map(poem => {
      const from = poem.match?.from ?? 0;
      const lines = poem.match?.lines ?? [];
      const to = from + Math.max(lines.length - 1, 0);
      const target = `poetry:ashaar:${poem.id}:${from}:${to}`;
      const label = [poem.poetName, poem.title].filter(Boolean).join(' — ');
      const link = studyLinkText(target, label);
      const bayt = poem.language === 'ar' && poem.layoutType === 'bayt' && lines.length === 2;
      const body = bayt ? `${lines[0]}  ***  ${lines[1]}` : lines.join('\n');
      return { cursor: found.data.next ?? Math.max(...found.data.items.map(item => item.id)), kind: 'poem' as const, target, label, snippet: (body || poem.title).slice(0, 120), link, quote: `${body ? `${quoted(body)}\n` : ''}> ${link}` };
    }).filter(option => option.link);
  })());
  const settled = await Promise.allSettled(jobs);
  return settled.flatMap(result => result.status === 'fulfilled' ? result.value : []);
}

export interface StudyPreview { title: string; body: string; meta?: string }

/** Text for a hover card on a study link, read from local data only. */
export async function previewStudyTarget(target: string, notes: StudyNote[], books: BookItem[], collectionLabel: (id: SunnahCollectionId) => string): Promise<StudyPreview | null> {
  if (target.startsWith('note:')) {
    const parsed = parseNoteTarget(target);
    const note = parsed && notes.find(item => item.id === parsed.id);
    if (!note) return null;
    // A paragraph link previews only that paragraph; a missing anchor falls back to the whole note.
    const paragraph = parsed.anchor ? findParagraph(note.content, parsed.anchor) : undefined;
    return { title: note.title, body: picturesAsWords(stripParagraphAnchors(paragraph ? paragraph.text : note.content)).slice(0, 600) };
  }
  if (target.startsWith('book:')) {
    const parsed = parseBookTarget(target);
    const book = parsed && books.find(item => item.id === parsed.id);
    return book ? { title: book.title, body: book.author || '', meta: parsed?.page ? String(parsed.page) : undefined } : null;
  }
  const quran = parseQuranTarget(target);
  if (quran) {
    const ayahs = await ayahTexts(quran.surah, quran.from, Math.min(quran.to, quran.from + 9));
    return ayahs.length ? { title: quran.from === quran.to ? `${quran.surah}:${quran.from}` : `${quran.surah}:${quran.from}-${quran.to}`, body: ayahs.map(ayah => `${ayah.text} (${ayah.number})`).join(' ') } : null;
  }
  const sunnah = parseSunnahTarget(target);
  if (sunnah) {
    const chapter = await window.electronAPI?.sunnah?.chapter(sunnah.collection as SunnahCollectionId, sunnah.chapter);
    const hadith = chapter?.ok ? chapter.data.hadiths.find(item => item.id === sunnah.id) : undefined;
    return hadith ? { title: `${collectionLabel(sunnah.collection as SunnahCollectionId)} ${hadith.number}`, body: (hadith.text.ar.matn || hadith.text.ar.full).slice(0, 800), meta: hadith.grade?.ar || undefined } : null;
  }
  const poetry = /^poetry:ashaar:(\d+):(\d+):(\d+)$/u.exec(passageTarget(target));
  if (poetry) {
    const detail = await window.electronAPI?.poetry?.detail(+poetry[1]);
    if (!detail?.ok || !detail.data) return null;
    let verses: string[] = [];
    try { const parsed: unknown = JSON.parse(detail.data.verses_json); if (Array.isArray(parsed)) verses = parsed.filter((line): line is string => typeof line === 'string'); } catch { /* shown without lines */ }
    return { title: [detail.data.poet_name, detail.data.title].filter(Boolean).join(' — '), body: verses.slice(+poetry[2], Math.min(+poetry[3] + 1, +poetry[2] + 8)).join('\n'), meta: detail.data.meter || undefined };
  }
  return null;
}

/** KEY-819: the words of a source and who they are from, for its citation. A book's come from the library, not from here. */
export async function corpusFacts(target: string): Promise<(SourceFacts & { collectionId?: SunnahCollectionId }) | null> {
  const quran = parseQuranTarget(target);
  if (quran) {
    const ayahs = await ayahTexts(quran.surah, quran.from, Math.min(quran.to, quran.from + 29), quran.profile);
    if (!ayahs.length) return null;
    const lines = ayahs.length === 1 ? [ayahs[0].text] : ayahs.map(ayah => `${ayah.text} ${String(ayah.number).replace(/\d/gu, digit => '٠١٢٣٤٥٦٧٨٩'[+digit])}`);
    // The last word is counted from the beginning of its own ayah; the numbers between the ayahs are words here as well.
    const ahead = quran.to > quran.from ? lines.slice(0, -1).join(' ').split(' ').length : 0;
    return { passage: lines.join(' '), ...(quran.word ? { words: { from: quran.word, to: ahead + (quran.lastWord ?? quran.word) } } : {}) };
  }
  const sunnah = parseSunnahTarget(target);
  if (sunnah) {
    const chapter = await window.electronAPI?.sunnah?.chapter(sunnah.collection as SunnahCollectionId, sunnah.chapter);
    const hadith = chapter?.ok ? chapter.data.hadiths.find(item => item.id === sunnah.id) : undefined;
    if (!hadith) return null;
    const { ar, en } = hadith.text, number = { collectionId: sunnah.collection as SunnahCollectionId, number: String(hadith.number ?? '') };
    // Words may stand in the chain, so their hadith is shown with it.
    if (sunnah.words) return { passage: sunnahWords(sunnah.words.translated ? en : ar), words: sunnah.words, ...number };
    return { passage: (ar.matn || ar.full || en.matn || en.full || '').trim(), ...number };
  }
  const poetry = /^poetry:ashaar:(\d+):(\d+):(\d+)$/u.exec(passageTarget(target));
  if (poetry) {
    const detail = await window.electronAPI?.poetry?.detail(+poetry[1]);
    if (!detail?.ok || !detail.data) return null;
    let verses: string[] = [];
    try { const parsed: unknown = JSON.parse(detail.data.verses_json); if (Array.isArray(parsed)) verses = parsed.filter((line): line is string => typeof line === 'string'); } catch { /* cited without its lines */ }
    return { passage: verses.slice(+poetry[2], Math.min(+poetry[3] + 1, +poetry[2] + 20)).join('\n'), ...(wordsOfTarget(target) ? { words: wordsOfTarget(target)! } : {}), author: detail.data.poet_name || undefined, title: detail.data.title || undefined };
  }
  return null;
}
