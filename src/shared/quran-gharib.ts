import { normalizeArabicText } from './utils/text-normalizer';

/**
 * The books of gharib in the QUL catalogue. They explain the uncommon words of an ayah, one line each, and nothing else:
 * al-Muyassar fi al-Gharib (King Fahd Complex) puts them in ﴿ ﴾ in the Mushaf's spelling, as-Siraj writes "the word: what it means".
 */
export const GHARIB_BOOKS = ['tafsir/519', 'tafsir/250'] as const;
export const isGharibBook = (resourceId: string | undefined) => !!resourceId && (GHARIB_BOOKS as readonly string[]).includes(resourceId);
/** What a word means; `phrase` is given when the book explains several words together. */
export interface WordMeaning { meaning: string; phrase?: string }

const plain = (text: string) => normalizeArabicText(text.replace(/\u0670/gu, 'ا'), { normalizeTaaMarbuta: false }).replace(/[^\p{L}]/gu, '').replace(/ء/gu, '');
/** The Mushaf's spelling leaves out letters that ordinary spelling writes, so a long vowel may be missing on one side. */
const bare = (word: string) => word.replace(/(?<=.)[ايو](?=.)/gu, '');
const same = (a: string, b: string) => a === b || (a.length > 2 && b.length > 2 && bare(a) === bare(b));

/**
 * The explanation of each word the book explains, by the word's place in the ayah. A line that names several words stands for
 * all of them. A line whose words are not found in the ayah is left out rather than put on a wrong word.
 */
export function gharibMeanings(text: string, words: readonly { position: number; text: string }[]): Map<number, WordMeaning> {
  const found = new Map<number, WordMeaning>(), letters = words.map(word => plain(word.text));
  let from = 0;
  for (const line of text.split(/\n+/u)) {
    const quoted = /^\s*﴿([^﴾]+)﴾\s*[:：]?\s*([\s\S]*)$/u.exec(line), cut = quoted ? -1 : line.search(/[:：]/u);
    const named = quoted ? quoted[1] : cut > 0 ? line.slice(0, cut) : '', meaning = (quoted ? quoted[2] : line.slice(cut + 1)).trim();
    const wanted = plain(named), count = named.trim().split(/\s+/u).filter(word => plain(word)).length;
    if (!wanted || !meaning) continue;
    // Compared by their letters together, since a word may be broken by a space in the book and not in the Mushaf.
    const at = (start: number): [number, number] | null => {
      for (let first = start; first < letters.length; first++) {
        let joined = '';
        for (let last = first; last < letters.length && last - first <= count + 1 && bare(joined).length <= bare(wanted).length; last++) {
          joined += letters[last];
          // A book often names the word without the "and" or "so" joined to it in the ayah, or with one that is not there.
          if (same(joined, wanted) || (/^[وف]/u.test(joined) && same(joined.slice(1), wanted)) || (/^[وف]/u.test(wanted) && same(joined, wanted.slice(1)))) return [first, last];
        }
      }
      return null;
    };
    // The lines follow the ayah, so a word that comes twice is looked for after the one before.
    const place = at(from) ?? at(0);
    if (!place) continue;
    const [first, last] = place, phrase = last > first ? words.slice(first, last + 1).map(word => word.text).join(' ') : undefined;
    for (let index = first; index <= last; index++) found.set(words[index].position, phrase ? { meaning, phrase } : { meaning });
    from = last + 1;
  }
  return found;
}
