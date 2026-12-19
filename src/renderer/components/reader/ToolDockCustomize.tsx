'use client';
import React, { useEffect, useState } from 'react';
import { ArrowUp, Plus, X } from 'lucide-react';
import { Layer } from '../ui/Layer';
import { Modal } from '../ui/Modal';
import { Button, IconButton } from '../ui/Button';
import { ALL_DOCK_TOOLS, DEFAULT_DOCK_TOOLS, placeDockTool } from '../../libs/reader/tool-dock';
import type { MarkupTool } from '../../../shared/pdf-markup';
import type { TranslationKey } from '../../translations';
import { MARKUP_TOOLS } from './ReaderMarkupBar';

type T = (key: TranslationKey, params?: Record<string, string | number>) => string;

/** Customize toolbar: drag a tool in, reorder by dragging or with the arrow, remove it, or reset. No tool is locked. */
export function ToolDockCustomize({ tools, allowedTools, onChange, onClose, t }: { tools: readonly MarkupTool[]; allowedTools?: readonly MarkupTool[]; onChange: (tools: MarkupTool[]) => void; onClose: () => void; t: T }) {
  const [dropAt, setDropAt] = useState<number | null>(null);
  const known = (id: MarkupTool) => MARKUP_TOOLS.find(entry => entry.id === id)!;
  const offered = ALL_DOCK_TOOLS.filter(id => !allowedTools || allowedTools.includes(id));
  const inDock = tools.filter(id => offered.includes(id));
  const available = offered.filter(id => !tools.includes(id));
  const dragged = (event: React.DragEvent) => event.dataTransfer.getData('text/x-baglib-dock-tool') as MarkupTool;
  const drop = (event: React.DragEvent, index: number) => {
    event.preventDefault(); setDropAt(null);
    const id = dragged(event); if (!ALL_DOCK_TOOLS.includes(id)) return;
    onChange(placeDockTool(tools, id, index));
  };
  const drag = (id: MarkupTool) => ({ draggable: true, onDragStart: (event: React.DragEvent) => { event.dataTransfer.setData('text/x-baglib-dock-tool', id); event.dataTransfer.effectAllowed = 'move'; } });
  const icon = (id: MarkupTool) => { const Icon = known(id).icon; return <Icon size={15} aria-hidden="true" className={id === 'arrow' ? 'shrink-0 rtl:-scale-x-100' : 'shrink-0'} />; };
  const row = 'flex items-center gap-2 rounded-lg border border-border bg-surface px-2 py-1.5 text-xs text-text';
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);
  return <Layer><div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
    <Modal open={true} onClose={onClose} asChild label={t('readerDockCustomizeTitle')}><div role="dialog" aria-modal="true" aria-labelledby="dock-customize-title" data-dock-customize
      onClick={event => event.stopPropagation()} className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-border bg-canvas p-5 text-text shadow-xl">
      <h2 id="dock-customize-title" className="text-sm font-bold">{t('readerDockCustomizeTitle')}</h2>
      <p className="mt-1 text-xs leading-relaxed text-text-muted">{t('readerDockCustomizeHint')}</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <section aria-labelledby="dock-in-toolbar">
          <h3 id="dock-in-toolbar" className="mb-2 text-[11px] font-semibold text-text-muted">{t('readerDockInToolbar')}</h3>
          <ol data-dock-customize-list className="min-h-24 space-y-1 rounded-xl border border-dashed border-border p-1.5"
            onDragOver={event => { event.preventDefault(); setDropAt(current => current ?? inDock.length); }} onDragLeave={() => setDropAt(null)} onDrop={event => drop(event, tools.length)}>
            {inDock.length === 0 && <li className="px-2 py-3 text-center text-xs text-text-muted">{t('readerDockEmpty')}</li>}
            {inDock.map((id, index) => <li key={id} {...drag(id)} data-dock-customize-tool={id}
              onDragOver={event => { event.preventDefault(); event.stopPropagation(); setDropAt(index); }} onDrop={event => { event.stopPropagation(); drop(event, tools.indexOf(id)); }}
              className={`${row} cursor-grab ${dropAt === index ? 'border-primary ring-1 ring-primary' : ''}`}>
              {icon(id)}<span className="flex-1">{t(known(id).label)}</span>
              <IconButton size="sm" label={t('readerDockMoveUp', { tool: t(known(id).label) })} disabled={index === 0} onClick={() => onChange(placeDockTool(tools, id, tools.indexOf(inDock[index - 1])))}><ArrowUp size={13} /></IconButton>
              <IconButton size="sm" label={t('readerDockRemove', { tool: t(known(id).label) })} data-dock-remove={id} onClick={() => onChange(tools.filter(entry => entry !== id))}><X size={13} /></IconButton>
            </li>)}
          </ol>
        </section>
        <section aria-labelledby="dock-available">
          <h3 id="dock-available" className="mb-2 text-[11px] font-semibold text-text-muted">{t('readerDockAvailable')}</h3>
          <ul className="space-y-1">
            {available.map(id => <li key={id} {...drag(id)} data-dock-available-tool={id} className={`${row} cursor-grab`}>
              {icon(id)}<span className="flex-1">{t(known(id).label)}</span>
              <IconButton size="sm" label={t('readerDockAdd', { tool: t(known(id).label) })} data-dock-add={id} onClick={() => onChange([...tools, id])}><Plus size={13} /></IconButton>
            </li>)}
          </ul>
        </section>
      </div>
      <div className="mt-5 flex items-center justify-between gap-2">
        <Button size="sm" variant="ghost" data-dock-reset-tools onClick={() => onChange([...DEFAULT_DOCK_TOOLS])}>{t('readerDockResetTools')}</Button>
        <Button size="sm" autoFocus onClick={onClose}>{t('close')}</Button>
      </div>
    </div></Modal>
  </div></Layer>;
}
