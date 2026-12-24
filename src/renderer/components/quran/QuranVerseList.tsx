'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, BookmarkCheck, BookOpen, Copy, Info, Layers, Link2, MoreHorizontal, NotebookPen, Play, ScrollText, Shapes, Type } from 'lucide-react';
import type { QuranPassage } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { quranCopyText } from '../../utils/quran-reference-label';
import { formatPassageWithAnnotations } from '../../utils/share-with-annotations';
import { Menu } from '../ui/Menu';
import { QuranTranslationText } from './QuranTranslationText';
import { QuranBookPicker, QuranBookText } from './QuranBookText';
import type { QuranBook } from './quran-books';
import { QuranWordActions, useHoveredWord, verseQuickItems, type VerseActionHandlers } from './QuranWordActions';
import type { VerseReference, VerseTab, WordReference } from './quran-reading-mode';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type Ayah = QuranPassage['ayahs'][number];
type Props = {
  mode: 'verse' | 'translation';
  /** Where to scroll; a new object scrolls again. */
  at: VerseReference;
  selection: { script: string; translation: string; meanings: string; transliteration: string };
  /** The books that can stand under the ayahs, and the one that does. */
  books: readonly QuranBook[];
  book?: QuranBook;
  onBook: (key: string) => void;
  onMoreBooks: () => void;
  showWords: boolean;
  onShowWords: (show: boolean) => void;
  surahs: QuranPassage['surahs'];
  t: Translate;
  lang: 'ar' | 'en';
  audio?: { surah: number; ayah: number; isPlaying: boolean; activeWordIndex: number | null } | null;
  actions: VerseActionHandlers;
  onOpen: (reference: WordReference, tab?: VerseTab) => void;
  onVisible: (reference: VerseReference) => void;
  onSurah: (surah: number) => void;
  onIntro: () => void;
  onCopy: (text: string) => void;
};
const tabs: readonly [VerseTab, TranslationKey, typeof BookOpen][] = [
  ['tafsir', 'quranCatTafsir', BookOpen], ['meanings', 'quranCatMeanings', Type], ['grammar', 'quranCatMorphology', Shapes],
  ['topics', 'quranTopics', Layers], ['similar', 'quranSimilarAyahs', Link2], ['hadith', 'quranVerseHadith', ScrollText],
];
const icon = 'inline-flex items-center justify-center rounded-lg p-2 text-muted hover:bg-canvas hover:text-main disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-primary';
const pill = 'inline-flex items-center gap-1.5 rounded-full border border-subtle px-3 py-1.5 hover:bg-canvas disabled:opacity-50';

