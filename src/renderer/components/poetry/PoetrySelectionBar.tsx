'use client';
import React from 'react';
import { Check, Copy, Ellipsis, ListPlus, NotebookPen, Plus, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { versesText } from './verse-count';

const tool = 'inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-2.5 text-sm text-text hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-40';

/** BYN-04: the verses that are chosen, in one small bar at the bottom, with the words of the menu of a verse. */
export function PoetrySelectionBar({ count, copied, canAdd, onAdd, onNote, onCopy, lists, colors, more, onClose, children }: {
  count: number; copied: boolean; canAdd: boolean; onAdd: () => void; onNote: () => void; onCopy: () => void;
  lists: MenuItemProps; colors: NonNullable<MenuItemProps['swatches']>; more: MenuItemProps[]; onClose: () => void; children?: React.ReactNode;
}) {
  const { t, lang } = useThemeLanguage();
  return <div className="pointer-events-none absolute inset-x-4 bottom-5 z-20 flex justify-center">
    <div role="toolbar" data-poetry-selection-toolbar aria-label={t('bayanChosenVerses')} className="pointer-events-auto max-w-full rounded-xl border border-border bg-surface px-2 py-1.5 text-text shadow-lg">
      <div className="flex flex-wrap items-center gap-1">
        <span data-poetry-selection-count className="ps-2 text-sm font-semibold">{versesText(t, lang, count)}</span>
        <button type="button" data-poetry-selection-add disabled={!canAdd} title={t('bayanAddVerse')} aria-label={t('bayanAddVerse')} onClick={onAdd} className={tool}><Plus className="size-4" aria-hidden="true" /></button>
        <button type="button" data-poetry-selection-note onClick={onNote} className={tool}><NotebookPen className="size-4" aria-hidden="true" />{t('quranTakeNote')}</button>
        <button type="button" data-poetry-selection-copy onClick={onCopy} className={tool}>{copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}<span aria-live="polite">{t(copied ? 'bayanCopied' : 'sunnahCopy')}</span></button>
        <Menu portal align="end" items={lists.children ?? []} trigger={({ onClick, ref, ...props }) => <button type="button" ref={ref} onClick={onClick} {...props} data-poetry-selection-lists className={tool}><ListPlus className="size-4" aria-hidden="true" />{lists.label}</button>} />
        <span role="group" aria-label={t('passageHighlight')} className="flex items-center">{colors.map(color => <button key={color.id} type="button" data-poetry-selection-color={color.id} title={color.label} aria-label={color.label} onClick={() => color.onPick()}
          className="grid size-7 place-items-center rounded-full hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus"><span className="size-4 rounded-full" style={{ backgroundColor: color.color }} aria-hidden="true" /></button>)}</span>
        <Menu portal align="end" items={more} trigger={({ onClick, ref, ...props }) => <button type="button" ref={ref} onClick={onClick} {...props} data-poetry-selection-more title={t('todayMoreActions')} aria-label={t('todayMoreActions')} className={tool}><Ellipsis className="size-4" aria-hidden="true" /></button>} />
        <button type="button" data-poetry-selection-close title={t('bayanSelectionClose')} aria-label={t('bayanSelectionClose')} onClick={onClose} className={tool}><X className="size-4" aria-hidden="true" /></button>
      </div>
      {children && <div className="mt-1 border-t border-border px-2 pt-2 text-sm">{children}</div>}
    </div>
  </div>;
}
