'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Compass, X } from 'lucide-react';
import { useTabReading, useTabView, useThemeLanguage, useWorkspaceLibraryActions, useWorkspaceOverlayActions } from '../context/WorkspaceContext';
import { openAddMaterial } from '../add-material/open';
import { Button, useToast } from '../ui';
import { queueAnkiView, requestRevisionIntent } from '../../libs/revision-intent';
import { firstBookLang } from '../../../shared/first-book';
import { TOUR_IDS, welcomeDue, type TourId } from '../../../shared/onboarding';
import { ensureExampleDeck, removeExampleDeck } from './example-deck';
import { CHAPTER_DONE_BY, pageOfStep, resumeStep, TOURS, TOUR_FOR_VIEW, TOUR_NAMES, viewOfTour, type TourMove, type TourStep } from './tour-model';
import { findMark, readerPage } from './tour-dom';
import { dismissOverlaysForTour, watchTyping } from './tour-overlays';
import { loadOnboarding, saveOnboarding, START_TOUR_EVENT, useOnboarding } from './tour-store';

// The guide itself is only loaded when someone asks for it.
const TourPlayer = React.lazy(() => import('./TourPlayer'));
const WelcomeScreen = React.lazy(() => import('./WelcomeScreen').then(module => ({ default: module.WelcomeScreen })));

const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
const dialogOpen = () => Boolean(document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]'));

