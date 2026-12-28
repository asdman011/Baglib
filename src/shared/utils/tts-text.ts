/** Where Windows adds a voice. The one address of the system that BagLib opens (KEY-889). */
export const SPEECH_SETTINGS_URL = 'ms-settings:speech';

export interface TTSReadableSentence {
  text: string;
  startIndex: number;
  endIndex: number;
}

const NAVIGATION_LABELS = /^(back|next|previous|close|menu|settings|contents|table of contents|search)$/i;

export function cleanReadableText(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<button[\s\S]*?<\/button>/gi, ' ')
    .replace(/<input\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line && !NAVIGATION_LABELS.test(line))
    .join('\n')
    .trim();
}

export function segmentTextIntoSentences(input: string): TTSReadableSentence[] {
  const text = cleanReadableText(input);
  if (!text) return [];

  const result: TTSReadableSentence[] = [];
  const boundary = /[.!?؟؛。！？]+(?:["'”’»)]*)?(?=\s|$)|\n+/g;
  let start = 0;
  let match: RegExpExecArray | null;

  while ((match = boundary.exec(text)) !== null) {
    const end = match.index + match[0].length;
    const sentence = text.slice(start, end).trim();
    if (sentence) {
      const sentenceStart = text.indexOf(sentence, start);
      result.push({ text: sentence, startIndex: sentenceStart, endIndex: sentenceStart + sentence.length });
    }
    start = end;
  }

  const remainder = text.slice(start).trim();
  if (remainder) {
    const sentenceStart = text.indexOf(remainder, start);
    result.push({ text: remainder, startIndex: sentenceStart, endIndex: sentenceStart + remainder.length });
  }

  return result.length > 0 ? result : [{ text, startIndex: 0, endIndex: text.length }];
}

/** Where the sentence being read stands in a new list of the same text (pages split or joined differently). */
export function relocateSentence(previous: string[], index: number, next: string[]): number {
  const current = previous[index];
  if (!current || !next.length) return 0;
  const nearest = (found: number[]) => found.sort((a, b) => Math.abs(a - index) - Math.abs(b - index))[0];
  const matching = (test: (text: string) => boolean) => next.flatMap((text, at) => (test(text) ? [at] : []));
  const exact = matching(text => text === current);
  const inContext = exact.filter(at => next[at + 1] === previous[index + 1] || next[at - 1] === previous[index - 1]);
  if (inContext.length) return nearest(inContext);
  if (exact.length) return nearest(exact);
  const partial = matching(text => text.length > 12 && current.length > 12 && (text.includes(current) || current.startsWith(text)));
  if (partial.length) return nearest(partial);
  return Math.min(index, next.length - 1);
}

const lettersOnly = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * The sentence a selection begins in. A selection can hold several sentences, or half of one, and a PDF breaks
 * it over lines, so only letters and digits are compared.
 */
export function sentenceOfSelection(sentences: string[], selection: string): number {
  const wanted = lettersOnly(selection);
  if (!wanted) return -1;
  const parts = sentences.map(lettersOnly);
  const all = parts.join('');
  let at = all.indexOf(wanted);
  if (at < 0 && wanted.length > 24) at = all.indexOf(wanted.slice(0, 24));
  if (at < 0) return -1;
  for (let index = 0, end = 0; index < parts.length; index++) { end += parts[index].length; if (at < end) return index; }
  return -1;
}
