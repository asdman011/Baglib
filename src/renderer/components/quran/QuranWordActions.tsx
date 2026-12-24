'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, BookmarkCheck, BookOpen, MoreHorizontal, NotebookPen, Play, Repeat, Sparkles } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { floatingPosition, type WordReference } from './quran-reading-mode';

export interface HoveredWord { reference: WordReference; element: Element; meaning?: string; text?: string }

/** KEY-487: keeps the word's floating button up while the pointer moves from the word to it. */
export function useHoveredWord() {
  const [hovered, setHovered] = useState<HoveredWord | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hold = useCallback(() => { if (timer.current) clearTimeout(timer.current); timer.current = null; }, []);
  const show = useCallback((word: HoveredWord) => {
    hold();
    setHovered(current => current?.element === word.element && current.meaning === word.meaning ? current : word);
  }, [hold]);
  const release = useCallback(() => { hold(); timer.current = setTimeout(() => setHovered(null), 280); }, [hold]);
  const clear = useCallback(() => { hold(); setHovered(null); }, [hold]);
  useEffect(() => hold, [hold]);
  return { hovered, show, hold, release, clear };
}

export interface VerseActionHandlers {
  play?: (reference: WordReference) => void;
  repeat?: (reference: WordReference) => void;
  bookmark: (reference: WordReference) => unknown;
  /** Takes back what `bookmark` saved. */
  unsave?: (reference: WordReference) => unknown;
  note: (reference: WordReference) => unknown;
  more: (reference: WordReference) => void;
  isBookmarked: (reference: WordReference) => boolean;
  /** The word's knowledge card, placed by the word. */
  card?: (reference: WordReference, word: { text: string; x: number; y: number }) => void;
}

/** "More" and the four quick actions, in quran.com's order. */
export function verseQuickItems(reference: WordReference, actions: VerseActionHandlers, t: (key: TranslationKey) => string): MenuItemProps[] {
  const saved = actions.isBookmarked(reference);
  const silent = t('quranAudioRecitationRequired');
  return [
    { id: 'verse-more', label: t('quranVerseMore'), icon: <BookOpen size={16} />, onClick: () => actions.more(reference) },
    { id: 'verse-play', label: t(reference.word > 1 ? 'quranPlayFromWord' : 'quranPlayVerse'), icon: <Play size={16} />, disabled: !actions.play, disabledReason: actions.play ? undefined : silent, onClick: () => actions.play?.(reference) },
    { id: 'verse-save', label: t(saved ? 'quranVerseSaved' : 'quranSaveVerse'), icon: saved ? <BookmarkCheck size={16} /> : <Bookmark size={16} />, disabled: saved, onClick: () => actions.bookmark(reference) },
    { id: 'verse-note', label: t('quranTakeNote'), icon: <NotebookPen size={16} />, onClick: () => actions.note(reference) },
    { id: 'verse-repeat', label: t('quranRepeatVerse'), icon: <Repeat size={16} />, disabled: !actions.repeat, disabledReason: actions.repeat ? undefined : silent, onClick: () => actions.repeat?.(reference) },
  ];
}

export function QuranWordActions({ hovered, hold, release, clear, actions, t }: Pick<ReturnType<typeof useHoveredWord>, 'hovered' | 'hold' | 'release' | 'clear'> & { actions: VerseActionHandlers; t: (key: TranslationKey) => string }) {
  const box = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [menu, setMenu] = useState<{ word: HoveredWord; x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    if (!hovered || !box.current) return;
    const size = box.current.getBoundingClientRect();
    setPosition(floatingPosition(hovered.element.getBoundingClientRect(), size, { width: window.innerWidth, height: window.innerHeight }));
  }, [hovered]);
  useEffect(() => {
    if (!hovered) return;
    window.addEventListener('scroll', clear, true);
    window.addEventListener('resize', clear);
    return () => { window.removeEventListener('scroll', clear, true); window.removeEventListener('resize', clear); };
  }, [hovered, clear]);
  const host = typeof document === 'undefined' ? null : document.fullscreenElement ?? document.body;
  if (!host || (!hovered && !menu)) return null;
  return <>
    {hovered && createPortal(<div ref={box} data-quran-word-actions={`${hovered.reference.surah}:${hovered.reference.ayah}:${hovered.reference.word}`} onPointerEnter={hold} onPointerLeave={() => { if (!menu) release(); }}
      style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? undefined : 'hidden' }}
      className="fixed z-[130] flex max-w-[min(20rem,calc(100vw-16px))] items-stretch overflow-hidden rounded-lg border border-subtle bg-surface text-main shadow-lg">
      <button type="button" aria-haspopup="menu" aria-label={t('quranVerseActions')} title={t('quranVerseActions')} data-quran-word-menu
        onClick={event => { const r = event.currentTarget.getBoundingClientRect(); const rtl = document.documentElement.dir === 'rtl'; setMenu({ word: hovered, x: rtl ? r.right : r.left, y: r.bottom + 4 }); hold(); }}
        className="px-2 py-1.5 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-primary"><MoreHorizontal className="size-4" /></button>
      {hovered.meaning && <button type="button" data-quran-word-meaning onClick={() => { const reference = hovered.reference; clear(); actions.more(reference); }} dir="auto" className="min-w-0 break-words border-s border-subtle px-2 py-1.5 text-start text-xs leading-relaxed hover:bg-canvas">{hovered.meaning}</button>}
    </div>, host)}
    {menu && <Menu portal anchor={{ x: menu.x, y: menu.y }} items={[...verseQuickItems(menu.word.reference, actions, t), ...(actions.card && menu.word.text ? [{ id: 'word-card', label: t('quranWordCard'), icon: <Sparkles size={16} />, onClick: () => { const r = menu.word.element.getBoundingClientRect(); actions.card!(menu.word.reference, { text: menu.word.text!, x: r.left + r.width / 2, y: r.bottom }); } }] : [])]} onClose={() => { setMenu(null); clear(); }} />}
  </>;
}
