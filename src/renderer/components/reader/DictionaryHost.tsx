'use client';

/**
 * Baglib — app-wide dictionary windows (KEY-414): the lookup window, opened from the command palette or
 * the reader by a window event, and the Alt + click word card while reading (KEY-595, which replaced
 * the Reading pad).
 */

import React, { useEffect, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { createPortal } from 'react-dom';
import { DictionaryLookupModal } from './DictionaryLookupModal';
import { WordLookup } from './WordLookup';
import { OPEN_DICTIONARY_EVENT } from '../../../shared/dictionary-features';

export function DictionaryHost() {
  const { t } = useThemeLanguage();
  const [lookup, setLookup] = useState<{ word: string; key: number } | null>(null);
  useEffect(() => {
    const openLookup = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      setLookup({ word: typeof detail === 'string' ? detail.slice(0, 400) : '', key: Date.now() });
    };
    window.addEventListener(OPEN_DICTIONARY_EVENT, openLookup);
    return () => window.removeEventListener(OPEN_DICTIONARY_EVENT, openLookup);
  }, []);
  return (
    <>
      {/* On the body, so the tab bar cannot cover the window's title. */}
      {lookup && createPortal(<DictionaryLookupModal key={lookup.key} isOpen word={lookup.word} t={t} onClose={() => setLookup(null)} />, document.body)}
      <WordLookup />
    </>
  );
}
