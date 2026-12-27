import type { FeedBrowserBounds } from '../../../shared/feed';

const OVERLAY_SELECTOR =
  '[role="dialog"], [role="menu"], [role="listbox"], [role="alertdialog"], dialog[open], [data-floating-overlay]';

export function getVisibleBounds(el: HTMLElement | null, doc: Document = document): FeedBrowserBounds | null {
  if (!el || !el.isConnected) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12) return null;
  if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return null;
  const overlays = [...doc.querySelectorAll<HTMLElement>(OVERLAY_SELECTOR)].filter(
    (node) => !el.contains(node) && !node.contains(el) && !node.closest('details:not([open])') && node.getClientRects().length > 0,
  );
  if (overlays.length > 0) return null;
  return {
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}
