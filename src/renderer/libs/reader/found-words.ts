import { findMatchesInText } from '../../../shared/utils/text-normalizer';
import type { InBookSearchOptions } from '../../../shared/types/full-text-search';
import { injectHighlightStyles, isCustomHighlightSupported } from './highlight-manager';

const ALL = 'baglib-found', CHOSEN = 'baglib-found-chosen';
const BLOCKS = new Set(['BR', 'P', 'DIV', 'LI', 'TR', 'TD', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION', 'ARTICLE', 'BLOCKQUOTE']);

export interface FoundWord { query: string; options: Pick<InBookSearchOptions, 'caseSensitive' | 'matchWholeWord' | 'normalizeArabic'>; page: number; /** Which of the places on that page, from 0. */ nth: number }

/** Every place of the searched words inside `root`, found the same way as the list finds them. */
export function rangesOfWords(root: Element, query: string, options: FoundWord['options']): Range[] {
  const nodes: { node: Text; start: number }[] = [];
  let text = '';
  const walker = root.ownerDocument.createTreeWalker(root, 1 | 4);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 1) { if (BLOCKS.has((node as Element).tagName)) text += '\n'; continue; }
    if ((node as Text).data) { nodes.push({ node: node as Text, start: text.length }); text += (node as Text).data; }
  }
  // The text layer of a PDF ends each line with <br>; a space stands there, so that words over two lines are found too.
  const at = (offset: number) => { let low = 0, high = nodes.length - 1; while (low < high) { const middle = (low + high + 1) >> 1; if (nodes[middle].start <= offset) low = middle; else high = middle - 1; } return nodes[low]; };
  return findMatchesInText(text.replace(/\s/gu, ' '), query, options).flatMap(match => {
    const first = at(match.start), last = at(match.end - 1);
    if (!first || !last) return [];
    const range = root.ownerDocument.createRange();
    range.setStart(first.node, Math.min(match.start - first.start, first.node.length));
    range.setEnd(last.node, Math.min(match.end - last.start, last.node.length));
    return [range];
  });
}

export function clearFoundWords(): void {
  if (!isCustomHighlightSupported()) return;
  CSS.highlights.delete(ALL); CSS.highlights.delete(CHOSEN);
}

/** Colours the found words on the pages in view, the chosen one strongly, and again when a page is drawn. Returns how to stop. */
export function showFoundWords(content: Element, found: FoundWord): () => void {
  if (!isCustomHighlightSupported()) return () => {};
  injectHighlightStyles(content.ownerDocument);
  let shown = false, timer: ReturnType<typeof setTimeout> | undefined;
  const paint = () => {
    const pages = [...content.querySelectorAll('.pdf-page-container[data-page-number], .epub-stream-page[data-page-number], [data-study-epub-page]')];
    const numberOf = (page: Element) => Number(page.getAttribute('data-page-number') ?? page.getAttribute('data-study-epub-page'));
    const all: Range[] = [];
    let chosen: Range | undefined;
    for (const page of pages.length ? pages : [content]) {
      const text = page.querySelector('.textLayer') ?? page;
      const ranges = rangesOfWords(text, found.query, found.options);
      if (!pages.length || numberOf(page) === found.page) chosen ??= ranges[Math.min(Math.max(found.nth, 0), ranges.length - 1)];
      all.push(...ranges);
    }
    const others = found.nth < 0 ? all : all.filter(range => range !== chosen);
    CSS.highlights.set(ALL, new window.Highlight(...others));
    if (chosen && found.nth >= 0) {
      CSS.highlights.set(CHOSEN, new window.Highlight(chosen));
      if (!shown) { shown = true; chosen.startContainer.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' }); }
    } else CSS.highlights.delete(CHOSEN);
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(paint, 80); };
  const observer = new MutationObserver(soon);
  observer.observe(content, { childList: true, subtree: true });
  paint();
  return () => { observer.disconnect(); clearTimeout(timer); clearFoundWords(); };
}
