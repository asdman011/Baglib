'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ListFilter, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';

export interface NotesFilterChoice { id: string; label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; /** The value that filters nothing. */ none?: string }

/** KEY-819: the order of the list and everything that narrows it, behind one button; what is in use stays in sight as words. */
export function NotesFilterMenu({ choices, showEmpty, onShowEmpty, onClear }: { choices: NotesFilterChoice[]; showEmpty: boolean; onShowEmpty: (value: boolean) => void; onClear: () => void }) {
  const { t } = useThemeLanguage();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const used = choices.some(choice => choice.none !== undefined && choice.value !== choice.none);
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
    <button ref={button} type="button" data-notes-filter-open aria-expanded={open} aria-haspopup="dialog" aria-label={t('notesSortAndFilter')} title={t('notesSortAndFilter')} onClick={() => setOpen(value => !value)}
      className={`grid size-9 place-items-center rounded-lg hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus ${used ? 'text-main' : 'text-muted'}`}><ListFilter className="size-[18px]" aria-hidden="true" />{used && <span aria-hidden="true" className="absolute end-1.5 top-1.5 size-1.5 rounded-full bg-primary-text" />}</button>
    {open && <div role="dialog" aria-label={t('notesSortAndFilter')} data-notes-filters className="absolute end-0 top-full z-40 mt-1 w-72 space-y-2.5 rounded-xl border border-border bg-surface p-3 text-sm shadow-2xl">
      {choices.map(choice => <label key={choice.id} className="flex items-center gap-3"><span className="w-20 shrink-0 text-muted">{choice.label}</span>
        <select data-notes-filter={choice.id} value={choice.value} onChange={event => choice.onChange(event.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-subtle bg-surface-raised px-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-focus">
          {choice.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select></label>)}
      <label className="flex min-h-9 cursor-pointer items-center gap-2 border-t border-subtle pt-2.5"><input type="checkbox" data-notes-show-empty checked={showEmpty} onChange={event => onShowEmpty(event.target.checked)} />{t('notesShowEmpty')}</label>
      {used && <button type="button" data-notes-filters-clear onClick={onClear} className="h-9 rounded-lg px-2 text-muted hover:bg-text/6 hover:text-main">{t('notesFiltersClear')}</button>}
    </div>}
  </div>;
}

/** A filter in use, in words; pressing it takes it away. */
export function FilterWord({ id, children, onRemove }: { id: string; children: React.ReactNode; onRemove: () => void }) {
  const { t } = useThemeLanguage();
  return <button type="button" data-notes-chip={id} onClick={onRemove} title={t('notesFiltersClear')} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md bg-text/6 px-2 py-1 text-[13px] hover:bg-text/10"><bdi className="truncate">{children}</bdi><X className="size-3 shrink-0" aria-hidden="true" /></button>;
}
