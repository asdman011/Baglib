/**
 * Looking for a word by its shape (KEY-518): `?` or `؟` is one letter and `*` is any letters or none, so `م*وب` finds
 * مكتوب and محبوب, and `كت??` finds words of four letters. Tashkeel is not looked at.
 */
import { suggestionKey } from './dictionary-features';

export const MAX_PATTERN_RESULTS = 60;

/** A typed search that has a shape in it. At least one real letter is needed: `***` would be the whole dictionary. */
export function isWordPattern(text: string): boolean {
  return /[*?؟٭]/u.test(text) && /[\p{L}\p{N}]/u.test(text);
}

/** One shape, without spaces: signs that are the same are one sign. */
export function cleanPattern(text: string): string {
  return text.trim().split(/\s+/u)[0].replace(/[؟]/gu, '?').replace(/[٭]/gu, '*').replace(/\*{2,}/gu, '*').slice(0, 64);
}

/** The shape for SQLite's LIKE, over a form that is already normalised. */
export function patternToLike(pattern: string): string {
  return pattern.replace(/[\\%_]/gu, sign => `\\${sign}`).replace(/\*/gu, '%').replace(/\?/gu, '_');
}

/** Whether a word has the shape; alef forms and tashkeel count as the same letter, ة and ه do not. */
export function matchesPattern(word: string, pattern: string): boolean {
  const source = [...suggestionKey(cleanPattern(pattern))].map(sign => sign === '*' ? '.*' : sign === '?' ? '.' : sign.replace(/[\\^$.|+()[\]{}/-]/gu, '\\$&')).join('');
  try { return new RegExp(`^${source}$`, 'u').test(suggestionKey(word)); } catch { return false; }
}
