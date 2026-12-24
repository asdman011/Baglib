'use client';

import React from 'react';
import { GraduationCap, Route } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useAddons } from '../features/useAddons';

/** KEY-806: Coursera is a part of Pathways. The same two buttons are at the top of both, so each is one press from the other. */
export function PathwaysTabs({ compact = false }: { compact?: boolean }) {
  const { t, viewMode, setViewMode } = useWorkspace();
  const { isEnabled } = useAddons();
  if (!isEnabled('courses')) return null;
  const tab = (view: 'pathways' | 'coursera', Icon: typeof Route, label: string) => {
    const here = viewMode === view;
    return <button type="button" data-pathways-tab={view} aria-current={here ? 'page' : undefined} onClick={() => { if (!here) setViewMode(view); }}
      className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg focus-visible:outline-2 focus-visible:outline-focus ${compact ? 'h-7 px-2.5 text-xs' : 'h-9 px-4 text-sm'} ${here ? 'bg-surface-raised font-bold text-text shadow-xs' : 'text-text-muted hover:text-text'}`}>
      <Icon className={compact ? 'size-3.5' : 'size-4'} aria-hidden="true" />{label}
    </button>;
  };
  return <nav aria-label={t('pathwaysTitle')} data-pathways-tabs className={`flex w-fit shrink-0 gap-1 rounded-xl border border-border bg-surface ${compact ? 'p-0.5' : 'p-1'}`}>
    {tab('pathways', Route, t('pathwaysTabOwn'))}
    {tab('coursera', GraduationCap, t('courseraTitle'))}
  </nav>;
}
