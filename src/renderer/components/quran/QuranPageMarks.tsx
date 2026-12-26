'use client';

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, MessageSquare, StickyNote } from 'lucide-react';
import type { QuranAyahTheme } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { Ribbon } from './QuranChoosers';
import type { QuranNoteMark } from './useQuranNotes';
import type { QuranPlaceMark } from './useQuranPlaces';
import { lineNotes, ribbonRow, stackTitles, type LineBand, type PageFrame } from './quran-regions';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
/** Beside the page stand first the note marks and then the theme titles; this is the room each needs, in pixels. */
export const NOTE_ROOM = 34;
export const THEME_ROOM = 146;

/** Names a mark the moment the pointer or the focus comes to it; the browser's own hint is late and cannot hold a note. */
export function Hint({ text, children, side = 'bottom' }: { text: React.ReactNode; children: (events: { onPointerEnter: (event: React.PointerEvent) => void; onPointerLeave: () => void; onFocus: (event: React.FocusEvent) => void; onBlur: () => void }) => React.ReactNode; side?: 'bottom' | 'right' }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const show = (element: Element) => { const rect = element.getBoundingClientRect(); setPlace(null); setAt(side === 'right' ? { x: rect.right + 6, y: rect.top } : { x: rect.left, y: rect.bottom + 6 }); };
  useLayoutEffect(() => { if (at && box.current) { const size = box.current.getBoundingClientRect(); setPlace({ left: Math.max(8, Math.min(at.x, window.innerWidth - size.width - 8)), top: Math.max(8, Math.min(at.y, window.innerHeight - size.height - 8)) }); } }, [at]);
  return <>{children({ onPointerEnter: event => { if (event.pointerType !== 'touch') show(event.currentTarget); }, onPointerLeave: () => setAt(null), onFocus: event => show(event.currentTarget), onBlur: () => setAt(null) })}
    {at && createPortal(<div ref={box} role="tooltip" data-quran-hint style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? undefined : 'hidden' }} className="pointer-events-none fixed z-[135] max-w-64 rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-start text-xs leading-relaxed text-main shadow-lg">{text}</div>, document.fullscreenElement ?? document.body)}</>;
}

/**
 * The titles of the ayah themes in the page's margin, after the note marks, one under the other and never on each other. A long
 * one shows its first lines; a press shows all of it, and another press folds it again.
 */
export function QuranThemeTitles({ themes, lines, still, t }: { themes: readonly QuranAyahTheme[]; lines: readonly LineBand[]; still: boolean; t: Translate }) {
  const box = useRef<HTMLDivElement>(null);
  const [tops, setTops] = useState<number[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [long, setLong] = useState('');
  const wanted = useMemo(() => themes.map(theme => (lines.find(line => line.words.some(word => word.surah === Number(theme.surahNumber) && word.ayah >= theme.ayahFrom && word.ayah <= theme.ayahTo))?.top ?? -1) + 4), [themes, lines]);
  useLayoutEffect(() => {
    const titles = [...box.current?.children ?? []] as HTMLElement[];
    const place = () => {
      setTops(stackTitles(titles.map((title, index) => ({ top: wanted[index], height: title.offsetHeight })), Math.max(...lines.map(line => line.bottom)) + 40));
      // Which do not fit in their lines; an open one was long before it was opened.
      setLong(titles.filter(title => { const words = title.firstElementChild!; return title.dataset.open || words.scrollHeight > words.clientHeight + 2; }).map(title => title.dataset.quranThemeTitle).join(' '));
    };
    place();
    // The width and the font can settle after the page does.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    for (const title of titles) observer?.observe(title);
    return () => observer?.disconnect();
  }, [wanted, lines, themes]);
  return <div ref={box}>{themes.map((theme, index) => {
    const key = `${theme.surahNumber}:${theme.ayahFrom}-${theme.ayahTo}`, shown = open === key, folds = !still && long.split(' ').includes(key);
    return <div key={key} data-quran-theme-title={key} data-open={shown || undefined} data-tint={index % 2}
      style={{ left: `calc(100% + ${NOTE_ROOM}px)`, top: tops[index] ?? wanted[index], visibility: tops.length === themes.length ? undefined : 'hidden' }}
      className="pointer-events-none absolute w-32 border-l-2 border-current pl-2 text-start text-xs leading-relaxed text-amber-700 data-[tint='1']:text-sky-700 dark:text-amber-300 dark:data-[tint='1']:text-sky-300">
      <p dir="auto" className={`break-words ${shown ? '' : 'line-clamp-4'}`}>{theme.short ?? theme.theme}</p>
      {folds && <><ChevronDown className={`size-3.5 ${shown ? 'rotate-180' : ''}`} aria-hidden="true" />
        <button type="button" data-quran-theme-more={key} aria-expanded={shown} aria-label={`${t(shown ? 'quranThemeLess' : 'quranThemeMore')}: ${theme.short ?? theme.theme}`} onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); setOpen(shown ? null : key); }}
          className="pointer-events-auto absolute inset-0 cursor-pointer rounded-e-md hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-focus" /></>}
    </div>;
  })}</div>;
}

