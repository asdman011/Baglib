import type { GlobalSearchResult } from '../../../shared/global-search';
import { SURAH_NAMES_AR, SURAH_NAMES_EN } from '../../../shared/quran-wird';
import { localizeDigits } from '../dashboard/planner-helpers';

/**
 * Formats a Quran reference once using the UI language's surah name and digits
 * (e.g. "Al-Kahf 68" in English, "الكهف ٦٨" in Arabic) (SEA-10).
 */
export function formatQuranPlace(
  surah: number,
  from: number,
  to: number | undefined,
  lang: 'ar' | 'en'
): string {
  const surahName =
    (lang === 'ar' ? SURAH_NAMES_AR : SURAH_NAMES_EN)[surah - 1] ??
    localizeDigits(String(surah), lang);
  const start = localizeDigits(String(from), lang);
  const end = to && to !== from ? localizeDigits(String(to), lang) : null;
  return end ? `${surahName} ${start}–${end}` : `${surahName} ${start}`;
}

/**
 * Strips duplicated trailing ayah-number markers from a Quran ayah snippet
 * (e.g. "... (68)", "... ٤٥ (45)", "... ۝٤٥") when the ayah number is already
 * shown in the row title (SEA-10).
 */
export function stripTrailingAyahNumber(text: string, ayah?: number): string {
  if (!text) return text;
  let out = text.trimEnd();
  if (typeof ayah === 'number' && Number.isFinite(ayah) && ayah > 0) {
    const latin = String(ayah);
    const arabic = localizeDigits(latin, 'ar');
    const markerRe = new RegExp(
      `\\s*(?:[\\(（﴿]\\s*(?:${latin}|${arabic})\\s*[\\)）﴾]|(?<![\\d٠-٩])\\u06DD?\\s*(?:${arabic}|${latin}))\\s*$`,
      'u'
    );
    // Run up to twice to strip both a trailing "(45)" and a preceding Mushaf "٤٥".
    for (let i = 0; i < 2; i++) {
      const next = out.replace(markerRe, '').replace(/\s*\u06DD\s*$/u, '').trimEnd();
      if (next === out) break;
      out = next;
    }
    return out;
  }
  out = out.replace(/\s*\(\d+\)\s*$/u, '').trimEnd();
  out = out.replace(/\s*\u06DD?[٠-٩]+\s*$/u, '').trimEnd();
  return out;
}

/**
 * Formats a global search result title in the digits and place style of the UI language (SEA-10).
 */
export function formatSearchResultTitle(
  item: Pick<GlobalSearchResult, 'source' | 'title' | 'citation'>,
  lang: 'ar' | 'en'
): string {
  if (item.source === 'quran' && item.citation?.kind === 'quran') {
    return formatQuranPlace(item.citation.surah, item.citation.from, item.citation.to, lang);
  }
  if (item.source === 'sunnah' && item.citation?.kind === 'sunnah') {
    const num = String(item.citation.hadithNumber ?? '').trim();
    if (num) return `${item.citation.collection} ${localizeDigits(num, lang)}`.trim();
  }
  return item.title;
}

/**
 * Cleans duplicated ayah numbers from a single-ayah Quran result's snippet or copy text (SEA-10).
 */
export function cleanSearchResultBody(
  item: Pick<GlobalSearchResult, 'source' | 'citation'>,
  text: string
): string {
  if (!text) return text;
  if (item.source === 'quran' && item.citation?.kind === 'quran') {
    const isSingle = !item.citation.to || item.citation.to === item.citation.from;
    if (isSingle) return stripTrailingAyahNumber(text, item.citation.from);
  }
  return text;
}
