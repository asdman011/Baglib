'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, BookOpen, ChevronsDown, Copy, Info, Layers, Link2, ListChecks, ListPlus, MessageSquare, Minus, NotebookPen, Pause, Play, Plus, ScrollText, Shapes, StickyNote, Type } from 'lucide-react';
import type { QuranPassage } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { compareWords, parseQuranHighlight, wordInRange } from '../../../shared/passage-highlights';
import type { PassageHighlight } from '../../hooks/usePassageHighlights';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { QuranBookPicker, QuranBookText } from './QuranBookText';
import { Ribbon } from './QuranChoosers';
import { Hint } from './QuranPageMarks';
import type { AyahActions, AyahPick, Point } from './quran-ayah-menu';
import type { QuranBook } from './quran-books';
import type { VerseReference, VerseTab } from './quran-reading-mode';
import { QURAN_SCROLL } from './quran-view-prefs';
import type { HoveredWord } from './QuranWordActions';
import { useAutoScroll } from './useAutoScroll';
import { wordNoted, type QuranNoteMark } from './useQuranNotes';
import type { QuranPlaceMark } from './useQuranPlaces';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type Ayah = QuranPassage['ayahs'][number];
type Props = {
  /** Where to scroll; a new object scrolls again. */
  at: VerseReference;
  glow?: { surah: number; ayah: number; key: number } | null;
  selection: { script: string; translation: string; meanings: string; transliteration: string };
  /** The books that can stand under the ayahs, and the one that does. */
  books: readonly QuranBook[];
  book?: QuranBook;
  onBook: (key: string) => void;
  onMoreBooks: () => void;
  /** The book's text is shown whole for every ayah. */
  expand: boolean;
  onExpand: (whole: boolean) => void;
  showWords: boolean;
  onShowWords: (show: boolean) => void;
  speed: number;
  onSpeed: (speed: number) => void;
  /** A menu or a window over the list holds the scrolling. */
  busy: boolean;
  surahs: QuranPassage['surahs'];
  t: Translate;
  lang: 'ar' | 'en';
  audio?: { surah: number; ayah: number; isPlaying: boolean; activeWordIndex: number | null } | null;
  actions: AyahActions;
  menu: (pick: AyahPick, at: Point) => MenuItemProps[];
  onMenu?: (open: boolean) => void;
  highlights: readonly PassageHighlight[];
  /** The words of the text that a stored highlight's words are, since it counts the drawn ones. */
  positionOf: (surah: number, ayah: number, word: number) => number;
  notes: readonly QuranNoteMark[];
  onOpenNotes: (notes: QuranNoteMark[], at: Point) => void;
  places: readonly QuranPlaceMark[];
  word: { show: (word: HoveredWord) => void; release: () => void; clear: () => void };
  onOpen: (reference: AyahPick, tab?: VerseTab) => void;
  onVisible: (reference: VerseReference) => void;
  onSurah: (surah: number) => void;
  /** The recitation is at an ayah that is not here yet. */
  onFollow: (reference: VerseReference) => void;
  onIntro: () => void;
};
const tabs: readonly [VerseTab, TranslationKey, typeof BookOpen][] = [
  ['tafsir', 'quranCatTafsir', BookOpen], ['meanings', 'quranCatMeanings', Type], ['grammar', 'quranCatMorphology', Shapes],
  ['topics', 'quranTopics', Layers], ['similar', 'quranSimilarAyahs', Link2], ['hadith', 'quranVerseHadith', ScrollText],
];
const icon = 'inline-flex cursor-pointer items-center justify-center rounded-lg p-2 text-muted hover:bg-canvas hover:text-main disabled:cursor-default disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-primary';
const pill = 'inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-subtle px-3 py-1.5 hover:bg-canvas disabled:cursor-default disabled:opacity-50';
/** An ayah's buttons keep their room and are seen only while the pointer or the focus is on it, or after it was touched. */
const quiet = 'opacity-0 transition-opacity duration-150 motion-reduce:transition-none group-data-[on]/ayah:opacity-100 group-focus-within/ayah:opacity-100 pointer-events-none group-data-[on]/ayah:pointer-events-auto group-focus-within/ayah:pointer-events-auto';
const MARK: Record<string, string> = { amber: 'rgb(250 204 21 / .45)', emerald: 'rgb(74 222 128 / .4)', rose: 'rgb(248 113 113 / .38)', sky: 'rgb(96 165 250 / .38)', violet: 'rgb(192 132 252 / .38)' };

