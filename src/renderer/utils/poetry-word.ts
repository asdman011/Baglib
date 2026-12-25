import { poetryWords } from '../../shared/poetry';

/** The word of a line of poetry at a point on the screen: its number over both halves, from 1, and the word without its marks of punctuation. */
export function pressedWord({ x, y }: { x: number; y: number }): { index: number; text: string } | null {
  const half = document.elementFromPoint(x, y)?.closest('[data-poetry-hemistich]');
  const caret = half ? document.caretRangeFromPoint(x, y) : null;
  if (!half || !caret || !half.contains(caret.startContainer)) return null;
  const before = document.createRange();
  before.setStart(half, 0);
  before.setEnd(caret.startContainer, caret.startOffset);
  const offset = before.toString().length;
  let index = 0;
  for (let earlier = half.previousElementSibling; earlier; earlier = earlier.previousElementSibling) if (earlier.matches('[data-poetry-hemistich]')) index += poetryWords(earlier.textContent ?? '').length;
  for (const match of (half.textContent ?? '').matchAll(/\S+/gu)) {
    index++;
    if (offset > match.index + match[0].length) continue;
    if (offset < match.index) return null;
    const text = match[0].replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');
    return text ? { index, text } : null;
  }
  return null;
}
