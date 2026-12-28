import { sentenceAround } from '../../shared/passage-words';
import { isRtlLine, type PlacedText } from '../../shared/utils/rtl-line-order';
import { plainLetters, readLine } from '../../shared/utils/pdf-page-text';

interface Piece extends PlacedText { y: number; size: number; part: 'before' | 'chosen' | 'after' }

/**
 * KEY-838: chosen words of an Arabic PDF page as they are read, with the sentence they stand in. Many Arabic books keep a line
 * as small pieces in the order they are drawn, left to right, with letters named by their shape; taken as they come, the
 * words of a comment could not be recognised later. Null for text that is not Arabic, which is taken as it is.
 */
export function pdfPassage(range: Range, layer: Element): { text: string; before: string; after: string } | null {
  if (!isRtlLine(range.toString())) return null;
  const lines: Piece[][] = [], walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT), ruler = document.createRange();
  const add = (node: Node, from: number, to: number, part: Piece['part']) => {
    const str = (node.textContent ?? '').slice(from, to);
    if (!str) return;
    ruler.setStart(node, from); ruler.setEnd(node, to);
    const box = ruler.getBoundingClientRect();
    if (!box.height) return;
    const piece: Piece = { str, x: box.left, width: box.width, y: box.top + box.height / 2, size: box.height, part };
    const line = lines.at(-1);
    // The letters of a sloping font stand at many heights, each near that of another (KEY-908).
    if (line?.some(other => Math.abs(other.y - piece.y) < Math.min(other.size, piece.size) * 0.4)) line.push(piece); else lines.push([piece]);
  };
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    const from = node === range.startContainer ? range.startOffset : range.comparePoint(node, 0) < 0 ? length : 0;
    const to = node === range.endContainer ? range.endOffset : range.comparePoint(node, length) > 0 ? 0 : length;
    if (from >= length && node !== range.startContainer) { add(node, 0, length, 'before'); continue; }
    if (to <= 0 && node !== range.endContainer) { add(node, 0, length, 'after'); continue; }
    add(node, 0, from, 'before'); add(node, from, to, 'chosen'); add(node, to, length, 'after');
  }
  let before = '', text = '', after = '';
  for (const line of lines) {
    const drawn = line.map(piece => piece.str).join('');
    // The number of the page stands on a line of its own and is no part of a sentence.
    if (!/\p{L}/u.test(drawn) && line.every(piece => piece.part !== 'chosen')) continue;
    const read = isRtlLine(drawn) ? readLine(line, true) : line.map(piece => ({ piece, apart: false }));
    // A choice that ends inside a piece drawn right to left leaves a letter out in the middle; the words between are chosen too.
    const chosen = read.flatMap(({ piece }, at) => piece.part === 'chosen' ? [at] : []);
    for (let at = chosen[0]; at < (chosen.at(-1) ?? 0); at++) read[at].piece.part = 'chosen';
    read.forEach(({ piece, apart }, at) => {
      const letters = piece.str;
      const space = apart ? ' ' : '';
      if (piece.part === 'chosen') text += (at ? space : text && '\n') + letters;
      else if (text) after += (at ? space : ' ') + letters;
      else before += (at ? space : before && ' ') + letters;
    });
  }
  if (!text.trim()) return null;
  // Of the words together, since a word can be drawn in pieces; the rest of the page shows how the book writes the name «الله».
  const page = before + text + after;
  [before, text, after] = [before, text, after].map(part => plainLetters(part, page));
  // The space beside the words belongs to the sentence, which is drawn in one piece with them.
  const around = sentenceAround(before + (/^\s/u.test(text) ? ' ' : ''), (/\s$/u.test(text) ? ' ' : '') + after);
  return {
    text: text.trim(),
    before: around.before && /\s$/u.test(before) || /^\s/u.test(text) ? `${around.before.trimEnd()} ` : around.before,
    after: around.after && /^\s/u.test(after) || /\s$/u.test(text) ? ` ${around.after.trimStart()}` : around.after,
  };
}
