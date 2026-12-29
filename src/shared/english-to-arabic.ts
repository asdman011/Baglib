/**
 * SEA-08: Arabic words for an English one, from an Arabic–English dictionary. First the words that mean it, then those
 * in whose explanation it only stands. Pure, so that the order can be tested without a dictionary.
 */
export interface EnglishToArabicWord {
  word: string;
  /** A few words of the explanation, with the English word in them. */
  meaning: string;
  /** It is one of its meanings, and not only a word of the explanation. */
  means: boolean;
}

const ARABIC = /[\u0600-\u06FF]/u;
const GRAMMAR = /^(?:pl|f|m|coll|n|un|du|and|or|[aiu]|-\S*)[.,]*$/iu;

/** Drops the Arabic word, its sound and its plurals from the start of an explanation: "نور nūr pl. انوار anwār light" gives "light". */
function withoutHeading(sense: string): string {
  const tokens = sense.replace(/\([^)]*\)/gu, ' ').split(/\s+/u).filter(Boolean);
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index]!;
    if (ARABIC.test(token)) { index += tokens[index + 1] && !ARABIC.test(tokens[index + 1]!) ? 2 : 1; continue; }
    if (GRAMMAR.test(token) || /[^\p{ASCII}’‘]/u.test(token) || /^[’‘]/u.test(token)) { index += 1; continue; }
    break;
  }
  return tokens.slice(index).join(' ');
}

const bare = (sense: string) => sense.toLowerCase().replace(/\([^)]*\)/gu, ' ').replace(/[^a-z\s'-]/gu, ' ').replace(/\s+/gu, ' ').trim()
  .replace(/^(?:[ivx]+ )?(?:to (?:be or become|be|become) |to |an? |the )/u, '');

function shorten(text: string, at: number, length: number, room = 90): string {
  const from = Math.max(0, at - 30), start = from === 0 ? 0 : text.indexOf(' ', from) + 1, end = Math.min(text.length, Math.max(at + length, start + room));
  const stop = end === text.length ? end : Math.max(at + length, text.lastIndexOf(' ', end));
  return `${start > 0 ? '… ' : ''}${text.slice(start, stop).trim()}${stop < text.length ? ' …' : ''}`;
}

export function rankEnglishToArabic(rows: readonly { word: string; text: string }[], query: string, limit = 12): EnglishToArabicWord[] {
  const wanted = query.trim().toLowerCase();
  if (wanted.length < 2 || ARABIC.test(wanted)) return [];
  const whole = new RegExp(`(?<![a-z])${wanted.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}(?![a-z])`, 'iu');
  const best = new Map<string, EnglishToArabicWord & { rank: number }>();
  for (const row of rows) {
    // What stands after a line break is an example, not a meaning; a lone number is a page of the printed book.
    const lines = row.text.replace(/ \d{3,4}(?=[\s,;]|$)/gu, '').split('\n').map(line => line.trim()).filter(Boolean);
    const main = withoutHeading(lines[0] ?? '');
    const senses = main.split(/[;,]/u).map(sense => sense.trim()).filter(Boolean);
    const at = senses.findIndex(sense => bare(sense) === wanted);
    let found: EnglishToArabicWord & { rank: number };
    if (at >= 0) {
      const text = senses.slice(at).join(', ');
      // A word in daily use has a long article with examples; a rare one has a line. So «كتاب» stands before «سفر» for “book”.
      const common = 2 * Math.log2(Math.max(1, row.text.length / 60)), verb = /^to /iu.test(senses[at]!) ? 1.5 : 0;
      found = { word: '', means: true, rank: Math.min(6, at) + verb - common, meaning: shorten(text, Math.max(0, text.search(whole)), wanted.length) };
    } else {
      const line = whole.test(main) ? main : lines.find(item => whole.test(item));
      const place = line?.search(whole) ?? -1;
      if (!line || place < 0) continue;
      found = { word: '', means: false, rank: 1000 + place + (line === main ? 0 : 2000), meaning: shorten(line, place, wanted.length) };
    }
    found.word = row.word.replace(/_/gu, ' ').trim();
    const before = best.get(found.word);
    if (!before || found.rank < before.rank) best.set(found.word, found);
  }
  const sorted = [...best.values()].sort((a, b) => a.rank - b.rank).map(({ word, meaning, means }) => ({ word, meaning, means }));
  return [...sorted.filter(item => item.means).slice(0, limit), ...sorted.filter(item => !item.means).slice(0, limit)];
}
