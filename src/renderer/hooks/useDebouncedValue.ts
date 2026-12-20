'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export const SEARCH_DEBOUNCE_MS = 150;

/**
 * Returns a debounced copy of `value` that settles after `delayMs`.
 * Empty strings settle immediately so clearing a search field feels instant.
 */
export function useDebouncedValue<T>(value: T, delayMs = SEARCH_DEBOUNCE_MS): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    if (typeof value === 'string' && value === '') {
      setDebounced(value);
      return;
    }
    const timer = setTimeout(() => {
      setDebounced(value);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}

/**
 * Manages a controlled search input value (`query`) alongside its debounced counterpart
 * (`debouncedQuery`) so typing stays responsive while filtering settles after ~150 ms.
 * Clearing (`''`) or calling `setQueryImmediate` updates both synchronously.
 */
export function useDebouncedSearchQuery(
  initialValue: string | (() => string) = '',
  delayMs = SEARCH_DEBOUNCE_MS,
) {
  const [query, setQueryState] = useState<string>(initialValue);
  const [debouncedQuery, setDebouncedQuery] = useState<string>(query);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPending = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const setQuery = useCallback((next: string) => {
    clearPending();
    setQueryState(next);
    if (!next) {
      setDebouncedQuery('');
      return;
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setDebouncedQuery(next);
    }, delayMs);
  }, [clearPending, delayMs]);

  const setQueryImmediate = useCallback((next: string) => {
    clearPending();
    setQueryState(next);
    setDebouncedQuery(next);
  }, [clearPending]);

  useEffect(() => clearPending, [clearPending]);

  return { query, debouncedQuery, setQuery, setQueryImmediate };
}