/** KEY-487: a surah verse by verse, or as a running translation, arranged as on quran.com. */
export function QuranVerseList({ mode, at, selection: chosen, books, book, onBook, onMoreBooks, showWords, onShowWords, surahs, t, lang, audio, actions, onOpen, onVisible, onSurah, onIntro, onCopy }: Props) {
  const { surah } = at;
  const translation = book?.kind === 'translation' ? book.source.id : '';
  const wordPack = book?.kind === 'meanings' ? book.source.id : chosen.meanings;
  const selection = useMemo(() => ({ ...chosen, translation, meanings: wordPack }), [chosen, translation, wordPack]);
  const [data, setData] = useState<{ key: string; ayahs: Ayah[]; next: number | null; basmala?: string; profile: 'hafs' | 'warsh' } | null>(null);
  const [failed, setFailed] = useState('');
  const busy = useRef(false);
  const [menu, setMenu] = useState<{ ayah: number; x: number; y: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const word = useHoveredWord();
  const key = JSON.stringify([surah, selection.script, selection.translation, selection.meanings, selection.transliteration]);
  const keyRef = useRef(key);
  useEffect(() => { keyRef.current = key; });
  const count = surahs.find(item => item.number === surah)?.count ?? 0;
  const number = (value: number) => new Intl.NumberFormat(lang, { useGrouping: false }).format(value);
  const read = useCallback(async (from: number) => {
    const result = await window.electronAPI.quran.read({ script: selection.script, surah, from, translation: selection.translation || undefined, meanings: selection.meanings || undefined, transliteration: selection.transliteration || undefined });
    if (!result.ok) throw new Error(result.error);
    return result.data;
  }, [surah, selection.script, selection.translation, selection.meanings, selection.transliteration]);
  const ready = data?.key === key ? data : null;
  // Loads around the verse asked for; verses already on screen are kept.
  const needed = !ready?.ayahs.some(ayah => ayah.number === at.ayah);
  useEffect(() => {
    if (!needed || !selection.script) return;
    let alive = true;
    void read(Math.max(1, at.ayah - 2)).then(passage => {
      if (!alive) return;
      setData({ key, ayahs: passage.ayahs, next: passage.next, basmala: passage.basmala, profile: passage.profile });
      setFailed('');
    }).catch(() => { if (alive) setFailed(key); });
    return () => { alive = false; };
  }, [needed, read, at.ayah, key, selection.script]);
  const extend = useCallback(async (direction: 'next' | 'previous') => {
    if (busy.current || !data || data.key !== key) return;
    const first = data.ayahs[0]?.number ?? 1;
    const from = direction === 'next' ? data.next : first > 1 ? Math.max(1, first - 20) : null;
    if (from === null) return;
    busy.current = true;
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
    } catch { setFailed(key); } finally { busy.current = false; }
  }, [data, key, read]);
  // Scroll to the verse asked for, once it is loaded.
  const scrolled = useRef<VerseReference | null>(null);
  useEffect(() => {
    if (!ready || scrolled.current === at) return;
    const element = root.current?.querySelector(`[data-verse="${at.ayah}"]`);
    if (!element) return;
    scrolled.current = at;
    if (at.ayah === 1) root.current?.scrollTo?.({ top: 0 });
    else element.scrollIntoView?.({ block: 'start' });
  }, [ready, at]);
  // Follow the recitation.
  const current = audio?.surah === surah ? audio : null;
  const playing = current?.isPlaying ? current.ayah : null;
  useEffect(() => {
    if (playing) root.current?.querySelector(`[data-verse="${playing}"]`)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [playing]);
  const onScroll = () => {
    const container = root.current;
    if (!container || !ready) return;
    const top = container.getBoundingClientRect().top + 24;
    for (const element of container.querySelectorAll<HTMLElement>('[data-verse]')) {
      if (element.getBoundingClientRect().bottom > top) { onVisible({ surah, ayah: Number(element.dataset.verse) }); break; }
    }
    if (container.scrollHeight - container.scrollTop - container.clientHeight < 800) void extend('next');
  };
  const entry = surahs.find(item => item.number === surah);
  const name = (lang === 'ar' ? entry?.arabic : entry?.name) || t('quranSurahNumber', { number: surah });
  const translationLang = book?.source.language;
  const translationDir = translationLang === 'ar' ? 'rtl' : translationLang === 'en' ? 'ltr' : 'auto';
  const profile = ready?.profile ?? 'hafs';
  const copy = (ayah: Ayah) => {
    const plain = ayah.words.filter(item => !item.marker).map(item => item.text).join(' ');
    const text = quranCopyText(plain + (ayah.translation ? `\n\n${ayah.translation.text}` : ''), { surah, ayah: ayah.number }, lang);
    void formatPassageWithAnnotations(text, { target: `quran:${profile}:${surah}:${ayah.number}` }, lang, t).then(onCopy);
  };
  const verse = (ayah: Ayah) => {
    const reference = { surah, ayah: ayah.number, word: 1 };
    const isPlaying = playing === ayah.number;
    const saved = actions.isBookmarked(reference);
    return <article key={ayah.number} data-verse={ayah.number} aria-label={`${name} ${surah}:${ayah.number}`} className={`border-b border-subtle px-1 py-4 sm:px-3 ${isPlaying ? 'rounded-xl bg-emerald-500/5' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <span className="px-1 text-sm text-muted"><bdi dir="ltr">{number(surah)}:{number(ayah.number)}</bdi></span>
          <button type="button" data-verse-play={ayah.number} disabled={!actions.play} onClick={() => actions.play?.(reference)} title={t('quranPlayVerse')} aria-label={t('quranPlayVerse')} className={icon}><Play className={`size-4 ${isPlaying ? 'text-emerald-600' : ''}`} /></button>
          <button type="button" data-verse-save={ayah.number} disabled={saved} onClick={() => actions.bookmark(reference)} title={t(saved ? 'quranVerseSaved' : 'quranSaveVerse')} aria-label={t(saved ? 'quranVerseSaved' : 'quranSaveVerse')} className={icon}>{saved ? <BookmarkCheck className="size-4 text-amber-600" /> : <Bookmark className="size-4" />}</button>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => copy(ayah)} title={t('quranCopyAyah')} aria-label={t('quranCopyAyah')} className={icon}><Copy className="size-4" /></button>
          <button type="button" onClick={() => actions.note(reference)} title={t('quranTakeNote')} aria-label={t('quranTakeNote')} className={icon}><NotebookPen className="size-4" /></button>
          <button type="button" data-verse-menu={ayah.number} aria-haspopup="menu" onClick={event => { const r = event.currentTarget.getBoundingClientRect(); setMenu({ ayah: ayah.number, x: lang === 'ar' ? r.right : r.left, y: r.bottom + 4 }); }} title={t('quranVerseActions')} aria-label={t('quranVerseActions')} className={icon}><MoreHorizontal className="size-4" /></button>
        </div>
      </div>
      <div dir="rtl" lang="ar" className="mt-2 break-words text-start font-reading text-[1.7rem] leading-[2.4] sm:text-3xl sm:leading-[2.4]">
        {ayah.words.map(item => item.marker ? <span key={item.position}>{item.text} </span> : <React.Fragment key={item.position}><span data-quran-word={item.position} role="button" tabIndex={0}
          onPointerEnter={event => { if (event.pointerType !== 'touch') word.show({ reference: { ...reference, word: item.position }, element: event.currentTarget, text: item.text, meaning: showWords ? undefined : item.meaning }); }}
          onPointerLeave={word.release}
          onClick={() => { word.clear(); onOpen({ ...reference, word: item.position }); }}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen({ ...reference, word: item.position }); } }}
          className={`cursor-pointer rounded-md hover:text-emerald-600 focus-visible:text-emerald-600 focus-visible:outline-2 focus-visible:outline-emerald-500 dark:hover:text-emerald-400 ${showWords ? 'mx-1 inline-flex max-w-full flex-col items-center align-top' : ''} ${isPlaying && current?.activeWordIndex === item.position ? 'text-amber-600 dark:text-amber-400' : word.hovered?.reference.ayah === ayah.number && word.hovered.reference.word === item.position ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>
          <span>{item.text}</span>
          {showWords && item.meaning && <span dir="auto" className="max-w-40 break-words text-center font-sans text-xs leading-relaxed text-muted">{item.meaning}</span>}
          {showWords && item.transliteration && <span dir="ltr" className="font-sans text-xs leading-relaxed text-muted">{item.transliteration}</span>}
        </span>{' '}</React.Fragment>)}
      </div>
      {book && !(showWords && book.kind === 'meanings') && <QuranBookText book={book} script={selection.script} surah={surah} ayah={ayah} t={t} />}
      <div className="mt-3 flex flex-wrap gap-1">
        {tabs.map(([tab, label, Icon]) => <button key={tab} type="button" data-verse-tab={tab} onClick={() => onOpen(reference, tab)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs leading-relaxed text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-primary"><Icon className="size-4 shrink-0" aria-hidden="true" />{t(label)}</button>)}
      </div>
    </article>;
  };
  return <div ref={root} data-quran-verse-list={mode} onScroll={onScroll} tabIndex={0} aria-label={name} className="h-full overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-4 outline-none [scrollbar-gutter:stable] sm:px-8">
    <div className="mx-auto max-w-4xl">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface p-4">
        <div className="min-w-0"><h2 className="text-lg font-semibold leading-relaxed"><bdi>{number(surah)}</bdi> · {name}</h2><p className="text-xs leading-relaxed text-muted">{t('quranVerseCount', { count: number(count) })}</p></div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
          <button type="button" disabled={!actions.play} title={actions.play ? undefined : t('quranAudioRecitationRequired')} onClick={() => actions.play?.({ surah, ayah: 1, word: 1 })} className={pill}><Play className="size-4" />{t('quranListen')}</button>
          <button type="button" onClick={onIntro} className={pill}><Info className="size-4" />{t('quranSurahIntro')}</button>
          {mode === 'verse' && selection.meanings && <button type="button" data-verse-words aria-pressed={showWords} onClick={() => onShowWords(!showWords)} className={`${pill} aria-pressed:border-primary aria-pressed:text-primary-text`}><Type className="size-4" />{t('quranWordByWord')}</button>}
          <QuranBookPicker books={books} value={book?.key ?? 'none'} none={mode === 'verse'} onChange={onBook} onMore={onMoreBooks} lang={lang} t={t} />
        </div>
      </header>
      {failed === key && <p role="alert" className="p-4 text-sm">{t('quranReaderError')}</p>}
      {!ready && failed !== key && <p role="status" className="p-8 text-center text-sm text-muted">{t('quranLoading')}</p>}
      {ready && (ready.ayahs[0]?.number ?? 1) > 1 && <button type="button" data-verses-previous onClick={() => void extend('previous')} className="mb-3 w-full rounded-xl border border-subtle p-2 text-sm hover:bg-canvas">{t('quranVersesPrevious')}</button>}
      {ready?.basmala && <p dir="rtl" lang="ar" className="py-3 text-center font-reading text-2xl leading-[2.5]">{ready.basmala}</p>}
      {mode === 'translation' && ready && !book && <p className="p-8 text-center text-sm leading-loose text-muted">{t(profile === 'warsh' ? 'quranCompatibleStudyUnavailable' : 'quranBookNeeded')}</p>}
      {mode === 'translation' && book && book.kind !== 'translation' && ready?.ayahs.map(ayah => <article key={ayah.number} data-verse={ayah.number} aria-label={`${name} ${surah}:${ayah.number}`} className="border-b border-subtle px-1 py-5 sm:px-3">
        <button type="button" onClick={() => onOpen({ surah, ayah: ayah.number, word: 1 })} dir="rtl" lang="ar" className="block w-full cursor-pointer rounded-lg text-start font-reading text-xl leading-[2.3] text-muted hover:text-main focus-visible:outline-2 focus-visible:outline-focus">{ayah.words.map(item => item.text).join(' ')}</button>
        <QuranBookText book={book} script={selection.script} surah={surah} ayah={ayah} whole t={t} />
      </article>)}
      {mode === 'translation' && ready && selection.translation && <div lang={translationLang} dir={translationDir} className="space-y-3 text-start text-lg leading-[2.1]">
        {ready.ayahs.map(ayah => <section key={ayah.number} data-verse={ayah.number} className={`rounded-xl px-2 py-1 ${playing === ayah.number ? 'bg-emerald-500/10' : 'hover:bg-surface'}`}>
          <button type="button" data-verse-open={ayah.number} onClick={() => onOpen({ surah, ayah: ayah.number, word: 1 })} title={t('quranVerseMore')} aria-label={`${t('quranVerseMore')} ${surah}:${ayah.number}`} className="me-2 inline-flex rounded-full border border-subtle px-2 text-xs leading-relaxed text-muted hover:text-main"><bdi>{number(ayah.number)}</bdi></button>
          {ayah.translation ? <div className="inline [&>p]:inline"><QuranTranslationText translation={ayah.translation} t={t} /></div> : <span className="text-sm text-muted">{t('quranWordUnavailable')}</span>}
        </section>)}
      </div>}
      {mode === 'verse' && ready?.ayahs.map(verse)}
      {ready && ready.next !== null && <button type="button" onClick={() => void extend('next')} className="mt-3 w-full rounded-xl border border-subtle p-2 text-sm hover:bg-canvas">{t('quranVersesNext')}</button>}
      {ready && ready.next === null && <nav aria-label={t('quranSurah')} className="my-6 flex flex-wrap justify-center gap-2 text-sm">
        {surah > 1 && <button type="button" onClick={() => onSurah(surah - 1)} className="rounded-xl border border-subtle px-4 py-2 hover:bg-canvas">{t('quranSurahPrevious')}</button>}
        {surah < 114 && <button type="button" data-verse-next-surah onClick={() => onSurah(surah + 1)} className="rounded-xl border border-subtle px-4 py-2 hover:bg-canvas">{t('quranSurahNext')}</button>}
      </nav>}
    </div>
    <QuranWordActions {...word} actions={actions} t={t} />
    {menu && <Menu portal anchor={{ x: menu.x, y: menu.y }} items={verseQuickItems({ surah, ayah: menu.ayah, word: 1 }, actions, t)} onClose={() => setMenu(null)} />}
  </div>;
}
