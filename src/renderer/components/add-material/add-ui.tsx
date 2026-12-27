'use client';

import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight, Route, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Layer } from '../ui/Layer';
import { Modal } from '../ui/Modal';
import type { AddContext } from '../../../shared/add-material';

const KINDS = {
  primary: 'border-primary bg-primary text-primary-contrast hover:opacity-95',
  plain: 'border-border-hover bg-surface-raised text-text hover:bg-text/5',
  ghost: 'border-transparent text-primary-text hover:bg-primary/10',
} as const;

/** The buttons of the window: large enough for a finger, one look for the one thing to do. */
export const AddButton = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: keyof typeof KINDS; icon?: React.ReactNode; big?: boolean } & Record<`data-${string}`, unknown>>(
  function AddButton({ kind = 'primary', icon, big, className = '', children, ...rest }, ref) {
    return <button ref={ref} type="button" {...rest} className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-4 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50 ${big ? 'min-h-13 text-lg' : 'min-h-11 text-base'} ${KINDS[kind]} ${className}`}>{icon}{children}</button>;
  });

export function AddIconButton({ label, children, className = '', ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string } & Record<`data-${string}`, unknown>) {
  return <button type="button" aria-label={label} title={label} {...rest} className={`grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl text-text-muted hover:bg-text/6 hover:text-text focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-40 ${className}`}>{children}</button>;
}

/** A short fact beside a title: where it is from, how many videos. */
export const Fact = ({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) =>
  <span className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-canvas px-2.5 py-1.5 text-[13px] leading-none text-text [&>svg]:size-3.5 [&>svg]:text-primary-text">{icon}{children}</span>;

export const Hint = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => <p className={`text-sm leading-normal text-text-muted ${className}`}>{children}</p>;

/** The window over the app: title, a way back, and what is asked now. The same frame for every step. */
export function AddWindow({ title, width = 800, onBack, onClose, head, context, children, initialFocus, foot, ...rest }: {
  title: string; width?: number; onBack?: () => void; onClose: () => void; head?: React.ReactNode; context?: AddContext;
  children: React.ReactNode; initialFocus?: React.RefObject<HTMLElement | null>; /** Stays in view under what scrolls. */ foot?: React.ReactNode;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> & Record<`data-${string}`, unknown>) {
  const { t, dir } = useThemeLanguage();
  const panel = useRef<HTMLDivElement>(null), rtl = dir === 'rtl', Back = rtl ? ChevronRight : ChevronLeft;
  return <Layer><div role="presentation" dir={dir} className="fixed inset-0 flex items-center justify-center bg-[rgba(44,34,26,.42)] p-3 dark:bg-[rgba(4,9,12,.66)] sm:p-8" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <Modal asChild open onClose={onClose} label={title} focusRef={panel} initialFocus={initialFocus}>
      <div data-add-window {...rest} style={{ maxWidth: width }} className="relative flex max-h-full w-full flex-col overflow-hidden rounded-[20px] border border-border bg-surface font-sans text-base text-text shadow-xl outline-none">
        <div className={`flex shrink-0 items-center gap-2 border-b border-border py-3.5 pe-5 ${onBack ? 'ps-3' : 'ps-7'}`}>
          {onBack && <AddIconButton data-add-back label={t('addBack')} onClick={onBack}><Back className="size-[22px]" aria-hidden="true" /></AddIconButton>}
          <h2 className="min-w-0 flex-1 truncate font-display text-2xl font-bold leading-normal [word-spacing:.1em]">{title}</h2>
          {head}
          <AddIconButton data-add-close label={t('close')} onClick={onClose}><X className="size-[22px]" aria-hidden="true" /></AddIconButton>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 pb-7 pt-6 sm:px-7">
          {context && <p data-add-context className="flex items-center gap-2.5 rounded-xl bg-primary-subtle px-4 py-2.5 text-[15px]"><Route className="size-[18px] shrink-0 text-primary-text" aria-hidden="true" /><span>{t('addAlsoPathway')} <b dir="auto">{context.pathwayName}</b></span></p>}
          {children}
        </div>
        {foot}
      </div>
    </Modal>
  </div></Layer>;
}
