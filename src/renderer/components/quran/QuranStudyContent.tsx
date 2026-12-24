'use client';

import React, { useEffect, useState } from 'react';
import type { QuranMushafPage, QuranSimilarAyah, QuranTopic } from '../../../shared/types/quran';
import type { SunnahSearchHit } from '../../../shared/types/sunnah';
import type { TranslationKey } from '../../translations';
import { quranWordCompatibility } from '../../../shared/quran-word-location';
import { quranStudyReferences } from '../../../shared/quran-study-scope';
import { normalizeArabicText } from '../../../shared/utils/text-normalizer';
import { collectionKeys } from '../../utils/sunnah-collections';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { ContextMenu } from '../ui/ContextMenu';
import { groupThemeLabels } from './quran-theme-labels';
import { QuranRichText, quranHtmlText } from './QuranRichText';
import { QuranTranslationText } from './QuranTranslationText';
import { QuranWordCompatibilityNotice, QuranWordOccurrences } from './QuranWordOccurrences';

export type Reference = { surah: number; ayah: number; wordText?: string; wholePage?: boolean };
type Tool = 'translation' | 'meanings' | 'tafsir' | 'topics' | 'themes' | 'transliteration' | 'similar' | 'morphology' | 'mutashabihat' | 'explore';
export type Selection = { script: string; translation: string; tafsir: string; transliteration: string; meanings: string; ayahTransliteration: string };
export type Metadata = { topics?: string; themes?: string; derived: boolean };
type Props = { t: (key: TranslationKey, params?: Record<string, string | number>) => string; lang: 'ar' | 'en'; selection: Selection; metadata: Metadata; onNavigateAyah?: (reference: Reference) => void };

function QuranWordQuickAddButton({ word, meaning, reference, lang, t }: { word: string; meaning: string; reference: string; lang: 'ar' | 'en'; t: Props['t'] }) {
  const [state, setState] = useState<{ busy: boolean; message: string | null; failed?: boolean }>({ busy: false, message: null });
  const add = async () => {
    setState({ busy: true, message: null });
    try {
      const r = await window.electronAPI.lexiconDecks.quickAdd({
        word,
        meaning,
        source: reference,
        kind: 'quran-word',
        deckId: null,
        reversed: true,
        language: lang,
      });
      if (!r.ok) throw new Error(r.error);
      setState({
        busy: false,
        message: t(r.data.duplicate ? 'quickAddAlreadyInDeck' : 'quickAddSavedToDeck', { deck: r.data.deckName }),
      });
      window.dispatchEvent(new CustomEvent('baglib:knowledge-card-saved'));
    } catch {
      setState({ busy: false, failed: true, message: t('lexiconDeckFailed') });
    }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        data-quran-word-quick-add={`${reference}:${word}`}
        disabled={state.busy}
        onClick={() => void add()}
        className="rounded border border-subtle px-2 py-0.5 text-xs font-semibold hover:bg-canvas disabled:opacity-50"
      >
        {t('quickAddToRevision')}
      </button>
      {state.message && (
        <span
          role={state.failed ? 'alert' : 'status'}
          data-quran-word-quick-add-status={`${reference}:${word}`}
          className={`text-xs ${state.failed ? 'text-danger' : 'text-emerald-600 dark:text-emerald-400'}`}
        >
          {state.message}
        </span>
      )}
    </span>
  );
}

