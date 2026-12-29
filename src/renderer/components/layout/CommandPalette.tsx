'use client';

/**
 * BagLib — Global Grouped Search Modal (Cmd/Ctrl + K and top-bar search box) (KEY-581)
 *
 * When empty, shows first where the user last was, then what can be made, then the places, and the
 * keyboard shortcuts as one line at the end (TOP-04). As soon as the user types, renders `GroupedSearchView`
 * across all local BagLib sources, hiding empty groups and offering tailored
 * per-result actions + pop-out to the standalone search window (?widget=search).
 */

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Globe, Keyboard, type LucideIcon } from 'lucide-react';
import { Layer } from '../ui/Layer';
import { Modal } from '../ui/Modal';
import { useWorkspace } from '../context/WorkspaceContext';
import { GroupedSearchView } from '../search/GroupedSearchView';
import { findBooksOnline } from '../../utils/search-hub';
import { useExecuteGlobalSearchAction } from '../search/GlobalSearchActionBridge';
import { buildAppCommands, executeAppCommand } from './command-items';
import { useAddons } from '../features/useAddons';
import { NAV_ITEMS, filterNewObjectActions } from './nav-model';
import { runNewObjectAction } from './NewObjectMenu';
import { loadRecentPlaces } from './recent-places';
import { tabIcon } from './tab-bar-model';
import { shortcutHint } from '../actions/shortcuts';
import { isViewEnabledByAddons } from '../../../shared/addons';
import { parseBookTarget } from '../../../shared/study-notes';
import type { RecentItem } from '../../../shared/workspace-tabs';
import { hasActiveNoteInserter, onActiveNoteChange } from '../../utils/active-note-insert';

interface QuickItem { id: string; group: 'recent' | 'make' | 'go'; title: string; detail?: string; hint?: string; icon: LucideIcon; run: () => void }
const QUICK_GROUPS = [['recent', 'paletteRecent'], ['make', 'paletteMake'], ['go', 'globalSearchGroupCommands']] as const;
/** What can be made from here; the button "New" has the rest. */
const QUICK_MAKE = ['new-note', 'import-book', 'new-task'];

export const CommandPalette: React.FC = () => {
  const {
    researchEditorAvailable,
    isCommandPaletteOpen,
    setCommandPaletteOpen,
    viewMode,
    setViewMode,
    books,
    lang,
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

  const [recent, setRecent] = useState<RecentItem[]>([]);
  useEffect(() => {
    if (!isCommandPaletteOpen) return;
    let alive = true;
    void loadRecentPlaces().then(items => { if (alive) setRecent(items); }).catch(() => {});
    return () => { alive = false; };
  }, [isCommandPaletteOpen]);
  const rows = useRef<Map<number, HTMLButtonElement>>(new Map());

  const quickItems = useMemo<QuickItem[]>(() => {
    // The place that is on the screen now is not a place to go back to.
    const back = recent.filter((item, index) => isViewEnabledByAddons(item.view, enabledMap) && !(index === 0 && item.view === viewMode));
    const items: QuickItem[] = [];
    for (const item of back) {
      const book = item.target ? parseBookTarget(item.target) : null, known = book && books.find(entry => entry.id === book.id);
      if (book && !known) continue;
      const title = known ? known.title : item.title.trim(), kind = known ? t('paletteBook') : NAV_ITEMS[item.view] ? t(NAV_ITEMS[item.view].labelKey) : '';
      if (!title) continue;
      items.push({ id: `recent:${item.target}`, group: 'recent', title, detail: known && book?.page ? t('paletteBookPage', { page: book.page.toLocaleString(lang) }) : kind, icon: tabIcon(item.view), run: () => void executeAction({ type: 'open-target', target: item.target!, title }) });
      if (items.length === 3) break;
    }
    const make = filterNewObjectActions(enabledMap);
    for (const id of QUICK_MAKE) {
      const action = make.find(entry => entry.id === id);
      if (action) items.push({ id: `make:${id}`, group: 'make', title: t(action.labelKey), hint: id === 'new-note' ? shortcutHint('new-note') : undefined, icon: action.icon, run: () => runNewObjectAction(id, { setViewMode }) });
    }
    const commands = buildAppCommands(researchEditorAvailable, enabledMap);
    for (const command of [...commands.filter(entry => entry.kind === 'workspace'), ...commands.filter(entry => entry.id === 'tool:dictionary-lookup')]) {
      items.push({ id: command.id, group: 'go', title: t(command.titleKey), icon: command.icon, run: () => { executeAppCommand(command.id, { setViewMode }); } });
    }
    items.push({ id: 'shortcut:help', group: 'go', title: t('paletteShortcuts'), hint: shortcutHint('help'), icon: Keyboard, run: () => { executeAppCommand('shortcut:help', { setViewMode }); } });
    return items;
  }, [recent, books, enabledMap, researchEditorAvailable, viewMode, setViewMode, executeAction, t, lang]);

  if (!isCommandPaletteOpen) return null;

  const close = () => {
    setCommandPaletteOpen(false);
  };

  const runQuick = (index: number) => {
    const item = quickItems[index];
    if (!item) return;
    close();
    item.run();
  };

  const handleEmptyKeyDown = (event: React.KeyboardEvent) => {
    if (query.trim()) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const len = Math.max(1, quickItems.length);
      const next = (quickActive + (event.key === 'ArrowDown' ? 1 : -1) + len) % len;
      setQuickActive(next);
      rows.current.get(next)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && quickItems[quickActive]) {
      event.preventDefault();
      runQuick(quickActive);
    }
  };

  const quickEmptyContent = (
    <div className="space-y-3">
      {QUICK_GROUPS.map(([group, label]) => quickItems.some(item => item.group === group) && (
        <section key={group} data-palette-group={group} aria-label={t(label)} className="space-y-0.5">
          <h3 className="px-2.5 py-1 text-xs font-bold leading-relaxed text-muted">{t(label)}</h3>
          {quickItems.map((item, index) => {
            if (item.group !== group) return null;
            const Icon = item.icon;
            const isSelected = index === quickActive;
            return (
              <button
                key={item.id}
                ref={el => { if (el) rows.current.set(index, el); else rows.current.delete(index); }}
                type="button"
                data-palette-item={item.id}
                aria-current={isSelected || undefined}
                onClick={() => runQuick(index)}
                onMouseMove={() => setQuickActive(index)}
                className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-start text-main transition-colors ${isSelected ? 'bg-text/5' : ''}`}
              >
                <Icon size={17} aria-hidden="true" className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block truncate text-start text-sm font-bold leading-relaxed">{item.title}</span>
                  {item.detail && <span className="block truncate text-xs leading-relaxed text-muted">{item.detail}</span>}
                </span>
                {isSelected && !item.hint ? <span className="shrink-0 text-xs text-muted">Enter</span> : item.hint && <kbd dir="ltr" className="shrink-0 text-xs text-muted">{item.hint}</kbd>}
              </button>
            );
          })}
        </section>
      ))}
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
