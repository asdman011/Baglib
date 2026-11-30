/**
 * Progressive hiding (KEY-521): a text is said from memory while more and more of its words are hidden. The text itself is
 * never changed: words are only covered, in the order they stand.
 */
export const MEMORISE_LEVELS = ['few', 'half', 'second', 'letters', 'all'] as const;
export type MemoriseLevel = typeof MEMORISE_LEVELS[number];

/** One line as given: an ayah, a verse of a poem in one or two halves, or a paragraph. `number` is shown, never hidden. */
export interface MemoriseLine { number?: number; halves: string[] }
export interface MemoriseWord { index: number; text: string; half: number; hideable: boolean }

const LETTER = /\p{L}/u;

/** The words of every line. What has no letter (pause marks, numbers, dashes) is shown always. */
export function memoriseWords(lines: MemoriseLine[]): MemoriseWord[][] {
  let index = 0;
  return lines.map(line => line.halves.flatMap((text, half) => text.split(/\s+/u).filter(Boolean).map(word => ({ index: index++, text: word, half, hideable: LETTER.test(word) }))));
}

/** A place of a word in the order of hiding: the same for a seed, so a later level hides what an earlier one hid. */
const rank = (index: number, seed: number): number => {
  let value = Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(seed + 1, 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 15), 0x2c1b3c6d);
  value = Math.imul(value ^ (value >>> 12), 0x297a2d39);
  return (value ^ (value >>> 15)) >>> 0;
};

/** Which words a level hides. `second` hides the second half of each line and needs lines of two halves. */
export function hiddenWords(lines: MemoriseWord[][], level: MemoriseLevel | 'none', seed = 0): Set<number> {
  const words = lines.flat().filter(word => word.hideable);
  if (level === 'none') return new Set();
  if (level === 'second') return new Set(words.filter(word => word.half > 0).map(word => word.index));
  const part = level === 'few' ? 0.2 : level === 'half' ? 0.5 : 1;
  const ordered = [...words].sort((a, b) => rank(a.index, seed) - rank(b.index, seed) || a.index - b.index);
  return new Set(ordered.slice(0, words.length ? Math.max(1, Math.round(words.length * part)) : 0).map(word => word.index));
}

/** The first letter of a word with its marks, for the level of first letters. */
export function firstLetter(word: string): string {
  return /\p{L}\p{M}*/u.exec(word)?.[0] ?? '';
}

/** The levels that suit a text. */
export function memoriseLevels(lines: MemoriseLine[]): MemoriseLevel[] {
  const paired = lines.some(line => line.halves.filter(half => LETTER.test(half)).length > 1);
  return MEMORISE_LEVELS.filter(level => level !== 'second' || paired);
}
