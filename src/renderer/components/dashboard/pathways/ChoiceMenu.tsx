'use client';
// KEY-853: a small menu whose choices say what they do. It opens under its button and closes after a choice.

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useThemeLanguage } from '../../context/WorkspaceContext';

export interface Choice { id: string; label: string; hint: string; icon: React.ReactNode; onPick: () => void }

export function ChoiceMenu({ choices, trigger, label }: { choices: Choice[]; label: string; trigger: (props: { ref: React.RefObject<HTMLButtonElement | null>; onClick: () => void; 'aria-haspopup': 'menu'; 'aria-expanded': boolean }) => React.ReactNode }) {
  const { dir } = useThemeLanguage();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null), menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: 8, top: 8 });
  const close = (back = true) => { setOpen(false); if (back) button.current?.focus({ preventScroll: true }); };
  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) return;
    const from = button.current.getBoundingClientRect(), box = menu.current.getBoundingClientRect(), width = box.width || 340;
    const left = dir === 'rtl' ? from.left : from.right - width;
    const under = from.bottom + 8 + box.height <= window.innerHeight - 8;
    setPlace({ left: Math.max(8, Math.min(left, window.innerWidth - width - 8)), top: under ? from.bottom + 8 : Math.max(8, from.top - 8 - box.height) });
    menu.current.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open, dir]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node) && !button.current?.contains(event.target as Node)) setOpen(false); };
    const leave = () => setOpen(false);
    window.addEventListener('pointerdown', outside); window.addEventListener('resize', leave); window.addEventListener('blur', leave);
    return () => { window.removeEventListener('pointerdown', outside); window.removeEventListener('resize', leave); window.removeEventListener('blur', leave); };
  }, [open]);
  const keys = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (event.key === 'Tab') { setOpen(false); return; }
    const items = [...menu.current!.querySelectorAll<HTMLElement>('[role="menuitem"]')], at = items.indexOf(document.activeElement as HTMLElement);
    const to = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : null;
    if (to !== null) { event.preventDefault(); items[(to + items.length) % items.length]?.focus(); }
  };
  return <>
    {trigger({ ref: button, onClick: () => setOpen(value => !value), 'aria-haspopup': 'menu', 'aria-expanded': open })}
    {open && createPortal(<div ref={menu} role="menu" aria-label={label} dir={dir} data-baglib-menu data-choice-menu onKeyDown={keys} style={{ ...place, zIndex: 9000 }}
      className="fixed flex w-[min(340px,calc(100vw-16px))] flex-col gap-2 rounded-2xl border border-border-hover bg-surface-raised p-2.5 font-sans text-text shadow-xl">
      {choices.map(choice => <button key={choice.id} type="button" role="menuitem" data-choice={choice.id} onClick={() => { close(); choice.onPick(); }}
        className="flex min-h-[68px] cursor-pointer items-center gap-3.5 rounded-xl bg-canvas px-3.5 py-2.5 text-start hover:bg-primary-subtle focus-visible:bg-primary-subtle focus-visible:outline-2 focus-visible:outline-focus [&>svg]:size-[22px] [&>svg]:shrink-0 [&>svg]:text-primary-text">
        {choice.icon}<ChoiceWords label={choice.label} hint={choice.hint} />
      </button>)}
    </div>, document.body)}
  </>;
}
export const ChoiceWords = ({ label, hint }: { label: string; hint: string }) => <span className="flex min-w-0 flex-col gap-px"><b className="text-[17px] leading-snug">{label}</b><span className="text-sm leading-snug text-text-muted">{hint}</span></span>;
