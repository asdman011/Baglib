'use client';
// KEY-754: the top of one pathway's page: back to all pathways, its own actions, and the rest under "More".

import React from 'react';
import { Calendar, ChevronLeft, FileText, Layers, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { Menu } from '../../ui';
import type { MenuItemProps } from '../../ui';
import { useToast } from '../../ui/Toast';
import { useRemoved } from './pathway-ui';
import { templateFromPathway } from '../../../../shared/pathway-model';
import type { PathwayDetail, PathwayTemplate, ReferenceFormat } from '../../../../shared/pathways';

export function PathwayPageTop({ pathway, onBack, onRename, onRemoved, onTemplateSaved, children }: {
  pathway: PathwayDetail;
  onBack: () => void;
  onRename?: () => void;
  onRemoved: () => void;
  onTemplateSaved: (template: PathwayTemplate) => void;
  children?: React.ReactNode;
}) {
  const { t, setViewMode } = useWorkspace();
  const { showToast } = useToast();
  const removed = useRemoved();
  const api = window.electronAPI.pathways;
  const steps = pathway.items.filter(item => item.kind === 'step').length;
  const exportAs = (format: ReferenceFormat) => { void api.exportReferences(pathway.id, format).then(saved => { if (saved) showToast({ message: t('pathwayExported') }); }).catch(() => showToast({ message: t('pathwayError') })); };
  const saveTemplate = () => { void api.saveTemplate(templateFromPathway(pathway)).then(saved => { onTemplateSaved(saved); showToast({ message: t('pathwaySavedAsMine') }); }).catch(() => showToast({ message: t('pathwayError') })); };
  const remove = () => {
    void api.remove(pathway.id).then(key => removed(pathway.name, key, onRemoved)).catch(() => showToast({ message: t('pathwayError') }));
  };
  const items: MenuItemProps[] = [
    ...(onRename ? [{ id: 'rename', label: t('pwRename'), icon: <Pencil className="size-4" />, onClick: onRename }] : []),
    { id: 'save-template', label: t('pathwaySaveAsMine'), icon: <Layers className="size-4" />, disabled: steps === 0, separator: Boolean(onRename), onClick: saveTemplate },
    { id: 'planner', label: t('pathwayOpenPlanner'), icon: <Calendar className="size-4" />, onClick: () => setViewMode('planner') },
    { id: 'export-bib', label: t('pathwayExportBib'), icon: <FileText className="size-4" />, onClick: () => exportAs('bibtex') },
    { id: 'export-md', label: t('pathwayExportMd'), icon: <FileText className="size-4" />, onClick: () => exportAs('markdown') },
    { id: 'delete', label: t('pathwayDelete'), icon: <Trash2 className="size-4" />, danger: true, separator: true, onClick: remove },
  ];
  return <nav className="flex flex-wrap items-center justify-between gap-3" aria-label={pathway.name}>
    <button type="button" onClick={onBack} data-pathway-back className="inline-flex min-h-11 items-center gap-1.5 text-[15px] text-focus hover:underline">
      <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />{t('pwAllPathways')}
    </button>
    <div className="flex flex-wrap items-center gap-2">
      {children}
      <Menu align="end" items={items} trigger={props => <button type="button" {...props} aria-label={t('pwMore')} title={t('pwMore')} data-pathway-more
        className="grid size-10 place-items-center rounded-xl border border-border bg-surface-raised hover:border-border-hover"><MoreHorizontal className="size-4" aria-hidden="true" /></button>} />
    </div>
  </nav>;
}

export const topButton = 'inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-surface-raised px-3.5 text-sm hover:border-border-hover';
