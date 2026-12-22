'use client';
/**
 * KEY-670: first-use screen guides. The first time a main screen opens, a short full-screen guide shows.
 * Every guide has the same layout: an animated scene on top, then the text, then the step dots and buttons.
 * The first card always greets the user and says what this place is ("This is your library").
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen, BookOpenText, CalendarCheck, FileText, FolderPlus, Highlighter, Layers, Library, Link2, ListTree,
  NotebookPen, PanelRight, PenLine, RotateCcw, ScrollText, Search, Settings2, Sparkles, Star, type LucideIcon,
} from 'lucide-react';
import { useTabView, useThemeLanguage } from '../context/WorkspaceContext';
import type { TranslationKey } from '../../translations';
import {
  ONBOARDING_KEY,
  resolveOnboardingArrowDelta,
  screenGuideDue,
  screenGuideForView,
  withScreenGuideSeen,
  type ScreenGuideId,
} from '../../../shared/onboarding';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

interface GuideFeature { icon: LucideIcon; title: TranslationKey; body: TranslationKey }
export interface ScreenGuideContent {
  icon: LucideIcon;
  orbit: readonly LucideIcon[];
  title: TranslationKey;
  body: TranslationKey;
  features: readonly [GuideFeature, GuideFeature, GuideFeature];
  tip: TranslationKey;
  tipIcon: LucideIcon;
}

export const SCREEN_GUIDES: Readonly<Record<ScreenGuideId, ScreenGuideContent>> = {
  library: {
    icon: Library, orbit: [BookOpen, FileText, FolderPlus, Search],
    title: 'screenGuideLibraryTitle', body: 'screenGuideLibraryBody',
    features: [
      { icon: FolderPlus, title: 'screenGuideLibraryF1', body: 'screenGuideLibraryF1Body' },
      { icon: Search, title: 'screenGuideLibraryF2', body: 'screenGuideLibraryF2Body' },
      { icon: ListTree, title: 'screenGuideLibraryF3', body: 'screenGuideLibraryF3Body' },
    ],
    tip: 'screenGuideLibraryTip', tipIcon: BookOpenText,
  },
  reader: {
    icon: BookOpenText, orbit: [Highlighter, Layers, PanelRight, Search],
    title: 'screenGuideReaderTitle', body: 'screenGuideReaderBody',
    features: [
      { icon: Highlighter, title: 'screenGuideReaderF1', body: 'screenGuideReaderF1Body' },
      { icon: Layers, title: 'screenGuideReaderF2', body: 'screenGuideReaderF2Body' },
      { icon: PanelRight, title: 'screenGuideReaderF3', body: 'screenGuideReaderF3Body' },
    ],
    tip: 'screenGuideReaderTip', tipIcon: Settings2,
  },
  notes: {
    icon: NotebookPen, orbit: [PenLine, Link2, Search, FileText],
    title: 'screenGuideNotesTitle', body: 'screenGuideNotesBody',
    features: [
      { icon: PenLine, title: 'screenGuideNotesF1', body: 'screenGuideNotesF1Body' },
      { icon: Link2, title: 'screenGuideNotesF2', body: 'screenGuideNotesF2Body' },
      { icon: Search, title: 'screenGuideNotesF3', body: 'screenGuideNotesF3Body' },
    ],
    tip: 'screenGuideNotesTip', tipIcon: Sparkles,
  },
  cards: {
    icon: RotateCcw, orbit: [Layers, CalendarCheck, Star, BookOpen],
    title: 'screenGuideCardsTitle', body: 'screenGuideCardsBody',
    features: [
      { icon: CalendarCheck, title: 'screenGuideCardsF1', body: 'screenGuideCardsF1Body' },
      { icon: Layers, title: 'screenGuideCardsF2', body: 'screenGuideCardsF2Body' },
      { icon: Star, title: 'screenGuideCardsF3', body: 'screenGuideCardsF3Body' },
    ],
    tip: 'screenGuideCardsTip', tipIcon: Highlighter,
  },
  sunnah: {
    icon: ScrollText, orbit: [BookOpen, Search, Link2, ListTree],
    title: 'screenGuideSunnahTitle', body: 'screenGuideSunnahBody',
    features: [
      { icon: ListTree, title: 'screenGuideSunnahF1', body: 'screenGuideSunnahF1Body' },
      { icon: Search, title: 'screenGuideSunnahF2', body: 'screenGuideSunnahF2Body' },
      { icon: Link2, title: 'screenGuideSunnahF3', body: 'screenGuideSunnahF3Body' },
    ],
    tip: 'screenGuideSunnahTip', tipIcon: Settings2,
  },
};

export const SCREEN_GUIDE_STEPS = 3;

export function greetingKey(hour: number): TranslationKey {
  if (hour >= 4 && hour < 12) return 'dashGreetingMorning';
  if (hour >= 12 && hour < 17) return 'dashGreetingAfternoon';
  return 'dashGreetingEvening';
}

const delay = (ms: number) => ({ '--guide-delay': `${ms}ms` } as React.CSSProperties);

/** Step 1: the screen's own icon rises in the middle, small related icons drift around it. */
function WelcomeScene({ guide }: { guide: ScreenGuideContent }) {
  const Icon = guide.icon;
  return (
    <div aria-hidden="true" data-screen-guide-scene="welcome" className="relative grid h-full place-items-center">
      <span className="screen-guide-halo absolute size-44 rounded-full bg-primary/10" />
      <span className="screen-guide-halo absolute size-64 rounded-full border border-primary/15" style={delay(400)} />
      {guide.orbit.map((Orbit, index) => (
        <span
          key={index}
          className="screen-guide-orbit absolute grid size-11 place-items-center rounded-xl border border-subtle bg-surface text-primary-text shadow-sm"
          style={{ ...delay(250 + index * 140), insetInlineStart: `${[14, 72, 20, 78][index]}%`, insetBlockStart: `${[18, 14, 70, 66][index]}%` }}
        >
          <Orbit className="size-5" />
        </span>
      ))}
      <span className="screen-guide-hero relative grid size-24 place-items-center rounded-3xl bg-primary text-primary-contrast shadow-lg">
        <Icon className="size-11" strokeWidth={1.8} />
      </span>
    </div>
  );
}

