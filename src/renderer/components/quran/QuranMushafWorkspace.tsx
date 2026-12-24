'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { QuranAyahTheme, QuranMushafPage } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import type { QuranBookmark } from '../../utils/quran-bookmarks';
import type { MenuItemProps } from '../ui/Menu';
import type { VerseTab } from './quran-reading-mode';
import type { QuranViewPrefs } from './quran-view-prefs';
import type { Box } from './quran-regions';
import type { Metadata, Reference, Selection } from './QuranStudyContent';
import { PASSAGE_HIGHLIGHT_COLORS, compareWords, parseQuranHighlight, quranRangeLocation, wordInRange, type PassageHighlightColor, type WordRef } from '../../../shared/passage-highlights';
import { createQuranAyahPayload, requestSendToManuscript } from '../../../shared/manuscript-transfer';
import { ayahListRef } from '../../../shared/personal-lists';
import { featureEnabled } from '../../../shared/feature-flags';
import { normalizeArabicText } from '../../../shared/utils/text-normalizer';
import { usePassageHighlightActions, usePassageHighlights } from '../../hooks/usePassageHighlights';
import { useNoteMarkers } from '../../hooks/useNoteMarkers';
import { usePersonalLists, useListMembership } from '../../libs/personal-lists';
import { quranCopyText } from '../../utils/quran-reference-label';
import { formatPassageWithAnnotations } from '../../utils/share-with-annotations';
import { QuranActionMenu } from '../actions/QuranActionMenu';
import { passageNote } from '../actions/passage-actions';
import { listMenuItems } from '../lists/PersonalListControls';
import { colorKeys } from '../reader/ReaderMarkupBar';
import { QuranAyahBar } from './QuranAyahBar';
import { QuranAyahDeckDialog } from './QuranAyahDeckDialog';
import { QuranMushafStrip } from './QuranMushafStrip';
import { QuranMushafView, QuranPageSkeleton } from './QuranMushafView';
import { QuranWordActions, useHoveredWord, type VerseActionHandlers } from './QuranWordActions';
import { groupThemeLabels } from './quran-theme-labels';

type Range = { start: WordRef; end: WordRef };
type Props = { t: (key: TranslationKey, params?: Record<string, string | number>) => string };
const VERSE_TOOLS: readonly [VerseTab, TranslationKey][] = [['meanings', 'quranCatMeanings'], ['grammar', 'quranCatMorphology'], ['topics', 'quranTopics'], ['similar', 'quranSimilarAyahs'], ['hadith', 'quranVerseHadith'], ['notes', 'navNotesLog']];

/** KEY-386: the ayah's Star / "Add to list" menu entries (kept out of the workspace component). */
function useAyahListMenu(reference: Reference | null, page: QuranMushafPage | null, surahs: { number: number; arabic?: string; name?: string }[], lang: 'ar' | 'en', t: Props['t']): () => MenuItemProps[] {
  const { lists } = usePersonalLists();
  const itemRef = reference ? ayahListRef(reference.surah, reference.ayah, reference.ayah, page?.profile === 'warsh' ? 'warsh' : 'hafs') : '';
  const membership = useListMembership('ayah', itemRef ? [itemRef] : []);
  return () => {
    if (!reference || !page) return [];
    const surah = surahs.find(item => item.number === reference.surah);
    const name = (lang === 'ar' ? surah?.arabic : surah?.name) || '';
    const text = page.words.filter(word => word.type !== 'aya-mark' && word.surah === reference.surah && word.ayah === reference.ayah).map(word => word.canonicalText || word.textHafs || '').join(' ').trim();
    return listMenuItems({ kind: 'ayah', itemRef, label: `${name} ${reference.surah}:${reference.ayah} — ${text}`.slice(0, 300) }, lists, membership[itemRef] ?? [], t);
  };
}

