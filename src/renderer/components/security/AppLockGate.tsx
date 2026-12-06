import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AppLockModal } from './AppLockModal';
import { matchesKeyCode } from '../actions/shortcuts';

/**
 * The lock over the whole window, in every BagLib window (KEY-500). What lies behind cannot be clicked, focused or
 * driven by shortcuts, and the main process refuses to change the lock while it is on.
 */
export function AppLockGate({ lang }: { lang: 'ar' | 'en' }) {
  const [locked, setLocked] = useState(false);
  const cover = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const api = window.electronAPI?.appLock;
    if (!api?.getLockState) return;
    let alive = true;
    const apply = (state: { isLocked?: boolean } | null | undefined) => { if (alive && state) setLocked(!!state.isLocked); };
    void api.getLockState().then(apply, () => {});
    const off = api.onChanged?.(apply);
    return () => { alive = false; off?.(); };
  }, []);

  useEffect(() => {
    if (!locked) return;
    const hidden = new Map<HTMLElement, boolean>();
    const close = () => {
      for (const child of document.body.children) {
        if (child instanceof HTMLElement && child !== cover.current && !child.contains(cover.current) && !hidden.has(child)) { hidden.set(child, child.inert); child.inert = true; }
      }
    };
    close();
    // Something opened later (a notice, a menu) is behind the lock too.
    const observer = new MutationObserver(close);
    observer.observe(document.body, { childList: true });
    const keys = (event: KeyboardEvent) => {
      // Closing the window is not opening the lock.
      if (event.altKey && event.key === 'F4') return;
      const inside = event.target instanceof Node && !!cover.current?.contains(event.target);
      const editing = inside && (event.ctrlKey || event.metaKey) && (matchesKeyCode(event, 'a') || matchesKeyCode(event, 'v') || matchesKeyCode(event, 'z'));
      if (inside && !event.altKey && (!(event.ctrlKey || event.metaKey) || editing) && !/^F\d+$/u.test(event.key) && event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', keys, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('keydown', keys, true);
      for (const [element, inert] of hidden) element.inert = inert;
    };
  }, [locked]);

  if (!locked) return null;
  return createPortal(
    <div ref={cover} data-app-lock className="fixed inset-0 z-[2147483000] bg-canvas">
      <AppLockModal isOpen isLockScreen onClose={() => {}} lang={lang} />
    </div>,
    document.body,
  );
}