/** Step 2: three things the screen does slide in one after another. */
function FeaturesScene({ guide, t }: { guide: ScreenGuideContent; t: Translate }) {
  return (
    <ul data-screen-guide-scene="features" className="mx-auto grid h-full w-full max-w-lg content-center gap-3">
      {guide.features.map((feature, index) => {
        const Icon = feature.icon;
        return (
          <li key={feature.title} className="screen-guide-feature flex items-start gap-3 rounded-2xl border border-subtle bg-surface p-3.5 shadow-sm" style={delay(120 + index * 220)}>
            <span className="screen-guide-feature-icon grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary-text" style={delay(300 + index * 220)}>
              <Icon className="size-5" />
            </span>
            <span className="min-w-0 space-y-0.5 text-start">
              <span className="block text-sm font-semibold leading-relaxed text-text">{t(feature.title)}</span>
              <span className="block text-xs leading-loose text-muted">{t(feature.body)}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Step 3: a calm "you're ready" mark with the one tip for getting started. */
function ReadyScene({ guide }: { guide: ScreenGuideContent }) {
  const Icon = guide.tipIcon;
  return (
    <div aria-hidden="true" data-screen-guide-scene="ready" className="relative grid h-full place-items-center">
      <span className="screen-guide-ring absolute size-36 rounded-full border-2 border-primary/30" />
      <span className="screen-guide-ring absolute size-36 rounded-full border-2 border-primary/20" style={delay(700)} />
      <span className="screen-guide-hero relative grid size-20 place-items-center rounded-full bg-primary/15 text-primary-text">
        <Icon className="size-9" strokeWidth={1.8} />
      </span>
    </div>
  );
}

export function ScreenGuideDialog({ id, onClose }: { id: ScreenGuideId; onClose: () => void }) {
  const { t, dir, lang } = useThemeLanguage();
  const guide = SCREEN_GUIDES[id];
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward');
  const primaryRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const last = step === SCREEN_GUIDE_STEPS - 1;
  const number = (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(value);

  const go = useCallback((delta: number) => {
    setDirection(delta > 0 ? 'forward' : 'backward');
    setStep(current => Math.max(0, Math.min(SCREEN_GUIDE_STEPS - 1, current + delta)));
  }, []);

  useEffect(() => { primaryRef.current?.focus(); }, [step]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
    const delta = resolveOnboardingArrowDelta(event.key, dir);
    if (delta) { event.preventDefault(); if (delta > 0 && last) onClose(); else go(delta); return; }
    if (event.key === 'Tab') {
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
      if (!focusable.length) return;
      const first = focusable[0], end = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); end.focus(); }
      else if (!event.shiftKey && document.activeElement === end) { event.preventDefault(); first.focus(); }
    }
  };

  const heading = step === 0 ? t(guide.title) : step === 1 ? t('screenGuideWhatTitle') : t('screenGuideReadyTitle');
  const body = step === 0 ? t(guide.body) : step === 1 ? '' : t(guide.tip);

  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-canvas/80 p-4 backdrop-blur-md screen-guide-backdrop" data-screen-guide-backdrop>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="screen-guide-title"
        dir={dir}
        data-screen-guide={id}
        data-screen-guide-step={step}
        onKeyDown={onKeyDown}
        className="screen-guide-panel flex h-[min(42rem,calc(100vh-2rem))] w-[min(56rem,100%)] flex-col overflow-hidden rounded-3xl border border-subtle bg-surface shadow-2xl"
      >
        <div className="relative min-h-0 flex-[1.15] overflow-hidden bg-canvas/60 px-6 py-6">
          <div key={step} className={`screen-guide-stage h-full ${direction === 'backward' ? 'screen-guide-stage-back' : ''}`}>
            {step === 0 && <WelcomeScene guide={guide} />}
            {step === 1 && <FeaturesScene guide={guide} t={t} />}
            {step === 2 && <ReadyScene guide={guide} />}
          </div>
        </div>
        <div className="space-y-5 px-6 py-6 sm:px-10">
          <div key={step} className="screen-guide-copy mx-auto max-w-xl space-y-2 text-center">
            {step === 0 && <p data-screen-guide-greeting className="text-sm font-semibold text-primary-text">{t(greetingKey(new Date().getHours()))}</p>}
            <h2 id="screen-guide-title" className="font-display text-2xl font-bold leading-relaxed text-text">{heading}</h2>
            {body && <p className="text-sm leading-loose text-muted">{body}</p>}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" data-screen-guide-skip onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-muted hover:bg-canvas hover:text-text focus-visible:outline-2 focus-visible:outline-primary">
              {t('screenGuideSkip')}
            </button>
            <div className="flex items-center gap-1.5" role="img" aria-label={`${t('screenGuideStep')} ${number(step + 1)} / ${number(SCREEN_GUIDE_STEPS)}`}>
              {Array.from({ length: SCREEN_GUIDE_STEPS }, (_, index) => (
                <span key={index} data-screen-guide-dot={index === step ? 'current' : 'other'} className={`h-1.5 rounded-full transition-all duration-300 ${index === step ? 'w-6 bg-primary' : 'w-1.5 bg-border'}`} />
              ))}
            </div>
            <div className="flex items-center gap-2">
              {step > 0 && (
                <button type="button" data-screen-guide-back onClick={() => go(-1)} className="rounded-lg border border-subtle px-4 py-2 text-sm text-text hover:bg-canvas focus-visible:outline-2 focus-visible:outline-primary">
                  {t('screenGuideBack')}
                </button>
              )}
              <button
                ref={primaryRef}
                type="button"
                data-screen-guide-next={last ? 'done' : 'next'}
                onClick={() => last ? onClose() : go(1)}
                className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-contrast shadow-sm hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {last ? t('screenGuideStart') : t('screenGuideNext')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export const SHOW_SCREEN_GUIDE_EVENT = 'baglib:show-screen-guide';

/** Shows the guide of the screen in front, once, after the app-wide welcome is finished. */
export function ScreenGuideHost({ ready }: { ready: boolean }) {
  const { viewMode } = useTabView();
  const [open, setOpen] = useState<ScreenGuideId | null>(null);

  useEffect(() => {
    const settings = window.electronAPI?.settings;
    if (!ready || !settings || window.electronAPI?.workspaceWindow?.holdScreenGuides) return;
    const id = screenGuideForView(viewMode);
    if (!id) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      void settings.get(ONBOARDING_KEY).then(value => { if (alive && screenGuideDue(value, id)) setOpen(current => current ?? id); }, () => {});
    }, 450);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [ready, viewMode]);

  useEffect(() => {
    const show = (event: Event) => {
      const id = (event as CustomEvent<{ id?: ScreenGuideId }>).detail?.id ?? screenGuideForView(viewMode);
      if (id) setOpen(id);
    };
    window.addEventListener(SHOW_SCREEN_GUIDE_EVENT, show);
    return () => window.removeEventListener(SHOW_SCREEN_GUIDE_EVENT, show);
  }, [viewMode]);

  const close = useCallback(() => {
    const id = open;
    setOpen(null);
    const settings = window.electronAPI?.settings;
    if (!id || !settings) return;
    // Read what is saved now and add this guide, so the other onboarding choices stay as they are.
    void settings.get(ONBOARDING_KEY).then(value => settings.set(ONBOARDING_KEY, withScreenGuideSeen(value, id))).catch(() => {});
  }, [open]);

  return open ? <ScreenGuideDialog id={open} onClose={close} /> : null;
}