function QuranMakeRootCardButton({ root, lang, t }: { root: string; lang: 'ar' | 'en'; t: Props['t'] }) {
  const [state, setState] = useState<{ busy: boolean; message: string | null; failed?: boolean }>({ busy: false, message: null });
  const make = async () => {
    setState({ busy: true, message: null });
    try {
      const r = await window.electronAPI.lexiconDecks.rootCard({
        root,
        deckId: null,
        deckName: null,
        language: lang,
      });
      if (!r.ok) throw new Error(r.error);
      setState({
        busy: false,
        message: t(r.data.created ? 'quranRootCardCreated' : 'quranRootCardUpdated', { root: r.data.dashedRoot }),
      });
      window.dispatchEvent(new CustomEvent('baglib:knowledge-card-saved'));
    } catch {
      setState({ busy: false, failed: true, message: t('lexiconDeckFailed') });
    }
  };
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        data-quran-make-root-card={root}
        disabled={state.busy}
        onClick={() => void make()}
        className="rounded border border-subtle px-2 py-0.5 text-xs font-semibold hover:bg-canvas disabled:opacity-50"
      >
        {t('quranMakeRootCard')}
      </button>
      {state.message && (
        <span
          role={state.failed ? 'alert' : 'status'}
          data-quran-make-root-card-status={root}
          className={`text-xs ${state.failed ? 'text-danger' : 'text-emerald-600 dark:text-emerald-400'}`}
        >
          {state.message}
        </span>
      )}
    </div>
  );
}

function RootHadiths({ root, t }: { root: string; t: Props['t'] }) {
  const { linkHandlers, linkMenuItems } = useOpenStudyLink();
  const [hits, setHits] = useState<SunnahSearchHit[] | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const load = async () => {
    setState('loading');
    try {
      const result = await window.electronAPI?.sunnah?.search?.({ root: root.replace(/\s+/gu, '') });
      if (!result?.ok) throw new Error('Search unavailable');
      setHits(result.data); setState('idle');
    } catch { setState('failed'); }
  };
  return <div className="mt-1">
    <button type="button" aria-expanded={hits !== null} disabled={state === 'loading'} onClick={() => { if (hits) setHits(null); else void load(); }} className="text-xs underline">{t('quranRootHadiths')}</button>
    {state === 'loading' && <p role="status" className="text-xs">{t('quranLoading')}</p>}
    {state === 'failed' && <p role="alert" className="text-xs">{t('sunnahResearchError')}</p>}
    {hits && (hits.length ? <><p className="text-xs text-muted">{t('sunnahRelatedLimit')}</p><ul>{hits.slice(0, 30).map(hit => { const target = `sunnah:${hit.chapter.collection}:${hit.chapter.number}:${hit.hadith.id}`; return <ContextMenu as="li" tabIndex={-1} key={hit.hadith.id} items={linkMenuItems(target)}><button type="button" className="block w-full text-start py-1 border-b border-subtle" {...linkHandlers(target)}><span className="block text-xs text-muted">{t(collectionKeys[hit.chapter.collection])} · {t('sunnahHadithNumber', { number: hit.hadith.number })}</span><span dir="rtl" lang="ar" className="block font-reading leading-loose">{(hit.hadith.text.ar.matn || hit.hadith.text.ar.full).slice(0, 140)}</span></button></ContextMenu>; })}</ul></> : <p className="text-xs">{t('sunnahNoResults')}</p>)}
  </div>;
}

