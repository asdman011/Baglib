/** KEY-952: finding and moving about on any screen with the keyboard alone. */
const FOCUSABLE = 'button:not([disabled]),a[href],input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),summary,[contenteditable=true],[tabindex]:not([tabindex="-1"])';
const SEARCH = '[data-screen-search],[role=searchbox],input[type=search]';

const seen = (element: Element): element is HTMLElement => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
/** The screen in front: the tab, or in split view the tab that has the keys. */
const screen = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-tab-panel][data-focused]') ?? document.querySelector<HTMLElement>('[data-tab-panel]:not([hidden])') ?? document.querySelector<HTMLElement>('main');

/** Puts the cursor in the screen's own search. False when the screen has none. */
export function focusScreenSearch(): boolean {
  const field = [...screen()?.querySelectorAll<HTMLInputElement>(SEARCH) ?? []].find(seen);
  if (!field) return false;
  field.focus(); field.select?.();
  return true;
}

/** Presses the screen's one main "new" button. */
export function pressScreenNew(): boolean {
  const button = [...screen()?.querySelectorAll<HTMLElement>('[data-screen-new]') ?? []].find(seen);
  button?.click();
  return Boolean(button);
}

/** A part of the window, and where the keyboard enters it: the chosen one of its controls, or the first. */
interface Area { part: HTMLElement; entry: HTMLElement }

/** The parts of the window in reading order: the top bar, the tabs, and on the screen its bar, its side panels and the page itself. */
export function screenAreas(): Area[] {
  const panel = screen();
  const found = [...panel?.querySelectorAll('[data-screen-bar],aside,nav') ?? []].filter(seen);
  const parts = found.filter(part => !found.some(other => other !== part && other.contains(part)));
  const enter = (part: HTMLElement, outside: HTMLElement[] = []) => {
    const all = [...part.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(element => seen(element) && !outside.some(other => other.contains(element)));
    return all.find(element => element.matches('[aria-current=page],[aria-selected=true]')) ?? all[0];
  };
  const inside = [...parts.map(part => ({ part, entry: enter(part) })), ...(panel ? [{ part: panel, entry: enter(panel, parts) }] : [])].filter((area): area is Area => Boolean(area.entry));
  inside.sort((a, b) => a.entry.compareDocumentPosition(b.entry) & 4 ? -1 : 1);
  const top = [document.querySelector('header[data-titlebar]'), document.querySelector('[data-workspace-tabbar]')]
    .filter((part): part is HTMLElement => Boolean(part && seen(part))).map(part => ({ part, entry: enter(part) })).filter((area): area is Area => Boolean(area.entry));
  return [...top, ...inside];
}

/** F6: the next part, round and round; Shift+F6 goes back. */
export function moveArea(step: 1 | -1): boolean {
  const areas = screenAreas();
  if (!areas.length) return false;
  // The page holds the other parts, so the smallest part around the cursor is the one it is in.
  const here = areas.filter(area => area.part.contains(document.activeElement)), at = areas.indexOf(here.find(area => !here.some(other => other !== area && area.part.contains(other.part))) ?? here[0]);
  areas[at < 0 ? (step > 0 ? 0 : areas.length - 1) : (at + step + areas.length) % areas.length].entry.focus();
  return true;
}
