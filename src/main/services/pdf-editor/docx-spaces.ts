import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const ARABIC = /[\u0600-\u06ff]/u;
const WORDS = /[\p{L}\p{M}\p{N}]+/gu;
const TEXT_PARTS = /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes)\.xml$/u;

/** The words of the pages in their order; words between which something other than a space stands belong to different stretches. */
function stretches(pages: readonly string[]): { words: string[]; last: boolean[] } {
  const words: string[] = [], last: boolean[] = [];
  for (const page of pages) {
    let end = 0;
    for (const match of page.matchAll(WORDS)) {
      if (words.length && page.slice(end, match.index).trim()) last[last.length - 1] = true;
      words.push(match[0]);
      last.push(false);
      end = match.index + match[0].length;
    }
    if (last.length) last[last.length - 1] = true;
  }
  return { words, last };
}

/**
 * Gives words that a converted Word file joined their spaces back (KEY-946). Arabic PDFs saved from a web browser lose some:
 * «آخر لتمام» arrives as «آخرللتمام», the space replaced by the first letter of the next word once more, or as «آخرلتمام».
 * A joined word is taken apart only where the page has exactly these words one after the other, and never when the page
 * itself has it as one word, or when it could be read in two ways.
 */
export function wordSpacesFrom(pages: readonly string[]): (text: string) => string {
  const { words, last } = stretches(pages);
  const places = new Map<string, number[]>();
  words.forEach((word, at) => { const known = places.get(word); if (known) known.push(at); else places.set(word, [at]); });
  const known = new Map<string, string>();

  /** The words from `at` on that make up `joined` to its very end. */
  const follow = (joined: string, at: number): string | null => {
    const parts = [words[at]];
    let rest = joined.slice(words[at].length);
    while (rest) {
      if (last[at] || ++at >= words.length) return null;
      const next = words[at], doubled = /^\p{L}/u.exec(next)?.[0] ?? '';
      if (doubled && rest.startsWith(doubled + next)) rest = rest.slice(next.length + doubled.length);
      else if (rest.startsWith(next)) rest = rest.slice(next.length);
      else return null;
      parts.push(next);
    }
    return parts.join(' ');
  };

  const apart = (joined: string): string => {
    if (joined.length < 4 || !ARABIC.test(joined) || places.has(joined)) return joined;
    const seen = known.get(joined);
    if (seen !== undefined) return seen;
    const readings = new Set<string>();
    for (let length = 1; length < joined.length && readings.size < 2; length++) {
      for (const at of places.get(joined.slice(0, length)) ?? []) {
        const reading = follow(joined, at);
        if (reading) readings.add(reading);
        if (readings.size > 1) break;
      }
    }
    const result = readings.size === 1 ? [...readings][0] : joined;
    known.set(joined, result);
    return result;
  };
  return text => text.replace(WORDS, apart);
}

/**
 * The same Word file with the spaces the pages have. `readPages` is asked only when the file holds Arabic, and a file
 * that needs nothing is given back byte for byte.
 */
export async function restoreDocxSpaces(docx: Buffer, readPages: () => Promise<readonly string[]>): Promise<Buffer> {
  const files = unzipSync(docx);
  const parts = Object.keys(files).filter(name => TEXT_PARTS.test(name)).map(name => ({ name, xml: strFromU8(files[name]) })).filter(({ xml }) => ARABIC.test(xml));
  if (!parts.length) return docx;
  const spaced = wordSpacesFrom(await readPages());
  let changed = false;
  for (const { name, xml } of parts) {
    const next = xml.replace(/(<w:t)(\s[^>]*)?>([^<]*)(?=<\/w:t>)/gu, (whole, tag: string, attributes: string | undefined, text: string) => {
      // Written signs such as &amp; hold letters that are no words of the text.
      const out = text.split(/(&[^;\s]+;)/u).map((piece, at) => at % 2 ? piece : spaced(piece)).join('');
      return out === text ? whole : `${tag}${attributes ?? ' xml:space="preserve"'}>${out}`;
    });
    if (next === xml) continue;
    files[name] = strToU8(next);
    changed = true;
  }
  return changed ? Buffer.from(zipSync(files)) : docx;
}