/** The welcome, the offers of a tour, and the tour that is playing (KEY-794, KEY-798). */
export function TourHost({ ready }: { ready: boolean }) {
  const { t, dir, lang } = useThemeLanguage();
  const { viewMode, setViewMode, openBookForReading, activeBook } = useTabView();
  const { setReadingPage } = useTabReading();
  const { refreshBooks } = useWorkspaceLibraryActions();
  const { setIsSupportSheetOpen, setCommandPaletteOpen, setSearchHubOpen, setIsImportWizardOpen } = useWorkspaceOverlayActions();
  const { showToast } = useToast();
  const saved = useOnboarding();
  const [welcome, setWelcome] = useState(false);
  const [playing, setPlaying] = useState<{ tour: TourId; step?: string; run: number } | null>(null);
  const [offer, setOffer] = useState<TourId | null>(null);
  // FST-05: in an empty library there is only one thing to show, how a book comes into it. The guide waits for the first book.
  const [firstBookAsk, setFirstBookAsk] = useState<'no' | 'shown' | 'later'>('no');
  const second = typeof window !== 'undefined' && Boolean(window.electronAPI?.workspaceWindow?.isSecondary);
  const held = second || (typeof window !== 'undefined' && Boolean(window.electronAPI?.workspaceWindow?.holdScreenGuides));

  useEffect(() => {
    if (!ready || second) return;
    let alive = true;
    void loadOnboarding().then(value => { if (alive && value && welcomeDue(value)) setWelcome(true); }, () => {});
    return () => { alive = false; };
  }, [ready, second]);

  /** Opens the first book on a page. It is put in the library first, when it isn't there. */
  const openId = activeBook?.id;
  const openFirstBook = useCallback(async (page: number) => {
    try {
      const language = firstBookLang(openId) ?? lang;
      const book = await window.electronAPI.ensureFirstBook(language);
      if (openId !== book.id || viewMode !== 'reader') {
        await refreshBooks();
        openBookForReading(book);
      }
      if (page > 0) {
        setReadingPage(page);
        // A tab that wakes up goes back to its last page a moment later, so look again until the book stands on this one.
        for (let looks = 0, settled = 0; looks < 40 && settled < 4; looks += 1) {
          await wait(100);
          const now = readerPage();
          settled = now === page ? settled + 1 : 0;
          if (now && now !== page) setReadingPage(page);
        }
      }
      return true;
    } catch (error) {
      console.error('[tours] the first book could not be opened:', error);
      showToast({ message: t('studyActionFailed'), type: 'danger' });
      return false;
    }
  }, [openId, lang, openBookForReading, refreshBooks, setReadingPage, showToast, t, viewMode]);

  const start = useCallback(async (tour: TourId, step?: string) => {
    setOffer(null);
    setWelcome(false);
    setIsSupportSheetOpen(false);
    setCommandPaletteOpen(false);
    setSearchHubOpen(false);
    // FST-04: let workspace overlays unmount, then close any open dialogs over the page
    // unless a window holds unsaved work or shows its own confirmation question.
    await wait(20);
    if (!await dismissOverlaysForTour()) { showToast({ message: t('tourCloseWindowFirst') }); return; }
    if (tour === 'firstBook') {
      const first = step ?? resumeStep(undefined);
      if (!await openFirstBook(pageOfStep(first))) return;
      setPlaying(current => ({ tour, step: first, run: (current?.run ?? 0) + 1 }));
      return;
    }
    const view = viewOfTour(tour);
    if (view && view !== viewMode) setViewMode(view);
    if (tour === 'cards') {
      try {
        await ensureExampleDeck(t);
        // From a review, or from the card list, back to the decks.
        window.dispatchEvent(new Event('baglib:open-cards'));
        queueAnkiView({ view: 'decks' });
      } catch (error) {
        console.error('[tours] the example deck could not be made:', error);
        showToast({ message: t('studyActionFailed'), type: 'danger' });
        return;
      }
    }
    setPlaying(current => ({ tour, run: (current?.run ?? 0) + 1 }));
  }, [openFirstBook, setCommandPaletteOpen, setIsSupportSheetOpen, setSearchHubOpen, setViewMode, showToast, t, viewMode]);

  /** KEY-803: the demo books, for someone who wants to try the readers before adding books of their own. */
  const addDemoBooks = useCallback(async () => {
    setCommandPaletteOpen(false);
    setIsImportWizardOpen(false);
    try {
      const [fit, scan] = await window.electronAPI.ensureDemoBooks(lang);
      await refreshBooks();
      setViewMode('library');
      showToast({ message: t('demoBooksAdded', { first: fit.title, second: scan.title }) });
    } catch (error) {
      console.error('[tours] the demo books could not be added:', error);
      showToast({ message: t('studyActionFailed'), type: 'danger' });
    }
  }, [lang, refreshBooks, setCommandPaletteOpen, setIsImportWizardOpen, setViewMode, showToast, t]);
  useEffect(() => {
    if (second) return;
    const add = () => { void addDemoBooks(); };
    window.addEventListener('baglib:add-demo-books', add);
    return () => window.removeEventListener('baglib:add-demo-books', add);
  }, [second, addDemoBooks]);

  const latest = useRef(start);
  useEffect(() => watchTyping(), []);
  useEffect(() => { latest.current = start; });
  useEffect(() => {
    if (second) return;
    const ask = (event: Event) => {
      const { tour, step } = (event as CustomEvent<{ tour?: string; step?: string }>).detail ?? {};
      const id = TOUR_IDS.find(entry => entry === tour);
      if (id) void latest.current(id, step);
    };
    const again = () => { void latest.current('firstBook'); };
    const greet = () => { setPlaying(null); setIsSupportSheetOpen(false); setWelcome(true); };
    window.addEventListener(START_TOUR_EVENT, ask);
    window.addEventListener('baglib:replay-tour', again);
    window.addEventListener('baglib:first-run', greet);
    return () => { window.removeEventListener(START_TOUR_EVENT, ask); window.removeEventListener('baglib:replay-tour', again); window.removeEventListener('baglib:first-run', greet); };
  }, [second, setIsSupportSheetOpen]);

  // The first time a screen opens, a small card offers its tour. It takes no focus and covers nothing in the middle.
  const due = TOUR_FOR_VIEW[viewMode];
  const offered = !saved?.seen || !due || Boolean(saved.tours?.offered?.[due] || saved.tours?.done?.[due]) || !saved.tours?.firstSteps;
  useEffect(() => {
    if (!ready || held || welcome || playing || offered || !due) return;
    let timer = 0;
    const look = () => {
      if (due === 'library' && findMark('[data-library-empty]')) {
        if (!dialogOpen()) setFirstBookAsk(now => now === 'no' ? 'shown' : now);
        timer = window.setTimeout(look, 1500);
        return;
      }
      // Not over a dialog, and not before what it begins with is on the screen. The example deck is made when the guide begins.
      const known = (step: TourStep) => step.unless && 'mark' in step.unless && findMark(step.unless.mark);
      const there = Boolean(TOURS[due].find(step => !known(step))?.target.marks?.some(mark => findMark(mark))) || Boolean(due === 'cards' && findMark('[data-deck-manager]'));
      if (!there || dialogOpen()) { timer = window.setTimeout(look, 1500); return; }
      setFirstBookAsk('later');
      setOffer(due);
      void saveOnboarding({ tours: { offered: { [due]: true } } });
    };
    timer = window.setTimeout(look, 1200);
    return () => window.clearTimeout(timer);
  }, [ready, held, welcome, playing, offered, due]);
  const offerNow = offer && offer === due && !playing && !welcome ? offer : null;

  const askFirstBook = firstBookAsk === 'shown' && viewMode === 'library' && !offered && !offer && !playing && !welcome;

  const addBooks = () => {
    setPlaying(null);
    void saveOnboarding({ tours: { done: { firstBook: true }, at: undefined } });
    setViewMode('library');
    openAddMaterial();
  };
  const onMove = useCallback((move: TourMove) => {
    if (move.open === 'review') requestRevisionIntent({ kind: 'review', deckId: null });
    else if (move.open === 'view') setViewMode(move.view);
    else void openFirstBook(move.page);
  }, [openFirstBook, setViewMode]);
  const onDone = useCallback((step: TourStep) => {
    const chapter = playing?.tour === 'firstBook' ? CHAPTER_DONE_BY[step.id] : undefined;
    if (chapter) void saveOnboarding({ tours: { chapters: { [chapter]: true } } });
  }, [playing?.tour]);
  const onStep = useCallback((step: TourStep) => {
    if (playing?.tour === 'firstBook') void saveOnboarding({ tours: { at: step.id } });
  }, [playing?.tour]);

  return <>
    {welcome && <React.Suspense fallback={null}><WelcomeScreen
      onStart={() => { void saveOnboarding({ seen: true, introDone: true, tours: { firstSteps: 'shown' } }); void start('firstBook'); }}
      onLeave={() => { setWelcome(false); void saveOnboarding({ seen: true, introDone: true, tours: { firstSteps: 'shown' } }); setViewMode('dashboard'); }} /></React.Suspense>}
    {askFirstBook && <aside dir={dir} data-tour-first-book aria-label={t('tourFirstTitle')} className="tour-card fixed bottom-24 end-5 z-[80] w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-subtle bg-surface p-4 text-start shadow-xl">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">{t('navLibrary')}</p>
          <p className="mt-1 text-sm font-semibold leading-relaxed text-text">{t('tourFirstTitle')}</p>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{t('tourFirstBody')}</p>
        </div>
        <button type="button" onClick={() => setFirstBookAsk('later')} aria-label={t('tourLater')} title={t('tourLater')} className="-me-1.5 -mt-1.5 rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus"><X className="size-4" aria-hidden="true" /></button>
      </div>
      <div className="mt-3 flex gap-2"><Button size="sm" data-tour-first-add onClick={() => { setFirstBookAsk('later'); openAddMaterial(); }}>{t('addBooks')}</Button><Button size="sm" variant="ghost" onClick={() => setFirstBookAsk('later')}>{t('tourLater')}</Button></div>
    </aside>}
    {offerNow && <aside dir={dir} data-tour-offer={offerNow} aria-label={t('tourOfferTitle', { name: t(TOUR_NAMES[offerNow]) })} className="tour-card fixed bottom-24 end-5 z-[80] w-[min(18rem,calc(100vw-2rem))] rounded-2xl border border-subtle bg-surface p-4 text-start text-main shadow-xl">
      <div className="flex items-start gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary-text"><Compass className="size-4" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-relaxed text-text">{t('tourOfferTitle', { name: t(TOUR_NAMES[offerNow]) })}</p>
          <p className="text-xs leading-relaxed text-muted">{t('tourOfferBody')}</p>
        </div>
        <button type="button" data-tour-offer-no onClick={() => setOffer(null)} aria-label={t('tourOfferNo')} title={t('tourOfferNo')} className="-me-1.5 -mt-1.5 rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus"><X className="size-4" aria-hidden="true" /></button>
      </div>
      <div className="mt-3 flex gap-2"><Button size="sm" data-tour-offer-yes onClick={() => void start(offerNow)}>{t('tourOfferYes')}</Button><Button size="sm" variant="ghost" onClick={() => setOffer(null)}>{t('tourOfferNo')}</Button></div>
    </aside>}
    {playing && <React.Suspense fallback={null}><TourPlayer key={playing.run} tour={playing.tour} startAt={playing.step}
      onStep={onStep} onDone={onDone} onMove={onMove} onAddBooks={addBooks}
      onTidy={() => {
        void saveOnboarding({ tours: { done: { cards: true }, at: undefined } });
        setPlaying(null);
        void removeExampleDeck().then(() => showToast({ message: t('exampleDeckGone') }), () => showToast({ message: t('studyActionFailed'), type: 'danger' }));
      }}
      onLeave={() => { setPlaying(null); if (playing.tour === 'firstBook') showToast({ message: t('tourLeftToast') }); }}
      onEnd={() => { void saveOnboarding({ tours: { done: { [playing.tour]: true }, at: undefined } }); setPlaying(null); }} /></React.Suspense>}
  </>;
}
