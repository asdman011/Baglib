/**
 * Marks on the words of a reflowable book (KEY-513). A mark is found by its words: white space is left out of the
 * comparison, so a selection that runs over lines or paragraphs is found too, and `occurrence` tells which of several
 * equal words it is. Each text node of a mark is wrapped on its own, so paragraphs are never broken.
 */
interface Letters { text: string; owners: { node: Text; offset: number }[] }

function letters(root: Node): Letters {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
  let text = '';
  const owners: Letters['owners'] = [];
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const data = node.data;
    for (let offset = 0; offset < data.length; offset++) {
      if (/\s/u.test(data[offset])) continue;
      text += data[offset];
      owners.push({ node, offset });
    }
  }
  return { text, owners };
}

export const squeeze = (text: string): string => text.replace(/\s+/gu, '');

/** The parts of text nodes that hold the words, or none when they are not there. */
export function findWords(root: Node, words: string, occurrence = 0): Range[] {
  const wanted = squeeze(words);
  if (!wanted) return [];
  const { text, owners } = letters(root);
  let at = text.indexOf(wanted);
  for (let left = occurrence; left > 0 && at >= 0; left--) {
    const next = text.indexOf(wanted, at + 1);
    if (next < 0) break;
    at = next;
  }
  if (at < 0) return [];
  const ranges: Range[] = [];
  for (let index = at; index < at + wanted.length;) {
    const { node, offset } = owners[index];
    let last = index;
    while (last + 1 < at + wanted.length && owners[last + 1].node === node) last++;
    const range = document.createRange();
    range.setStart(node, offset);
    range.setEnd(node, owners[last].offset + 1);
    ranges.push(range);
    index = last + 1;
  }
  return ranges;
}

/** Which of the equal words in `root` a selection is, counted from 0. */
export function wordsOccurrence(root: Node, range: Range, words: string): number {
  const wanted = squeeze(words);
  if (!wanted) return 0;
  const { text, owners } = letters(root);
  let count = -1;
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + 1)) {
    count++;
    const { node, offset } = owners[at];
    // The first place that does not begin before the selection is the selection's.
    if (range.comparePoint(node, offset) >= 0) return count;
  }
  return Math.max(0, count);
}

/** Takes marks away and leaves the words as they were. */
export function clearTextMarks(root: ParentNode): void {
  const parents = new Set<Node>();
  for (const mark of root.querySelectorAll('mark.baglib-highlight')) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parents.add(parent);
  }
  for (const parent of parents) parent.normalize();
}

/** Wraps the words of a mark; `prepare` gets each piece and whether it is the first. Returns how many pieces were made. */
export function wrapWords(root: Node, words: string, occurrence: number, prepare: (mark: HTMLElement, first: boolean) => void): number {
  const ranges = findWords(root, words, occurrence);
  ranges.forEach((range, index) => {
    const mark = (root.ownerDocument ?? document).createElement('mark');
    prepare(mark, index === 0);
    range.surroundContents(mark);
  });
  return ranges.length;
}
