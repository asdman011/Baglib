'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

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

/**
 * A popup's layer (KEY-509). It is drawn where it is written, or at the top of the page when a column, a scrolling panel
 * or another layer around it would confine it: then bars of the app would be drawn over it.
 */
export function Layer({ children }: { children: React.ReactNode }) {
  const mark = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<'here' | 'top' | null>(null);
  useLayoutEffect(() => {
    if (place === null && mark.current) setPlace(confines(mark.current) ? 'top' : 'here');
  }, [place]);
  if (place === null) return <span ref={mark} hidden />;
  return place === 'here' ? <>{children}</> : createPortal(children, document.fullscreenElement ?? document.body);
}
