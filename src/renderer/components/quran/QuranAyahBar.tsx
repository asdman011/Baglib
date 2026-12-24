'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, BookOpen, Copy, Eraser, Highlighter, ListChecks, ListPlus, MoreHorizontal, NotebookPen, Play } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import { PASSAGE_HIGHLIGHT_COLORS, type PassageHighlightColor } from '../../../shared/passage-highlights';
import { colorKeys } from '../reader/ReaderMarkupBar';
import { floatingPosition } from './quran-reading-mode';
import type { Box } from './quran-regions';

const SWATCH: Record<PassageHighlightColor, string> = { amber: 'bg-yellow-400', emerald: 'bg-green-400', rose: 'bg-red-400', sky: 'bg-blue-400', violet: 'bg-purple-400' };

/** One small bar over the ayah or the words chosen, as in the PDF reader; its tools stand in the order of the ayah's menu. */
export function QuranAyahBar({ at, label, saved, marked, onPlay, onAbout, onHighlight, onNote, onSave, onPlace, onCopy, onMore, onClose, t }: {
  at: Box; label: string; saved: boolean; marked: boolean;
  onPlay?: () => void; onAbout: () => void; onHighlight: (color: PassageHighlightColor | null) => void; onNote: () => void; onSave: (point: { x: number; y: number }) => void; onPlace: (point: { x: number; y: number }) => void; onCopy: () => void;
  onMore: (point: { x: number; y: number }) => void; onClose: () => void; t: (key: TranslationKey) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [colors, setColors] = useState(false);
  useLayoutEffect(() => {
    if (!box.current) return;
    const size = box.current.getBoundingClientRect();
    setPlace(floatingPosition(at, size, { width: window.innerWidth, height: window.innerHeight }, 10));
  }, [at, colors]);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('[data-quran-list-chooser],[data-quran-place-chooser]')) { event.stopPropagation(); close.current(); } };
    const away = (event: PointerEvent) => { const target = event.target as Element; if (!box.current?.contains(target) && !target.closest('[data-surah][data-aya],[role=menu],[role=dialog]')) close.current(); };
    document.addEventListener('keydown', key, true); document.addEventListener('pointerdown', away, true);
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', away, true); };
  }, []);
  const button = 'inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus aria-pressed:text-primary-text';
  const act = (action: () => void) => () => { action(); onClose(); };
  const under = (action: (point: { x: number; y: number }) => void) => (event: React.MouseEvent<HTMLButtonElement>) => { const button = event.currentTarget.getBoundingClientRect(); action({ x: button.left, y: button.bottom + 4 }); };
  const tool = (id: string, name: TranslationKey, Icon: typeof Play, onClick: (event: React.MouseEvent<HTMLButtonElement>) => void, pressed?: boolean) => <button type="button" data-ayah-tool={id} title={t(name)} aria-label={t(name)} aria-pressed={pressed} onClick={onClick} className={button}><Icon className="size-4.5" aria-hidden="true" /></button>;
  const host = typeof document === 'undefined' ? null : document.fullscreenElement ?? document.body;
  if (!host) return null;
  return createPortal(<div ref={box} role="toolbar" aria-label={label} data-quran-ayah-bar style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? undefined : 'hidden' }}
    className="fixed z-[130] flex items-center gap-0.5 rounded-xl border border-subtle bg-surface p-1 text-main shadow-xl">
    {colors ? <>
      {PASSAGE_HIGHLIGHT_COLORS.map(color => <button key={color} type="button" data-ayah-color={color} title={t(colorKeys[color])} aria-label={t(colorKeys[color])} onClick={act(() => onHighlight(color))} className={button}><span className={`size-5 rounded-full ${SWATCH[color]}`} /></button>)}
      {marked && tool('unmark', 'passageHighlightRemove', Eraser, act(() => onHighlight(null)))}
    </> : <>
      {onPlay && tool('play', 'quranPlayVerse', Play, act(onPlay))}
      {tool('about', 'quranVerseMore', BookOpen, act(onAbout))}
      {tool('save', saved ? 'quranMenuSaved' : 'quranMenuSave', saved ? ListChecks : ListPlus, under(onSave), saved)}
      {tool('place', 'quranMenuBookmark', Bookmark, under(onPlace))}
      {tool('highlight', 'passageHighlight', Highlighter, () => setColors(true), marked)}
      {tool('note', 'quranTakeNote', NotebookPen, act(onNote))}
      {tool('copy', 'quranCopyAyah', Copy, act(onCopy))}
      {tool('more', 'ribbonMoreActions', MoreHorizontal, under(onMore))}
    </>}
  </div>, host);
}