/** KEY-487, KEY-817: a surah ayah by ayah, with the book chosen under each. */
export function QuranVerseList({ at, glow, selection: chosen, books, book, onBook, onMoreBooks, expand, onExpand, showWords, onShowWords, speed, onSpeed, busy, surahs, t, lang, audio, actions, menu, onMenu, highlights, positionOf, notes, onOpenNotes, places, word, onOpen, onVisible, onSurah, onFollow, onIntro }: Props) {
  const { surah } = at;
  const translation = book?.kind === 'translation' ? book.source.id : '';
  const wordPack = book?.kind === 'meanings' ? book.source.id : chosen.meanings;
  const selection = useMemo(() => ({ ...chosen, translation, meanings: wordPack }), [chosen, translation, wordPack]);
  const [data, setData] = useState<{ key: string; ayahs: Ayah[]; next: number | null; basmala?: string; profile: 'hafs' | 'warsh' } | null>(null);
  const [failed, setFailed] = useState('');
  const loading = useRef(false);
  const [open, setOpen] = useState<{ pick: AyahPick; at: Point } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const key = JSON.stringify([surah, selection.script, selection.translation, selection.meanings, selection.transliteration]);
  const keyRef = useRef(key), lastKey = useRef(''), scrolled = useRef<VerseReference | null>(null);
  useEffect(() => { keyRef.current = key; });
  const count = surahs.find(item => item.number === surah)?.count ?? 0;
  const number = (value: number) => new Intl.NumberFormat(lang, { useGrouping: false }).format(value);
  const read = useCallback(async (from: number) => {
    const result = await window.electronAPI.quran.read({ script: selection.script, surah, from, translation: selection.translation || undefined, meanings: selection.meanings || undefined, transliteration: selection.transliteration || undefined });
    if (!result.ok) throw new Error(result.error);
    return result.data;
  }, [surah, selection.script, selection.translation, selection.meanings, selection.transliteration]);
  const ready = data?.key === key ? data : null;
  // Loads around the ayah asked for; ayahs already on screen are kept.
  // After another book was chosen the same ayahs are read again, and the reader stays where they were.
  const seen = useRef<{ surah: number; ayah: number; from: number } | null>(null);
  const needed = !ready?.ayahs.some(ayah => ayah.number === at.ayah);
  useEffect(() => {
    if (!needed || !selection.script) return;
    let alive = true;
    const here = scrolled.current === at && seen.current?.surah === surah ? seen.current.ayah : at.ayah;
    void read(Math.max(1, Math.min(at.ayah, here) - 2)).then(passage => {
      if (!alive) return;
      setData({ key, ayahs: passage.ayahs, next: passage.next, basmala: passage.basmala, profile: passage.profile });
      setFailed('');
    }).catch(() => { if (alive) setFailed(key); });
    return () => { alive = false; };
  }, [needed, read, at.ayah, key, selection.script]);
  const extend = useCallback(async (direction: 'next' | 'previous') => {
    if (loading.current || !data || data.key !== key) return;
    const first = data.ayahs[0]?.number ?? 1;
    const from = direction === 'next' ? data.next : first > 1 ? Math.max(1, first - 20) : null;
    if (from === null) return;
    loading.current = true;
    try {
      const passage = await read(from);
      if (keyRef.current !== key) return;
      setData(current => {
        if (!current || current.key !== key) return current;
        const known = new Set(current.ayahs.map(ayah => ayah.number));
        const added = passage.ayahs.filter(ayah => !known.has(ayah.number));
        return direction === 'next' ? { ...current, ayahs: [...current.ayahs, ...added], next: passage.next }
          : { ...current, ayahs: [...added, ...current.ayahs], basmala: passage.basmala ?? current.basmala };
      });
    } catch { setFailed(key); } finally { loading.current = false; }
  }, [data, key, read]);
  // Scroll to the ayah asked for, once it is loaded.
  useLayoutEffect(() => {
    if (!ready) return;
    if (scrolled.current === at) {
      const last = seen.current, element = last?.surah === at.surah && lastKey.current !== ready.key ? root.current?.querySelector(`[data-verse="${last.ayah}"]`) : null;
      lastKey.current = ready.key;
      if (element && root.current) root.current.scrollTop += element.getBoundingClientRect().top - root.current.getBoundingClientRect().top - last!.from;
      return;
    }
    lastKey.current = ready.key;
    const element = root.current?.querySelector(`[data-verse="${at.ayah}"]`);
    if (!element) return;
    scrolled.current = at;
    if (at.ayah === 1) root.current?.scrollTo?.({ top: 0 });
    else element.scrollIntoView?.({ block: 'start' });
  }, [ready, at]);
  // Follow the recitation.
  const current = audio?.surah === surah ? audio : null;
  const playing = current?.isPlaying ? current.ayah : null;
  const follow = useRef(onFollow);
  useEffect(() => { follow.current = onFollow; });
  const loaded = ready !== null;
  useEffect(() => {
    if (!playing || !loaded) return;
    const element = root.current?.querySelector(`[data-verse="${playing}"]`);
    if (element) element.scrollIntoView?.({ block: element.clientHeight > (root.current?.clientHeight ?? 0) ? 'start' : 'nearest', behavior: 'smooth' }); else follow.current({ surah, ayah: playing });
  }, [playing, loaded, surah]);

  const atEnd = ready?.next === null && ready.ayahs.length > 0;
  const nextSurah = useCallback(() => { if (surah < 114) onSurah(surah + 1); }, [surah, onSurah]);
  const auto = useAutoScroll({ root, speed, held: busy || open !== null, following: Boolean(audio?.isPlaying), end: atEnd ? surah < 114 ? nextSurah : null : undefined });
  const { over, setOver } = auto;

  const onScroll = () => {
    const container = root.current;
    if (!container || !ready) return;
    const top = container.getBoundingClientRect().top + 24;
    for (const element of container.querySelectorAll<HTMLElement>('[data-verse]')) {
      if (element.getBoundingClientRect().bottom > top) { seen.current = { surah, ayah: Number(element.dataset.verse), from: element.getBoundingClientRect().top - top + 24 }; onVisible({ surah, ayah: Number(element.dataset.verse) }); break; }
    }
    if (container.scrollHeight - container.scrollTop - container.clientHeight < 800) void extend('next');
  };
  const entry = surahs.find(item => item.number === surah);
  const name = (lang === 'ar' ? entry?.arabic : entry?.name) || t('quranSurahNumber', { number: surah });
  const profile = ready?.profile ?? 'hafs';
  const marks = useMemo(() => highlights.flatMap(item => { const range = parseQuranHighlight(item.location); return range && range.profile === profile && compareWords(range.start, { surah, ayah: 999, word: 999 }) <= 0 && compareWords(range.end, { surah, ayah: 1, word: 0 }) >= 0 ? [{ range: range.wholeAyahs ? range : { start: { ...range.start, word: positionOf(range.start.surah, range.start.ayah, range.start.word) }, end: { ...range.end, word: positionOf(range.end.surah, range.end.ayah, range.end.word) } }, color: item.color }] : []; }), [highlights, profile, surah, positionOf]);
  const textOf = (ayah: Ayah) => ayah.words.filter(item => !item.marker).map(item => item.text).join(' ');
  const under = (event: React.MouseEvent<HTMLElement>): Point => { const button = event.currentTarget.getBoundingClientRect(); return { x: lang === 'ar' ? button.right : button.left, y: button.bottom + 4 }; };
  const show = (pick: AyahPick, point: Point) => { word.clear(); setOpen({ pick, at: point }); onMenu?.(true); };

  const verse = (ayah: Ayah) => {
    const pick: AyahPick = { surah, ayah: ayah.number, text: textOf(ayah) };
    const isPlaying = playing === ayah.number, saved = actions.isSaved(pick);
    const here = places.filter(place => place.surah === surah && place.ayah === ayah.number), written = notes.filter(note => note.surah === surah && note.from === ayah.number);
    const glowing = glow?.surah === surah && glow.ayah === ayah.number;
    const tool = (id: string, label: TranslationKey, Icon: typeof Play, onClick: (event: React.MouseEvent<HTMLButtonElement>) => void, more: { disabled?: boolean; on?: boolean } = {}) => <button type="button" data-verse-tool={id} disabled={more.disabled} aria-pressed={more.on} onClick={onClick} title={t(label)} aria-label={t(label)} className={`${icon} aria-pressed:text-primary-text`}><Icon className="size-4" /></button>;
    const wordPick = (item: Ayah['words'][number]): AyahPick => ({ ...pick, word: item.position, wordText: item.text });
    return <article key={ayah.number} data-verse={ayah.number} data-on={over === ayah.number ? '' : undefined} tabIndex={-1} aria-label={`${name} ${surah}:${ayah.number}`}
      onContextMenu={event => { event.preventDefault(); event.stopPropagation(); const at = Number((event.target as Element).closest('[data-quran-word]')?.getAttribute('data-quran-word')), item = ayah.words.find(entry => entry.position === at && !entry.marker); show(item ? wordPick(item) : pick, { x: event.clientX, y: event.clientY }); }}
      onKeyDown={event => { if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return; event.preventDefault(); event.stopPropagation(); const target = event.target as Element, rect = target.getBoundingClientRect(), item = ayah.words.find(entry => entry.position === Number(target.getAttribute('data-quran-word')) && !entry.marker); show(item ? wordPick(item) : pick, { x: rect.x + Math.min(rect.width / 2, 120), y: rect.y + Math.min(rect.height, 40) }); }}
      className={`group/ayah relative border-b border-subtle px-1 py-3 outline-none sm:px-3 ${isPlaying ? 'rounded-xl bg-here' : ''}`}>
      {glowing && <span key={glow.key} aria-hidden="true" data-quran-glow className="pointer-events-none absolute inset-0 rounded-xl bg-amber-400/25 animate-[quran-glow_1.9s_ease-out_forwards]" />}
      <div className="flex min-h-8 flex-wrap items-center gap-1">
        <span className="px-1 text-sm text-muted"><bdi dir="ltr">{number(surah)}:{number(ayah.number)}</bdi></span>
        {here.map(place => <Hint key={place.id} text={<bdi>{place.name || t('quranPlaceUnnamed')}</bdi>}>{events => <button type="button" {...events} data-verse-place={place.id} aria-label={`${t('quranMenuBookmark')}: ${place.name || t('quranPlaceUnnamed')}`} onClick={event => actions.place(pick, under(event))} className={icon}><Ribbon color={place.color} className="h-4 w-2.5" /></button>}</Hint>)}
        {written.length > 0 && <Hint text={<span className="block space-y-1.5">{written.slice(0, 4).map(note => <span key={note.key} dir="auto" className="line-clamp-3">{note.start}</span>)}</span>}>{events => <button type="button" {...events} data-verse-notes={written.length} aria-label={t('quranNotesHere', { count: number(written.length) })} onClick={event => onOpenNotes([...written], under(event))} className={`${icon} gap-0.5 !text-amber-700 dark:!text-amber-300`}>{written.every(note => note.kind === 'comment') ? <MessageSquare className="size-4" /> : <StickyNote className="size-4" />}{written.length > 1 && <span className="text-[11px] font-semibold">{number(written.length)}</span>}</button>}</Hint>}
        <div className={`flex flex-1 flex-wrap items-center gap-1 ${quiet}`} data-verse-tools>
          {tool('play', 'quranPlayVerse', Play, () => actions.recite?.(pick), { disabled: !actions.recite, on: isPlaying })}
          {tool('save', saved ? 'quranMenuSaved' : 'quranMenuSave', saved ? ListChecks : ListPlus, event => actions.lists(pick, under(event)), { on: saved })}
          {here.length === 0 && tool('place', 'quranMenuBookmark', Bookmark, event => actions.place(pick, under(event)))}
          {tool('note', 'quranTakeNote', NotebookPen, () => actions.note(pick))}
          <span className="flex-1" />
          {tool('copy', 'quranCopyAyah', Copy, () => void actions.copy(pick))}
        </div>
      </div>
      <div dir="rtl" lang="ar" className="mt-1 break-words text-start font-reading text-[1.7rem] leading-[2.4] sm:text-3xl sm:leading-[2.4]">
        {ayah.words.map((item, index) => {
          if (item.marker) return <span key={item.position}>{item.text} </span>;
          const own = { surah, ayah: ayah.number, word: item.position }, mark = marks.find(entry => wordInRange(own, entry.range)), next = ayah.words[index + 1];
          const joined = mark && next && !next.marker && wordInRange({ ...own, word: next.position }, mark.range);
          const noted = written.some(note => wordNoted(note, own));
          return <React.Fragment key={item.position}><span data-quran-word={item.position} data-word-noted={noted || undefined} role="button" tabIndex={0}
            onPointerEnter={event => { if (event.pointerType !== 'touch') word.show({ pick: wordPick(item), element: event.currentTarget }); }}
            onPointerLeave={word.release}
            onClick={() => { word.clear(); onOpen(wordPick(item)); }}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(wordPick(item)); } }}
            style={{ background: mark ? MARK[mark.color] : undefined }}
            className={`cursor-pointer ${mark ? '' : 'rounded-md'} hover:text-emerald-600 focus-visible:text-emerald-600 focus-visible:outline-2 focus-visible:outline-emerald-500 dark:hover:text-emerald-400 ${noted ? 'underline decoration-amber-700 decoration-dotted decoration-2 underline-offset-[.45em] dark:decoration-amber-300' : ''} ${showWords ? 'mx-1 inline-flex max-w-full flex-col items-center align-top' : ''} ${isPlaying && current?.activeWordIndex === item.position ? 'rounded-sm bg-citation/15 underline decoration-citation decoration-2 underline-offset-[.35em]' : ''}`}>
            <span>{item.text}</span>
            {showWords && item.meaning && <span dir="auto" className="max-w-40 break-words text-center font-sans text-xs leading-relaxed text-muted">{item.meaning}</span>}
            {showWords && item.transliteration && <span dir="ltr" className="font-sans text-xs leading-relaxed text-muted">{item.transliteration}</span>}
          </span>{joined ? <span style={{ background: MARK[mark.color] }}> </span> : ' '}</React.Fragment>;
        })}
      </div>
      {book && !(showWords && book.kind === 'meanings') && <QuranBookText book={book} script={selection.script} surah={surah} ayah={ayah} whole={expand} onWhole={onExpand} t={t} />}
      <div className={`mt-1 flex flex-wrap gap-1 ${quiet}`} data-verse-tabs>
        {tabs.map(([tab, label, Icon]) => <button key={tab} type="button" data-verse-tab={tab} onClick={() => onOpen(pick, tab)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs leading-relaxed text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-primary"><Icon className="size-3.5" aria-hidden="true" />{t(label)}</button>)}
      </div>
    </article>;
  };
  return <div className="relative h-full">
    <style>{'@keyframes quran-glow { 0%, 25% { opacity: 1; } 100% { opacity: 0; } }'}</style>
    <div ref={root} data-quran-verse-list data-auto-scroll={auto.state} onScroll={onScroll} {...auto.events} tabIndex={0} aria-label={name} className="h-full overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-4 outline-none [scrollbar-gutter:stable] sm:px-8"
      onFocus={event => { if (!(event.target as Element).closest('[data-verse]')) setOver(null); }}>
      <div className="mx-auto max-w-4xl">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface p-4">
          <div className="min-w-0"><h2 className="text-lg font-semibold leading-relaxed"><bdi>{number(surah)}</bdi> · {name}</h2><p className="text-xs leading-relaxed text-muted">{t('quranVerseCount', { count: number(count) })}</p></div>
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
            <button type="button" data-verse-listen disabled={!actions.recite} title={actions.recite ? undefined : t('quranAudioRecitationRequired')} onClick={() => actions.recite?.({ surah, ayah: 1 }, 'surah')} className={pill}><Play className="size-4" />{t('quranListen')}</button>
            <button type="button" data-auto-scroll-button aria-pressed={auto.on} onClick={auto.toggle} className={`${pill} aria-pressed:border-primary aria-pressed:text-primary-text`}>{auto.on ? <Pause className="size-4" /> : <ChevronsDown className="size-4" />}{t(auto.on ? 'quranAutoScrollStop' : 'quranAutoScroll')}</button>
            <button type="button" onClick={onIntro} className={pill}><Info className="size-4" />{t('quranSurahIntro')}</button>
            {selection.meanings && <button type="button" data-verse-words aria-pressed={showWords} onClick={() => onShowWords(!showWords)} className={`${pill} aria-pressed:border-primary aria-pressed:text-primary-text`}><Type className="size-4" />{t('quranWordByWord')}</button>}
            <QuranBookPicker books={books} value={book?.key ?? 'none'} none onChange={onBook} onMore={onMoreBooks} lang={lang} t={t} />
          </div>
        </header>
        {failed === key && <p role="alert" className="p-4 text-sm">{t('quranReaderError')}</p>}
        {!ready && failed !== key && <p role="status" className="p-8 text-center text-sm text-muted">{t('quranLoading')}</p>}
        {ready && (ready.ayahs[0]?.number ?? 1) > 1 && <button type="button" data-verses-previous onClick={() => void extend('previous')} className="mb-3 w-full cursor-pointer rounded-xl border border-subtle p-2 text-sm hover:bg-canvas">{t('quranVersesPrevious')}</button>}
        {ready?.basmala && <p dir="rtl" lang="ar" className="py-3 text-center font-reading text-2xl leading-[2.5]">{ready.basmala}</p>}
        {ready?.ayahs.map(verse)}
        {ready && ready.next !== null && <button type="button" onClick={() => void extend('next')} className="mt-3 w-full cursor-pointer rounded-xl border border-subtle p-2 text-sm hover:bg-canvas">{t('quranVersesNext')}</button>}
        {ready && ready.next === null && <nav aria-label={t('quranSurah')} className="my-6 flex flex-wrap justify-center gap-2 text-sm">
          {surah > 1 && <button type="button" onClick={() => onSurah(surah - 1)} className="cursor-pointer rounded-xl border border-subtle px-4 py-2 hover:bg-canvas">{t('quranSurahPrevious')}</button>}
          {surah < 114 && <button type="button" data-verse-next-surah onClick={() => onSurah(surah + 1)} className="cursor-pointer rounded-xl border border-subtle px-4 py-2 hover:bg-canvas">{t('quranSurahNext')}</button>}
        </nav>}
      </div>
    </div>
    {auto.on && <div data-auto-scroll-panel role="group" aria-label={t('quranAutoScroll')} className="absolute inset-x-0 bottom-3 z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-full border border-subtle bg-surface py-1 pe-1 ps-3 text-xs text-main shadow-lg">
      <span role="status" data-auto-scroll-message className="max-w-80 leading-relaxed text-muted">{auto.state === 'paused' ? t('quranAutoScrollPaused') : auto.state === 'following' ? t('quranAutoScrollFollows') : ''}</span>
      <button type="button" data-auto-scroll-slower disabled={speed <= QURAN_SCROLL.least} onClick={() => onSpeed(speed - QURAN_SCROLL.step)} title={t('quranAutoScrollSlower')} aria-label={t('quranAutoScrollSlower')} className={icon}><Minus className="size-4" /></button>
      <span className="min-w-6 text-center tabular-nums" aria-label={t('quranAutoScrollSpeed', { speed: number(speed / 10) })}>{number(speed / 10)}</span>
      <button type="button" data-auto-scroll-faster disabled={speed >= QURAN_SCROLL.most} onClick={() => onSpeed(speed + QURAN_SCROLL.step)} title={t('quranAutoScrollFaster')} aria-label={t('quranAutoScrollFaster')} className={icon}><Plus className="size-4" /></button>
      <button type="button" data-auto-scroll-stop onClick={auto.toggle} title={t('quranAutoScrollStop')} aria-label={t('quranAutoScrollStop')} className={icon}><Pause className="size-4" /></button>
    </div>}
    {open && <Menu portal anchor={open.at} items={menu(open.pick, open.at)} onClose={() => { setOpen(null); onMenu?.(false); }} />}
  </div>;
}