/** The Mushaf: the strip of pages, what is marked on them, and what can be done with an ayah. */
export function QuranMushafWorkspace({ pages, page, onPage, total, selection, metadata, surahs, t, lang, dir, view, onZoom, selected, onSelect, bookmarks, activeAudio, canPlay, onStartAudio, onOpenVerse, onCopyText, verseActions }: {
  pages: ReadonlyMap<number, QuranMushafPage>; page: number; onPage: (page: number) => void; total: number;
  selection: Selection; metadata: Metadata; surahs: { number: number; count: number; arabic?: string; name?: string }[]; t: Props['t']; lang: 'ar' | 'en'; dir: 'rtl' | 'ltr';
  view: Pick<QuranViewPrefs, 'themes' | 'zoom'>; onZoom: (step: 1 | -1) => void;
  selected: Reference | null; onSelect: (reference: Reference | null) => void;
  bookmarks: QuranBookmark[]; activeAudio?: React.ComponentProps<typeof QuranMushafView>['activeAudio'];
  canPlay: boolean; onStartAudio: (reference: Reference) => void;
  onOpenVerse: (reference: Reference & { word?: number }, tab: VerseTab) => void; onCopyText: (text: string) => void;
  /** KEY-487: the word's quick actions. */
  verseActions: VerseActionHandlers;
}) {
  const current = pages.get(page) ?? null;
  const profile = current?.profile ?? 'hafs';
  const [chosenAt, setChosen] = useState<{ reference: Reference & { range?: Range }; at: Box; page: number } | null>(null);
  const [menuAt, setMenu] = useState<{ reference: Reference & { range?: Range }; x: number; y: number; page: number } | null>(null);
  // Both belong to the page they were opened on, and the bar to the choice.
  const chosen = chosenAt?.page === page && selected ? chosenAt : null;
  const menu = menuAt?.page === page ? menuAt : null;
  const [deckFrom, setDeckFrom] = useState<Reference | null>(null);
  // KEY-386: Star and "Add to list" in the ayah's menu.
  const ayahListItems = useAyahListMenu(menu?.reference ?? null, current, surahs, lang, t);
  const select = useCallback((reference: (Reference & { range?: Range }) | null, at?: Box) => { onSelect(reference); setChosen(reference && at ? { reference, at, page } : null); }, [onSelect, page]);
  const clear = useCallback(() => select(null), [select]);

  // KEY-337: ayahs with notes show a small mark in the margin.
  const noteCounts = useNoteMarkers();
  // KEY-340: colour highlights on ayahs and word ranges.
  const highlights = usePassageHighlights('quran:');
  const highlightActions = usePassageHighlightActions();
  const spanOf = (reference: Reference & { range?: Range }): Range => reference.range ?? { start: { surah: reference.surah, ayah: reference.ayah, word: 0 }, end: { surah: reference.surah, ayah: reference.ayah, word: Number.MAX_SAFE_INTEGER } };
  const wordsOf = (reference: Reference & { range?: Range }) => (current?.words ?? []).filter(word => word.type !== 'aya-mark' && wordInRange({ surah: word.surah, ayah: word.ayah, word: word.wordIndex }, spanOf(reference))).map(word => word.canonicalText || word.textHafs || '').join(' ').trim();
  const marksOn = (reference: Reference & { range?: Range }) => { const span = spanOf(reference); return highlights.filter(item => { const other = parseQuranHighlight(item.location); return other && other.profile === profile && compareWords(other.start, span.end) <= 0 && compareWords(span.start, other.end) <= 0; }); };
  const highlight = async (reference: Reference & { range?: Range }, color: PassageHighlightColor | null) => {
    const before = marksOn(reference);
    if (before.length) await highlightActions.remove(before.map(item => item.id));
    if (color) await highlightActions.save(reference.range ? quranRangeLocation(profile, reference.range.start, reference.range.end) : `quran:${profile}:${reference.surah}:${reference.ayah}`, color, wordsOf(reference));
  };
  const copy = (reference: Reference & { range?: Range }) => {
    const span = spanOf(reference), whole = !reference.range;
    const plain = quranCopyText(wordsOf(reference), whole ? reference : span.start, lang, whole ? undefined : span.end);
    const target = `quran:${profile}:${span.start.surah}:${span.start.ayah}${span.end.ayah !== span.start.ayah ? '-' + span.end.ayah : ''}`;
    void formatPassageWithAnnotations(plain, { target }, lang, t).then(onCopyText);
  };
  const nameOf = (surah: number) => { const entry = surahs.find(item => item.number === surah); return (lang === 'ar' ? entry?.arabic : entry?.name) || t('quranSurahNumber', { number: surah }); };
  const labelOf = (reference: Reference & { range?: Range }) => `${nameOf(reference.surah)} ${reference.surah}:${reference.ayah}${reference.range && reference.range.end.ayah !== reference.ayah ? '–' + reference.range.end.ayah : ''}`;

  // The ayah themes of the surahs on these pages, each surah asked for once.
  const [themes, setThemes] = useState<Record<string, QuranAyahTheme[]>>({});
  const askedThemes = useRef(new Set<string>());
  useEffect(() => {
    if (!view.themes || profile !== 'hafs' || !window.electronAPI?.quran) return;
    for (const surah of new Set([...pages.values()].flatMap(item => item.words.map(word => word.surah)))) {
      const key = `${metadata.themes ?? ''}:${surah}`;
      if (askedThemes.current.has(key)) continue;
      askedThemes.current.add(key);
      void window.electronAPI.quran.ayahThemes({ surah, pack: metadata.themes }).then(result => { if (result.ok) setThemes(before => ({ ...before, [key]: groupThemeLabels(result.data) })); }).catch(() => askedThemes.current.delete(key));
    }
  }, [view.themes, pages, profile, metadata.themes]);
  const extras = useMemo(() => new Map([...pages].map(([number, item]) => {
    const seen = new Map<string, { surah: number; ayah: number; count: number }>();
    for (const word of item.words) { const key = `quran:${word.surah}:${word.ayah}`, count = noteCounts.get(key); if (count && !seen.has(key)) seen.set(key, { surah: word.surah, ayah: word.ayah, count }); }
    const onPageThemes = view.themes ? [...new Set(item.words.map(word => word.surah))].flatMap(surah => (themes[`${metadata.themes ?? ''}:${surah}`] ?? []).filter(theme => item.words.some(word => word.surah === Number(theme.surahNumber) && word.ayah >= theme.ayahFrom && word.ayah <= theme.ayahTo))) : undefined;
    return [number, { notes: [...seen.values()], themes: onPageThemes }] as const;
  })), [pages, noteCounts, themes, view.themes, metadata.themes]);

  // KEY-487: the hovered word's button, with its meaning when the page word is the script's word at that position.
  const hover = useHoveredWord();
  const { show: showHovered, release: releaseHovered } = hover;
  const meaningsKey = JSON.stringify([selection.script, selection.meanings, page, profile]);
  const [meanings, setMeanings] = useState<{ key: string; words: Map<string, { text: string; meaning: string }> } | null>(null);
  useEffect(() => {
    if (!selection.meanings || !current || current.profile !== 'hafs' || !window.electronAPI?.quran) return;
    let alive = true;
    const ranges = new Map<number, [number, number]>();
    for (const word of current.words) { const range = ranges.get(word.surah); ranges.set(word.surah, range ? [Math.min(range[0], word.ayah), Math.max(range[1], word.ayah)] : [word.ayah, word.ayah]); }
    const timer = setTimeout(() => void (async () => {
      const words = new Map<string, { text: string; meaning: string }>();
      for (const [surah, [from, to]] of ranges) for (let at: number | null = from; at !== null && at <= to;) {
        const result = await window.electronAPI.quran.read({ script: selection.script, surah, from: at, meanings: selection.meanings });
        if (!alive || !result.ok) return;
        for (const ayah of result.data.ayahs) for (const word of ayah.words) if (word.meaning) words.set(`${surah}:${ayah.number}:${word.position}`, { text: word.text, meaning: word.meaning });
        at = result.data.next !== null && result.data.next > at ? result.data.next : null;
      }
      if (alive) setMeanings({ key: meaningsKey, words });
    })().catch(() => {}), 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [meaningsKey, current, selection.script, selection.meanings]);
  const hoverWord = useCallback((word: { surah: number; ayah: number; word: number; text: string; element: Element } | null) => {
    if (!word) { releaseHovered(); return; }
    const normalize = (text: string) => normalizeArabicText(text, { normalizeTaaMarbuta: false, normalizeAlefMaksura: false, normalizeWawHamza: false, normalizeYaaHamza: false });
    const entry = meanings?.key === meaningsKey ? meanings.words.get(`${word.surah}:${word.ayah}:${word.word}`) : undefined;
    showHovered({ reference: { surah: word.surah, ayah: word.ayah, word: Math.max(1, word.word) }, element: word.element, text: word.text, meaning: entry && normalize(entry.text) === normalize(word.text) ? entry.meaning : undefined });
  }, [meanings, meaningsKey, showHovered, releaseHovered]);
  const note = (reference: Reference & { range?: Range }) => passageNote(`quran:${profile}:${reference.surah}:${reference.ayah}`, labelOf(reference), reference.range ? wordsOf(reference) : '');
  const wordAt = (reference: Reference) => current?.words.find(word => word.surah === reference.surah && word.ayah === reference.ayah && (word.canonicalText || word.textHafs) === reference.wordText)?.wordIndex ?? 1;

  return <div className="relative h-full min-h-0" data-quran-workspace data-page-profile={profile}>
    <QuranMushafStrip page={page} total={total} zoom={view.zoom} margin={view.themes ? 150 : 36} onPage={onPage} onZoom={onZoom} t={t} renderPage={(number, width, idle) => {
      const item = pages.get(number);
      return item ? <QuranMushafView page={item} width={width} idle={idle} surahs={surahs} t={t} lang={lang} dir={dir} cardSource={selection} bookmarks={bookmarks} highlights={highlights} activeAudio={activeAudio}
        themes={extras.get(number)?.themes} notes={extras.get(number)?.notes} onOpenNote={note}
        selectedAyah={idle ? null : selected} onSelectAyah={select} onHoverWord={hoverWord}
        onContextAyah={(reference, point) => { setChosen(null); setMenu({ reference, ...point, page }); }} onExploreAyah={reference => onOpenVerse({ ...reference, word: wordAt(reference) }, 'meanings')} />
        : <div className="mx-auto text-main" style={{ width }}><QuranPageSkeleton /></div>;
    }} />
    {chosen && !menu && <QuranAyahBar at={chosen.at} label={labelOf(chosen.reference)} t={t} marked={marksOn(chosen.reference).length > 0}
      saved={verseActions.isBookmarked({ ...chosen.reference, word: 1 })}
      onPlay={canPlay ? () => onStartAudio(chosen.reference) : undefined} onTafsir={() => onOpenVerse(chosen.reference, 'tafsir')}
      onHighlight={color => void highlight(chosen.reference, color)} onNote={() => note(chosen.reference)}
      onSave={() => { const target = { ...chosen.reference, word: 1 }; if (verseActions.isBookmarked(target)) verseActions.unsave?.(target); else verseActions.bookmark(target); }}
      onCopy={() => copy(chosen.reference)} onMore={point => setMenu({ reference: chosen.reference, ...point, page })} onClose={clear} />}
    {!menu && !chosen && <QuranWordActions {...hover} actions={verseActions} t={t} />}
    {menu && current && <QuranActionMenu portal anchor={{ x: menu.x, y: menu.y }} extra={[...(menu.reference.range ? [{ id: 'copy-selection', label: t('passageCopySelection'), onClick: () => copy(menu.reference) }] : []),
      { id: 'highlight', label: t('passageHighlight'), children: [...PASSAGE_HIGHLIGHT_COLORS.map(color => ({ id: 'highlight-' + color, label: t(colorKeys[color]), onClick: () => highlight(menu.reference, color) })), ...(marksOn(menu.reference).length ? [{ id: 'highlight-remove', label: t('passageHighlightRemove'), onClick: () => highlight(menu.reference, null) }] : [])] },
      { id: 'send-to-manuscript', label: t('ctxSendToManuscript'), onClick: () => requestSendToManuscript(createQuranAyahPayload({ profile, surah: menu.reference.surah, ayah: menu.reference.ayah, surahName: nameOf(menu.reference.surah), text: wordsOf(menu.reference) })) }, ...ayahListItems()]}
      onClose={() => { setMenu(null); clear(); }} input={{ reference: menu.reference, script: selection.script, profile, language: lang, t,
        tafsir: selection.tafsir ? () => onOpenVerse(menu.reference, 'tafsir') : undefined,
        translation: selection.translation ? () => onOpenVerse(menu.reference, 'translations') : undefined,
        play: canPlay ? () => onStartAudio(menu.reference) : undefined,
      }} toolsLabel={t('quranVerseMore')}
      tools={VERSE_TOOLS.map(([id, label]) => ({ id, label: t(label) }))} onTool={tool => onOpenVerse({ ...menu.reference, word: wordAt(menu.reference) }, tool as VerseTab)}
      makeDeck={profile === 'hafs' && featureEnabled('quranMemorisation') ? { label: t('quranMakeDeck'), onClick: () => setDeckFrom(menu.reference) } : undefined} />}
    {deckFrom && featureEnabled('quranMemorisation') && <QuranAyahDeckDialog reference={deckFrom} lang={lang} t={t} onClose={() => setDeckFrom(null)} />}
  </div>;
}
