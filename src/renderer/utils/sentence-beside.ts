import { sentenceAround } from '../../shared/passage-words';

/**
 * KEY-838: what stands beside chosen words in a book, so that a note on them can show them in their sentence. Pieces of text
 * that are drawn apart (the lines of a PDF page, the paragraphs of a chapter) are parted by a space.
 */
const BLOCK = 'p, li, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, td, th, figcaption, pre';
export const blockOf = (range: Range, root: Element): Element => {
  const start = range.startContainer, block = (start instanceof Element ? start : start.parentElement)?.closest(BLOCK);
  return block && root.contains(block) && block.contains(range.endContainer) ? block : root;
};

/** Only what was found is kept; words whose letters no font can show are not. */
export function sentenceKept(around: { before: string; after: string } | undefined): { before?: string; after?: string } {
  if (!around || /\p{Co}/u.test(around.before + around.after)) return {};
  return { ...(around.before ? { before: around.before } : {}), ...(around.after ? { after: around.after } : {}) };
}

export function sentenceBeside(range: Range, root: Element): { before: string; after: string } {
  const before: string[] = [], after: string[] = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  // Between two words a space is read; inside a word that is drawn in two pieces none is.
  const join = (parts: string[]) => parts.join(root.matches('.textLayer') ? ' ' : '');
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? '';
    if (node === range.startContainer) before.push(text.slice(0, range.startOffset));
    if (node === range.endContainer) after.push(text.slice(range.endOffset));
    if (node === range.startContainer || node === range.endContainer || range.intersectsNode(node)) continue;
    (range.comparePoint(node, 0) < 0 ? before : after).push(text);
  }
  const { before: ahead, after: behind } = sentenceAround(join(before), join(after));
  // The space beside the words belongs to the sentence, which is drawn in one piece with them.
  const chosen = range.toString();
  return {
    before: ahead && (/\s$/u.test(join(before)) || /^\s/u.test(chosen)) ? `${ahead.trimEnd()} ` : ahead,
    after: behind && (/^\s/u.test(join(after)) || /\s$/u.test(chosen)) ? ` ${behind.trimStart()}` : behind,
  };
}
