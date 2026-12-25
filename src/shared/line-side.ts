/**
 * KEY-819: the side a line begins on. Most of its words decide, not its first letter: an Arabic line that opens with
 * "FSRS" stays on the right, and an English line that opens with an Arabic word stays on the left. As many of each: the
 * first letter decides. No letters at all: 'auto', and the line goes with the text around it.
 */
const ARABIC = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u;
const LETTER = /\p{L}/u;
const ADDRESS = /\b(?:https?:\/\/|www\.)\S+/giu;

export function lineSide(text: string): 'rtl' | 'ltr' | 'auto' {
  let right = 0, left = 0, first: 'rtl' | 'ltr' | 'auto' = 'auto';
  for (const word of text.replace(ADDRESS, ' ').split(/[\s\u200e\u200f]+/u)) {
    const letter = LETTER.exec(word)?.[0];
    if (!letter) continue;
    const side = ARABIC.test(letter) ? 'rtl' : 'ltr';
    if (first === 'auto') first = side;
    if (side === 'rtl') right++; else left++;
  }
  return right === left ? first : right > left ? 'rtl' : 'ltr';
}
