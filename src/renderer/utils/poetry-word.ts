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

/** The words chosen inside one line of a poem, counted over both halves; null without a choice, or when it goes over more lines. */
export function chosenWords(rowIndex: number): { from: number; to: number; text: string } | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0), row = document.querySelector<HTMLElement>(`[data-poetry-row-index="${rowIndex}"]`);
  if (!row || !row.contains(range.startContainer) || !row.contains(range.endContainer)) return null;
  let count = 0;
  const words: { index: number; text: string }[] = [];
  for (const half of row.querySelectorAll('[data-poetry-hemistich]')) {
    const walker = document.createTreeWalker(half, NodeFilter.SHOW_TEXT);
    let before = 0;
    const text = half.textContent ?? '', touched = [Infinity, -Infinity];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const length = node.textContent?.length ?? 0;
      if (range.intersectsNode(node)) {
        touched[0] = Math.min(touched[0], before + (node === range.startContainer ? range.startOffset : 0));
        touched[1] = Math.max(touched[1], before + (node === range.endContainer ? range.endOffset : length));
      }
      before += length;
    }
    for (const match of text.matchAll(/\S+/gu)) { count++; if (match.index < touched[1] && match.index + match[0].length > touched[0]) words.push({ index: count, text: match[0] }); }
  }
  return words.length ? { from: words[0].index, to: words[words.length - 1].index, text: words.map(word => word.text).join(' ') } : null;
}
