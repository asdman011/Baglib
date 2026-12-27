import { parsePoetryTarget, parseQuranTarget, parseSunnahTarget } from '../../shared/study-notes';
import { normalizeSunnahSearch, isnadTokens, splitSunnahPassage } from './sunnah/text';
import type { SunnahCollectionId, SunnahHadith } from '../../shared/types/sunnah';
import type { AggregateDictionaryLookupResult } from '../../shared/types/dictionary';

export interface NoteHelp { text: string; source?: string }

/** Who tells a hadith: the last name of its chain, in the hadith's own words. Nothing when the text does not say it plainly. */
export function hadithTeller(text: SunnahHadith['text'], lang: 'ar' | 'en'): string {
  if (lang === 'en') return /^\s*(Narrated\s+[^:\n]{2,80}?)\s*:/iu.exec(text.en.full || text.en.isnad || '')?.[1].trim() ?? '';
  const { isnad, segmented } = splitSunnahPassage(text.ar);
  if (!segmented) return '';
  const name = isnadTokens(isnad).filter(token => token.narrator).at(-1)?.text.replace(/[ـ\s]+$/u, '').trim() ?? '';
  const plain = normalizeSunnahSearch(name);
  // "His father", "a man": a word that needs the rest of the chain to be a name.
  if (plain.length < 3 || /^(?:ابيه|امه|جده|عمه|رجل|بعض|من|النبي|رسول)(?:\s|$)/u.test(plain)) return '';
  // The chain may say "I heard Umar" or "Abu Hurayra told us": after «عن» the name takes another ending, so it is given without its vowels.
  return `عن ${name.replace(/[\u064B-\u065F\u0670]/gu, '').replace(/^[أا]ب[او](?=\s)/u, 'أبي').replace(/\s+/gu, ' ')}`;
}

/** The first thing a dictionary says of a word, short enough for one line. */
export function firstMeaning(definition: string): string {
  const line = definition.replace(/\s+/gu, ' ').trim();
  if (line.length <= 90) return line;
  const end = line.slice(0, 90).search(/[.؛;:](?=[^.؛;:]*$)/u);
  return end > 12 ? line.slice(0, end) : `${line.slice(0, 80).replace(/\s+\S*$/u, '')}…`;
}

/**
 * KEY-821: the one line under the title of the note box: the root of a word of the Quran, what a dictionary says of a word of a
 * poem, the narrator of a hadith. Null when BagLib has nothing to say.
 */
export async function noteHelp(target: string, word: string, lang: 'ar' | 'en', t: (key: 'noteBoxRoot', params: Record<string, string>) => string): Promise<NoteHelp | null> {
  const api = window.electronAPI;
  const quran = parseQuranTarget(target);
  if (quran?.word && !quran.lastWord) {
    const catalog = await api.quran.readerCatalog();
    const script = catalog.ok ? catalog.data.sources.find(source => source.kind === 'script' && source.profile === quran.profile)?.id : undefined;
    const found = script ? await api.quran.morphology({ script, surah: quran.surah, ayah: quran.from }) : null;
    const root = found?.ok ? found.data.find(item => item.location.endsWith(`:${quran.word}`))?.root : undefined;
    return root ? { text: t('noteBoxRoot', { root }) } : null;
  }
  const verse = parsePoetryTarget(target);
  if (verse?.word && !verse.lastWord && word) {
    const found = await api.dictionaryLookup(word, { lang: 'ar', uiLang: lang, includeWikipedia: false }) as AggregateDictionaryLookupResult | null;
    const entry = found?.entries?.[0];
    return entry?.definitionText ? { text: firstMeaning(entry.definitionText), source: entry.dictTitle } : null;
  }
  const sunnah = parseSunnahTarget(target);
  if (sunnah) {
    const chapter = await api.sunnah.chapter(sunnah.collection as SunnahCollectionId, sunnah.chapter);
    const hadith = chapter.ok ? chapter.data.hadiths.find(item => item.id === sunnah.id) : undefined;
    const text = hadith && (hadithTeller(hadith.text, lang) || hadithTeller(hadith.text, lang === 'ar' ? 'en' : 'ar'));
    return text ? { text } : null;
  }
  return null;
}
