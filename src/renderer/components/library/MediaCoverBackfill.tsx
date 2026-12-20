'use client';

import { useEffect, useRef } from 'react';
import { useWorkspaceLibrary } from '../context/WorkspaceContext';
import { enqueueMissingCoverBackfill } from '../../libs/library/cover-backfill';

export function MediaCoverBackfill() {
  const { books, patchBookInPlace } = useWorkspaceLibrary();
  const attempted = useRef(new Set<string>());
  const queue = useRef(Promise.resolve());
  const booksRef = useRef(books);
  const aliveRef = useRef(true);
  booksRef.current = books;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    const api = window.electronAPI?.lectures;
    const extractPdfCover = window.electronAPI?.extractPdfCover;
    const persistBook = window.electronAPI?.updateBook;
    enqueueMissingCoverBackfill(books, attempted.current, queue, {
      lecturesApi: api,
      extractPdfCover,
      persistBook,
      patchBookInPlace,
      getLatestBook: (bookId) => booksRef.current.find((item) => item.id === bookId),
      isAlive: () => aliveRef.current,
    });
  }, [books, patchBookInPlace]);
  return null;
}
