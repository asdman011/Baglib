import { markWords, wordsAddress, wordsBetween } from '../../shared/passage-words';
import { wordAround } from '../../shared/word-at-point';

/** Words chosen or pressed in a hadith: the end of their address (`#w3-5`) and the words themselves. */
export interface HadithWords { address: string; text: string }

/** The passage a place in the page belongs to: the Arabic or the English of one hadith, its chain and its text. */
const passageAt = (node: Node | null) => (node instanceof Element ? node : node?.parentElement ?? null)?.closest<HTMLElement>('[data-hadith-words]') ?? null;
function lengthTo(root: HTMLElement, node: Node, offset: number): number {
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEnd(node, offset);
  return range.toString().length;
}
/** The words of the passage, without a notice that stands under it. */
const textOf = (root: HTMLElement) => [...root.querySelectorAll('[data-isnad], [data-matn]')].length ? (root.textContent ?? '').slice(0, (root.textContent ?? '').length - (root.querySelector('[data-hadith-notice]')?.textContent?.length ?? 0)) : '';
function between(root: HTMLElement, start: number, end: number): HadithWords | null {
  const text = textOf(root), span = wordsBetween(text, start, Math.min(end, text.length));
  const words = span && markWords(text, span).marked.replace(/\s+/gu, ' ');
  return span && words ? { address: wordsAddress({ ...span, translated: root.dataset.hadithWords === 'en' }), text: words } : null;
}

/** The words chosen in this hadith, or null when nothing is chosen, all of it is, or the choice goes out of one passage. */
export function chosenHadithWords(hadithId: string): HadithWords | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0), root = passageAt(range.startContainer);
  if (!root || root.closest<HTMLElement>('[data-hadith-id]')?.dataset.hadithId !== hadithId) return null;
  // Three presses choose a paragraph and end at the beginning of what follows it.
  const end = root.contains(range.endContainer) ? lengthTo(root, range.endContainer, range.endOffset) : passageAt(range.endContainer) ? null : Infinity;
  return end === null ? null : between(root, lengthTo(root, range.startContainer, range.startOffset), end);
}

/** The word of a hadith at a point of the screen. */
export function pressedHadithWord({ x, y }: { x: number; y: number }): HadithWords | null {
  const root = passageAt(document.elementFromPoint(x, y)), caret = root ? document.caretRangeFromPoint(x, y) : null;
  if (!root || !caret || !root.contains(caret.startContainer)) return null;
  const at = lengthTo(root, caret.startContainer, caret.startOffset), word = wordAround(textOf(root), at);
  if (!word) return null;
  const found = between(root, word.start, word.end);
  return found && { ...found, text: word.word };
}
