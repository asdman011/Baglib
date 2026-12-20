'use client';

/**
 * BagLib — Standalone Always-On-Top Search Window (?widget=search) (KEY-581)
 *
 * Mirrors the planner mini window pattern (`PlannerMiniWidget.tsx`):
 * - Frameless draggable header with Keep-on-top toggle and Close button
 * - Hosts `GroupedSearchView` (usable down to 360px wide, AR RTL & EN LTR)
 * - Dispatches Go to source, Insert into open note, and Show all to the main window via IPC
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pin, PinOff, Search, X } from 'lucide-react';
import type { GlobalSearchMainAction } from '../../../shared/global-search';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { matchesShortcut } from '../actions/shortcuts';
import { GroupedSearchView } from './GroupedSearchView';

export function SearchMiniWidget() {
  const { t, dir } = useThemeLanguage();
  const [query, setQuery] = useState('');
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [hasOpenNote, setHasOpenNote] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const api = window.electronAPI?.searchWindow;
    if (!api) return;
    let alive = true;
    void api
      .state()
      .then(s => {
        if (alive && typeof s?.alwaysOnTop === 'boolean') setAlwaysOnTop(s.alwaysOnTop);
      })
      .catch(() => {});
    void api
      .getNoteState()
      .then(s => {
        if (alive && typeof s?.open === 'boolean') setHasOpenNote(s.open);
      })
      .catch(() => {});

    const offNote = api.onNoteStateChanged(s => setHasOpenNote(Boolean(s?.open)));
    const offQuery = api.onSetQuery(next => {
      if (typeof next === 'string') {
        setQuery(next);
        inputRef.current?.focus();
      }
    });
    return () => {
      alive = false;
      offNote();
      offQuery();
    };
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const closeWindow = useCallback(() => {
    void window.electronAPI?.searchWindow?.toggle().catch(() => {});
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (matchesShortcut(event, 'search-window')) {
        event.preventDefault();
        closeWindow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeWindow]);

  const togglePin = async () => {
    const next = !alwaysOnTop;
    setAlwaysOnTop(next);
    try {
      const updated = await window.electronAPI?.searchWindow?.setAlwaysOnTop(next);
      if (updated && typeof updated.alwaysOnTop === 'boolean') {
        setAlwaysOnTop(updated.alwaysOnTop);
      }
    } catch {
      setAlwaysOnTop(!next);
    }
  };

  const handleAction = useCallback((action: GlobalSearchMainAction) => {
    void window.electronAPI?.searchWindow?.dispatch(action).catch(() => {});
  }, []);

  const drag = { WebkitAppRegion: 'drag' } as React.CSSProperties;
  const noDrag = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;

  return (
    <section
      data-search-mini-window
      aria-label={t('globalSearchTitle')}
      dir={dir}
      className="h-screen w-screen flex flex-col bg-surface text-main select-none overflow-hidden font-sans"
    >
      <header
        className="flex items-center gap-2 border-b border-subtle bg-canvas/80 px-2.5 py-2 cursor-move shrink-0"
        style={drag}
      >
        <Search size={15} aria-hidden="true" className="text-primary-text shrink-0" />
        <h1 className="text-xs font-bold flex-1 min-w-0 truncate leading-relaxed">{t('globalSearchTitle')}</h1>
        <button
          type="button"
          data-search-window-pin
          aria-pressed={alwaysOnTop}
          aria-label={t(alwaysOnTop ? 'globalSearchWindowUnpin' : 'globalSearchWindowPin')}
          title={t(alwaysOnTop ? 'globalSearchWindowUnpin' : 'globalSearchWindowPin')}
          style={noDrag}
          onClick={() => void togglePin()}
          className={`p-1.5 rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-focus ${
            alwaysOnTop
              ? 'bg-primary/15 text-primary-text'
              : 'text-muted hover:text-main hover:bg-surface'
          }`}
        >
          {alwaysOnTop ? <Pin size={14} /> : <PinOff size={14} />}
        </button>
        <button
          type="button"
          data-search-window-close
          aria-label={t('globalSearchWindowClose')}
          title={t('globalSearchWindowClose')}
          style={noDrag}
          onClick={closeWindow}
          className="p-1.5 rounded-lg text-muted hover:text-main hover:bg-surface transition-colors focus-visible:outline-2 focus-visible:outline-focus"
        >
          <X size={14} />
        </button>
      </header>

      <GroupedSearchView
        query={query}
        onQueryChange={setQuery}
        mode="window"
        inputRef={inputRef}
        onExecuteAction={handleAction}
        onClose={closeWindow}
        hasOpenNote={hasOpenNote}
      />
    </section>
  );
}
