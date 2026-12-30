'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ListFilter, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';

export interface FilterChoice {
  id: string;
  label: string;
  value: string;
  options: { value: string; label: string; /** Options of one name stand together. */ group?: string; disabled?: boolean }[];
  onChange: (value: string) => void;
  /** The value that filters nothing; without it the choice is an order or a view, and never counts as a filter. */
  none?: string;
  /** Beside the choice, for example which way it sorts. */
  after?: React.ReactNode;
}

/**
 * KEY-819, KEY-820: the order of a screen's list and everything that narrows it, behind the one button of its bar. A dot on
 * the button says that something is narrowed; what it is stands in words under the bar. `mark` names the screen in the page.
 */
export function FilterMenu({ mark, choices, checks = [], toggle, onClear, count = 0, children }: {
  mark: string; choices: FilterChoice[];
  /** Filters that are on or off, each with how many it would leave. */ checks?: { id: string; label: string; count: number; checked: boolean; onChange: (value: boolean) => void }[]; toggle?: { label: string; checked: boolean; onChange: (value: boolean) => void }; onClear: () => void;
  /** Filters that are in use and are not among the choices. */ count?: number;
  /** Under the choices; called with what closes the menu. */ children?: (close: () => void) => React.ReactNode;
}) {
  const { t, lang } = useThemeLanguage();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const used = count > 0 || checks.some(check => check.checked) || choices.some(choice => choice.none !== undefined && choice.value !== choice.none);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key !== 'Escape') return; event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', outside);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('keydown', key, true); window.removeEventListener('blur', outside); };
  }, [open]);
  return <div ref={box} className="relative shrink-0">
    <button ref={button} type="button" {...{ [`data-${mark}-filter-open`]: true }} aria-expanded={open} aria-haspopup="dialog" aria-label={t('notesSortAndFilter')} title={t('notesSortAndFilter')} onClick={() => setOpen(value => !value)}
      className={`relative grid size-9 place-items-center rounded-lg hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus ${used ? 'text-text' : 'text-text-muted'}`}><ListFilter className="size-[18px]" aria-hidden="true" />{used && <span aria-hidden="true" className="absolute end-1.5 top-1.5 size-1.5 rounded-full bg-primary-text" />}</button>
    {open && <div role="dialog" aria-label={t('notesSortAndFilter')} {...{ [`data-${mark}-filters`]: true }} className="absolute end-0 top-full z-40 mt-1 max-h-[min(34rem,75dvh)] w-80 max-w-[calc(100vw-1rem)] space-y-2.5 overflow-y-auto rounded-xl border border-border bg-surface p-3 text-sm text-text shadow-2xl">
      {choices.map(choice => <div key={choice.id} className="flex items-center gap-3"><label htmlFor={`${mark}-filter-${choice.id}`} className="w-24 shrink-0 text-text-muted">{choice.label}</label>
        <select id={`${mark}-filter-${choice.id}`} {...{ [`data-${mark}-filter`]: choice.id }} value={choice.value} onChange={event => choice.onChange(event.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-surface-raised px-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-focus">
          {[...new Set(choice.options.map(option => option.group))].map(group => { const list = choice.options.filter(option => option.group === group).map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>); return group ? <optgroup key={group} label={group}>{list}</optgroup> : <React.Fragment key="">{list}</React.Fragment>; })}
        </select>{choice.after}</div>)}
      {checks.length > 0 && <div className="border-t border-border pt-1.5">{checks.map(check => <label key={check.id} className={`flex min-h-9 cursor-pointer items-center gap-2.5 ${check.count || check.checked ? '' : 'text-text-muted'}`}><input type="checkbox" {...{ [`data-${mark}-filter-check`]: check.id }} checked={check.checked} disabled={!check.count && !check.checked} onChange={event => check.onChange(event.target.checked)} className="size-4 shrink-0 accent-[var(--color-primary)]" /><span className="min-w-0 flex-1">{check.label}</span><span className="shrink-0 text-xs tabular-nums text-text-muted">{check.count.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}</span></label>)}</div>}
      {toggle && <label className="flex min-h-9 cursor-pointer items-center gap-2 border-t border-border pt-2.5"><input type="checkbox" {...{ [`data-${mark}-show-empty`]: true }} checked={toggle.checked} onChange={event => toggle.onChange(event.target.checked)} />{toggle.label}</label>}
      {children?.(() => setOpen(false))}
      {used && <button type="button" {...{ [`data-${mark}-filters-clear`]: true }} onClick={onClear} className="h-9 rounded-lg px-2 text-text-muted hover:bg-text/6 hover:text-text">{t('notesFiltersClear')}</button>}
    </div>}
  </div>;
}

/** A filter in use, in words; pressing it takes it away. */
export function FilterWord({ mark = 'notes', id, children, onRemove }: { mark?: string; id: string; children: React.ReactNode; onRemove: () => void }) {
  const { t } = useThemeLanguage();
  return <button type="button" {...{ [`data-${mark}-chip`]: id }} onClick={onRemove} title={t('filterRemove')} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md bg-text/6 px-2 py-1 text-[13px] hover:bg-text/10 focus-visible:outline-2 focus-visible:outline-focus"><bdi className="truncate">{children}</bdi><X className="size-3 shrink-0" aria-hidden="true" /></button>;
}
