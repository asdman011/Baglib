import { normalizeArabicText } from '../../../shared/utils/text-normalizer';
import type { SunnahPassage } from '../../../shared/types/sunnah';

export function normalizeSunnahSearch(text: string): string {
  return normalizeArabicText(text, { normalizeTaaMarbuta: false, normalizeWawHamza: false, normalizeYaaHamza: false })
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
}

function letters(text: string): { text: string; positions: number[] } {
  let normalized = '';
  const positions: number[] = [];
  for (let index = 0; index < text.length; index++) {
    const character = text[index].toLowerCase().replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/\u0640|[^\p{L}\p{N}]/gu, '');
    normalized += character;
    for (let offset = 0; offset < character.length; offset++) positions.push(index);
  }
  return { text: normalized, positions };
}

export function splitSunnahPassage(passage: SunnahPassage): { isnad: string; matn: string; segmented: boolean } {
  if (!passage.full) return { isnad: passage.isnad, matn: passage.matn, segmented: Boolean(passage.isnad) };
  if (!passage.isnad) return { isnad: '', matn: passage.full, segmented: false };
  const annotation = letters(passage.isnad).text;
  const original = letters(passage.full);
  if (!annotation || !original.text.startsWith(annotation)) {
    return { isnad: '', matn: passage.full, segmented: false };
  }
  const boundary = original.positions[annotation.length] ?? passage.full.length;
  return { isnad: passage.full.slice(0, boundary), matn: passage.full.slice(boundary), segmented: true };
}

/** All the words of a hadith as its page shows them, the chain first; a note's words are counted in this. */
export function sunnahWords(passage: SunnahPassage): string {
  const { isnad, matn } = splitSunnahPassage(passage);
  return (isnad + (!passage.full && isnad && matn ? ' ' : '') + matn).trim();
}

const transmissionWords = new Set(['حدثنا', 'حدثني', 'حدث', 'حدثه', 'حدثناه', 'حدثنيه', 'حدثهم', 'اخبرنا', 'اخبرني', 'اخبره', 'اخبرناه', 'اخبرنيه', 'انبانا', 'انباني', 'عن', 'قال', 'قالت', 'قالا', 'قالوا', 'يقول', 'سمع', 'سمعت', 'سمعنا', 'انه', 'انها', 'ان', 'ح']);
// Words of the story or of the chain's wording that are never part of a name, and after which no name follows.
const narrativeWords = new Set(['فقال', 'فقالت', 'فقالوا', 'فقلت', 'قلت', 'قلنا', 'فقلنا', 'ثم', 'ف', 'او', 'يحدث', 'جميعا', 'كلاهما', 'كلهم']);

export function shortenArabicChain(passage: SunnahPassage): string {
  const full = passage.full || [passage.isnad, passage.matn].filter(Boolean).join(' ');
  const split = splitSunnahPassage(passage);
  if (!split.segmented) return full;
  const tokens = [...split.isnad.matchAll(/[\p{L}\p{M}]+/gu)];
  const introducers = new Set(['عن', 'سمع', 'سمعت', 'سمعنا', 'حدثنا', 'حدثني', 'اخبرنا', 'اخبرني', 'انبانا', 'انباني']);
  for (let index = tokens.length - 2; index >= 0; index--) {
    const word = normalizeSunnahSearch(tokens[index][0]).replace(/^و(?=عن|سمع|حدث|اخبر|انبا)/u, '');
    const next = normalizeSunnahSearch(tokens[index + 1][0]);
    if (!introducers.has(word) || transmissionWords.has(next) || ['رسول', 'النبي'].includes(next)) continue;
    if (['الله', 'من', 'ابيه', 'امه', 'رجل'].includes(next)) return full;
    return `عن ${full.slice(tokens[index + 1].index)}`;
  }
  return full;
}

export function isnadTokens(text: string): { text: string; narrator: boolean }[] {
  const tokens = text.split(/(\s+|[،,:;؛]+)/u).filter(Boolean).map(token => {
    const normalized = normalizeSunnahSearch(token);
    // A tatweel (ـ) alone is a separator, not part of a name.
    const word = chainWord(normalized);
    return { text: token, narrator: /\p{L}/u.test(word) && !transmissionWords.has(word) && !narrativeWords.has(word) };
  });
  const groups: { text: string; narrator: boolean }[] = [];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const previous = groups.at(-1);
    const joiningSpace = /^\s+$/u.test(token.text) && previous?.narrator && tokens[index + 1]?.narrator;
    if (previous?.narrator && (token.narrator || joiningSpace)) previous.text += token.text;
    else groups.push({ ...token });
  }
  // An honorific after a name (رضي الله عنه, صلى الله عليه وسلم, عليه السلام) is not a narrator.
  for (const group of groups) if (group.narrator && honorific.test(normalizeSunnahSearch(group.text))) group.narrator = false;
  // A name comes first, after a transmission word (حدثنا، عن…), or right after another name (a second name for the
  // same man, "يعني ابن زيد", "مولى ابن عباس"). Words after an honorific or the story's words, such as «على المنبر»
  // in "عمر بن الخطاب رضي الله عنه على المنبر قال", are not a name.
  let previous: { text: string; narrator: boolean } | null = null;
  for (const group of groups) {
    const word = chainWord(normalizeSunnahSearch(group.text));
    if (!/\p{L}/u.test(word)) continue;
    if (group.narrator && previous && !previous.narrator && !transmissionWords.has(chainWord(normalizeSunnahSearch(previous.text)))) group.narrator = false;
    previous = group;
  }
  return groups;
}
/** A chain word without tatweel and without a leading "و" (and) before a transmission word. */
const chainWord = (normalized: string) => normalized.replace(/ـ/gu, '').replace(/^و(?=حدث|اخبر|انبا|قال|عن|سمع)/u, '');
const honorific = /^(?:(?:رضي|رضى) الله (?:عنه|عنها|عنهما|عنهم)|صلى الله عليه وسلم|عليه السلام|عليها السلام)$/u;

/**
 * The chain entry a hovered name in the isnad stands for (2026-12-03): the hadith's own resolved chain, matched by its
 * written form. An exact form wins; then the longest form that holds the other and is at least half its length (an
 * entry that wrongly holds several names does not match one of them); a leading "و" (and) is tried off as
 * well, since a name such as "وكيع" also starts with it. Null when nothing matches.
 */
export function isnadNodeFor<T extends { surface: string; resolved_name: string }>(token: string, nodes: T[]): T | null {
  const forms = (text: string) => { const plain = normalizeSunnahSearch(text); return plain.startsWith('و') && plain.length > 3 ? [plain, plain.slice(1)] : [plain]; };
  const keys = forms(token).filter(key => key.length >= 2);
  let best: T | null = null, score = 0;
  for (const node of nodes) {
    for (const written of [node.surface, node.resolved_name]) {
      const name = normalizeSunnahSearch(written ?? '');
      if (name.length < 2) continue;
      for (const key of keys) {
        const value = name === key ? 1000 + key.length : (name.includes(key) || key.includes(name)) && Math.min(name.length, key.length) >= 3 && Math.min(name.length, key.length) >= Math.max(name.length, key.length) / 2 ? Math.min(name.length, key.length) : 0;
        if (value > score) { score = value; best = node; }
      }
    }
  }
  return best;
}
