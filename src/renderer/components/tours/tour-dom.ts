/** What a guided tour reads from the screen (KEY-794). */
export interface Box { left: number; top: number; width: number; height: number }

/** Whether a person can see it: hidden tabs stay in the page, so the same button can be there twice. */
export function visibleBox(element: Element): Box | null {
  const box = element.getBoundingClientRect();
  if (box.width < 2 || box.height < 2 || element.closest('[hidden], [inert], [aria-hidden="true"]')) return null;
  if (typeof element.checkVisibility === 'function' && !element.checkVisibility({ visibilityProperty: true, opacityProperty: false })) return null;
  return { left: box.left, top: box.top, width: box.width, height: box.height };
}
export function findMark(selector: string): { element: HTMLElement; box: Box } | null {
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    const box = visibleBox(element);
    if (box) return { element, box };
  }
  return null;
}
/** The page the open book is on; 0 when no book is open. */
export const readerPage = () => Number(findMark('[data-reader-page]')?.element.dataset.readerPage) || 0;
