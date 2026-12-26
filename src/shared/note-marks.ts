/**
 * KEY-836: underline (`<u>…</u>`, written by the Today pad and the side box) and highlight (`==…==`, as other note apps
 * write it) are formats in the block editor, which knows neither in Markdown: before, the signs were read as text there,
 * and an underline made in Notes was lost.
 */
import type { EditorDelta } from './note-source';

/** The yellow of the block editor's own highlight menu. */
export const HIGHLIGHT = 'var(--affine-text-highlight-yellow)';
const OTHER = '\uFFFC';
const MARKS: { sign: RegExp; open: string; close: string; attribute: string; value: unknown }[] = [
  { sign: new RegExp(`<u>([^${OTHER}]*?\\S[^${OTHER}]*?)</u>`, 'giu'), open: '<u>', close: '</u>', attribute: 'underline', value: true },
  { sign: new RegExp(`(?<![=\\\\])==(?=[^\\s=])([^${OTHER}]*?[^\\s=])==(?!=)`, 'gu'), open: '==', close: '==', attribute: 'background', value: HIGHLIGHT },
];

/** The signs of one line as formats. */
export function showMarks(delta: EditorDelta[]): EditorDelta[] {
  let out = delta;
  for (const mark of MARKS) {
    const line = out.map(part => typeof part.insert !== 'string' ? OTHER : part.attributes?.code ? OTHER.repeat(part.insert.length) : part.insert).join('');
    const found = [...line.matchAll(mark.sign)].map(match => ({ from: match.index, to: match.index + match[0].length }));
    if (!found.length) continue;
    let at = 0;
    out = out.flatMap((part): EditorDelta[] => {
      if (typeof part.insert !== 'string') { at++; return [part]; }
      const start = at, text = part.insert, pieces: EditorDelta[] = [];
      at += text.length;
      const push = (from: number, to: number, on: boolean) => { if (to > from) pieces.push(on ? { insert: text.slice(from, to), attributes: { ...part.attributes, [mark.attribute]: mark.value } } : { ...part, insert: text.slice(from, to) }); };
      let here = 0;
      const clip = (value: number) => Math.max(here, Math.min(text.length, value - start));
      for (const { from, to } of found) {
        if (to <= start || from >= start + text.length) continue;
        push(here, clip(from), false);
        const inside = clip(from + mark.open.length), end = clip(to - mark.close.length);
        push(inside, end, true);
        here = clip(to);
      }
      push(here, text.length, false);
      return pieces;
    });
  }
  return out;
}

/** The formats of one line as signs again. */
export function writeMarks(delta: EditorDelta[]): EditorDelta[] {
  let out = delta;
  for (const mark of [...MARKS].reverse()) {
    const has = (part: EditorDelta | undefined) => typeof part?.insert === 'string' && part.attributes?.[mark.attribute] === mark.value && !part.attributes?.code;
    if (!out.some(has)) continue;
    const next: EditorDelta[] = [];
    for (let at = 0; at < out.length; at++) {
      if (!has(out[at])) { next.push(out[at]); continue; }
      const run: EditorDelta[] = [];
      while (has(out[at])) run.push(out[at++]);
      at--;
      const words = run.map(part => String(part.insert)).join('');
      // A highlight of spaces, or one that begins or ends with them, is not a highlight in Markdown.
      const plain = !words.trim() || mark.open === '==' && words !== words.trim() || words.includes(mark.close);
      const sign = (insert: string): EditorDelta => ({ insert });
      const bare = run.map(part => { const { [mark.attribute]: _mark, ...attributes } = part.attributes ?? {}; return { ...part, attributes }; });
      next.push(...plain ? bare : [sign(mark.open), ...bare, sign(mark.close)]);
    }
    out = next;
  }
  return out;
}
