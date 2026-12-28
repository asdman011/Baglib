'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { openPopupAnchors } from '../../hooks/useDialogFocus';

/** Whether something around an element would confine a fixed layer inside it, or draw other parts of the page over it. */
export function confines(element: HTMLElement): boolean {
  const view = element.ownerDocument.defaultView;
  if (typeof view?.getComputedStyle !== 'function') return false;
  for (let node = element.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    const style = view.getComputedStyle(node) as CSSStyleDeclaration & { containerType?: string };
    const set = (value: string | undefined, none: string) => Boolean(value) && value !== none;
    if (set(style.transform, 'none') || set(style.filter, 'none') || set(style.backdropFilter, 'none') || set(style.perspective, 'none')
      || set(style.contain, 'none') || set(style.containerType, 'normal') || set(style.isolation, 'auto') || /transform|filter|opacity/u.test(style.willChange ?? '')
      || (Boolean(style.opacity) && Number(style.opacity) < 1)
      || (/^(?:relative|absolute|fixed|sticky)$/u.test(style.position ?? '') && set(style.zIndex, 'auto'))) return true;
  }
  return false;
}

/** Layers that are open, the one opened last on top. Menus (9000) and messages (10000) are over them all. */
const layers: symbol[] = [];
export const LAYER_BASE = 1000;

/**
 * A popup's layer (KEY-509). It is drawn where it is written, or at the top of the page when a column, a scrolling panel
 * or another layer around it would confine it. It is over the bars of the app and over the layer it was opened from.
 */
export function Layer({ children, inPlace = false }: { children: React.ReactNode; inPlace?: boolean }) {
  const mark = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // inPlace: a layer that is itself the top of everything (the app lock) stays where it is written, or it would be drawn under it.
  const [place, setPlace] = useState<'here' | 'top' | null>(inPlace ? 'here' : null);
  useLayoutEffect(() => {
    if (place === null && mark.current) setPlace(confines(mark.current) ? 'top' : 'here');
  }, [place]);
  useLayoutEffect(() => {
    if (place === null) return;
    const own = Symbol('layer');
    const index = layers.push(own) - 1;
    const wanted = LAYER_BASE + index * 10;
    for (const layer of Array.from(body.current?.children ?? []) as HTMLElement[]) {
      if (!layer.style) continue;
      const z = Number(layer.ownerDocument.defaultView?.getComputedStyle?.(layer)?.zIndex);
      if (!(z >= wanted)) layer.style.zIndex = String(wanted);
    }
    return () => { const at = layers.indexOf(own); if (at >= 0) layers.splice(at, 1); };
  }, [place]);
  if (place === null) return <span ref={mark} hidden />;
  const content = <div ref={body} style={{ display: 'contents' }}>{children}</div>;
  return place === 'here' ? content : createPortal(content, document.fullscreenElement ?? document.body);
}

/**
 * A small popup under (or over) its button, at the top of the page: a panel that scrolls or clips does not cut it.
 * Clicks in it do not reach the page under it.
 */
export function AnchoredPopup({ anchor, align = 'end', stay = false, onClose, className = '', children, ...rest }: { anchor: React.RefObject<HTMLElement | null>; align?: 'start' | 'end'; /** A click elsewhere leaves it open. */ stay?: boolean; onClose: () => void; className?: string; children: React.ReactNode } & Omit<React.HTMLAttributes<HTMLDivElement>, 'className' | 'children'>) {
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; });
  useLayoutEffect(() => {
    const measure = () => {
      const button = anchor.current?.getBoundingClientRect(), box = panel.current?.getBoundingClientRect();
      if (!button || !box) return;
      const rtl = document.documentElement.dir === 'rtl';
      const atLeft = (align === 'start') !== rtl;
      const left = Math.min(window.innerWidth - box.width - 8, Math.max(8, atLeft ? button.left : button.right - box.width));
      const below = window.innerHeight - button.bottom - 12, above = button.top - 12;
      const under = below >= Math.min(box.height, 220) || below >= above;
      const maxHeight = Math.max(80, under ? below : above);
      setPlace({ left, top: under ? button.bottom + 4 : Math.max(8, button.top - 4 - Math.min(box.height, maxHeight)), maxHeight });
    };
    measure();
    const opener = anchor.current;
    if (opener) openPopupAnchors.add(opener);
    const outside = (event: MouseEvent) => { if (!stay && !(event.target as Element).closest?.('[data-baglib-menu]') && !panel.current?.contains(event.target as Node) && !anchor.current?.contains(event.target as Node)) close.current(); };
    const key = (event: KeyboardEvent) => { if (event.key !== 'Escape') return; event.preventDefault(); event.stopImmediatePropagation(); close.current(); };
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', key, true);
    return () => { if (opener) openPopupAnchors.delete(opener); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', key, true); };
  }, [anchor, align, stay]);
  return createPortal(<div {...rest} ref={panel} className={`fixed overflow-y-auto ${className}`} style={{ ...rest.style, zIndex: 8900, left: place?.left ?? 0, top: place?.top ?? 0, maxHeight: place?.maxHeight, visibility: place ? undefined : 'hidden' }} onClick={event => { event.stopPropagation(); rest.onClick?.(event); }}>{children}</div>, document.fullscreenElement ?? document.body);
}
