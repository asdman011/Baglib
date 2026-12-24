'use client';

import React from 'react';
import { Globe, UploadCloud } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';

/**
 * KEY-807: Add books has two halves, files from this computer and books found online. They are two windows with the same two
 * buttons at the top, so to the reader it is one place. Finding books has no app of its own in the menu.
 */
export function AddBooksTabs({ here, onOther }: { here: 'computer' | 'online'; onOther: () => void }) {
  const { t } = useThemeLanguage();
  const tab = (id: 'computer' | 'online', Icon: typeof Globe, label: string) => (
    <button type="button" data-add-books-tab={id} aria-current={here === id ? 'page' : undefined} onClick={() => { if (here !== id) onOther(); }}
      className={`inline-flex h-9 items-center gap-2 rounded-lg px-4 text-sm focus-visible:outline-2 focus-visible:outline-focus ${here === id ? 'bg-surface-raised font-bold text-text shadow-xs' : 'cursor-pointer text-text-muted hover:text-text'}`}>
      <Icon className="size-4" aria-hidden="true" />{label}
    </button>
  );
  return (
    <nav aria-label={t('addBooks')} data-add-books-tabs className="flex w-fit gap-1 rounded-xl border border-border bg-surface p-1">
      {tab('computer', UploadCloud, t('addBooksComputer'))}
      {tab('online', Globe, t('addBooksOnline'))}
    </nav>
  );
}
