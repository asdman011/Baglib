'use client';

import { quranResourceName } from '../../../shared/quran-resource-names';
import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, BookOpen, ChevronLeft, ChevronRight, Columns2, Copy, GripVertical, ListChecks, ListPlus, NotebookPen, Play, X } from 'lucide-react';
import type { QuranAyah, QuranCommentary, QuranPassage, QuranReaderSource, QuranTopic } from '../../../shared/types/quran';
import type { SunnahSearchHit } from '../../../shared/types/sunnah';
import type { TranslationKey } from '../../translations';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { createQuranAyahPayload, writeSourceDrag } from '../../../shared/manuscript-transfer';
import { ayahOpening, standsInRow, type AyahOpening } from '../../../shared/ayah-in-hadith';
import { excerpt } from '../../../shared/phrase-search';
import { PersonalCommentary } from '../knowledge/PersonalCommentary';
import { collectionKeys } from '../../utils/sunnah-collections';
import { QuranOnlineTab } from './QuranOnline';
import { QuranRichText } from './QuranRichText';
import { QuranTranslationText } from './QuranTranslationText';
import { StudyContent } from './QuranStudyContent';
import { QuranTafsirCompare } from './QuranTafsirCompare';
import { QuranTopicDrawer } from './QuranTopicDrawer';
import type { AyahActions, AyahPick } from './quran-ayah-menu';
import { adjacentVerse, type VerseReference, type VerseTab, type WordReference } from './quran-reading-mode';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type StudyTool = 'meanings' | 'transliteration' | 'morphology' | 'topics' | 'themes' | 'similar' | 'mutashabihat';
/** QRN-03: five names that always fit; what belongs together stands one step below. quran.ai is "More…" beside the books. */
export const VERSE_GROUPS: readonly { label: TranslationKey; parts: readonly [VerseTab, TranslationKey][]; more?: VerseTab }[] = [
  { label: 'quranPartTafsir', parts: [['tafsir', 'quranCatTafsir']], more: 'online' },
  { label: 'quranPartTranslation', parts: [['translations', 'quranCatTranslation']] },
  { label: 'quranPartWords', parts: [['meanings', 'quranCatMeanings'], ['grammar', 'quranCatMorphology']] },
  { label: 'quranPartRelated', parts: [['topics', 'quranTopics'], ['similar', 'quranCatSimilar'], ['hadith', 'quranVerseHadith']] },
  { label: 'quranPartNotes', parts: [['notes', 'navNotesLog']] },
];
export const verseGroupOf = (tab: VerseTab) => VERSE_GROUPS.find(group => group.more === tab || group.parts.some(([id]) => id === tab)) ?? VERSE_GROUPS[0];
const chip = 'cursor-pointer rounded-full border border-subtle px-3 py-1 text-xs leading-relaxed hover:bg-canvas aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary-text focus-visible:outline-2 focus-visible:outline-primary';
const button = 'inline-flex items-center justify-center rounded-lg p-2 text-muted hover:bg-canvas hover:text-main disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-primary';
const pick = 'min-w-0 rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-sm';

const uiLanguage = () => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'ar');

