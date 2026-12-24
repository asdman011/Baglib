'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, List, X } from 'lucide-react';
import type { QuranPassage, QuranReaderCatalog, QuranSurahIntro } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { JUZ_STARTS } from '../../../shared/quran-divisions';
import { quranLocalizedSource } from '../../../shared/quran-structure';
import { quranResourceName } from '../../../shared/quran-resource-names';
import { parseQuranTarget, studyLinkText } from '../../../shared/study-notes';
import { readSnapshot } from '../../../shared/workspace-tabs';
import { useQuranBookmarks } from '../../hooks/useQuranBookmarks';
import { openKnowledgeCard } from '../../libs/knowledge-card-context';
import { useListFilter, usePersonalLists } from '../../libs/personal-lists';
import { quranActionError } from '../../utils/quran-errors';
import { consumeQuranAyah, QURAN_OPEN_EVENT, type QuranTarget } from '../../utils/quran-navigation';
import { quranCopyText, quranReferenceLabel } from '../../utils/quran-reference-label';
import { openSettingsWindow, SCREEN_SETTINGS_SECTION } from '../../utils/settings-navigation';
import { formatPassageWithAnnotations } from '../../utils/share-with-annotations';
import { isTabEventTarget } from '../../utils/study-navigation';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { passageNote } from '../actions/passage-actions';
import { useOptionalTab, useTabKeysActive, useThemeLanguage } from '../context/WorkspaceContext';
import { FeatureNotice } from '../features/FeatureNotice';
import { loadQuranContinueReading, quranContinueKey, quranPageHint, saveContinueReading } from '../islamic/continue-reading';
import { readerProfileSelection } from '../islamic/reader-chrome';
import { ListFilterBar } from '../lists/PersonalListControls';
import { QuranAudioPlayer, type QuranAudioState } from './QuranAudioPlayer';
import { QuranMushafWorkspace } from './QuranMushafWorkspace';
import { QuranOptions, type QuranChoice, type QuranPlace } from './QuranOptions';
import { QuranPageBar } from './QuranPageBar';
import { QuranReadingModes } from './QuranReadingModes';
import { QuranSideList } from './QuranSideList';
import { QuranSurahIntroCard } from './QuranSurahIntroCard';
import { QuranVerseList } from './QuranVerseList';
import { QuranVerseWindow } from './QuranVerseWindow';
import { QuranWirdButton, useWirdReading } from './QuranWird';
import type { VerseActionHandlers } from './QuranWordActions';
import { chosenBook, quranBooks } from './quran-books';
import { quranPageKeyDelta, quranReadingKeyTarget } from './quran-page-keys';
import { QURAN_READING_MODE_SETTING, parseQuranReadingMode, type QuranReadingMode, type VerseReference, type VerseTab, type WordReference } from './quran-reading-mode';
import { mainQuranProfile, QURAN_PROFILE_SETTING, QURAN_ZOOM, useQuranViewPrefs, type QuranSide } from './quran-view-prefs';
import { useKhatmah } from './useKhatmah';
import { useMushafPages } from './useMushafPages';

const emptyCatalog: QuranReaderCatalog = { sources: [], presets: [] };
const emptySelection = { script: '', translation: '', meanings: '', transliteration: '', ayahTransliteration: '', tafsir: '' };
const SURAH_STARTS = Array.from({ length: 114 }, (_, index) => `${index + 1}:1`);