/** Without `onOpenTopics`/`onOpenSimilar` (the verse window) topics list their ayahs in place. */
export function StudyContent({ tool, reference, page, selection, metadata, t, lang, onNavigateAyah, onOpenTopics, onOpenSimilar }: Pick<Props, 'selection' | 'metadata' | 't' | 'lang' | 'onNavigateAyah'> & { page: Pick<QuranMushafPage, 'profile' | 'pageNumber' | 'words'>; tool: Tool; reference: Reference; onOpenTopics?: (topics: QuranTopic[], active: QuranTopic | null) => void; onOpenSimilar?: (reference: Reference, items: QuranSimilarAyah[]) => void }) {
  const [content, setContent] = useState<React.ReactNode>(null);
  const [failed, setFailed] = useState(false);
  const [loadedKey, setLoadedKey] = useState('');
  const key = JSON.stringify([tool, reference, page.pageNumber, selection, metadata, lang]);
  useEffect(() => {
    let alive = true;
    const api = typeof window !== "undefined" ? window.electronAPI?.quran : undefined;
    const load = async () => {
      if (!api) {
        if (alive) setFailed(true);
        return;
      }
      if (page.profile !== 'hafs') {
        if (alive) { setContent(<p>{t('quranCompatibleStudyUnavailable')}</p>); setFailed(false); setLoadedKey(key); }
        return;
      }
      const results: React.ReactNode[] = [];
      const references = quranStudyReferences(tool, reference, page.words);
      const seen = new Set<string>();
      for (const location of references) {
        if (!alive) return;
        const citation = `${location.surah}:${location.ayah}`;
        let wordPosition: number | undefined;
        if (reference.wordText && ['morphology', 'transliteration', 'mutashabihat', 'meanings'].includes(tool)) {
          const passage = await api.read({ script: selection.script, ...location, from: location.ayah });
          if (!passage.ok) throw new Error(passage.error);
          const normalize = (text: string) => normalizeArabicText(text, { normalizeTaaMarbuta: false, normalizeAlefMaksura: false, normalizeWawHamza: false, normalizeYaaHamza: false });
          const candidates = passage.data.ayahs.find(ayah => ayah.number === location.ayah)?.words.filter(word => !word.marker && normalize(word.text) === normalize(reference.wordText!)) || [];
          if (candidates.length === 1) wordPosition = candidates[0].position;
        }
        let body: React.ReactNode = null;
        if (tool === 'translation' || tool === 'transliteration') {
          if (tool === 'translation' ? !selection.translation : !selection.transliteration && !selection.ayahTransliteration) { results.push(<p key={citation}>{t('quranWordPackNotInstalled')}</p>); continue; }
          const wholeAyah = tool === 'transliteration' && !wordPosition ? selection.ayahTransliteration || undefined : undefined;
          const result = await api.read({ script: selection.script, surah: location.surah, from: location.ayah, translation: tool === 'translation' ? selection.translation : undefined, transliteration: tool === 'transliteration' ? selection.transliteration || undefined : undefined, ayahTransliteration: wholeAyah });
          if (!result.ok) throw new Error(result.error);
          const ayah = result.data.ayahs.find(value => value.number === location.ayah);
          body = tool === 'translation' && ayah?.translation ? <QuranTranslationText translation={ayah.translation} t={t} /> : <>{ayah?.transliteration && <p dir="ltr" lang="en" data-quran-ayah-transliteration><QuranRichText nodes={ayah.transliteration} /></p>}{selection.transliteration && <p dir="ltr" className={ayah?.transliteration ? 'text-xs text-muted' : undefined}>{ayah?.words.filter(word => !word.marker && (!wordPosition || word.position === wordPosition)).map(word => <React.Fragment key={word.position}><bdi dir={word.transliteration || lang === 'en' ? 'ltr' : 'rtl'}>{word.transliteration || <>{t('quranWordNoAnnotation')} <bdi>({location.surah}:{location.ayah}:{word.position})</bdi></>}</bdi>{' '}</React.Fragment>)}</p>}</>;
        } else if (tool === 'meanings') {
          if (!selection.meanings) { results.push(<p key={citation}>{t('quranWordPackNotInstalled')}</p>); continue; }
          const result = await api.read({ script: selection.script, surah: location.surah, from: location.ayah, meanings: selection.meanings });
          if (!result.ok) throw new Error(result.error);
          const words = result.data.ayahs.find(value => value.number === location.ayah)?.words.filter(word => !word.marker && (!wordPosition || word.position === wordPosition)) || [];
          body = <dl data-quran-word-meanings>{words.map(word => <div data-quran-word-location={`${location.surah}:${location.ayah}:${word.position}`} key={word.position} className="flex flex-wrap items-baseline justify-between gap-3 border-b border-subtle py-1"><dt dir="rtl" lang="ar" className="font-reading text-xl leading-loose">{word.text}</dt><dd dir={word.meaning || lang === 'en' ? 'ltr' : 'rtl'} lang={word.meaning ? 'en' : lang} className="text-sm text-end flex flex-wrap items-center justify-end gap-2"><span>{word.meaning || <span data-quran-word-missing>{t('quranWordNoAnnotation')} <bdi>({location.surah}:{location.ayah}:{word.position})</bdi></span>}</span>{word.meaning && <QuranWordQuickAddButton word={word.text} meaning={word.meaning} reference={citation} lang={lang} t={t} />}</dd></div>)}</dl>;
        } else if (tool === 'themes') {
          const result = await api.ayahThemes({ ...location, pack: metadata.themes });
          if (!result.ok) throw new Error(result.error);
          const entries = groupThemeLabels(result.data).filter(theme => { const group = `${theme.surahNumber}:${theme.ayahFrom}:${theme.ayahTo}`; if (seen.has(group)) return false; seen.add(group); return true; });
          if (!entries.length) { if (references.length === 1) body = <p>{t('quranNoThemes')}</p>; else continue; }
          else body = <ul>{entries.map(theme => <li key={`${theme.ayahFrom}:${theme.ayahTo}`} className="mb-3"><p className="text-xs text-muted">{t('quranThemeAyahs', { from: theme.ayahFrom, to: theme.ayahTo })}</p><p dir="auto" className="font-semibold whitespace-pre-line">{theme.theme}</p>{theme.keywords.length > 0 && <p dir="auto" className="text-xs text-muted"><span>{t('quranThemeKeywords')}: </span>{theme.keywords.join(' · ')}</p>}</li>)}</ul>;
        } else if (tool === 'tafsir') {
          if (!selection.tafsir) throw new Error('missing-source');
          const result = await api.commentary({ script: selection.script, pack: selection.tafsir, ...location });
          if (!result.ok) throw new Error(result.error);
          const group = `${result.data.from}-${result.data.to}`;
          if (seen.has(group)) continue;
          seen.add(group);
          // The panel header names the ayah; show the passage range only when the tafsir covers several ayahs.
          body = <div dir="rtl" lang="ar" className="font-reading text-xl leading-[2.2]">{result.data.from !== result.data.to && <p dir="ltr" className="text-xs">{result.data.from}–{result.data.to}</p>}<QuranRichText nodes={result.data.nodes} /></div>;
        } else if (tool === 'topics') {
          const result = await api.ayahTopics({ ...location, pack: metadata.topics });
          if (!result.ok) throw new Error(result.error);
          body = <ul>{result.data.map(topic => <li key={topic.topicId} className="mb-3">{onOpenTopics ? <button type="button" dir="auto" className="block w-full text-start underline-offset-2 hover:underline" onClick={() => onOpenTopics(result.data, topic)}><span className="font-semibold">{lang === 'ar' ? topic.arabicName || topic.name : topic.name}</span></button> : <p dir="auto" className="font-semibold">{lang === 'ar' ? topic.arabicName || topic.name : topic.name}</p>}{topic.description && <p dir="auto">{quranHtmlText(topic.description)}</p>}{!onOpenTopics && topic.ayahs.length > 0 && <p dir="ltr" className="flex flex-wrap gap-x-2 text-xs">{topic.ayahs.slice(0, 40).map(item => <button key={`${item.surah}:${item.ayah}`} type="button" className="underline" onClick={() => onNavigateAyah?.(item)}>{item.surah}:{item.ayah}</button>)}</p>}</li>)}</ul>;
        } else if (tool === 'similar') {
          const result = await api.similarAyahs(location);
          if (!result.ok) throw new Error(result.error);
          const matches: React.ReactNode[] = [];
          for (const match of result.data.slice(0, 50)) {
            const [surah, ayah] = match.matchedAyahKey.split(':').map(Number);
            const passage = await api.read({ script: selection.script, surah, from: ayah });
            if (!alive) return;
            const text = passage.ok ? passage.data.ayahs.find(value => value.number === ayah)?.words.map(word => word.text).join(' ') : '';
            matches.push(<button key={match.matchedAyahKey} type="button" onClick={() => onNavigateAyah?.({ surah, ayah })} className="block w-full text-start py-2 border-b border-subtle"><span dir="ltr">{match.matchedAyahKey}</span><span className="ms-3 text-xs text-muted">{t('quranSimilarityScore', { score: match.score })}</span><span dir="rtl" className="block font-reading text-xl leading-loose">{text}</span></button>);
          }
          body = <div>{result.data.length === 0 && t('quranNoSimilarAyahs')}{result.data.length > 0 && onOpenSimilar && <button type="button" className="text-xs underline" onClick={() => onOpenSimilar(location, result.data)}>{t('quranViewSimilarAyahs')}</button>}{matches}</div>;
        } else if (tool === 'morphology') {
          const result = await api.morphology({ script: selection.script, ...location });
          if (!result.ok) throw new Error(result.error);
          const words = result.data.filter(word => !wordPosition || Number(word.location.split(':')[2]) === wordPosition);
          body = words.length ? <div>{words.map(word => <section key={word.location} className="py-2 border-b border-subtle"><p dir="ltr">{word.location}</p><dl>{([['root', 'quranMorphologyRoot'], ['lemma', 'quranMorphologyLemma'], ['stem', 'quranMorphologyStem']] as const).map(([field, label]) => <div key={field}><dt className="text-xs">{t(label)}</dt><dd dir={word[field] ? 'rtl' : undefined} className={word[field] ? 'font-reading text-xl leading-loose' : 'text-xs text-muted'}>{word[field] || t(word.uninstalled?.includes(field) ? 'quranWordPackNotInstalled' : 'quranWordNoAnnotation')}</dd>{field === 'root' && word.root && <QuranMakeRootCardButton root={word.root} lang={lang} t={t} />}{(field === 'root' || field === 'lemma') && word[field] && <QuranWordOccurrences key={`${word.location}:${field}:${word[field]}`} family={field} text={word[field]!} t={t} onNavigateAyah={onNavigateAyah} />}{field === 'root' && word.root && <RootHadiths root={word.root} t={t} />}</div>)}</dl></section>)}</div> : <p>{t('quranWordNoAnnotation')}</p>;
        } else if (tool === 'mutashabihat') {
          const result = await api.mutashabihat({ script: selection.script, ...location });
          if (!result.ok) throw new Error(result.error);
          const phrases = result.data.filter(phrase => !wordPosition || phrase.ranges.some(([from, to]) => wordPosition! >= from && wordPosition! <= to));
          body = phrases.length ? <div>{phrases.map(phrase => <section key={phrase.id} className="py-2 border-b border-subtle"><p dir="rtl" className="font-reading text-xl leading-loose">{phrase.text}</p><p dir="ltr" className="flex flex-wrap gap-x-2">{phrase.references.map(item => { const [surah, ayah] = item.split(':').map(Number); return <button key={item} type="button" className="underline" onClick={() => onNavigateAyah?.({ surah, ayah })}>{item}</button>; })}</p></section>)}</div> : <p>{t('quranNoSimilarAyahs')}</p>;
        } else {
          body = <p>{t('quranWordUnavailable')}</p>;
        }
        results.push(<section key={citation} className="border-b border-subtle py-3 text-sm leading-loose"><p dir="ltr" className="text-xs text-muted">{citation}</p>{reference.wordText && wordPosition && <p dir="rtl" className="font-reading text-xl">{reference.wordText}</p>}{reference.wordText && !wordPosition && ['morphology','transliteration','mutashabihat','meanings'].includes(tool) && <p className="text-xs text-muted">{t('quranAyahAlignmentFallback')}</p>}{['morphology', 'meanings', 'transliteration'].includes(tool) && <QuranWordCompatibilityNotice compatibility={quranWordCompatibility(page.profile, location.surah, location.ayah)} t={t} />}{body}</section>);
      }
      if (metadata.derived && ['topics', 'themes'].includes(tool)) results.push(<p key="derived" className="pt-3 text-xs text-muted">{t('quranArabicCopyNotice')}</p>);
      if (tool === 'meanings') results.push(<p key="alignment" className="pt-3 text-xs text-muted">{t('quranAlignmentNotice')}</p>);
      if (alive) { setContent(results); setFailed(false); setLoadedKey(key); }
    };
    void load().catch(() => { if (alive) { setFailed(true); setLoadedKey(key); } });
    return () => { alive = false; };
  }, [key, tool, reference, page, selection, metadata, t, lang, onNavigateAyah, onOpenTopics, onOpenSimilar]);
  return loadedKey !== key ? <p role="status">{t('quranLoading')}</p> : failed ? <p role="alert">{t('quranReaderError')}</p> : <>{content}</>;
}
