'use client';

import { useInsertionEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/** The buttons and fields whose small popup is open (KEY-939): Escape closes that popup first, then the dialog. */
export const openPopupAnchors = new Set<HTMLElement>();
const dialogs: HTMLElement[] = [];
const openers = new WeakMap<HTMLElement, HTMLElement | null>();
const selector = 'button, a[href], input, select, textarea, [tabindex], [contenteditable]:not([contenteditable="false"])';

/** The layer a dialog is drawn in: its backdrop when it has one. */
function dialogLayer(dialog: HTMLElement): HTMLElement {
  let layer = dialog;
  for (let node: HTMLElement | null = dialog; node && node !== document.body; node = node.parentElement) if (node.ownerDocument.defaultView?.getComputedStyle?.(node)?.position === 'fixed') layer = node;
  return layer;
}

export function useDialogFocus(open: boolean, onEscape: () => void, initialFocus?: RefObject<HTMLElement | null>, focusRef?: RefObject<HTMLDivElement | null>, returnFocus?: RefObject<HTMLElement | null>) {
  const ownRef = useRef<HTMLDivElement>(null);
  const ref = focusRef ?? ownRef;
  const escape = useRef(onEscape);
  const beforeAutofocus = useRef<HTMLElement | null>(null);
  // Capture before React's autoFocus and child layout effects move focus into a new dialog.
  useInsertionEffect(() => {
    if (open) beforeAutofocus.current = document.activeElement instanceof window.HTMLElement ? document.activeElement : null;
  }, [open]);
  useLayoutEffect(() => { escape.current = onEscape; });

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const childIndex = dialogs.findIndex(entry => dialog.contains(entry));
    const opener = returnFocus?.current ?? (childIndex >= 0 ? openers.get(dialogs[childIndex]) ?? null :
      beforeAutofocus.current);
    openers.set(dialog, opener);
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(selector)).filter(element =>
      (element.tabIndex >= 0 || element.isContentEditable && !element.hasAttribute('tabindex')) && !element.matches(':disabled') &&
      !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
      (element.getClientRects?.().length ?? 0) > 0 && getComputedStyle(element).visibility !== 'hidden');
    const focusInside = () => (focusable()[0] ?? dialog).focus({ preventScroll: true });
    if (childIndex >= 0) dialogs.splice(childIndex, 0, dialog);
    else dialogs.push(dialog);
    // KEY-509: over the bars, and over the dialog it was opened from; menus (9000) and messages (10000) stay above.
    const layer = dialogLayer(dialog);
    const layerIndex = layer.style.zIndex;
    const wanted = 1000 + dialogs.length * 10;
    if (!(Number(layer.ownerDocument.defaultView?.getComputedStyle?.(layer)?.zIndex) >= wanted)) layer.style.zIndex = String(wanted);
    if (dialogs.at(-1) === dialog && !dialog.contains(document.activeElement)) {
      if (initialFocus?.current && dialog.contains(initialFocus.current)) initialFocus.current.focus({ preventScroll: true });
      else focusInside();
    }
    const keydown = (event: KeyboardEvent) => {
      if (dialogs.at(-1) !== dialog || event.isComposing) return;
      if (event.key === 'Escape') {
        if ([...openPopupAnchors].some((anchor) => dialog.contains(anchor))) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        escape.current();
      } else if (event.key === 'Tab') {
        const elements = focusable();
        const index = elements.indexOf(document.activeElement as HTMLElement);
        if (!elements.length || index < 0 || (event.shiftKey ? index === 0 : index === elements.length - 1)) {
          event.preventDefault();
          (event.shiftKey ? elements.at(-1) ?? dialog : elements[0] ?? dialog).focus({ preventScroll: true });
        }
      }
    };
    const focusin = (event: FocusEvent) => {
      if (dialogs.at(-1) === dialog && !dialog.contains(event.target as Node)) focusInside();
    };
    window.addEventListener('keydown', keydown, true);
    document.addEventListener('focusin', focusin);
    return () => {
      window.removeEventListener('keydown', keydown, true);
      document.removeEventListener('focusin', focusin);
      layer.style.zIndex = layerIndex;
      const top = dialogs.at(-1);
      const wasTop = !!top && (top === dialog || dialog.contains(top));
      for (let index = dialogs.length - 1; index >= 0; index--) {
        if (dialogs[index] === dialog || dialog.contains(dialogs[index])) dialogs.splice(index, 1);
      }
      if (wasTop && opener?.isConnected && !dialog.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [open, initialFocus, ref, returnFocus]);

  return ref;
}