function TafsirTab({ script, sources, profile, preferred, reference, more, t }: { more: React.ReactNode; script: string; profile: 'hafs' | 'warsh'; sources: QuranReaderSource[]; preferred: string; reference: VerseReference; t: Translate }) {
  const [chosen, setChosen] = useState('');
  const id = sources.some(source => source.id === chosen) ? chosen : sources.some(source => source.id === preferred) ? preferred : sources[0]?.id ?? '';
  const key = JSON.stringify([script, id, reference.surah, reference.ayah]);
  const [result, setResult] = useState<{ key: string; value: QuranCommentary | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    void window.electronAPI.quran.commentary({ script, pack: id, surah: reference.surah, ayah: reference.ayah })
      .then(value => { if (alive) setResult({ key, value: value.ok ? value.data : null }); })
      .catch(() => { if (alive) setResult({ key, value: null }); });
    return () => { alive = false; };
  }, [key, id, script, reference.surah, reference.ayah]);
  if (!id) return <><div className="mb-4 flex">{more}</div><p className="text-sm text-muted">{t(profile === 'warsh' ? 'quranCompatibleStudyUnavailable' : 'quranWordPackNotInstalled')}</p></>;
  const commentary = result?.key === key ? result.value : undefined;
  return <>
    <div role="group" aria-label={t('quranTafsirChoice')} className="mb-4 flex flex-wrap gap-2">{sources.map(source => <button key={source.id} type="button" aria-pressed={source.id === id} data-verse-tafsir={source.id} onClick={() => setChosen(source.id)} className="rounded-full border border-subtle px-3 py-1 text-xs leading-relaxed aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary-text"><bdi>{quranResourceName(source, uiLanguage())}</bdi></button>)}{more}</div>
    {commentary === undefined ? <p role="status" className="text-sm">{t('quranLoading')}</p> : commentary === null ? <p className="text-sm text-muted">{t('quranNoTafsir')}</p>
      : <div dir="auto" className="space-y-3 break-words font-reading text-xl leading-[2.2]">{commentary.from !== commentary.to && <p dir="ltr" className="font-sans text-xs text-muted">{commentary.from}–{commentary.to}</p>}<QuranRichText nodes={commentary.nodes} /></div>}
  </>;
}

