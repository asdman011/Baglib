'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Download, List, X, Play, Square } from 'lucide-react';
import type { QuranPassage, QuranReaderCatalog, QuranSurahIntro } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { JUZ_STARTS } from '../../../shared/quran-divisions';
import { quranLocalizedSource } from '../../../shared/quran-structure';
import { quranResourceName } from '../../../shared/quran-resource-names';
import { isGharibBook } from '../../../shared/quran-gharib';
import type { ReciteKind } from '../../../shared/quran-recite';
import { parseQuranTarget } from '../../../shared/study-notes';
import { readSnapshot } from '../../../shared/workspace-tabs';
import { usePassageHighlights } from '../../hooks/usePassageHighlights';
import { quranActionError } from '../../utils/quran-errors';
import { consumeQuranAyah, QURAN_OPEN_EVENT, type QuranTarget } from '../../utils/quran-navigation';
import { drawnText, quranCopyText, quranReferenceLabel } from '../../utils/quran-reference-label';
import { openSettingsWindow, SCREEN_SETTINGS_SECTION } from '../../utils/settings-navigation';
import { formatPassageWithAnnotations } from '../../utils/share-with-annotations';
import { isTabEventTarget } from '../../utils/study-navigation';
import { useOptionalTab, useTabKeysActive, useTabView, useThemeLanguage } from '../context/WorkspaceContext';
import { FeatureNotice } from '../features/FeatureNotice';
import { loadQuranContinueReading, quranContinueKey, quranPageHint, saveContinueReading } from '../islamic/continue-reading';
import { readerProfileSelection } from '../islamic/reader-chrome';
import { QuranAudioPlayer, type QuranAudioState } from './QuranAudioPlayer';
import { QuranMushafWorkspace } from './QuranMushafWorkspace';
import { QuranOptions, type QuranChoice, type QuranPlace } from './QuranOptions';
import { QuranPageBar } from './QuranPageBar';
import { QuranReadingModes } from './QuranReadingModes';
import { QuranBarSearch } from './QuranBarSearch';
import { BarAction, ScreenBar } from '../ui/ScreenBar';
import { QuranSideList } from './QuranSideList';
import { QuranSurahIntroCard } from './QuranSurahIntroCard';
import { QuranVerseList } from './QuranVerseList';
import { QuranVerseWindow } from './QuranVerseWindow';
import { QuranWirdButton, useWirdReading } from './QuranWird';
import { BAR_ROOM, QuranMarksBar, useNarrow, type MarksTab } from './QuranMarksBar';
import { QuranMarksPanel } from './QuranMarksPanel';
import { QuranWordActions, useHoveredWord } from './QuranWordActions';
import type { AyahPick } from './quran-ayah-menu';
import { chosenBook, quranBooks } from './quran-books';
import { quranChoiceLabel } from './quran-choice-labels';
import { quranPageKeyDelta, quranReadingKeyTarget } from './quran-page-keys';
import { QURAN_READING_MODE_SETTING, parseQuranReadingMode, type QuranReadingMode, type VerseReference, type VerseTab, type WordReference } from './quran-reading-mode';
import { mainQuranProfile, parseQuranView, QURAN_VIEW_SETTING, QURAN_ZOOM, useQuranViewPrefs, type QuranSide } from './quran-view-prefs';
import { useAyahActions } from './useAyahActions';
import { useKhatmah } from './useKhatmah';
import { useMushafPages } from './useMushafPages';
import { useQuranNotes } from './useQuranNotes';
import { placesOnPage, useQuranPlaces, type QuranPlaceMark } from './useQuranPlaces';
import { gharibSource, useWordMeaning, wordTranslation } from './useWordMeaning';
import type { ReciteRequest } from './useRecitation';

const emptyCatalog: QuranReaderCatalog = { sources: [], presets: [] };
const emptySelection = { script: '', translation: '', meanings: '', transliteration: '', ayahTransliteration: '', tafsir: '' };
const SURAH_STARTS = Array.from({ length: 114 }, (_, index) => `${index + 1}:1`);