/** A quiet mark outside the page, to its right, level with the line where the ayah begins; notes on one line share it. */
export function QuranNoteMarks({ notes, lines, onOpen, lang, t }: { notes: readonly QuranNoteMark[]; lines: readonly LineBand[]; onOpen: (notes: QuranNoteMark[], at: { x: number; y: number }) => void; lang: 'ar' | 'en'; t: Translate }) {
  const number = new Intl.NumberFormat(lang, { useGrouping: false });
  const rows = useMemo(() => lineNotes(lines, notes), [lines, notes]);
  return <>{rows.map(row => {
    const line = lines[row.line], comments = row.notes.every(note => note.kind === 'comment'), Icon = comments ? MessageSquare : StickyNote;
    return <Hint key={row.line} side="right" text={<span className="block space-y-1.5">{row.notes.slice(0, 4).map(note => <span key={note.key} dir="auto" className="line-clamp-3">{note.start}</span>)}{row.notes.length > 4 && <span className="block text-muted">+{number.format(row.notes.length - 4)}</span>}</span>}>{events =>
      <button type="button" {...events} data-quran-note-mark={row.notes.length} data-surah-note={`${row.notes[0].surah}:${row.notes[0].from}`} aria-label={`${t('quranNotesHere', { count: number.format(row.notes.length) })} ${number.format(row.notes[0].surah)}:${number.format(row.notes[0].from)}`}
        onClick={event => { event.stopPropagation(); const rect = event.currentTarget.getBoundingClientRect(); onOpen(row.notes, { x: rect.right + 6, y: rect.top }); }} onPointerDown={event => event.stopPropagation()}
        style={{ left: 'calc(100% + 6px)', top: (line.top + line.bottom) / 2 - 11 }}
        className="absolute flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-md text-amber-700/75 hover:bg-amber-500/15 hover:text-amber-700 focus-visible:outline-2 focus-visible:outline-focus dark:text-amber-300/75 dark:hover:text-amber-300">
        <Icon className="size-4" aria-hidden="true" />{row.notes.length > 1 && <span className="absolute -right-0.5 -top-1 rounded-full bg-amber-600 px-1 text-[9px] font-bold leading-[13px] text-white">{number.format(row.notes.length)}</span>}</button>}</Hint>;
  })}</>;
}

/** Bookmarks hang from the top of the page at its corner, as ribbons do; they end before the first line and clear of the names. */
export function QuranRibbons({ places, frame, still, onOpen, lang, t }: { places: readonly QuranPlaceMark[]; frame: PageFrame; still: boolean; onOpen: (places: readonly QuranPlaceMark[], at: { x: number; y: number }) => void; lang: 'ar' | 'en'; t: Translate }) {
  const row = ribbonRow(places.length, frame);
  if (!row) return null;
  const name = (place: QuranPlaceMark) => place.name || t('quranPlaceUnnamed');
  const groups = Array.from({ length: row.shown }, (_, index) => row.gathered && index === row.shown - 1 ? places.slice(index) : [places[index]]);
  return <div className="absolute flex flex-row-reverse" style={{ right: row.right, top: row.top, gap: row.gap }}>{groups.map((group, index) =>
    <Hint key={group[0].id} text={<span className="block space-y-1">{group.map(place => <span key={place.id} className="flex items-center gap-1.5"><Ribbon color={place.color} className="h-3 w-2" /><bdi>{name(place)}</bdi></span>)}</span>}>{events =>
      <button type="button" {...events} data-quran-ribbon={group.map(place => place.id).join(' ')} data-ribbon-count={group.length} aria-label={`${t('quranMenuBookmark')}: ${group.map(name).join(', ')}`}
        onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); const rect = event.currentTarget.getBoundingClientRect(); onOpen(group, { x: rect.left, y: rect.bottom + 4 }); }}
        style={{ width: row.width, height: row.length, animationDelay: `${index * 90}ms` }} className={`relative block origin-top cursor-pointer drop-shadow-sm focus-visible:outline-2 focus-visible:outline-focus ${still ? '' : 'motion-safe:animate-[quran-ribbon_620ms_cubic-bezier(.2,.9,.3,1.12)_backwards]'}`}>
        <Ribbon color={group[0].color} className="h-full w-full" />{group.length > 1 && <span className="absolute inset-x-0 top-1 text-center text-[8px] font-bold leading-none text-white">{new Intl.NumberFormat(lang).format(group.length)}</span>}</button>}</Hint>)}</div>;
}
