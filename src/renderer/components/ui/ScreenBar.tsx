'use client';

import React from 'react';
import { Search, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';

/**
 * KEY-820: the one bar of a screen, the same everywhere: its name, search, how it is shown, sort and filter, one main action,
 * and ⋯. What a screen does not have is left out; nothing gets a second bar.
 */
export function ScreenBar({ name, children, end, action, menu, className = '', ...rest }: {
  /** The name of the screen, or what is open in it. */ name: React.ReactNode;
  /** The search, in the middle. */ children?: React.ReactNode;
  /** Before the action: the views, and sort and filter. */ end?: React.ReactNode;
  action?: React.ReactNode; menu?: React.ReactNode; className?: string;
} & React.HTMLAttributes<HTMLElement>) {
  return <header {...rest} data-screen-bar className={`@container relative z-30 flex h-14 shrink-0 items-center gap-1.5 border-b border-border bg-surface pe-2.5 ps-3 text-text sm:ps-5 ${className}`}>
    {name}{children ?? <span className="flex-1" />}{end}{action}{menu}
  </header>;
}

/** The screen's name, in the type of titles. */
export const BarName = ({ children, className = '', ...rest }: React.HTMLAttributes<HTMLHeadingElement>) => <h1 {...rest} className={`min-w-0 max-w-[14rem] truncate font-display text-xl font-semibold leading-relaxed ${className}`}>{children}</h1>;

export const BAR_ICON = 'grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-text-muted hover:bg-text/6 hover:text-text focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-40';

export function BarSearch({ value, onChange, placeholder, label = placeholder, inputProps = {}, children, className = '' }: {
  value: string; onChange: (value: string) => void; placeholder: string; label?: string;
  inputProps?: React.InputHTMLAttributes<HTMLInputElement> & Record<`data-${string}`, unknown>; /** What was found, under the field. */ children?: React.ReactNode; className?: string;
}) {
  const { t } = useThemeLanguage();
  return <div className={`relative min-w-24 flex-1 ${className}`}>
    <label className="flex h-9 min-w-0 items-center gap-2 rounded-lg px-2.5 text-text-muted hover:bg-text/5 focus-within:bg-text/5">
      <Search className="size-4 shrink-0" aria-hidden="true" />
      <input type="search" dir="auto" value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} aria-label={label} {...inputProps} className="w-full min-w-0 bg-transparent text-start text-sm text-text outline-none placeholder:text-text-muted [&::-webkit-search-cancel-button]:hidden" />
      {value && <button type="button" onClick={() => onChange('')} aria-label={t('searchClearQuery')} className="shrink-0 rounded p-0.5 hover:text-text"><X className="size-3.5" aria-hidden="true" /></button>}
    </label>
    {children}
  </div>;
}

/** The one main action of a screen. In a narrow bar its icon stands for it. */
export function BarAction({ icon, children, className = '', ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: React.ReactNode } & Record<`data-${string}`, unknown>) {
  return <button type="button" title={typeof children === 'string' ? children : undefined} {...rest} className={`ms-1 inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[10px] bg-primary px-3.5 text-sm font-medium text-primary-contrast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50 @max-3xl:size-9 @max-3xl:px-0 ${className}`}>{icon}<span className="@max-3xl:sr-only">{children}</span></button>;
}

/** Two or three ways to look at the same thing, as words; in a narrow bar as icons. */
export function BarViews<T extends string>({ value, onChange, label, options, attribute, ...rest }: {
  value: T; onChange: (value: T) => void; label: string; options: readonly { value: T; label: string; icon: React.ReactNode }[];
  /** The attribute that names each button in the page. */ attribute: `data-${string}`;
} & Record<`data-${string}`, unknown>) {
  const move = (event: React.KeyboardEvent<HTMLElement>, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault(); event.stopPropagation();
    const rtl = event.currentTarget.closest('[dir]')?.getAttribute('dir') === 'rtl', next = (index + ((event.key === 'ArrowRight') === rtl ? -1 : 1) + options.length) % options.length;
    onChange(options[next].value);
    (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  };
  return <div role="radiogroup" aria-label={label} {...rest} className="inline-flex shrink-0 items-center gap-0.5">
    {options.map((option, index) => <button key={option.value} type="button" role="radio" aria-checked={value === option.value} {...{ [attribute]: option.value }} tabIndex={value === option.value ? 0 : -1} title={option.label} aria-label={option.label} onClick={() => onChange(option.value)} onKeyDown={event => move(event, index)}
      className="inline-flex h-[34px] cursor-pointer items-center justify-center rounded-lg px-3 text-sm hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus aria-checked:bg-text/6 aria-checked:font-bold @max-3xl:w-9 @max-3xl:px-0"><span className="@max-3xl:sr-only">{option.label}</span><span aria-hidden="true" className="hidden @max-3xl:block">{option.icon}</span></button>)}
  </div>;
}