export function QuranReaderView({ visible = true, onPlace, onGetMushaf }: { visible?: boolean; onPlace: (place: QuranPlace) => void; onGetMushaf?: () => void }) {
  // KEY-419: a hidden Quran tab (kept alive) must not turn pages on the focused tab's arrow keys.
  const keysActive = useTabKeysActive();
  const { t, lang, dir } = useThemeLanguage();
  const { setViewMode } = useTabView();
  const root = useRef<HTMLElement>(null);
  const [searchRequest, setSearchRequest] = useState<{ text: string; key: number } | null>(null);
  const [catalog, setCatalog] = useState(emptyCatalog);
  const [selection, setSelection] = useState(emptySelection);
  const [layoutId, setLayoutId] = useState('');
  const [pageNumber, setPageNumber] = useState(1);
  const [surahs, setSurahs] = useState<QuranPassage['surahs']>([]);
  const [immersive, setImmersive] = useState(false);
  const [view, setView] = useQuranViewPrefs();
  const khatmah = useKhatmah();
  const [looked, setLooked] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [notice, setNotice] = useState<TranslationKey | null>(null);
  const [activeReciterId, setActiveReciterId] = useState('');
  const [recite, setRecite] = useState<ReciteRequest | null>(null);
  const [audioState, setAudioState] = useState<QuranAudioState | null>(null);
  const [inspected, setInspected] = useState<{ surah: number; ayah: number } | null>(null);
  const [glow, setGlow] = useState<{ surah: number; ayah: number; key: number } | null>(null);
  const [marksTab, setMarksTab] = useState<MarksTab | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [wordMenu, setWordMenu] = useState(false);
  const [studyTarget, setStudyTarget] = useState<{ surah: number; ayah: number } | null>(null);
  const [pendingTarget, setPendingTarget] = useState<QuranTarget | null>(null);
  // KEY-487: verse-by-verse / Arabic / translation views, and the verse window.
  const [mode, setMode] = useState<QuranReadingMode>('arabic');
  const [verseAt, setVerseAt] = useState<VerseReference | null>(null);
  const [visibleVerse, setVisibleVerse] = useState<VerseReference | null>(null);
  const visibleRef = useRef<VerseReference | null>(null);
  const visibleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showWords, setShowWords] = useState(false);
  const [verseWindow, setVerseWindow] = useState<{ reference: WordReference; tab: VerseTab } | null>(null);
  const moveTo = useCallback((reference: VerseReference) => {
    if (visibleTimer.current) { clearTimeout(visibleTimer.current); visibleTimer.current = null; }
    visibleRef.current = { surah: reference.surah, ayah: reference.ayah };
    setVerseAt({ surah: reference.surah, ayah: reference.ayah });
    setVisibleVerse({ surah: reference.surah, ayah: reference.ayah });
  }, []);
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.settings?.get(QURAN_READING_MODE_SETTING).then(async value => {
      if (!alive || !value) return;
      setMode(parseQuranReadingMode(value));
      if (value !== 'translation') return;
      // KEY-817: the view "Books" is gone. It always showed a book, so its reader finds the same one under the ayahs.
      const saved = parseQuranView(await window.electronAPI.settings.get(QURAN_VIEW_SETTING));
      if (alive) setView({ book: saved.book === 'none' ? '' : saved.book });
      await window.electronAPI.settings.set(QURAN_READING_MODE_SETTING, 'verse');
    }).catch(() => {});
    return () => { alive = false; if (visibleTimer.current) clearTimeout(visibleTimer.current); };
  }, [setView]);
  const [intro, setIntro] = useState<QuranSurahIntro | null>(null);
  const [showIntro, setShowIntro] = useState(false);
  const api = () => (typeof window !== "undefined" ? window.electronAPI?.quran : undefined);
  const identity = useRef('');
  const customized = useRef(new Set<string>());
  const profile = catalog.sources.find(source => source.id === selection.script)?.profile;
  const [positionReady, setPositionReady] = useState('');
  const navigationVersion = useRef(0);
  const resumeLocation = useRef<{ surah: number; ayah: number } | null>(null);
  const layouts = catalog.sources.filter(source => source.kind === 'mushaf-layout' || (source.kind === 'glyph-layout' && source.profile === profile && profile === 'hafs'));
  const layout = layouts.find(source => source.id === layoutId) || layouts.find(source => source.kind === 'mushaf-layout') || layouts[0];
  const reciters = catalog.sources.filter(source => source.kind === 'recitation' && source.profile === profile);
  const [introPack, setIntroPack] = useState('');
  const introSources = catalog.sources.filter(source => source.kind === 'surah-info');
  const surahInfo = introSources.find(source => source.id === introPack) || quranLocalizedSource(catalog.sources, 'surah-info', lang);
  const topicSource = quranLocalizedSource(catalog.sources, 'ayah-topics', lang);
  // In English in both interfaces, until there are Arabic titles a scholar has read (KEY-834).
  const themeSource = catalog.sources.find(source => source.kind === 'ayah-theme' && source.language !== 'ar');
  const pageView = useMemo(() => ({ ...view, themes: view.themes && !!themeSource }), [view, themeSource]);
  const metadata = useMemo(() => ({ topics: topicSource?.id, themes: themeSource?.id, derived: topicSource?.language === 'ar' }), [topicSource, themeSource]);
  const { pages, failedPages, retry: retryPage, total } = useMushafPages(layout?.id, selection.script, pageNumber);
  const page = pages.get(pageNumber) ?? null;
  const books = useMemo(() => quranBooks(catalog.sources, profile), [catalog.sources, profile]);

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const client = api();
      if (!client) {
        if (alive) setError('quranDesktopRequired');
        return;
      }
      try {
        const result = await client.readerCatalog();
        if (!alive) return;
        if (!result.ok) throw new Error(result.error);
        const main = await mainQuranProfile();
        if (!alive) return;
        setLooked(true);
        const next = JSON.stringify(result.data);
        if (identity.current === next) return;
        identity.current = next;
        setCatalog(result.data);
        setSelection(previous => {
          const sources = result.data.sources;
          if (sources.some(source => source.id === previous.script)) {
            const profile = sources.find(source => source.id === previous.script)?.profile;
            const next = { ...previous };
            for (const [field, kind] of [['translation', 'translation'], ['tafsir', 'tafsir'], ['meanings', 'word-translation'], ['transliteration', 'word-transliteration'], ['ayahTransliteration', 'ayah-transliteration']] as const) {
              if (!customized.current.has(field) && !next[field]) next[field] = sources.find(source => source.kind === kind && source.profile === profile && !isGharibBook(source.resourceId))?.id || '';
              if (next[field] && !sources.some(source => source.id === next[field])) next[field] = '';
            }
            return next;
          }
          const script = sources.find(source => source.kind === 'script' && source.profile === main) || sources.find(source => source.kind === 'script');
          const find = (kind: string) => sources.find(source => source.kind === kind && source.profile === script?.profile && !isGharibBook(source.resourceId))?.id || '';
          return { script: script?.id || '', translation: find('translation'), tafsir: find('tafsir'), meanings: find('word-translation'), transliteration: find('word-transliteration'), ayahTransliteration: find('ayah-transliteration') };
        });
        setActiveReciterId(previous => result.data.sources.some(source => source.id === previous) ? previous : result.data.sources.find(source => source.kind === 'recitation')?.id || '');
      } catch (cause) { if (alive) setError(quranActionError(cause)); }
    };
    void refresh();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const client = api();
    const unsubscribe = client?.onChanged(() => { if (!timer) timer = setTimeout(() => { timer = undefined; void refresh(); }, 300); });
    return () => { alive = false; clearTimeout(timer); unsubscribe?.(); };
  }, []);

  useEffect(() => {
    if (!selection.script) return;
    let alive = true;
    const client = api();
    if (!client) return;
    void client.read({ script: selection.script, surah: 1, from: 1 }).then(result => { if (alive && result.ok) setSurahs(result.data.surahs); }).catch(() => {});
    return () => { alive = false; };
  }, [selection.script]);

  // Where each surah and juz begins, for the side list and the slider.
  const layoutId_ = layout?.id;
  const [marks, setMarks] = useState<{ key: string; surahs: number[]; juz: number[] }>({ key: '', surahs: [], juz: [] });
  const marksKey = JSON.stringify([layoutId_, selection.script]);
  useEffect(() => {
    const client = api();
    if (!layoutId_ || !selection.script || !client?.mushafPagesForAyahs) return;
    let alive = true;
    const ask = async (references: readonly string[]) => { const result = await client.mushafPagesForAyahs({ pack: layoutId_, script: selection.script, references: [...references] }); return result.ok ? result.data : []; };
    void Promise.all([ask(SURAH_STARTS), profile === 'hafs' ? ask(JUZ_STARTS) : []]).then(([surahs, juz]) => { if (alive) setMarks({ key: marksKey, surahs, juz }); }).catch(() => {});
    return () => { alive = false; };
  }, [marksKey, layoutId_, selection.script, profile]);
  const starts = marks.key === marksKey ? marks : { surahs: [], juz: [] };

  const leaveFullscreen = () => {
    setImmersive(false);
    if (document.fullscreenElement === root.current) void document.exitFullscreen().catch(() => {});
  };
  useEffect(() => {
    const changed = () => { if (!document.fullscreenElement) setImmersive(false); };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const jump = useCallback(async (surah: number, ayah: number) => {
    if (!layout) return;
    const client = api();
    if (!client) return;
    try {
      const result = await client.mushafPageForAyah({ pack: layout.id, surah, ayah, script: selection.script });
      if (!result.ok) throw new Error(result.error);
      setPageNumber(result.data.pageNumber);
    } catch (cause) { setError(quranActionError(cause)); }
  }, [layout, selection.script]);
  const jumpReference = useCallback((reference: { surah: number; ayah: number }) => { navigationVersion.current++; resumeLocation.current = null; setRecite(null); setAudioState(null); moveTo(reference); void jump(reference.surah, reference.ayah); }, [jump, moveTo]);
  /** Another surah while something may be recited or scrolled: only the place changes. */
  const showSurah = useCallback((reference: { surah: number; ayah: number }) => { navigationVersion.current++; resumeLocation.current = null; moveTo(reference); void jump(reference.surah, reference.ayah); }, [jump, moveTo]);
  const navigatePage = useCallback((number: number) => {
    navigationVersion.current++;
    resumeLocation.current = null;
    setPageNumber(number); setInspected(null);
  }, []);
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (!keysActive.current) return;
      if (!visible || mode !== 'arabic' || document.querySelector('dialog[open],[aria-modal="true"]') || !quranReadingKeyTarget(event.target)) return;
      // The strip runs from right to left in both languages, so the next page is always to the left.
      const delta = quranPageKeyDelta(event, 'rtl');
      if (!delta) return;
      event.preventDefault();
      const target = Math.max(1, Math.min(total, pageNumber + delta));
      if (target !== pageNumber) navigatePage(target);
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [visible, mode, total, pageNumber, navigatePage, keysActive]);
  // A restored reading position only moves to its page; the study panel opens only for targets the user asked for.
  const tab = useOptionalTab();
  const tabRef = useRef(tab);
  useEffect(() => { tabRef.current = tab; }, [tab]);
  const quranSnapshotRef = useRef({ inspected, pageNumber });
  useEffect(() => { quranSnapshotRef.current = { inspected, pageNumber }; });
  const registerSnapshot = tab?.registerSnapshot;
  useEffect(() => {
    if (!registerSnapshot) return;
    return registerSnapshot({
      saveState: () => ({
        version: 1,
        data: {
          inspected: quranSnapshotRef.current.inspected,
          pageNumber: quranSnapshotRef.current.pageNumber,
        },
      }),
      restoreState: snapshot => {
        const data = readSnapshot<{ inspected?: { surah: number; ayah: number } | null; pageNumber?: number }>(snapshot, 1, {
          inspected: v => v === null || (typeof v === 'object' && v !== null && typeof (v as { surah?: unknown }).surah === 'number' && typeof (v as { ayah?: unknown }).ayah === 'number'),
          pageNumber: v => typeof v === 'number' && Number.isFinite(v) && v >= 1,
        });
        if (data.inspected !== undefined) setInspected(data.inspected);
      },
    });
  }, [registerSnapshot]);
  const restoringTarget = useRef(false);
  useEffect(() => {
    const open = (event?: Event) => {
      if (event && !isTabEventTarget(tabRef.current, event)) return;
      const target = consumeQuranAyah(tabRef.current);
      if (!target) return;
      navigationVersion.current++;
      setSelection(previous => previous.script === target.script ? previous : { ...emptySelection, script: target.script });
      restoringTarget.current = false;
      setPendingTarget(target);
      if ('page' in target) { setLayoutId(target.layout); }
      setRecite(null); setAudioState(null);
    };
    const timer = setTimeout(() => open(), 0);
    window.addEventListener(QURAN_OPEN_EVENT, open);
    return () => { clearTimeout(timer); window.removeEventListener(QURAN_OPEN_EVENT, open); };
  }, []);
  useEffect(() => {
    if (!pendingTarget || !layout || selection.script !== pendingTarget.script) return;
    if ('page' in pendingTarget) {
      if (layout.id !== pendingTarget.layout) return;
      const timer = setTimeout(() => { setPageNumber(pendingTarget.page); setStudyTarget(null); setPendingTarget(null); }, 0);
      return () => clearTimeout(timer);
    }
    let alive = true;
    const client = api();
    if (!client) return;
    void client.mushafPageForAyah({ pack: layout.id, surah: pendingTarget.surah, ayah: pendingTarget.ayah, script: selection.script }).then(result => {
      if (!alive) return;
      if (result.ok) {
        setPageNumber(result.data.pageNumber);
        moveTo(pendingTarget);
        setStudyTarget(restoringTarget.current ? null : { surah: pendingTarget.surah, ayah: pendingTarget.ayah });
        restoringTarget.current = false;
        setPendingTarget(null);
      } else setError('quranReaderError');
    }).catch(() => { if (alive) setError('quranReaderError'); });
    return () => { alive = false; };
  }, [pendingTarget, layout, selection.script, moveTo]);
  useEffect(() => {
    if (!profile || !selection.script || !layout) return;
    let alive = true;
    const version = navigationVersion.current;
    void Promise.all([loadQuranContinueReading(profile), window.electronAPI.settings.get(quranContinueKey(profile) + '.page')]).then(async ([saved, hintValue]) => {
      if (!alive) return;
      if (!pendingTarget && saved && version === navigationVersion.current) {
        const reference = parseQuranTarget(saved.target)!;
        const hint = quranPageHint(hintValue, saved.target, selection.script, layout.id);
        const hintedPage = hint ? await api()?.mushafPage({ pack: layout.id, page: hint.page, script: selection.script }) : null;
        if (!alive) return;
        if (version !== navigationVersion.current) { setPositionReady(selection.script + ':' + layout.id); return; }
        resumeLocation.current = { surah: reference.surah, ayah: reference.from };
        restoringTarget.current = true;
        if (hint && hintedPage?.ok && hintedPage.data.profile === profile && hintedPage.data.words.some(word => word.surah === reference.surah && word.ayah === reference.from)) {
          setPendingTarget({ script: selection.script, layout: layout.id, page: hint.page });
        } else setPendingTarget({ script: selection.script, surah: reference.surah, ayah: reference.from });
      }
      setPositionReady(selection.script + ':' + layout.id);
    }).catch(() => { if (alive) setError('quranStorageError'); });
    return () => { alive = false; };
    // Explicit navigation wins over saved position; restore once when the script changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, selection.script, layout?.id]);
  useEffect(() => {
    if (!page || page.profile !== profile || pendingTarget || !visible || positionReady !== selection.script + ':' + layout?.id) return;
    const resumed = resumeLocation.current;
    const onPage = visibleVerse && mode !== 'arabic' && page.words.some(word => word.surah === visibleVerse.surah && word.ayah === visibleVerse.ayah);
    const location = inspected || (onPage ? visibleVerse! : undefined) || (resumed && page.words.some(word => word.surah === resumed.surah && word.ayah === resumed.ayah) ? resumed : { surah: page.surahStart, ayah: page.ayahStart });
    const target = 'quran:' + profile + ':' + location.surah + ':' + location.ayah;
    void Promise.all([
      saveContinueReading('quran', { target, label: quranReferenceLabel({ surah: location.surah, from: location.ayah, to: location.ayah }, lang) }),
      window.electronAPI.settings.set(quranContinueKey(profile!) + '.page', { target, script: selection.script, layout: layout?.id, page: page.pageNumber }),
    ]).catch(() => setError('quranStorageError'));
  }, [page, profile, pendingTarget, visible, inspected, lang, positionReady, selection.script, layout?.id, mode, visibleVerse]);
  // The verse views follow the mushaf page when it moves for another reason (a khatmah target, a restored position).
  useEffect(() => {
    if (!page || page.profile !== profile || visibleTimer.current) return;
    const at = visibleRef.current;
    if (at && page.words.some(word => word.surah === at.surah && word.ayah === at.ayah)) return;
    const timer = setTimeout(() => moveTo({ surah: page.surahStart, ayah: page.ayahStart }), 0);
    return () => clearTimeout(timer);
  }, [page, profile, moveTo]);
  const onVisibleVerse = useCallback((reference: VerseReference) => {
    const before = visibleRef.current;
    if (before && before.surah === reference.surah && before.ayah === reference.ayah) return;
    visibleRef.current = reference;
    if (visibleTimer.current) clearTimeout(visibleTimer.current);
    visibleTimer.current = setTimeout(() => { setVisibleVerse(reference); void jump(reference.surah, reference.ayah).finally(() => { visibleTimer.current = null; }); }, 500);
  }, [jump]);
  const changeMode = (next: QuranReadingMode) => {
    if (next === mode) return;
    const start = visibleRef.current;
    // Leaving the mushaf, start at its page unless the last verse read is on it.
    if (mode === 'arabic' && page && !(start && page.words.some(word => word.surah === start.surah && word.ayah === start.ayah))) moveTo({ surah: page.surahStart, ayah: page.ayahStart });
    else if (start) moveTo(start);
    setMode(next);
    setInspected(null);
    void window.electronAPI?.settings?.set(QURAN_READING_MODE_SETTING, next).catch(() => setError('quranStorageError'));
  };
  const pageSurah = mode === 'arabic' ? page?.surahStart : verseAt?.surah ?? page?.surahStart;
  useEffect(() => {
    if (!pageSurah || !showIntro) return;
    let alive = true;
    const client = api();
    if (!client) return;
    void client.surahIntro({ surah: pageSurah, pack: surahInfo?.id }).then(result => { if (alive) setIntro(result.ok ? result.data : null); }).catch(() => { if (alive) setIntro(null); });
    return () => { alive = false; };
  }, [pageSurah, showIntro, surahInfo?.id]);

  const copy = (text: string) => {
    const client = api();
    if (!client) return;
    void client.copyText(text).then(result => { if (result.ok) setNotice('quranCopied'); else setError('quranReaderError'); }).catch(() => setError('quranReaderError'));
  };
  const narrowRef = useRef(false);
  const verseName = (surah: number) => { const entry = surahs.find(item => item.number === surah); return (lang === 'ar' ? entry?.arabic : entry?.name) || t('quranSurahNumber', { number: surah }); };
  const openVerse = (reference: AyahPick, tab: VerseTab = 'tafsir') => { if (narrowRef.current) setMarksTab(null); setVerseWindow({ reference: { surah: reference.surah, ayah: reference.ayah, word: reference.word ?? 1 }, tab }); };
  const startReciting = (pick: AyahPick, kind?: ReciteKind, fromWord = false) => setRecite(before => ({ key: (before?.key ?? 0) + 1, surah: pick.surah, ayah: pick.ayah, word: fromWord ? pick.word : 1, kind, choose: kind === 'range' }));
  const highlights = usePassageHighlights('quran:');
  const notes = useQuranNotes();
  const places = useQuranPlaces(khatmah.plans, profile);
  // The ayahs whose place in the lists must be known: those of the page, and in Verse by verse those of the surah.
  const surahOpen = verseAt?.surah, surahCount = surahs.find(item => item.number === surahOpen)?.count ?? 0;
  const inView = useMemo(() => mode === 'arabic' ? page?.words.filter(item => item.wordIndex === 1 || item === page.words[0]).map(item => ({ surah: item.surah, ayah: item.ayah })) ?? [] : Array.from({ length: surahCount }, (_, index) => ({ surah: surahOpen!, ayah: index + 1 })), [mode, page, surahOpen, surahCount]);
  const ayah = useAyahActions({ profile: profile ?? 'hafs', script: selection.script, tafsir: selection.tafsir, surahs, visible: inView, highlights, places, canPlay: reciters.length > 0, onRecite: startReciting, onMore: openVerse, onCopied: copy, onShowCards: () => setViewMode('cards'), onError: () => setError('quranReaderError'), lang, dir, t });
  const hover = useHoveredWord();
  const { show: showWord, release: releaseWord, clear: clearWord } = hover;
  const word = useMemo(() => ({ show: showWord, release: releaseWord, clear: clearWord }), [showWord, releaseWord, clearWord]);
  const meaning = useWordMeaning({ choice: view.meaning, script: selection.script, sources: catalog.sources, profile, meanings: selection.meanings, word: hover.hovered?.pick ?? null });
  const gharib = gharibSource(catalog.sources, profile);
  /** Meanings turned on beside a word begin in the language that is installed, the reader's own first. */
  const showMeanings = (on: boolean) => setView({ meaning: !on ? 'off' : gharib && (lang === 'ar' || !wordTranslation(catalog.sources, profile, selection.meanings)) ? 'ar' : 'en' });
  const openPlaces = (chosen: readonly QuranPlaceMark[], at: { x: number; y: number }) => {
    const khatmahs = chosen.every(place => place.kind === 'khatmah');
    if (khatmahs || chosen.length > 1) { setView({ scope: 'page' }); setMarksTab('places'); return; }
    ayah.actions.place({ surah: chosen[0].surah, ayah: chosen[0].ayah }, at);
  };
  const positionOf = useCallback((surah: number, verse: number, drawn: number) => { for (const item of pages.values()) { const found = item.words.find(entry => entry.surah === surah && entry.ayah === verse && entry.wordIndex === drawn); if (found) return found.position ?? drawn; } return drawn; }, [pages]);
  const body = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(body, 900);
  useEffect(() => { narrowRef.current = narrow; }, [narrow]);
  // An ayah opened from elsewhere is marked on its page; nothing opens over it.
  useEffect(() => {
    if (!studyTarget) return;
    const timer = setTimeout(() => { setInspected(studyTarget); setStudyTarget(null); }, 0);
    return () => clearTimeout(timer);
  }, [studyTarget]);
  const source = selection.script && layout ? { script: selection.script, layout: layout.id } : null;
  useWirdReading(khatmah, khatmah.plans.find(plan => plan.daily) ?? khatmah.plans.find(plan => !plan.paused && plan.script === source?.script && plan.layout === source?.layout), source, pageNumber, visible && mode === 'arabic' && page !== null);
  const surahAt = (number: number) => { const index = starts.surahs.findLastIndex(start => start <= number); return verseName(index >= 0 ? index + 1 : page?.surahStart ?? 1); };
  const juzAt = (number: number) => starts.juz.findLastIndex(start => start <= number) + 1;
  // A page can hold the end of one surah and the start of the next: the one that was opened is named.
  const surahNow = (mode !== 'arabic' ? verseAt?.surah : visibleVerse && page?.words.some(word => word.surah === visibleVerse.surah && word.ayah === visibleVerse.ayah) ? visibleVerse.surah : page?.surahStart) ?? 1;
  // QRN-04: beside the ayah window there is no room for the list as well. It closes while the window is open and comes back afterwards;
  // whoever asks for it meanwhile gets it.
  const [sideBesideWindow, setSideBesideWindow] = useState(false);
  if (!verseWindow && sideBesideWindow) setSideBesideWindow(false);
  const sideShown = verseWindow && !sideBesideWindow ? null : view.side;
  const openSide = (side: QuranSide) => {
    if (verseWindow) { setSideBesideWindow(!sideShown); if (!sideShown && !view.side) setView({ side }); return; }
    setView({ side: view.side === side ? null : side });
  };
  // In a narrow window the window about an ayah lies over the end of the text; the bar then stands at the other side.
  const start = dir === 'rtl' ? 'right' : 'left', barSide = narrow && verseWindow ? start : view.barSide ?? start;
  const pageScope = useMemo(() => {
    const parts = new Map<number, { surah: number; from: number; to: number }>();
    for (const item of page?.words ?? []) { const part = parts.get(item.surah); parts.set(item.surah, { surah: item.surah, from: Math.min(part?.from ?? item.ayah, item.ayah), to: Math.max(part?.to ?? item.ayah, item.ayah) }); }
    return [...parts.values()];
  }, [page]);
  const pagePlaces = page ? placesOnPage(places.places, page, layout?.id) : [];
  /** Goes to an ayah from a list, in the view that is open, and shows it for a moment. */
  const visit = (reference: { surah: number; ayah: number; page?: number }) => {
    navigationVersion.current++; resumeLocation.current = null; setInspected(null); moveTo(reference);
    if (reference.page && mode === 'arabic') setPageNumber(reference.page); else void jump(reference.surah, reference.ayah);
    setGlow(before => ({ surah: reference.surah, ayah: reference.ayah, key: (before?.key ?? 0) + 1 }));
    if (narrow) setMarksTab(null);
  };
  const zoomBy = useCallback((step: 1 | -1) => setView({ zoom: view.zoom + step * QURAN_ZOOM.step }), [setView, view.zoom]);
  const book = view.book === 'none' ? undefined : chosenBook(books, view.book, lang);
  const lane = <QuranMarksBar tab={marksTab} onTab={tab => { setMarksTab(tab); clearWord(); }} side={barSide} at={view.barAt} onMove={(side, at) => setView({ barSide: side, barAt: at })} dir={dir} t={t} />;
  const marksPanel = marksTab && profile && <QuranMarksPanel tab={marksTab} onClose={() => setMarksTab(null)} scope={view.scope} onScope={scope => setView({ scope })} page={pageScope} surah={surahNow} script={selection.script} profile={profile} topicsPack={topicSource?.id} places={places} pagePlaces={pagePlaces} notes={notes} highlights={highlights}
    onGo={visit} onMushaf={reference => { if (mode !== 'arabic') changeMode('arabic'); visit(reference); }} onAddToList={(reference, at) => ayah.actions.lists(reference, at)} onOpenNote={note => ayah.openNote(note)} onMore={reference => openVerse(reference)} onPlaceHere={at => { const first = inspected ?? (mode === 'arabic' ? page?.words.find(item => item.wordIndex === 1) : visibleVerse) ?? page?.words[0]; if (first) ayah.actions.place({ surah: first.surah, ayah: first.ayah }, at); }} nameOf={ayah.nameOf} lang={lang} dir={dir} t={t} />;
  const barFirst = (barSide === 'left') === (dir === 'ltr');
  // KEY-970: a small window beside the bar, as high as what is in it. The Mushaf stays where it is; the text of the other view makes room.
  const marksRoom = marksPanel && !narrow && mode !== 'arabic' && <div aria-hidden="true" className="w-80 shrink-0" />;
  const side = <>{!barFirst && marksRoom}<div className="relative z-30 h-full shrink-0">{lane}
    {marksPanel && <div data-quran-marks-window className="pointer-events-none absolute inset-y-3 flex w-80 max-w-[calc(100vw-5.5rem)] flex-col" style={barSide === 'left' ? { left: BAR_ROOM } : { right: BAR_ROOM }}>
      <span style={{ flexGrow: view.barAt }} /><div className="pointer-events-auto flex max-h-[min(34rem,100%)] min-h-0 shrink flex-col overflow-hidden rounded-2xl border border-subtle bg-surface shadow-xl">{marksPanel}</div><span style={{ flexGrow: 1 - view.barAt }} />
    </div>}</div>{barFirst && marksRoom}</>;
  const options = (kind: string) => catalog.sources.filter(item => item.kind === kind && item.profile === profile).map(item => ({ value: item.id, label: quranChoiceLabel(item, lang) }));
  const pick = useCallback((field: keyof typeof emptySelection, value: string) => { customized.current.add(field); setSelection(previous => ({ ...previous, [field]: value })); }, []);
  // QRN-20: reader-friendly names and labels; Hafs only (decided by the user), so no reading profile switcher.
  // eslint-disable-next-line react-hooks/refs
  const choices: QuranChoice[] = [
    { id: 'layout', label: 'quranChoicePages' as const, value: layout?.id ?? '', options: layouts.map(item => ({ value: item.id, label: quranChoiceLabel(item, lang) })), onChange: setLayoutId },
    { id: 'reciter', label: 'quranChoiceReciter' as const, value: activeReciterId, options: reciters.map(item => ({ value: item.id, label: quranChoiceLabel(item, lang) })), onChange: setActiveReciterId },
    { id: 'meanings', label: 'quranChoiceMeanings' as const, value: selection.meanings, options: options('word-translation'), off: true, onChange: (value: string) => pick('meanings', value) },
    { id: 'ayah-transliteration', label: 'quranAyahTransliterationChoice' as const, value: selection.ayahTransliteration, options: options('ayah-transliteration'), off: true, onChange: (value: string) => pick('ayahTransliteration', value) },
    { id: 'transliteration', label: 'quranChoiceLatin' as const, value: selection.transliteration, options: options('word-transliteration'), off: true, onChange: (value: string) => pick('transliteration', value) },
  ].filter(choice => choice.options.length > (choice.off ? 0 : 1));
  const copyPage = page ? () => {
    const plain = quranCopyText(drawnText(page.words), { surah: page.surahStart, ayah: page.ayahStart }, lang, { surah: page.surahEnd, ayah: page.ayahEnd });
    void formatPassageWithAnnotations(plain, { target: `quran:${page.profile}:${page.surahStart}:${page.ayahStart}-${page.ayahEnd}` }, lang, t).then(copy);
  } : undefined;
  const empty = looked && catalog.sources.length === 0;
  const noMushaf = empty || (mode === 'arabic' && looked && !layout);
  const barTitle = surahs.length > 0 ? verseName(surahNow) : t('navQuran');
  return <section ref={root} dir={dir} data-quran-reader data-quran-profile={profile} data-immersive={immersive || undefined} className={immersive ? 'fixed inset-0 z-[100] flex flex-col bg-canvas text-main overflow-hidden' : 'relative flex flex-col flex-1 min-h-0 min-w-0 h-full overflow-hidden text-main'} aria-label={t('quranRead')}>
    <ScreenBar data-quran-bar className="z-40"
      name={<button type="button" data-quran-contents disabled={empty} aria-expanded={!empty && sideShown !== null} title={t('quranContents')} onClick={() => openSide(view.side === 'juz' ? 'juz' : 'surahs')} className="-ms-2 inline-flex min-w-0 max-w-52 shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1 font-display text-xl font-semibold leading-relaxed hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus aria-expanded:bg-text/6 disabled:cursor-default disabled:hover:bg-transparent @max-2xl:max-w-32"><List className="size-4 shrink-0 text-muted" aria-hidden="true" /><span className="truncate">{barTitle}</span></button>}
      end={!empty ? <><QuranReadingModes mode={mode} onChange={changeMode} t={t} />
      <QuranWirdButton khatmah={khatmah} source={source} page={pageNumber} onOpenPage={(plan, number) => { if (mode !== 'arabic') changeMode('arabic'); navigationVersion.current++; if (plan.script !== selection.script) setSelection(readerProfileSelection(catalog.sources, plan.script)); setLayoutId(plan.layout); setInspected(null); setPageNumber(number); }} />
      </> : undefined}
      action={!empty ? <BarAction data-quran-bar-recite aria-pressed={!!recite} disabled={!reciters.length} title={reciters.length ? undefined : t('quranAudioRecitationRequired')} icon={recite ? <Square className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />} onClick={() => { if (recite) { setRecite(null); setAudioState(null); return; } const from = inspected ?? (mode === 'arabic' && page ? { surah: page.surahStart, ayah: page.ayahStart } : (mode !== 'arabic' ? visibleVerse : null) ?? { surah: surahNow, ayah: 1 }); startReciting({ surah: from.surah, ayah: from.ayah }, 'surah'); }}>{t(recite ? 'quranBarStop' : 'quranMenuRecite')}</BarAction> : undefined}
      menu={<QuranOptions t={t} themes={mode === 'arabic' && profile === 'hafs' && themeSource ? view.themes : undefined} onThemes={themes => setView({ themes })} floating={mode === 'arabic' && !noMushaf ? view.floating : undefined} onFloating={floating => setView({ floating })} onLists={() => setMarksTab('lists')} meaning={view.meaning} onMeaning={choice => setView({ meaning: choice })} gharib={gharib ? quranResourceName(gharib, lang) : null} fullscreen={immersive} choices={choices}
        onFullscreen={() => { if (immersive) leaveFullscreen(); else { setImmersive(true); void root.current?.requestFullscreen?.().catch(() => {}); } }}
        onCopyPage={mode === 'arabic' ? copyPage : undefined} onIntro={() => setShowIntro(value => !value)} onPlace={onPlace} onSettings={() => openSettingsWindow({ section: SCREEN_SETTINGS_SECTION.quran })}
        note={page?.layoutMode === 'adapted' ? <p className="px-2.5 py-1 text-xs leading-relaxed text-muted">{t('quranAdaptedWarshLayout')}</p> : layout?.mushaf?.previewDiffers ? <p data-mushaf-note className="px-2.5 py-1 text-xs leading-relaxed text-muted">{t('quranSetPreviewDiffers')}</p> : undefined} />}>
      {selection.script && profile ? <QuranBarSearch script={selection.script} profile={profile} translation={selection.translation} surahs={surahs} pages={layout ? total : 0} requested={searchRequest} onGo={reference => { setInspected(null); jumpReference(reference); }} onPage={number => { if (mode !== 'arabic') changeMode('arabic'); navigatePage(number); }} lang={lang} t={t} /> : undefined}
    </ScreenBar>
    {error && <p role="alert" className="absolute top-16 inset-x-3 mx-auto z-50 flex w-fit max-w-[90%] items-center gap-2 rounded-xl bg-surface border border-red-500 p-3 text-sm">{t(error)}<button type="button" aria-label={t('close')} onClick={() => setError(null)}><X className="size-4" /></button></p>}
    {notice && <p role="status" className="sr-only">{t(notice)}</p>}
    <div ref={body} className={`relative flex min-h-0 flex-1 overflow-hidden ${mode === 'arabic' && !noMushaf ? 'bg-white dark:bg-zinc-950' : ''}`}>
      {!empty && sideShown && <QuranSideList side={sideShown} onSide={side => setView({ side })} onClose={() => { if (verseWindow) setSideBesideWindow(false); else setView({ side: null }); }} surahs={surahs} surahPages={starts.surahs} juzPages={starts.juz} now={surahNow} page={pageNumber}
        onGo={reference => { setInspected(null); jumpReference(reference); }} onSearchText={text => setSearchRequest(prev => ({ text, key: (prev?.key ?? 0) + 1 }))} lang={lang} t={t} />}
      {!empty && barFirst && side}
      <div className="relative min-w-0 flex-1">{noMushaf ? <div data-quran-no-mushaf className="flex h-full flex-col overflow-y-auto p-4"><FeatureNotice id="quran" /><div className="m-auto w-full max-w-md rounded-2xl border border-subtle bg-surface p-8 text-center text-main shadow-sm">
          <BookOpen className="mx-auto mb-3 size-7 text-primary-text" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold leading-relaxed">{t('quranMushafNotInstalledTitle')}</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">{t('quranMushafNotInstalledBody')}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button type="button" data-quran-get-mushaf onClick={() => { if (onGetMushaf) onGetMushaf(); else onPlace('resources'); }} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-contrast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"><Download className="size-4" aria-hidden="true" />{t('quranGetMushaf')}</button>
            <button type="button" data-quran-have-file onClick={() => onPlace('resources')} className="cursor-pointer rounded-xl px-3 py-2 text-sm font-medium text-main hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus">{t('quranHaveMushafFile')}</button>
          </div>
        </div></div>
        : mode !== 'arabic' ? verseAt && selection.script && profile ? <QuranVerseList key={selection.script} at={verseAt} glow={glow} selection={selection} books={books} book={book} onBook={key => setView({ book: key })} onMoreBooks={() => onPlace('resources')} expand={view.expand} onExpand={expand => setView({ expand })} showWords={showWords} onShowWords={setShowWords} speed={view.scroll} onSpeed={scroll => setView({ scroll })} busy={ayah.busy || wordMenu || verseWindow !== null} surahs={surahs} t={t} lang={lang} audio={audioState}
          actions={ayah.actions} menu={ayah.menu} onMenu={setMenuOpen} highlights={highlights} positionOf={positionOf} notes={notes} onOpenNotes={ayah.openNotes} places={places.places} word={word} onOpen={openVerse} onVisible={onVisibleVerse} onSurah={surah => showSurah({ surah, ayah: 1 })} onFollow={showSurah} onIntro={() => setShowIntro(value => !value)} /> : null
        : <QuranMushafWorkspace pages={pages} failedPages={failedPages} onRetryPage={retryPage} onGetMushaf={() => onPlace('resources')} page={pageNumber} onPage={navigatePage} total={total} layout={layout?.id} selection={selection} metadata={metadata} surahs={surahs} t={t} lang={lang} dir={dir} view={pageView} onZoom={zoomBy}
          selected={inspected} onSelect={setInspected} glow={glow} activeAudio={audioState} actions={ayah.actions} menu={ayah.menu} onMenu={setMenuOpen} word={word} highlights={highlights} notes={notes} onOpenNotes={ayah.openNotes} places={places.places} onOpenPlaces={openPlaces} labelOf={ayah.label} onOpenVerse={openVerse} />}
        {showIntro && (intro || introPack) && <aside data-quran-popup className="[&>section]:mb-0 [&>section]:border-0 absolute start-3 top-3 z-40 w-96 max-w-[85%] max-h-[calc(100%-1.5rem)] overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-gutter:stable] bg-surface rounded-2xl border border-subtle shadow-xl">{introSources.length > 1 && <label className="flex flex-col gap-1 p-4 text-xs text-muted">{t('quranSurahIntroSource')}<select data-quran-intro-source value={surahInfo?.id || ''} onChange={event => setIntroPack(event.target.value)} className="rounded-lg border border-subtle bg-surface p-2 text-sm text-main">{introSources.map(source => <option key={source.id} value={source.id}>{quranResourceName(source, lang)}</option>)}</select></label>}{!intro ? <p role="status" className="p-4 text-sm leading-relaxed text-muted">{t('quranSurahIntroMissing')}<button type="button" className="ms-2 underline" onClick={() => setShowIntro(false)}>{t('quranClosePanel')}</button></p> : <QuranSurahIntroCard intro={intro} t={t} surah={surahs.find(surah => surah.number === intro.surahNumber)} derived={surahInfo?.language === 'ar'} onClose={() => setShowIntro(false)} />}</aside>}
      </div>
      {!empty && !barFirst && side}
      {verseWindow && profile && <QuranVerseWindow reference={verseWindow.reference} tab={verseWindow.tab} onTab={tab => setVerseWindow(value => value && { ...value, tab })} onReference={reference => setVerseWindow(value => value && { ...value, reference })} onClose={() => setVerseWindow(null)} selection={selection} metadata={metadata} sources={catalog.sources} profile={profile} surahs={surahs} actions={ayah.actions} onGoTo={reference => visit(reference)} t={t} lang={lang} dir={dir} />}
    </div>
    {!menuOpen && !ayah.busy && <QuranWordActions {...hover} items={ayah.menu} meaning={meaning ? <>{meaning.phrase && <b className="font-reading text-sm">{meaning.phrase}: </b>}{meaning.meaning}</> : undefined} meaningOn={view.meaning !== 'off'} onMeaning={showMeanings} onOpenChange={setWordMenu} t={t} />}
    {ayah.windows}
    {recite && <div data-quran-audio-dock className="relative z-30 shrink-0 motion-safe:animate-[quran-player-rise_320ms_cubic-bezier(.2,.8,.3,1)]"><QuranAudioPlayer request={recite} surahs={surahs} reciters={reciters} activeReciterId={activeReciterId} onSelectReciter={setActiveReciterId} t={t} lang={lang} dir={dir} onAyahChange={(surah, verse) => { if (mode !== 'arabic' && verseAt?.surah !== surah) moveTo({ surah, ayah: verse }); void jump(surah, verse); }} onAudioStateChange={setAudioState} onClose={() => { setRecite(null); setAudioState(null); }} /></div>}
    {mode === 'arabic' && !noMushaf && <QuranPageBar page={pageNumber} total={total} zoom={view.zoom} onPage={navigatePage} onZoom={zoomBy} surahAt={surahAt} juzAt={juzAt} lang={lang} t={t} />}
  </section>;
}
