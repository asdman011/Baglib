import type { SunnahSearchHit } from '../../../shared/types/sunnah';
import { normalizeSunnahSearch } from '../../libs/sunnah/text';

export interface ExcerptPart {
  text: string;
  matched: boolean;
}

export interface SunnahExcerpt {
  parts: ExcerptPart[];
  matched: boolean;
}

export interface SunnahHitSnippet {
  parts: ExcerptPart[];
  dir: 'rtl' | 'ltr';
  lang: 'ar' | 'en';
  inCommentary: boolean;
}

function normalizeChar(ch: string): string {
  // Strip Arabic diacritics/tatweel/bidi marks; fold alef/ya variants and lowercase Latin.
  if (/[\u064B-\u065F\u0670\u0640\u06D6-\u06ED\u200E\u200F\u202A-\u202E\u2066-\u2069]/u.test(ch)) return '';
  if (ch === 'أ' || ch === 'إ' || ch === 'آ' || ch === 'ٱ') return 'ا';
  if (ch === 'ى') return 'ي';
  return ch.toLowerCase();
}

function indexText(text: string): { norm: string; starts: number[]; ends: number[] } {
  let norm = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let inSpace = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/\s/u.test(ch)) {
      if (norm.length > 0 && !inSpace) {
        norm += ' ';
        starts.push(i);
        ends.push(i + 1);
        inSpace = true;
      }
      continue;
    }
    const mapped = normalizeChar(ch);
    if (!mapped) {
      // Attach trailing diacritics to the preceding normalized character so highlights include full tashkeel.
      if (ends.length > 0 && !inSpace) ends[ends.length - 1] = i + 1;
      continue;
    }
    inSpace = false;
    for (const unit of mapped) {
      norm += unit;
      starts.push(i);
      ends.push(i + 1);
    }
  }
  return { norm, starts, ends };
}

function findMatchSpans(text: string, query: string): [number, number][] {
  const cleanQuery = normalizeSunnahSearch(query);
  if (!cleanQuery) return [];
  const terms = cleanQuery.split(' ').filter(Boolean);
  if (!terms.length) return [];
  const { norm, starts, ends } = indexText(text);
  if (!norm) return [];

  const spans: [number, number][] = [];
  const needles = terms.length > 1 ? [cleanQuery, ...terms] : terms;
  for (const needle of needles) {
    if (!needle) continue;
    let pos = 0;
    while ((pos = norm.indexOf(needle, pos)) !== -1) {
      const start = starts[pos];
      const end = ends[pos + needle.length - 1];
      if (start !== undefined && end !== undefined && end > start) {
        spans.push([start, end]);
      }
      pos += needle.length;
    }
  }
  if (!spans.length) return [];
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const [s, e] of spans) {
    const prev = merged.at(-1);
    if (prev && s <= prev[1]) prev[1] = Math.max(prev[1], e);
    else merged.push([s, e]);
  }
  return merged;
}

/**
 * Extracts a calm excerpt around the first matching word(s) in `text`, snapping to word boundaries
 * and marking every occurrence of the search terms. Never mutates canonical characters inside the slice.
 */
export function extractSunnahExcerpt(text: string, query: string, maxLength = 220): SunnahExcerpt {
  const trimmed = text.trim();
  if (!trimmed) return { parts: [], matched: false };
  const spans = findMatchSpans(trimmed, query);
  if (!spans.length) {
    const slice = trimmed.length > maxLength ? `${trimmed.slice(0, maxLength).replace(/\s+\S*$/u, '')} …` : trimmed;
    return { parts: [{ text: slice, matched: false }], matched: false };
  }

  const [firstStart, firstEnd] = spans[0];
  let winStart = 0;
  let winEnd = trimmed.length;
  if (trimmed.length > maxLength) {
    const lead = Math.floor((maxLength - (firstEnd - firstStart)) * 0.35);
    winStart = Math.max(0, firstStart - Math.max(30, lead));
    if (winStart > 0) {
      const nextSpace = trimmed.indexOf(' ', winStart);
      if (nextSpace !== -1 && nextSpace < firstStart) winStart = nextSpace + 1;
    }
    winEnd = Math.min(trimmed.length, winStart + maxLength);
    if (winEnd < firstEnd) winEnd = Math.min(trimmed.length, firstEnd + 40);
    if (winEnd < trimmed.length) {
      const lastSpace = trimmed.lastIndexOf(' ', winEnd);
      if (lastSpace > firstEnd) winEnd = lastSpace;
    }
  }

  const parts: ExcerptPart[] = [];
  if (winStart > 0) parts.push({ text: '… ', matched: false });
  let cursor = winStart;
  for (const [s, e] of spans) {
    if (e <= winStart) continue;
    if (s >= winEnd) break;
    const cs = Math.max(s, winStart);
    const ce = Math.min(e, winEnd);
    if (cs > cursor) parts.push({ text: trimmed.slice(cursor, cs), matched: false });
    if (ce > cs) parts.push({ text: trimmed.slice(cs, ce), matched: true });
    cursor = ce;
  }
  if (cursor < winEnd) parts.push({ text: trimmed.slice(cursor, winEnd), matched: false });
  if (winEnd < trimmed.length) parts.push({ text: ' …', matched: false });
  return { parts, matched: true };
}

