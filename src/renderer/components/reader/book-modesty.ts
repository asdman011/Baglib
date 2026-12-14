'use client';
import { useCallback, useEffect, useState } from 'react';
import { MODESTY_BOOKS_SETTING, bookModestyOn, isPdfBook, type ModestyBook } from '../../../shared/modesty';
import { isPeriodical } from '../../../shared/types/metadata';

/**
 * The modesty filter for the book being read (KEY-654, KEY-685):
 * - PDFs: off by default whatever the book's language; the reader's ⋯ menu turns it on per book.
 * - Other formats (e.g. EPUB): off by default for Arabic books, on for English books and magazines.
 * Choices are read once and kept, so a book opened later knows its choice at once.
 */
let choices: Record<string, boolean> | null = null;
let loading: Promise<Record<string, boolean>> | null = null;
const loadChoices = () => loading ??= (window.electronAPI?.settings?.get?.(MODESTY_BOOKS_SETTING, {}) ?? Promise.resolve({}))
  .then((value: unknown) => (choices = value && typeof value === 'object' ? { ...(value as Record<string, boolean>) } : {}), () => (choices = {}));

export function useBookModesty(book: (ModestyBook & { workType?: string; workTypeId?: string }) | null) {
  const [, setTick] = useState(0);
  const [filterActive, setFilterActive] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!choices) void loadChoices().then(() => { if (alive) setTick(t => t + 1); });
    void window.electronAPI?.modesty?.status?.().then(s => { if (alive) setFilterActive(Boolean(s.active)); }, () => undefined);
    return () => { alive = false; };
  }, []);
  const periodical = book ? isPeriodical(book) : false;
  // Until choices finish loading: PDFs stay off (their default, KEY-685), while non-PDFs stay on so a page is never flashed uncovered.
  const on = !book ? true : choices ? bookModestyOn(choices, book, periodical) : !isPdfBook(book);
  const toggle = useCallback((): boolean => {
    if (!book?.id) return on;
    const next = !on;
    choices = { ...(choices ?? {}), [book.id]: next };
    void window.electronAPI?.settings?.set?.(MODESTY_BOOKS_SETTING, choices);
    setTick(t => t + 1);
    return next;
  }, [book?.id, on]);
  return { on, filterActive, toggle };
}
