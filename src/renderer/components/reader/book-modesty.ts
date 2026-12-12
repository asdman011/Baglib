'use client';
import { useCallback, useEffect, useState } from 'react';
import { MODESTY_BOOKS_SETTING, bookModestyOn, type ModestyBook } from '../../../shared/modesty';
import { isPeriodical } from '../../../shared/types/metadata';

/**
 * The modesty filter for the book being read (KEY-654): off by default for Arabic books, on for English books
 * and magazines; the reader's menu switches it per book. Choices are read once and kept, so a book opened later
 * knows its choice at once.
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
  // Until the choices are read the filter stays on: a page is never shown uncovered by mistake.
  const on = !book ? true : choices ? bookModestyOn(choices, book, periodical) : true;
  const toggle = useCallback(() => {
    if (!book?.id || !choices) return;
    choices = { ...choices, [book.id]: !on };
    void window.electronAPI?.settings?.set?.(MODESTY_BOOKS_SETTING, choices);
    setTick(t => t + 1);
  }, [book?.id, on]);
  return { on, filterActive, toggle };
}
