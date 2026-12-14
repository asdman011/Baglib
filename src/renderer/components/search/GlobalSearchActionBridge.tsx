'use client';

/**
 * BagLib — Global Search Action Bridge (KEY-581)
 *
 * Executes navigation, command, setting, show-all, and open-note-insert actions
 * requested by either the in-app grouped search modal or the standalone
 * always-on-top search window (?widget=search) over main-process IPC.
 */

import React, { useCallback, useEffect } from 'react';
import type { GlobalSearchMainAction, GlobalSearchSourceId } from '../../../shared/global-search';
import { canRunOcrForTextStatus } from '../../../shared/book-text-status';
import { OPEN_DICTIONARY_EVENT } from '../../../shared/dictionary-features';
import { requestOpenManuscriptDocument } from '../../../shared/manuscript-transfer';
import { useWorkspace } from '../context/WorkspaceContext';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { executeAppCommand } from '../layout/command-items';
import { getActiveNoteInfo, insertIntoActiveNote, onActiveNoteChange } from '../../utils/active-note-insert';
import { queueSourceSearch } from '../../utils/source-search-handoff';
import { openSettingsWindow } from '../../utils/settings-navigation';
import { queuePendingFeedScope } from '../../utils/feed-navigation';
import { useToast } from '../ui/Toast';

export const GLOBAL_SEARCH_HUB_OPEN_EVENT = 'baglib:search-hub-open';
export const GLOBAL_SEARCH_QURAN_EVENT = 'baglib:open-quran-search';
export const GLOBAL_SEARCH_SUNNAH_EVENT = 'baglib:open-sunnah-search';
export const GLOBAL_SEARCH_FEED_OPEN_ITEM_EVENT = 'baglib:feed-open-item';
export const READER_OPEN_OCR_EVENT = 'baglib:open-reader-ocr';
export const PENDING_READER_OCR_STORAGE_KEY = 'baglib:pending-reader-ocr';

export function useExecuteGlobalSearchAction() {
  const { setViewMode, setSearchHubOpen, t } = useWorkspace();
  const { openLink } = useOpenStudyLink();
  const { showToast } = useToast();

  return useCallback(
    async (action: GlobalSearchMainAction): Promise<void> => {
      switch (action.type) {
        case 'open-target': {
          try {
            await openLink(action.target, { title: action.title, inNewTab: false });
          } catch {
            showToast({ message: t('feedbackActionFailed'), type: 'danger' });
          }
          return;
        }
        case 'open-book-ocr': {
          try {
            const currentStatus = await window.electronAPI?.searchIndex?.getBookTextStatus?.(action.workId);
            if (currentStatus && !canRunOcrForTextStatus(currentStatus.status)) {
              showToast({ message: t('bookTextAlreadySearchable') });
              return;
            }
            try {
              sessionStorage.setItem(PENDING_READER_OCR_STORAGE_KEY, action.workId);
            } catch {
              /* ignore storage errors */
            }
            await openLink(`book:${action.workId}`, { title: action.title, inNewTab: false });
            window.dispatchEvent(new CustomEvent<string>(READER_OPEN_OCR_EVENT, { detail: action.workId }));
          } catch {
            showToast({ message: t('feedbackActionFailed'), type: 'danger' });
          }
          return;
        }
        case 'open-setting': {
          try {
            sessionStorage.setItem('baglib:pending-settings-panel', action.action);
          } catch {
            /* ignore storage errors */
          }
          window.dispatchEvent(new CustomEvent<string>('baglib:open-settings-panel', { detail: action.action }));
          return;
        }
        case 'run-command': {
          executeAppCommand(action.commandId, {
            setViewMode,
            setSearchHubOpen,
          });
          return;
        }
        case 'open-manuscript': {
          requestOpenManuscriptDocument(action.id);
          return;
        }
        case 'open-dictionary': {
          window.dispatchEvent(new CustomEvent<string>(OPEN_DICTIONARY_EVENT, { detail: action.word }));
          return;
        }
        case 'open-feed': {
          queuePendingFeedScope({ scope: { smartView: 'all' } });
          setViewMode('feed');
          window.dispatchEvent(
            new CustomEvent<{ itemId: string; url?: string; title?: string }>(GLOBAL_SEARCH_FEED_OPEN_ITEM_EVENT, {
              detail: { itemId: action.itemId, url: action.url, title: action.title },
            })
          );
          return;
        }
        case 'insert-note': {
          const inserted = await insertIntoActiveNote(action.text);
          if (inserted) {
            showToast({ message: t('globalSearchInsertedNote') });
          }
          return;
        }
        case 'show-all': {
          const { source, query } = action;
          dispatchShowAll(source, query, setViewMode);
          return;
        }
      }
    },
    [openLink, setSearchHubOpen, setViewMode, showToast, t]
  );
}

function dispatchShowAll(
  source: GlobalSearchSourceId,
  query: string,
  setViewMode: ReturnType<typeof useWorkspace>['setViewMode']
): void {
  switch (source) {
    case 'library':
      queueSourceSearch('library', query);
      setViewMode('library');
      return;
    case 'insideBooks':
      window.dispatchEvent(
        new CustomEvent<{ query: string; scope: 'fulltext' }>(GLOBAL_SEARCH_HUB_OPEN_EVENT, {
          detail: { query, scope: 'fulltext' },
        })
      );
      return;
    case 'quran':
      window.dispatchEvent(new CustomEvent<{ query: string }>(GLOBAL_SEARCH_QURAN_EVENT, { detail: { query } }));
      return;
    case 'sunnah':
      window.dispatchEvent(new CustomEvent<{ query: string }>(GLOBAL_SEARCH_SUNNAH_EVENT, { detail: { query } }));
      return;
    case 'poetry':
      queueSourceSearch('poetry', query);
      setViewMode('bayan');
      return;
    case 'dictionary':
      window.dispatchEvent(new CustomEvent<string>(OPEN_DICTIONARY_EVENT, { detail: query }));
      return;
    case 'notes':
      queueSourceSearch('notes', query);
      setViewMode('notes');
      return;
    case 'lectures':
      queueSourceSearch('lectures', query);
      setViewMode('lectures');
      return;
    case 'people':
      window.dispatchEvent(
        new CustomEvent<{ query: string; scope: 'sources' }>(GLOBAL_SEARCH_HUB_OPEN_EVENT, {
          detail: { query, scope: 'sources' },
        })
      );
      return;
    case 'manuscripts':
      window.dispatchEvent(
        new CustomEvent<{ query: string; scope: 'local' }>(GLOBAL_SEARCH_HUB_OPEN_EVENT, {
          detail: { query, scope: 'local' },
        })
      );
      return;
    case 'feed':
      queueSourceSearch('feed', query);
      setViewMode('feed');
      return;
    case 'settings':
      openSettingsWindow({ query });
      return;
    case 'commands':
      return;
  }
}

export const GlobalSearchActionBridge: React.FC = () => {
  const execute = useExecuteGlobalSearchAction();

  useEffect(() => {
    const api = window.electronAPI?.searchWindow;
    if (!api?.onAction) return;
    return api.onAction(action => {
      void execute(action);
    });
  }, [execute]);

  useEffect(() => {
    const sync = () => {
      void window.electronAPI?.searchWindow?.setNoteState?.(getActiveNoteInfo()).catch(() => {});
    };
    sync();
    return onActiveNoteChange(sync);
  }, []);

  return null;
};
