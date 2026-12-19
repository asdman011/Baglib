'use client';
import { useCallback, useRef, useState } from 'react';
import { useTabsOptional, useWorkspace } from '../context/WorkspaceContext';
import { bookStudyTarget } from '../../../shared/study-notes';
import { fillDetailsLater, quickBookFromPath, splitPickedFiles } from '../../libs/library/open-files';
import type { BookItem } from '../../types/library';

/**
 * KEY-750: Open… (the reader's Menu, or Ctrl+O) picks one or more files in the system's file window and opens each
 * at once, in its own tab. New files join the Library as Add material would add them; their details and covers are
 * read afterwards, in the background.
 */
export function useOpenFiles(): { openFiles: () => Promise<void>; openPaths: (paths: string[], seed?: Partial<BookItem>) => Promise<void>; opening: boolean } {
  const { t, books, openBookForReading, addBook, updateBook } = useWorkspace();
  const tabs = useTabsOptional();
  const booksRef = useRef(books); booksRef.current = books;
  const busy = useRef(false);
  const [opening, setOpening] = useState(false);
  /** Adds the files not yet in the Library and opens every one in its own tab, the first in front. `seed` fills a new book's details (KEY-751: a converted copy keeps the title, author and cover). */
  const openPaths = useCallback(async (paths: string[], seed?: Partial<BookItem>) => {
    if (!paths.length) return;
    const { existing, fresh } = splitPickedFiles(paths, booksRef.current);
    const added = fresh.map((filePath, index) => ({ ...quickBookFromPath(filePath, t('noAuthor'), `book-local-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`), ...seed }));
    await Promise.all(added.map(book => Promise.resolve(addBook(book) as unknown as Promise<void>).catch(() => {})));
    const toOpen: BookItem[] = [...existing, ...added];
    if (tabs) {
      // A book already open in a tab is shown there rather than opened twice.
      const openTab = (book: BookItem) => tabs.state.tabs.find(tab => {
        const target = tab.history[tab.index]?.target ?? '';
        return tab.history[tab.index]?.view === 'reader' && (target === `book:${book.id}` || target.startsWith(`book:${book.id}@`) || target.startsWith(`book:${book.id}#`));
      });
      let first: string | undefined;
      for (const book of toOpen) {
        const id = openTab(book)?.id ?? tabs.open({ view: 'reader', target: bookStudyTarget(book), title: book.title }, { background: true });
        first ??= id;
      }
      if (first) tabs.activate(first);
    }
    else if (toOpen[0]) openBookForReading(toOpen[0]);
    void fillDetailsLater(added, window.electronAPI, id => booksRef.current.find(book => book.id === id), book => updateBook(book));
  }, [addBook, openBookForReading, t, tabs, updateBook]);
  const openFiles = useCallback(async () => {
    if (busy.current) return;
    busy.current = true; setOpening(true);
    try {
      const paths: string[] = await window.electronAPI?.openFilesDialog?.().catch(() => [] as string[]) ?? [];
      await openPaths(paths);
    } finally {
      busy.current = false; setOpening(false);
    }
  }, [openPaths]);
  return { openFiles, openPaths, opening };
}