export function QuranReaderView({ visible = true, onPlace }: { visible?: boolean; onPlace: (place: QuranPlace) => void }) {
  // KEY-419: a hidden Quran tab (kept alive) must not turn pages on the focused tab's arrow keys.
  const keysActive = useTabKeysActive();
  const { t, lang, dir } = useThemeLanguage();
  const { openLink } = useOpenStudyLink();
  const root = useRef<HTMLElement>(null);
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
  const [audioAyah, setAudioAyah] = useState({ surah: 1, ayah: 1 });
  const [audioOpen, setAudioOpen] = useState(false);
  const [audioState, setAudioState] = useState<QuranAudioState | null>(null);
  const [inspected, setInspected] = useState<{ surah: number; ayah: number } | null>(null);
  const { lists } = usePersonalLists();
  const listFilter = useListFilter('ayah');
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
  const [audioRequest, setAudioRequest] = useState<{ key: number; word?: number; repeat?: boolean }>({ key: 0 });
  const moveTo = useCallback((reference: VerseReference) => {
    if (visibleTimer.current) { clearTimeout(visibleTimer.current); visibleTimer.current = null; }
    visibleRef.current = { surah: reference.surah, ayah: reference.ayah };
    setVerseAt({ surah: reference.surah, ayah: reference.ayah });
    setVisibleVerse({ surah: reference.surah, ayah: reference.ayah });
  }, []);
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.settings?.get(QURAN_READING_MODE_SETTING).then(value => { if (alive && value) setMode(parseQuranReadingMode(value)); }).catch(() => {});
    return () => { alive = false; if (visibleTimer.current) clearTimeout(visibleTimer.current); };
  }, []);
  const [intro, setIntro] = useState<QuranSurahIntro | null>(null);
  const [showIntro, setShowIntro] = useState(false);
  const api = () => (typeof window !== "undefined" ? window.electronAPI?.quran : undefined);
  const identity = useRef('');
  const customized = useRef(new Set<string>());
  const profile = catalog.sources.find(source => source.id === selection.script)?.profile;
  const { bookmarks, failed: bookmarksFailed } = useQuranBookmarks(profile);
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
  const themeSource = quranLocalizedSource(catalog.sources, 'ayah-theme', lang);
  const metadata = useMemo(() => ({ topics: topicSource?.id, themes: themeSource?.id, derived: topicSource?.language === 'ar' || themeSource?.language === 'ar' }), [topicSource, themeSource]);
  const { pages, total } = useMushafPages(layout?.id, selection.script, pageNumber, useCallback((cause: unknown) => setError(quranActionError(cause)), []));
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
              if (!customized.current.has(field) && !next[field]) next[field] = sources.find(source => source.kind === kind && source.profile === profile)?.id || '';
              if (next[field] && !sources.some(source => source.id === next[field])) next[field] = '';
            }
            return next;
          }
          const script = sources.find(source => source.kind === 'script' && source.profile === main) || sources.find(source => source.kind === 'script');
          const find = (kind: string) => sources.find(source => source.kind === kind && source.profile === script?.profile)?.id || '';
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
  const jumpReference = useCallback((reference: { surah: number; ayah: number }) => { navigationVersion.current++; resumeLocation.current = null; setAudioOpen(false); setAudioState(null); moveTo(reference); void jump(reference.surah, reference.ayah); }, [jump, moveTo]);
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
      setAudioOpen(false); setAudioState(null);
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
  const changeScript = (script: string) => {
    if (script === selection.script) return;
    navigationVersion.current++;
    resumeLocation.current = null;
    setAudioOpen(false); setAudioState(null); setInspected(null); setPageNumber(1); setLayoutId('');
    setVerseWindow(null); setVerseAt(null); setVisibleVerse(null); visibleRef.current = null;
    setStudyTarget(null); setPendingTarget(null); setIntro(null); void window.electronAPI?.settings?.set(QURAN_PROFILE_SETTING, catalog.sources.find(source => source.id === script)?.profile ?? 'hafs').catch(() => {}); setActiveReciterId(catalog.sources.find(source => source.kind === 'recitation' && source.profile === catalog.sources.find(source => source.id === script)?.profile)?.id || '');
    setSelection(readerProfileSelection(catalog.sources, script));
  };
  const startAudio = (reference: { surah: number; ayah: number; word?: number; repeat?: boolean }) => {
    setAudioRequest(previous => ({ key: previous.key + 1, word: reference.word, repeat: reference.repeat }));
    setAudioAyah({ surah: reference.surah, ayah: reference.ayah });
    setAudioOpen(true);
  };
  const verseName = (surah: number) => { const entry = surahs.find(item => item.number === surah); return (lang === 'ar' ? entry?.arabic : entry?.name) || t('quranSurahNumber', { number: surah }); };
  const verseActions: VerseActionHandlers = {
    play: reciters.length ? startAudio : undefined,
    repeat: reciters.length ? reference => startAudio({ ...reference, word: 1, repeat: true }) : undefined,
    bookmark: async reference => {
      const label = quranReferenceLabel({ surah: reference.surah, from: reference.ayah, to: reference.ayah }, lang);
      try {
        await window.electronAPI.studyNotes.save({ title: label, content: studyLinkText(`quran:${profile}:${reference.surah}:${reference.ayah}`, label), aliases: [], tags: ['bookmark'] });
        window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
        setNotice('quranVerseSaved');
      } catch { setError('quranStorageError'); }
    },
    unsave: async reference => {
      const label = quranReferenceLabel({ surah: reference.surah, from: reference.ayah, to: reference.ayah }, lang);
      const target = `quran:${profile}:${reference.surah}:${reference.ayah}`;
      try {
        // Only the note this button made: one with words of the reader's own is theirs to delete.
        const own = (await window.electronAPI.studyNotes.list()).filter(note => note.tags.length === 1 && note.tags[0] === 'bookmark' && (note.content.trim() === studyLinkText(target, label) || /^\[\[[^\]]*\]\]$/u.test(note.content.trim()) && note.content.includes(`${target}|`)));
        if (!own.length) { setNotice('quranSavedKept'); return; }
        await Promise.all(own.map(note => window.electronAPI.studyNotes.remove(note.id)));
        window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
      } catch { setError('quranStorageError'); }
    },
    note: reference => passageNote(`quran:${profile}:${reference.surah}:${reference.ayah}`, `${verseName(reference.surah)} ${reference.surah}:${reference.ayah}`),
    more: reference => setVerseWindow({ reference, tab: 'tafsir' }),
    card: (reference, word) => openKnowledgeCard({ text: word.text, x: word.x, y: word.y, context: { kind: 'quran', ref: `quran:${reference.surah}:${reference.ayah}`, label: `${reference.surah}:${reference.ayah}`, surah: reference.surah, ayah: reference.ayah, script: selection.script, tafsir: selection.tafsir, wordIndex: reference.word } }),
    isBookmarked: reference => bookmarks.some(bookmark => bookmark.surah === reference.surah && bookmark.ayah === reference.ayah),
  };
  const openVerse = (reference: WordReference, tab: VerseTab = 'tafsir') => setVerseWindow({ reference, tab });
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
  const openSide = (side: QuranSide) => setView({ side: view.side === side ? null : side });
  const zoomBy = useCallback((step: 1 | -1) => setView({ zoom: view.zoom + step * QURAN_ZOOM.step }), [setView, view.zoom]);
  const book = chosenBook(books, view.book, lang);
  const recitations = catalog.sources.filter(item => item.kind === 'script');
  const options = (kind: string) => catalog.sources.filter(item => item.kind === kind && item.profile === profile).map(item => ({ value: item.id, label: quranResourceName(item, lang) }));
  const pick = useCallback((field: keyof typeof emptySelection, value: string) => { customized.current.add(field); setSelection(previous => ({ ...previous, [field]: value })); }, []);
  // Only what there is a choice about is offered. (The handlers below touch refs, but only when a choice is made.)
  // eslint-disable-next-line react-hooks/refs
  const choices: QuranChoice[] = [
    { id: 'recitation', label: 'quranWirdProfileLabel' as const, value: selection.script, options: recitations.map(item => ({ value: item.id, label: t(item.profile === 'warsh' ? 'quranProfileWarsh' : 'quranProfileHafs') })), onChange: (value: string) => changeScript(value) },
    { id: 'layout', label: 'quranCatLayout' as const, value: layout?.id ?? '', options: layouts.map(item => ({ value: item.id, label: quranResourceName(item, lang) })), onChange: setLayoutId },
    { id: 'reciter', label: 'quranCatRecitation' as const, value: activeReciterId, options: reciters.map(item => ({ value: item.id, label: quranResourceName(item, lang) })), onChange: setActiveReciterId },
    { id: 'meanings', label: 'quranMeaningsChoice' as const, value: selection.meanings, options: options('word-translation'), off: true, onChange: (value: string) => pick('meanings', value) },
    { id: 'ayah-transliteration', label: 'quranAyahTransliterationChoice' as const, value: selection.ayahTransliteration, options: options('ayah-transliteration'), off: true, onChange: (value: string) => pick('ayahTransliteration', value) },
    { id: 'transliteration', label: 'quranTransliterationChoice' as const, value: selection.transliteration, options: options('word-transliteration'), off: true, onChange: (value: string) => pick('transliteration', value) },
  ].filter(choice => choice.options.length > (choice.off ? 0 : 1));
  const copyPage = page ? () => {
    const plain = quranCopyText(page.words.filter(word => word.type !== 'aya-mark').map(word => word.canonicalText || word.textHafs || '').join(' '), { surah: page.surahStart, ayah: page.ayahStart }, lang, { surah: page.surahEnd, ayah: page.ayahEnd });
    void formatPassageWithAnnotations(plain, { target: `quran:${page.profile}:${page.surahStart}:${page.ayahStart}-${page.ayahEnd}` }, lang, t).then(copy);
  } : undefined;
  const icon = 'shrink-0 cursor-pointer rounded-lg p-2 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus aria-pressed:bg-canvas aria-pressed:text-primary-text';
  const empty = looked && catalog.sources.length === 0;
  return <section ref={root} dir={dir} data-quran-reader data-quran-profile={profile} data-immersive={immersive || undefined} className={immersive ? 'fixed inset-0 z-[100] flex flex-col bg-canvas text-main overflow-hidden' : 'relative flex flex-col flex-1 min-h-0 min-w-0 h-full overflow-hidden text-main'} aria-label={t('quranRead')}>
    <header data-quran-bar className="relative z-40 flex shrink-0 items-center gap-2 border-b border-subtle bg-surface px-3 py-2">
      <button type="button" data-quran-contents aria-expanded={view.side !== null && view.side !== 'saved'} title={t('quranContents')} onClick={() => openSide(view.side === 'juz' ? 'juz' : 'surahs')} className="inline-flex min-w-0 max-w-52 cursor-pointer items-center gap-2 rounded-xl border border-subtle px-3 py-1.5 text-sm font-semibold leading-relaxed hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus aria-expanded:bg-canvas"><List className="size-4 shrink-0" aria-hidden="true" /><span className="truncate">{verseName(surahNow)}</span></button>
      <QuranReadingModes mode={mode} onChange={changeMode} t={t} />
      <span className="flex-1" />
      <QuranWirdButton khatmah={khatmah} source={source} page={pageNumber} onOpenPage={(plan, number) => { if (mode !== 'arabic') changeMode('arabic'); navigationVersion.current++; if (plan.script !== selection.script) setSelection(readerProfileSelection(catalog.sources, plan.script)); setLayoutId(plan.layout); setInspected(null); setPageNumber(number); }} />
      <button type="button" data-quran-saved aria-pressed={view.side === 'saved'} title={t('quranSaved')} aria-label={t('quranSaved')} onClick={() => openSide('saved')} className={icon}><Bookmark className="size-4.5" aria-hidden="true" /></button>
      <QuranOptions t={t} themes={mode === 'arabic' && profile === 'hafs' && themeSource ? view.themes : undefined} onThemes={themes => setView({ themes })} fullscreen={immersive} choices={choices}
        onFullscreen={() => { if (immersive) leaveFullscreen(); else { setImmersive(true); void root.current?.requestFullscreen?.().catch(() => {}); } }}
        onCopyPage={mode === 'arabic' ? copyPage : undefined} onIntro={() => setShowIntro(value => !value)} onPlace={onPlace} onSettings={() => openSettingsWindow({ section: SCREEN_SETTINGS_SECTION.quran })}
        note={page?.layoutMode === 'adapted' ? <p className="px-2.5 py-1 text-xs leading-relaxed text-muted">{t('quranAdaptedWarshLayout')}</p> : layout?.mushaf?.previewDiffers ? <p data-mushaf-note className="px-2.5 py-1 text-xs leading-relaxed text-muted">{t('quranSetPreviewDiffers')}</p> : undefined} />
    </header>
    {error && <p role="alert" className="absolute top-16 inset-x-3 mx-auto z-50 flex w-fit max-w-[90%] items-center gap-2 rounded-xl bg-surface border border-red-500 p-3 text-sm">{t(error)}<button type="button" aria-label={t('close')} onClick={() => setError(null)}><X className="size-4" /></button></p>}
    {notice && <p role="status" className="sr-only">{t(notice)}</p>}
    <div className="relative flex min-h-0 flex-1">
      {view.side && <QuranSideList side={view.side} onSide={side => setView({ side })} onClose={() => setView({ side: null })} surahs={surahs} surahPages={starts.surahs} juzPages={starts.juz} now={surahNow} page={pageNumber} bookmarks={bookmarks} failed={bookmarksFailed}
        lists={<ListFilterBar kind="ayah" lists={lists} filter={listFilter} className="mt-2 border-t border-subtle p-2" onOpen={(item, more) => { void openLink(item.itemRef, { ...more, title: item.label }).catch(() => setError('quranReaderError')); }} />}
        onGo={reference => { setInspected(view.side === 'saved' ? { surah: reference.surah, ayah: reference.ayah } : null); jumpReference(reference); }} lang={lang} t={t} />}
      <div className="relative min-w-0 flex-1">{empty ? <div className="h-full overflow-y-auto p-4"><FeatureNotice id="quran" /><p role="status" className="mx-auto max-w-3xl p-4 text-sm leading-loose text-muted">{t('quranMushafLayoutRequired')}</p></div>
        : mode !== 'arabic' ? verseAt && selection.script && profile ? <QuranVerseList key={selection.script} mode={mode} at={verseAt} selection={selection} books={books} book={view.book === 'none' && mode === 'verse' ? undefined : book} onBook={key => setView({ book: key })} onMoreBooks={() => onPlace('resources')} showWords={showWords} onShowWords={setShowWords} surahs={surahs} t={t} lang={lang} audio={audioState} actions={verseActions} onOpen={openVerse} onVisible={onVisibleVerse} onSurah={surah => jumpReference({ surah, ayah: 1 })} onIntro={() => setShowIntro(value => !value)} onCopy={copy} /> : null
        : <QuranMushafWorkspace pages={pages} page={pageNumber} onPage={navigatePage} total={total} selection={selection} metadata={metadata} surahs={surahs} t={t} lang={lang} dir={dir} view={view} onZoom={zoomBy}
          selected={inspected} onSelect={setInspected} bookmarks={bookmarks} activeAudio={audioState} canPlay={reciters.length > 0} onStartAudio={startAudio} onOpenVerse={(reference, tab) => openVerse({ surah: reference.surah, ayah: reference.ayah, word: reference.word ?? 1 }, tab)} onCopyText={copy} verseActions={verseActions} />}</div>
      {verseWindow && profile && <QuranVerseWindow reference={verseWindow.reference} tab={verseWindow.tab} onTab={tab => setVerseWindow(value => value && { ...value, tab })} onReference={reference => setVerseWindow(value => value && { ...value, reference })} onClose={() => setVerseWindow(null)} selection={selection} metadata={metadata} sources={catalog.sources} profile={profile} surahs={surahs} actions={verseActions} onGoTo={reference => { jumpReference(reference); setInspected(reference); }} onCopy={copy} t={t} lang={lang} dir={dir} />}
      {showIntro && (intro || introPack) && <aside data-quran-popup className="[&>section]:mb-0 [&>section]:border-0 absolute start-3 sm:start-14 top-3 z-40 w-96 max-w-[85%] max-h-[calc(100%-1.5rem)] overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-gutter:stable] bg-surface rounded-2xl border border-subtle shadow-xl">{introSources.length > 1 && <label className="flex flex-col gap-1 p-4 text-xs text-muted">{t('quranSurahIntroSource')}<select data-quran-intro-source value={surahInfo?.id || ''} onChange={event => setIntroPack(event.target.value)} className="rounded-lg border border-subtle bg-surface p-2 text-sm text-main">{introSources.map(source => <option key={source.id} value={source.id}>{quranResourceName(source, lang)}</option>)}</select></label>}{!intro ? <p role="status" className="p-4 text-sm leading-relaxed text-muted">{t('quranSurahIntroMissing')}<button type="button" className="ms-2 underline" onClick={() => setShowIntro(false)}>{t('quranClosePanel')}</button></p> : <QuranSurahIntroCard intro={intro} t={t} surah={surahs.find(surah => surah.number === intro.surahNumber)} derived={surahInfo?.language === 'ar'} onClose={() => setShowIntro(false)} />}</aside>}
      {audioOpen && <div data-quran-audio-dock className="absolute bottom-3 inset-x-0 mx-auto z-40 w-[min(54rem,calc(100%-2.5rem))] max-h-[70%] overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-gutter:stable] [&>div]:!relative [&>div]:!inset-auto [&>div]:!m-0 [&>div]:!max-w-none"><QuranAudioPlayer surah={audioAyah.surah} ayah={audioAyah.ayah} surahCount={surahs.find(surah => surah.number === audioAyah.surah)?.count || 300} reciters={reciters} activeReciterId={activeReciterId} onSelectReciter={setActiveReciterId} t={t} lang={lang} dir={dir} onAyahChange={(surah, ayah) => { setAudioAyah({ surah, ayah }); if (mode !== 'arabic' && verseAt?.surah !== surah) moveTo({ surah, ayah }); void jump(surah, ayah); }} onAudioStateChange={setAudioState} request={audioRequest} onClose={() => { setAudioOpen(false); setAudioState(null); }} /></div>}
    </div>
    {mode === 'arabic' && !empty && <QuranPageBar page={pageNumber} total={total} zoom={view.zoom} onPage={navigatePage} onZoom={zoomBy} surahAt={surahAt} juzAt={juzAt} lang={lang} t={t} />}
  </section>;
}
