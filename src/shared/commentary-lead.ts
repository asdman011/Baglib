import { normalizeArabicText } from './utils/text-normalizer';

const word = (text: string) => normalizeArabicText(text).replace(/[^\p{L}\p{N}]/gu, '');

/** SUN-06: many books of commentary print the whole hadith again before they explain it. This finds where the
 * explanation begins («قوله …»). It returns 0 unless nearly all words of the hadith stand before that place and little
 * else does, so that nothing of the explanation itself is ever folded away. The text is not changed. */
export function commentaryStart(commentary: string, matn: string | undefined): number {
  const wanted = new Set((matn ?? '').split(/\s+/).map(word).filter(value => value.length > 1));
  if (wanted.size < 4) return 0;
  const met = new Set<string>();
  let count = 0;
  for (const match of commentary.matchAll(/\S+/g)) {
    const value = word(match[0]);
    if ((value === 'قوله' || value === 'وقوله') && count > 0) {
      const before = commentary.slice(0, match.index).trimEnd();
      if (/[\]).:؟!»"]$/.test(before) || /\n\s*$/.test(commentary.slice(0, match.index))) return met.size >= wanted.size * 0.7 ? match.index : 0;
    }
    if (wanted.has(value)) met.add(value);
    if (++count > wanted.size * 3 + 160) return 0;
  }
  return 0;
}