/**
 * Picks the best snippet to show for a search hit: whichever text actually contains the query
 * (Arabic matn/full, English matn/full, or commentary), falling back to the primary language text.
 */
export function pickSunnahHitSnippet(hit: SunnahSearchHit, query: string, uiLang: 'ar' | 'en'): SunnahHitSnippet {
  const arMatn = hit.hadith.text.ar.matn || hit.hadith.text.ar.full || '';
  const arFull = hit.hadith.text.ar.full || arMatn;
  const enMatn = hit.hadith.text.en.matn || hit.hadith.text.en.full || '';
  const enFull = hit.hadith.text.en.full || enMatn;
  const comment = hit.hadith.comment || '';
  const preferEnglish = /[a-zA-Z]/u.test(query) && !/[\u0600-\u06FF]/u.test(query);

  const candidates: { text: string; dir: 'rtl' | 'ltr'; lang: 'ar' | 'en'; inCommentary: boolean }[] = preferEnglish
    ? [
        { text: enMatn, dir: 'ltr', lang: 'en', inCommentary: false },
        { text: enFull, dir: 'ltr', lang: 'en', inCommentary: false },
        { text: arMatn, dir: 'rtl', lang: 'ar', inCommentary: false },
        { text: arFull, dir: 'rtl', lang: 'ar', inCommentary: false },
        { text: comment, dir: 'rtl', lang: 'ar', inCommentary: true },
      ]
    : [
        { text: arMatn, dir: 'rtl', lang: 'ar', inCommentary: false },
        { text: arFull, dir: 'rtl', lang: 'ar', inCommentary: false },
        { text: enMatn, dir: 'ltr', lang: 'en', inCommentary: false },
        { text: enFull, dir: 'ltr', lang: 'en', inCommentary: false },
        { text: comment, dir: 'rtl', lang: 'ar', inCommentary: true },
      ];

  for (const candidate of candidates) {
    if (!candidate.text.trim()) continue;
    const excerpt = extractSunnahExcerpt(candidate.text, query);
    if (excerpt.matched) {
      return { parts: excerpt.parts, dir: candidate.dir, lang: candidate.lang, inCommentary: candidate.inCommentary };
    }
  }

  // Fallback when matched by hadith number, section title, or research-DB commentary not in hit.hadith.comment
  const fallbackText = uiLang === 'en' && enMatn.trim() ? enMatn : arMatn || enMatn;
  const fallbackLang: 'ar' | 'en' = uiLang === 'en' && enMatn.trim() ? 'en' : arMatn.trim() ? 'ar' : 'en';
  const matchedNumberOrMeta =
    /^\d+$/u.test(query.trim()) ||
    extractSunnahExcerpt(
      [hit.hadith.number, hit.chapter.title.ar, hit.chapter.title.en, hit.hadith.section.title.ar, hit.hadith.section.title.en].join(' '),
      query,
    ).matched;
  const excerpt = extractSunnahExcerpt(fallbackText, query);
  return {
    parts: excerpt.parts,
    dir: fallbackLang === 'ar' ? 'rtl' : 'ltr',
    lang: fallbackLang,
    inCommentary: !matchedNumberOrMeta && Boolean(hit.hadith.researchId),
  };
}
