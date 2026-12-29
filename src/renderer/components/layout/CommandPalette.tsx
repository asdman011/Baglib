'use client';

/**
 * BagLib — Global Grouped Search Modal (Cmd/Ctrl + K and top-bar search box) (KEY-581)
 *
 * When empty, shows quick workspace & command destinations (preserving instant
 * keyboard navigation). As soon as the user types, renders `GroupedSearchView`
 * across all local BagLib sources, hiding empty groups and offering tailored
 * per-result actions + pop-out to the standalone search window (?widget=search).
 */

import React, { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRight, Globe } from 'lucide-react';
import { Layer } from '../ui/Layer';
import { Modal } from '../ui/Modal';
import { useWorkspace } from '../context/WorkspaceContext';
import { GroupedSearchView } from '../search/GroupedSearchView';
import { findBooksOnline } from '../../utils/search-hub';
import { useExecuteGlobalSearchAction } from '../search/GlobalSearchActionBridge';
import { buildAppCommands, executeAppCommand } from './command-items';
import { useAddons } from '../features/useAddons';
import { hasActiveNoteInserter, onActiveNoteChange } from '../../utils/active-note-insert';

export const CommandPalette: React.FC = () => {
  const {
    researchEditorAvailable,
    isCommandPaletteOpen,
    setCommandPaletteOpen,
    setViewMode,
    t,
    dir,
  } = useWorkspace();
  const executeAction = useExecuteGlobalSearchAction();
  const { enabledMap } = useAddons();

  const [query, setQuery] = useState('');
  const [quickActive, setQuickActive] = useState(0);
  const hasOpenNote = useSyncExternalStore(onActiveNoteChange, hasActiveNoteInserter, () => false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const quickItems = useMemo(
    () => buildAppCommands(researchEditorAvailable, enabledMap).slice(0, 16),
    [researchEditorAvailable, enabledMap]
  );

  if (!isCommandPaletteOpen) return null;

  const close = () => {
    setCommandPaletteOpen(false);
  };

  const runQuick = (index: number) => {
    const item = quickItems[index];
    if (!item) return;
    executeAppCommand(item.id, { setViewMode });
    close();
  };

  const handleEmptyKeyDown = (event: React.KeyboardEvent) => {
    if (query.trim()) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const len = Math.max(1, quickItems.length);
      setQuickActive(index => (index + (event.key === 'ArrowDown' ? 1 : -1) + len) % len);
    } else if (event.key === 'Enter' && quickItems[quickActive]) {
      event.preventDefault();
      runQuick(quickActive);
    }
  };

  const quickEmptyContent = (
    <div className="space-y-1">
      {quickItems.map((item, index) => {
        const Icon = item.icon;
        const isSelected = index === quickActive;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => runQuick(index)}
            onMouseEnter={() => setQuickActive(index)}
            className={`w-full flex items-center gap-3 text-start rounded-xl p-2.5 transition-colors ${
              isSelected
                ? 'bg-primary/15 text-primary-text ring-1 ring-inset ring-primary-text/30'
                : 'hover:bg-canvas text-main'
            }`}
          >
            <Icon size={17} className={`shrink-0 ${isSelected ? 'text-primary-text' : 'text-muted'}`} />
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block truncate font-bold text-sm leading-relaxed">
                {t(item.titleKey)}
              </span>
              <span dir="auto" className="block truncate text-xs text-muted leading-relaxed">
                {t(item.subtitleKey)}
              </span>
            </span>
            {item.shortcut && <kbd dir="ltr" className="text-[10px] text-muted">{item.shortcut}</kbd>}
            <ArrowRight size={15} className="rtl:rotate-180 shrink-0 text-muted" />
          </button>
        );
      })}
      <p className="px-2.5 pt-2 text-xs text-muted leading-relaxed" dir="auto">
        {t('uiPaletteHint')}
      </p>
    </div>
  );

  const onlineCatalogFooter = query.trim() ? (
    <button
      type="button"
      data-global-search-online-hub
      onClick={() => {
        findBooksOnline(query.trim());
        close();
      }}
      className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-text hover:underline"
    >
      <Globe size={13} aria-hidden="true" />
      <span>{t('studyOnlineSearch', { query: query.trim() })}</span>
    </button>
  ) : null;

  return (
    <Layer>
      <div
        className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-12 p-3"
        onPointerDown={event => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <Modal open={true} onClose={close} asChild focusRef={dialogRef} initialFocus={inputRef}>
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={t('globalSearchTitle')}
            data-global-search-modal
            dir={dir}
            onKeyDown={handleEmptyKeyDown}
            className="w-full max-w-2xl max-h-[80dvh] rounded-2xl border border-subtle bg-surface shadow-xl flex flex-col overflow-hidden"
          >
            <GroupedSearchView
              query={query}
              onQueryChange={next => {
                setQuery(next);
                setQuickActive(0);
              }}
              mode="modal"
              inputRef={inputRef}
              onExecuteAction={action => {
                void executeAction(action);
              }}
              onClose={close}
              onOpenWindow={() => {
                void window.electronAPI?.searchWindow?.toggle?.({ focusOnly: true, initialQuery: query });
                close();
              }}
              hasOpenNote={hasOpenNote}
              emptyContent={quickEmptyContent}
              footerSlot={onlineCatalogFooter}
              onSearchOnline={
                query.trim()
                  ? () => {
                      findBooksOnline(query.trim());
                      close();
                    }
                  : undefined
              }
            />
          </div>
        </Modal>
      </div>
    </Layer>
  );
};
