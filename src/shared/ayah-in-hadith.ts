/**
 * KEY-900: the opening words of an ayah as the books of hadith write them, and where they stand in a text one after another.
 * The Quran's own spelling (Uthmani, also of Warsh) has a small alef where ordinary spelling has a letter or nothing, so a
 * word may have several spellings; a spelling nobody uses finds nothing.
 */
import { foldWord, textWords } from './phrase-search';

export const OPENING_WORDS = 5;
const MOST_SPELLINGS = 64;

const MARKS = /[\u0610-\u061a\u064b-\u065f\u06d6-\u06ed\u0640]/gu;

export interface AyahOpening {
  /** The opening words, each spelling of them on its own. */
  spellings: string[];
  /** How many words they are. */
  words: number;
  /** They are the whole ayah. */
  whole: boolean;
}

function spellingsOfWord(word: string): string[] {
  const letters = word.replace(MARKS, '').replace(/ے/gu, 'ي').replace(/ءا/gu, 'آ').replace(/ىٰ/gu, 'ى').replace(/وٰ(?=ة|$)|وٰا/gu, 'ا');
  // «يٰأيها» is written as two words.
  const calling = /^(و?يا?)ٰ(?=[أإآٱا])/u.exec(letters);
  const parts = (calling ? `${calling[1].replace(/ا?$/u, 'ا')} ${letters.slice(calling[0].length)}` : letters).split('ٰ');
  let found = [parts[0]];
  // BagLib's plain text of the Quran writes it as one word, «ياأيها».
  if (!calling && /^و?يا\p{L}{2,}$/u.test(parts[0])) found.push(parts[0].replace(/^(و?يا)/u, '$1 '));
  for (const part of parts.slice(1)) found = found.flatMap(start => [`${start}ا${part}`, start + part]);
  // Warsh reads «يومنون» without the hamza of «يؤمنون».
  if (/^[وفل]?[يتنم]و/u.test(letters)) found.push(...found.map(spelling => spelling.replace(/^([وفل]?[يتنم])و/u, '$1ؤ')));
  return [...new Set(found)];
}

export function ayahOpening(ayah: string): AyahOpening | null {
  const words = ayah.normalize('NFKC').split(/\s+/u).map(word => word.replace(/[^\p{L}\p{M}ـ]/gu, '')).filter(word => /\p{L}/u.test(word))
    // It also has «و» as a word of its own; in a book it is written with the next one.
    .reduce<string[]>((all, word) => { if (all.at(-1)?.replace(MARKS, '') === 'و') all[all.length - 1] += word; else all.push(word); return all; }, []);
  if (!words.length) return null;
  const opening = words.slice(0, OPENING_WORDS);
  let spellings = [''];
  for (const word of opening) {
    const each = spellingsOfWord(word);
    spellings = spellings.flatMap(start => (spellings.length * each.length > MOST_SPELLINGS ? each.slice(0, 1) : each).map(spelling => `${start} ${spelling}`.trim()));
  }
  return { spellings, words: opening.length, whole: opening.length === words.length };
}

const plain = (word: string) => foldWord(word).replace(/ى/gu, 'ي');
/** One word alone says less: there «ألم» is not «الم». */
const exact = (word: string) => word.normalize('NFKC').replace(MARKS, '').replace(/\u0670/gu, '').replace(/ٱ/gu, 'ا').replace(/ى/gu, 'ي');

/** Where one of these spellings stands in the text, its words one after another; null when none does. */
export function standsInRow(text: string, spellings: readonly string[]): { from: number; to: number } | null {
  const words = textWords(text);
  for (const spelling of spellings) {
    const wanted = spelling.split(/\s+/u).filter(Boolean), same = wanted.length === 1 ? exact : plain;
    const looked = wanted.map(same);
    if (!looked.length) continue;
    for (let at = 0; at + looked.length <= words.length; at++) {
      if (looked.every((word, index) => same(words[at + index].text) === word)) return { from: words[at].from, to: words[at + looked.length - 1].to };
    }
  }
  return null;
}