function TranslationsTab({ script, sources, profile, reference, t }: { script: string; profile: 'hafs' | 'warsh'; sources: QuranReaderSource[]; reference: VerseReference; t: Translate }) {
  const key = JSON.stringify([script, sources.map(source => source.id), reference.surah, reference.ayah]);
  const [result, setResult] = useState<{ key: string; values: Record<string, QuranAyah['translation']> } | null>(null);
  useEffect(() => {
    let alive = true;
    void Promise.all(sources.map(async source => {
      const passage = await window.electronAPI.quran.read({ script, surah: reference.surah, from: reference.ayah, translation: source.id }).catch(() => null);
      return [source.id, passage?.ok ? passage.data.ayahs.find(ayah => ayah.number === reference.ayah)?.translation : undefined] as const;
    })).then(values => { if (alive) setResult({ key, values: Object.fromEntries(values) }); });
    return () => { alive = false; };
    // `key` covers the sources and the verse.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!sources.length) return <p className="text-sm text-muted">{t(profile === 'warsh' ? 'quranCompatibleStudyUnavailable' : 'quranWordPackNotInstalled')}</p>;
  if (result?.key !== key) return <p role="status" className="text-sm">{t('quranLoading')}</p>;
  return <div className="space-y-4">{sources.map(source => {
    const translation = result.values[source.id];
    return <section key={source.id}><h3 className="text-xs text-muted"><bdi>{quranResourceName(source, uiLanguage())}</bdi></h3><div dir="auto" lang={source.language} className="text-base leading-loose">{translation ? <QuranTranslationText translation={translation} t={t} /> : <p className="text-sm text-muted">{t('quranWordUnavailable')}</p>}</div></section>;
  })}</div>;
}

/** The hadith around the words of the ayah, with those words marked. */
function QuotedWords({ text, spellings }: { text: string; spellings: string[] }) {
  const at = standsInRow(text, spellings);
  if (!at) return <>{text.slice(0, 260)}</>;
  const shown = excerpt(text, at.from, at.to);
  return <>{shown.text.slice(0, shown.from)}<mark data-ayah-words className="rounded bg-primary/15 px-0.5 text-inherit">{shown.text.slice(shown.from, shown.to)}</mark>{shown.text.slice(shown.to)}</>;
}

const HADITH_PAGE_SIZE = 20;

/** Hadiths whose text has the verse's opening words one after another: a text match, and labelled as one. */
function HadithTab({ script, layout, reference, t }: { script: string; layout?: string; reference: VerseReference; t: Translate }) {
  const { linkHandlers } = useOpenStudyLink();
  const query = JSON.stringify([script, layout, reference.surah, reference.ayah]);
  const [result, setResult] = useState<{ query: string; hits: SunnahSearchHit[] | null; opening: AyahOpening | null; hasMore: boolean; loadingMore: boolean; moreFailed: boolean } | null>(null);
  const queryRef = useRef(query);
  useEffect(() => { queryRef.current = query; }, [query]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      // Hadith books use ordinary spelling, so search with the imla'i text, not the Uthmani one.
      const details = await window.electronAPI.quran.inspectAyah({ script, layout, surah: reference.surah, ayah: reference.ayah }).catch(() => null);
      // A reading without it (Warsh) is looked for in the ordinary spellings its own spelling can stand for.
      const opening = details?.ok ? ayahOpening(details.data.imlaey || details.data.canonical) : null;
      const found = opening ? await window.electronAPI.sunnah?.search?.({ inRow: opening.spellings, limit: HADITH_PAGE_SIZE + 1, offset: 0 }).catch(() => null) : null;
      if (alive) {
        const rows = found?.ok ? found.data : null;
        setResult({
          query,
          hits: rows ? rows.slice(0, HADITH_PAGE_SIZE) : null,
          opening,
          hasMore: rows ? rows.length > HADITH_PAGE_SIZE : false,
          loadingMore: false,
          moreFailed: false,
        });
      }
    })();
    return () => { alive = false; };
  }, [query, script, layout, reference.surah, reference.ayah]);
  const loadMore = async () => {
    if (!result || result.query !== query || !result.hits || !result.opening || !result.hasMore || result.loadingMore) return;
    const offset = result.hits.length;
    const spellings = result.opening.spellings;
    setResult(current => current && current.query === query ? { ...current, loadingMore: true, moreFailed: false } : current);
    const found = await window.electronAPI.sunnah?.search?.({ inRow: spellings, limit: HADITH_PAGE_SIZE + 1, offset }).catch(() => null);
    if (queryRef.current !== query) return;
    if (!found?.ok) {
      setResult(current => current && current.query === query ? { ...current, loadingMore: false, moreFailed: true } : current);
      return;
    }
    const nextRows = found.data.slice(0, HADITH_PAGE_SIZE);
    setResult(current => current && current.query === query ? {
      ...current,
      hits: [...(current.hits ?? []), ...nextRows],
      hasMore: found.data.length > HADITH_PAGE_SIZE,
      loadingMore: false,
      moreFailed: false,
    } : current);
  };
  if (result?.query !== query) return <p role="status" className="text-sm">{t('quranLoading')}</p>;
  if (!result.hits) return <p role="alert" className="text-sm">{t('sunnahResearchError')}</p>;
  return <>
    {result.hits.length > 0 && <p data-ayah-hadith-note className="mb-3 text-xs leading-relaxed text-muted">{t(result.opening?.words === 1 ? 'quranVerseHadithNoteWord' : result.opening?.whole ? 'quranVerseHadithNoteWhole' : 'quranVerseHadithNote')}</p>}
    {result.hits.length ? <>
      <ul>{result.hits.map(hit => <li key={`${hit.chapter.collection}:${hit.hadith.id}`}><button type="button" className="block w-full border-b border-subtle py-2 text-start hover:bg-canvas" {...linkHandlers(`sunnah:${hit.chapter.collection}:${hit.chapter.number}:${hit.hadith.id}`)}><span className="block text-xs text-muted">{t(collectionKeys[hit.chapter.collection])} · {t('sunnahHadithNumber', { number: hit.hadith.number })}</span><span dir="rtl" lang="ar" className="block font-reading text-lg leading-loose"><QuotedWords text={hit.hadith.text.ar.matn || hit.hadith.text.ar.full} spellings={result.opening?.spellings ?? []} /></span></button></li>)}</ul>
      {result.moreFailed && <p role="alert" className="mt-2 text-xs text-muted">{t('sunnahResearchError')}</p>}
      {result.hasMore && <div className="mt-3 flex justify-center"><button type="button" data-ayah-hadith-more disabled={result.loadingMore} onClick={() => void loadMore()} className="cursor-pointer rounded-lg border border-subtle px-3 py-1.5 text-xs hover:bg-canvas disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary">{result.loadingMore ? t('quranLoading') : t('sunnahMore')}</button></div>}
    </> : <p role="status" data-ayah-hadith-none className="text-sm leading-relaxed">{t(result.opening?.whole ? 'quranVerseHadithNoneWhole' : 'quranVerseHadithNone')}</p>}
  </>;
}

