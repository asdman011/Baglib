/**
 * KEY-871: where the assistant's round button stands. It rests in the bottom end corner; a bar or a card that opens
 * in that corner registers itself, and while it is open the button stands above it, so it covers none of its buttons.
 */
interface Box { left: number; top: number; width: number; height: number }

/** The button's own size and place, as its classes set them (size-12, end 1.25rem, bottom 3rem). */
const SIZE = 48, SIDE = 20, REST = 48, GAP = 12;
export const ASSISTANT_BOTTOM = '--assistant-bottom';

/** The button's distance from the bottom of the window: its resting place, or above every box that reaches its corner. */
export function assistantButtonBottom(boxes: readonly Box[], view: { width: number; height: number }, rtl: boolean): number {
  const start = rtl ? SIDE : view.width - SIDE - SIZE;
  let bottom = REST;
  // From the lowest up: a box that stands on another one pushes the button further.
  for (const box of [...boxes].sort((a, b) => (b.top + b.height) - (a.top + a.height))) {
    const beside = box.left + box.width + GAP <= start || box.left >= start + SIZE + GAP;
    const over = view.height - (box.top + box.height) >= bottom + SIZE + GAP;
    if (!box.width || !box.height || beside || over) continue;
    bottom = Math.max(bottom, view.height - box.top + GAP);
  }
  // A box as tall as the window leaves no place above it.
  return bottom + SIZE > view.height ? REST : bottom;
}

const open = new Set<HTMLElement>();

/** Where the element stands in the window once its opening movement has ended. */
function boxOf(element: HTMLElement): Box {
  let left = 0, top = 0;
  for (let at: HTMLElement | null = element; at; at = at.offsetParent as HTMLElement | null) { left += at.offsetLeft; top += at.offsetTop; }
  return { left, top, width: element.offsetWidth, height: element.offsetHeight };
}

function place(): void {
  const root = document.documentElement, first = [...open][0];
  const bottom = first ? assistantButtonBottom([...open].map(boxOf), { width: window.innerWidth, height: window.innerHeight }, getComputedStyle(first).direction === 'rtl') : REST;
  if (bottom === REST) root.style.removeProperty(ASSISTANT_BOTTOM);
  else root.style.setProperty(ASSISTANT_BOTTOM, `${bottom}px`);
}

/** The `ref` of a bar or card with buttons near the assistant's corner. */
export function keepAssistantAbove(element: HTMLElement | null): (() => void) | undefined {
  if (!element || typeof ResizeObserver === 'undefined') return undefined;
  open.add(element);
  // Also tells when the bar's tab is left or shown again: a hidden bar has no size.
  const size = new ResizeObserver(place);
  size.observe(element);
  window.addEventListener('resize', place);
  return () => {
    open.delete(element);
    size.disconnect();
    if (!open.size) window.removeEventListener('resize', place);
    place();
  };
}
