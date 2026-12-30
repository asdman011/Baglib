const TOUR_OWN_SELECTOR = '[data-tour-card], [data-tour-welcome], [data-tour-offer], [data-tour-first-book]';
const OVERLAY_SELECTOR = '[role="dialog"][aria-modal="true"], dialog[open], [data-assistant-panel]';
const NON_TYPING_INPUT_TYPES = new Set([
  'hidden',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'range',
  'color',
  'file',
  'image',
  'search',
]);

/** Fields that someone has typed in. React keeps the first value of a field equal to its current one, so the two cannot be compared. */
const typedIn = new WeakSet<EventTarget>();

/** Remembers from now on which fields are typed in; gives the way to stop. */
export function watchTyping(doc: Document = document): () => void {
  const note = (event: Event) => { if (event.target) typedIn.add(event.target); };
  doc.addEventListener('input', note, true);
  return () => doc.removeEventListener('input', note, true);
}

function isSearchControl(el: Element): boolean {
  const role = el.getAttribute('role');
  if (role === 'searchbox' || role === 'combobox') return true;
  if (el.getAttribute('type')?.toLowerCase() === 'search') return true;
  return (
    el.hasAttribute('data-search-input') ||
    el.hasAttribute('data-simple-search-input') ||
    el.hasAttribute('data-command-palette-input') ||
    el.hasAttribute('data-settings-search') ||
    el.hasAttribute('data-pace-search')
  );
}

function isHiddenOrDisabled(el: Element): boolean {
  if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return true;
  if ('disabled' in el && Boolean((el as HTMLInputElement).disabled)) return true;
  if ('readOnly' in el && Boolean((el as HTMLInputElement).readOnly)) return true;
  return false;
}

/** Open modals, sheets, dialogs, and the floating assistant panel over the current page (excluding tour UI). */
export function openPageOverlays(doc: Document = document): HTMLElement[] {
  const found = Array.from(doc.querySelectorAll<HTMLElement>(OVERLAY_SELECTOR));
  return found.filter(
    el => !el.matches(TOUR_OWN_SELECTOR) && !el.closest(TOUR_OWN_SELECTOR) && !el.closest('[hidden], [aria-hidden="true"]'),
  );
}

/**
 * FST-04: returns true if an open window holds user-typed text that has not been saved yet,
 * so starting a guide will never silently discard unsaved work.
 */
export function hasUnsavedTypedContent(overlay: Element): boolean {
  if (overlay.getAttribute('data-unsaved') === 'true') return true;

  for (const area of overlay.querySelectorAll<HTMLTextAreaElement>('textarea')) {
    if (isHiddenOrDisabled(area) || isSearchControl(area)) continue;
    if (typedIn.has(area)) return true;
    const value = area.value ?? '';
    const initial = area.defaultValue ?? '';
    if (value !== initial) return true;
    if (initial === '' && value.trim().length > 0) return true;
  }

  for (const input of overlay.querySelectorAll<HTMLInputElement>('input')) {
    if (isHiddenOrDisabled(input) || isSearchControl(input)) continue;
    const type = (input.getAttribute('type') || input.type || 'text').toLowerCase();
    if (NON_TYPING_INPUT_TYPES.has(type)) continue;
    if (typedIn.has(input)) return true;
    const value = input.value ?? '';
    const initial = input.defaultValue ?? '';
    if (value !== initial) return true;
  }

  for (const editable of overlay.querySelectorAll<HTMLElement>('[contenteditable="true"], [contenteditable=""]')) {
    if (isHiddenOrDisabled(editable)) continue;
    if ((editable.textContent ?? '').trim().length > 0) return true;
  }

  return false;
}

/** From inside the window, so that it is heard wherever the window listens. */
function dispatchEscapeKey(from: HTMLElement): void {
  const KeyboardCtor = typeof window !== 'undefined' && typeof window.KeyboardEvent === 'function'
    ? window.KeyboardEvent
    : null;
  const event = KeyboardCtor
    ? new KeyboardCtor('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    : Object.assign(new window.Event('keydown', { bubbles: true, cancelable: true }), { key: 'Escape' });
  from.dispatchEvent(event);
}

function requestCloseOverlay(overlay: HTMLElement): void {
  if (overlay.tagName.toUpperCase() === 'DIALOG') {
    const cancelEvent = new window.Event('cancel', { cancelable: true });
    overlay.dispatchEvent(cancelEvent);
    if (!cancelEvent.defaultPrevented && overlay.hasAttribute('open')) {
      const dialog = overlay as HTMLDialogElement;
      if (typeof dialog.close === 'function') dialog.close();
      else overlay.removeAttribute('open');
    }
    return;
  }

  if (overlay.hasAttribute('data-assistant-panel')) {
    const buttons = overlay.querySelectorAll<HTMLButtonElement>('header button');
    const closeBtn = buttons[buttons.length - 1];
    if (closeBtn) {
      closeBtn.click();
      return;
    }
  }

  dispatchEscapeKey(overlay);
}

const defaultTick = () => new Promise<void>(resolve => window.setTimeout(resolve, 20));

/**
 * FST-04: closes open overlays before a guide begins.
 * If an open window has unsaved typed text, or refuses to close silently (for example, opening its own
 * unsaved-changes confirmation question), stops immediately and returns false so the guide does not begin.
 */
export async function dismissOverlaysForTour(
  waitTick: () => Promise<void> = defaultTick,
  doc: Document = document,
): Promise<boolean> {
  for (let step = 0; step < 8; step += 1) {
    const overlays = openPageOverlays(doc);
    if (overlays.length === 0) return true;

    const top = overlays[overlays.length - 1];
    if (hasUnsavedTypedContent(top)) {
      return false;
    }

    requestCloseOverlay(top);
    await waitTick();

    const after = openPageOverlays(doc);
    if (after.includes(top) || after.length >= overlays.length) {
      return false;
    }
  }
  return openPageOverlays(doc).length === 0;
}