/** KEY-487: everything about one verse in one window, arranged as quran.com's verse window. */
export function QuranVerseWindow({ reference, tab, onTab, onReference, onClose, selection, metadata, sources, profile, surahs, actions, onGoTo, t, lang, dir }: {
  reference: WordReference; tab: VerseTab; onTab: (tab: VerseTab) => void; onReference: (reference: WordReference) => void; onClose: () => void;
  selection: { script: string; translation: string; tafsir: string; transliteration: string; meanings: string; ayahTransliteration: string };
  metadata: { topics?: string; themes?: string; derived: boolean };
  sources: QuranReaderSource[]; profile: 'hafs' | 'warsh'; surahs: QuranPassage['surahs'];
  actions: AyahActions; onGoTo: (reference: VerseReference) => void;
  t: Translate; lang: 'ar' | 'en'; dir: 'rtl' | 'ltr';
}) {
  const [comparing, setComparing] = useState(false);
  const [topics, setTopics] = useState<{ topics: QuranTopic[]; active: QuranTopic | null } | null>(null);
  const panel = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  // The page stays in use beside it: the window takes the focus once, and Escape in it closes it and gives it back.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    return () => { if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);
  const body = useRef<HTMLDivElement>(null);
  const key = JSON.stringify([selection.script, selection.translation, selection.meanings, selection.transliteration, reference.surah, reference.ayah]);
  const [loaded, setLoaded] = useState<{ key: string; ayah: QuranAyah | null } | null>(null);
  useEffect(() => {
    let alive = true;
    void window.electronAPI.quran.read({ script: selection.script, surah: reference.surah, from: reference.ayah, translation: selection.translation || undefined, meanings: selection.meanings || undefined, transliteration: selection.transliteration || undefined })
      .then(result => { if (alive) setLoaded({ key, ayah: result.ok ? result.data.ayahs.find(ayah => ayah.number === reference.ayah) ?? null : null }); })
      .catch(() => { if (alive) setLoaded({ key, ayah: null }); });
    return () => { alive = false; };
  }, [key, selection.script, selection.translation, selection.meanings, selection.transliteration, reference.surah, reference.ayah]);
  useEffect(() => { body.current?.scrollTo?.({ top: 0 }); }, [reference.surah, reference.ayah]);
  const ayah = loaded?.key === key ? loaded.ayah : undefined;
  const words = ayah?.words.filter(word => !word.marker) ?? [];
  const index = Math.max(0, words.findIndex(word => word.position === reference.word));
  const word = words[index];
  const text = words.map(item => item.text).join(' ');
  const entry = surahs.find(surah => surah.number === reference.surah);
  const surahName = (surah: QuranPassage['surahs'][number]) => (lang === 'ar' ? surah.arabic : surah.name) || t('quranSurahNumber', { number: surah.number });
  const surahOf = (value: number) => { const found = surahs.find(surah => surah.number === value); return found ? surahName(found) : t('quranSurahNumber', { number: value }); };
  const number = (value: number) => new Intl.NumberFormat(lang, { useGrouping: false }).format(value);
  const go = (target: VerseReference | null) => { if (target) onReference({ surah: target.surah, ayah: target.ayah, word: 1 }); };
  const previous = adjacentVerse(reference, -1, surahs);
  const next = adjacentVerse(reference, 1, surahs);
  const tafsirs = sources.filter(source => source.kind === 'tafsir' && source.profile === profile);
  const translations = sources.filter(source => source.kind === 'translation' && source.profile === profile);
  const here: AyahPick = { surah: reference.surah, ayah: reference.ayah, text: text || undefined };
  const saved = actions.isSaved(here);
  const under = (event: React.MouseEvent<HTMLElement>) => { const box = event.currentTarget.getBoundingClientRect(); return { x: dir === 'rtl' ? box.right : box.left, y: box.bottom + 4 }; };
  const page = React.useMemo(() => ({ profile, pageNumber: 0, words: [] }), [profile]);
  const verse = React.useMemo(() => ({ surah: reference.surah, ayah: reference.ayah }), [reference.surah, reference.ayah]);
  const study = (tool: StudyTool, label: TranslationKey) => <section key={tool} className="mb-4"><h3 className="text-sm font-semibold">{t(label)}</h3><StudyContent tool={tool} reference={verse} page={page} selection={selection} metadata={metadata} t={t} lang={lang} surahName={surahOf} onNavigateAyah={go} /></section>;
  const group = verseGroupOf(tab);
  const online = <button type="button" data-verse-window-tab="online" aria-pressed={tab === 'online'} title={t('quranOnlineTab')} onClick={() => onTab('online')} className={chip}>{t('quranPartMore')}</button>;
  const compare = comparing && tab === 'tafsir' && tafsirs.length > 1;
  return <>
    <aside ref={panel} dir={dir} data-quran-verse-window={`${reference.surah}:${reference.ayah}`} aria-label={`${t('quranVerseWindow')} ${reference.surah}:${reference.ayah}`} tabIndex={-1} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close.current(); } }}
      className={`flex shrink-0 flex-col overflow-hidden border-s border-subtle bg-surface text-main outline-none max-lg:absolute max-lg:inset-y-0 max-lg:end-0 max-lg:z-30 max-lg:shadow-2xl ${compare ? 'w-[min(56rem,65%)] max-lg:w-full' : 'w-[26rem] max-w-full'}`}>
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-subtle p-3">
        <select data-verse-window-surah aria-label={t('quranSurah')} value={reference.surah} onChange={event => go({ surah: Number(event.target.value), ayah: 1 })} className={`${pick} max-w-44 max-sm:max-w-28`}>{surahs.map(surah => <option key={surah.number} value={surah.number}>{number(surah.number)} · {surahName(surah)}</option>)}</select>
        <select data-verse-window-ayah aria-label={t('quranVerse')} value={reference.ayah} onChange={event => go({ surah: reference.surah, ayah: Number(event.target.value) })} className={pick}>{Array.from({ length: entry?.count ?? reference.ayah }, (_, i) => <option key={i + 1} value={i + 1}>{number(i + 1)}</option>)}</select>
        <button type="button" data-verse-window-previous disabled={!previous} onClick={() => go(previous)} title={t('quranAudioPrev')} aria-label={t('quranAudioPrev')} className={button}><ChevronLeft className="size-4 rtl:rotate-180" /></button>
        <button type="button" data-verse-window-next disabled={!next} onClick={() => go(next)} title={t('quranAudioNext')} aria-label={t('quranAudioNext')} className={button}><ChevronRight className="size-4 rtl:rotate-180" /></button>
        <button type="button" onClick={() => onGoTo(verse)} title={t('quranShowInReader')} aria-label={t('quranShowInReader')} className={button}><BookOpen className="size-4" /></button>
        <button type="button" data-verse-window-close onClick={onClose} title={t('quranClosePanel')} aria-label={t('quranClosePanel')} className={`${button} ms-auto`}><X className="size-5" /></button>
      </header>
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain break-words p-3 [scrollbar-gutter:stable] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {ayah && <button type="button" draggable data-source-drag-handle="ayah" title={t('dragToManuscript')} aria-label={t('dragToManuscript')} onDragStart={event => writeSourceDrag(event.dataTransfer, createQuranAyahPayload({ profile, surah: reference.surah, ayah: reference.ayah, surahName: entry ? surahName(entry) : undefined, text }))} className={`${button} cursor-grab active:cursor-grabbing`}><GripVertical className="size-4" /></button>}
            <span className="px-1 text-sm text-muted"><bdi dir="ltr">{number(reference.surah)}:{number(reference.ayah)}</bdi></span>
            <button type="button" disabled={!actions.recite} title={t(actions.recite ? 'quranPlayVerse' : 'quranAudioRecitationRequired')} aria-label={t('quranPlayVerse')} onClick={() => actions.recite?.(here)} className={button}><Play className="size-4" /></button>
            <button type="button" aria-pressed={saved} title={t(saved ? 'quranMenuSaved' : 'quranMenuSave')} aria-label={t(saved ? 'quranMenuSaved' : 'quranMenuSave')} onClick={event => actions.lists(here, under(event))} className={`${button} aria-pressed:text-primary-text`}>{saved ? <ListChecks className="size-4" /> : <ListPlus className="size-4" />}</button>
            <button type="button" title={t('quranMenuBookmark')} aria-label={t('quranMenuBookmark')} onClick={event => actions.place(here, under(event))} className={button}><Bookmark className="size-4" /></button>
            <button type="button" onClick={() => actions.note(here)} title={t('quranTakeNote')} aria-label={t('quranTakeNote')} className={button}><NotebookPen className="size-4" /></button>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" disabled={!ayah} onClick={() => void actions.copy(here)} title={t('quranCopyAyah')} aria-label={t('quranCopyAyah')} className={button}><Copy className="size-4" /></button>
          </div>
        </div>
        {ayah === undefined ? <p role="status" className="p-6 text-center text-sm">{t('quranLoading')}</p> : ayah === null ? <p role="alert" className="p-6 text-center text-sm">{t('quranReaderError')}</p> : <>
          {(tab === 'meanings' || tab === 'grammar') && word && (word.meaning || word.transliteration) && <div data-verse-word-strip className="mt-2 flex items-center gap-2 rounded-xl bg-canvas p-2 text-sm">
            <button type="button" disabled={index === 0} onClick={() => onReference({ ...reference, word: words[index - 1].position })} title={t('quranPreviousWord')} aria-label={t('quranPreviousWord')} className={button}><ChevronLeft className="size-4 rtl:rotate-180" /></button>
            <div className="min-w-0 flex-1 leading-relaxed">
              {word.meaning && <p><span className="text-muted">{t('quranWordMeaning')}: </span><bdi>{word.meaning}</bdi></p>}
              {word.transliteration && <p><span className="text-muted">{t('quranCatTransliteration')}: </span><bdi>{word.transliteration}</bdi></p>}
            </div>
            <button type="button" data-verse-next-word disabled={index === words.length - 1} onClick={() => onReference({ ...reference, word: words[index + 1].position })} title={t('quranNextWord')} aria-label={t('quranNextWord')} className={button}><ChevronRight className="size-4 rtl:rotate-180" /></button>
          </div>}
          <p dir="rtl" lang="ar" className="mt-3 select-text text-start font-reading text-xl leading-[2.2]">{ayah.words.map(item => item.marker ? <span key={item.position}>{item.text}</span> : <React.Fragment key={item.position}><span role="button" tabIndex={0} data-verse-window-word={item.position} aria-pressed={item.position === word?.position} onClick={() => onReference({ ...reference, word: item.position })} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onReference({ ...reference, word: item.position }); } }} className={`cursor-pointer rounded-md hover:text-emerald-600 focus-visible:outline-2 focus-visible:outline-emerald-500 ${item.position === word?.position ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>{item.text}</span>{' '}</React.Fragment>)}</p>
        </>}
        <div role="tablist" aria-label={t('quranVerseWindow')} className="sticky -top-3 z-10 -mx-3 mt-3 grid grid-cols-5 border-b border-subtle bg-surface px-1 sm:-top-5 sm:-mx-5 sm:px-3" onKeyDown={event => {
          if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')];
          const delta = (event.key === 'ArrowRight' ? 1 : -1) * (dir === 'rtl' ? -1 : 1);
          const target = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (VERSE_GROUPS.indexOf(group) + delta + buttons.length) % buttons.length;
          buttons[target].click();
          buttons[target].focus();
        }}>{VERSE_GROUPS.map(item => <button key={item.label} type="button" role="tab" data-verse-window-tab={item.parts[0][0]} data-verse-window-group={item.label} aria-selected={item === group} tabIndex={item === group ? 0 : -1} onClick={() => { if (item !== group || tab === 'online') onTab(item.parts[0][0]); }} className="-mb-px min-w-0 cursor-pointer border-b-2 border-transparent px-0.5 py-2.5 text-center text-xs leading-relaxed text-muted hover:text-main aria-selected:border-primary-text aria-selected:font-semibold aria-selected:text-main focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">{t(item.label)}</button>)}</div>
        <div role="tabpanel" aria-label={t(group.parts.find(([id]) => id === tab)?.[1] ?? 'quranOnlineTab')} data-verse-window-panel={tab} tabIndex={0} className="pt-4 outline-none">
          {group.parts.length > 1 && <div role="group" aria-label={t(group.label)} data-verse-window-parts className="mb-4 flex flex-wrap gap-2">{group.parts.map(([id, label], place) => <button key={id} type="button" data-verse-window-part={id} data-verse-window-tab={place ? id : undefined} aria-pressed={tab === id} onClick={() => onTab(id)} className={chip}>{t(label)}</button>)}</div>}
          {tab === 'online' && <div className="mb-4 flex"><button type="button" data-verse-window-books onClick={() => onTab('tafsir')} className={chip}>{t('quranPartBooks')}</button></div>}
          {tab === 'tafsir' && tafsirs.length > 1 && <button type="button" data-tafsir-compare-toggle aria-pressed={compare} onClick={() => setComparing(on => !on)} className="mb-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-subtle px-3 py-1.5 text-xs hover:bg-canvas"><Columns2 className="size-4" aria-hidden="true" />{t(compare ? 'quranTafsirSingle' : 'quranTafsirCompare')}</button>}
          {compare && <QuranTafsirCompare script={selection.script} profile={profile} preferred={selection.tafsir} reference={verse} surahs={surahs} t={t} lang={lang} onReference={go} />}
          {tab === 'tafsir' && !compare && <TafsirTab profile={profile} script={selection.script} sources={tafsirs} preferred={selection.tafsir} reference={verse} more={online} t={t} />}
          {tab === 'translations' && <TranslationsTab profile={profile} script={selection.script} sources={translations} reference={verse} t={t} />}
          {tab === 'meanings' && <>{study('meanings', 'quranCatMeanings')}{study('transliteration', 'quranCatTransliteration')}</>}
          {tab === 'grammar' && study('morphology', 'quranCatMorphology')}
          {tab === 'topics' && <>{profile === 'hafs' && metadata.topics && <button type="button" onClick={() => setTopics({ topics: [], active: null })} className="mb-3 cursor-pointer rounded-lg border border-subtle px-3 py-1.5 text-xs hover:bg-canvas">{t('quranTopicBrowse')}</button>}{study('topics', 'quranTopics')}{metadata.themes && study('themes', 'quranThemes')}</>}
          {tab === 'similar' && <>{study('similar', 'quranCatSimilar')}{study('mutashabihat', 'quranCatMutashabihat')}</>}
          {tab === 'hadith' && <HadithTab script={selection.script} layout={sources.find(source => source.kind === 'mushaf-layout' && source.profile === profile)?.id} reference={verse} t={t} />}
          {tab === 'online' && <QuranOnlineTab reference={verse} profile={profile} onReference={go} t={t} lang={lang} />}
          {tab === 'notes' && <PersonalCommentary key={`${profile}:${reference.surah}:${reference.ayah}`} reference={`quran:${profile}:${reference.surah}:${reference.ayah}`} />}
        </div>
      </div>
    </aside>
    {topics && <QuranTopicDrawer topics={topics.topics} activeTopic={topics.active} onSelectTopic={topic => setTopics(current => ({ topics: current?.topics.some(item => item.topicId === topic.topicId) ? current.topics : [...(current?.topics || []), topic], active: topic }))} onClearTopic={() => setTopics({ topics: [], active: null })} onSelectAyah={(surah, ayah) => { setTopics(null); go({ surah, ayah }); onGoTo({ surah, ayah }); }} onClose={() => setTopics(null)} t={t} lang={lang} dir={dir}
      onListTopics={async ({ text, limit }) => { const result = await window.electronAPI.quran.topicList({ pack: metadata.topics, text, limit }); if (!result.ok) throw new Error(result.error); return result.data; }}
      onSearch={async text => { const result = await window.electronAPI.quran.searchTopics({ text, pack: metadata.topics }); if (!result.ok) throw new Error(result.error); return result.data; }}
      onLoadTopics={async ids => { const result = await window.electronAPI.quran.topics({ ids, pack: metadata.topics }); if (!result.ok) throw new Error(result.error); return result.data; }} />}
  </>;
}
