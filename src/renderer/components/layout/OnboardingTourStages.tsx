'use client';
import React from 'react';
import { BookOpen, Highlighter, RotateCcw, Sun, ShieldCheck } from 'lucide-react';
import type { TranslationKey } from '../../translations';

type Translate = (key: TranslationKey) => string;

export function OnboardingWelcomeStage({ t }: { t: Translate }) {
  return (
    <div data-onboarding-stage="welcome" className="flex flex-col items-center py-4 text-center space-y-5">
      <div
        aria-hidden="true"
        className="onboarding-logo-mark grid size-20 place-items-center rounded-2xl border border-primary-text/25 bg-primary/10 text-primary-text shadow-sm"
      >
        <svg viewBox="0 0 48 48" className="size-11" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 12.5C8 10.6 9.6 9 11.5 9H22c1.1 0 2 .9 2 2v26c0-1.7-1.3-3-3-3H11.5C9.6 34 8 32.4 8 30.5v-18Z" />
          <path d="M40 12.5C40 10.6 38.4 9 36.5 9H26c-1.1 0-2 .9-2 2v26c0-1.7 1.3-3 3-3h9.5c1.9 0 3.5-1.6 3.5-3.5v-18Z" />
          <path d="M14 17h5M14 22.5h5M29 17h5M29 22.5h5" opacity="0.65" />
        </svg>
      </div>
      <div className="space-y-2 max-w-md">
        <p className="font-display text-2xl font-bold text-text">{t('brand')}</p>
        <h3 className="font-display text-lg font-semibold text-primary-text leading-relaxed">
          {t('onboardingWelcomeHeading')}
        </h3>
        <p className="text-sm leading-loose text-muted">
          {t('onboardingWelcomeTagline')}
        </p>
      </div>
    </div>
  );
}

export function OnboardingDayStage({ t, dir }: { t: Translate; dir: 'ltr' | 'rtl' }) {
  const nodes = [
    { id: 'today', icon: Sun, label: t('onboardingNodeToday'), sub: t('onboardingNodeTodaySub') },
    { id: 'read', icon: BookOpen, label: t('onboardingNodeRead') },
    { id: 'highlight', icon: Highlighter, label: t('onboardingNodeHighlight') },
    { id: 'review', icon: RotateCcw, label: t('onboardingNodeReview') },
  ];

  return (
    <div data-onboarding-stage="intro-day" className="space-y-5">
      <div className="space-y-1.5">
        <h3 className="font-display text-xl font-bold text-text">{t('onboardingDayTitle')}</h3>
        <p className="text-sm leading-loose text-muted">{t('onboardingDayBody')}</p>
      </div>
      <div
        aria-hidden="true"
        dir={dir}
        className="rounded-2xl border border-subtle bg-canvas px-3 py-5 sm:px-4"
      >
        <div className="flex flex-wrap sm:flex-nowrap items-stretch justify-center gap-y-3">
          {nodes.map((node, index) => {
            const Icon = node.icon;
            return (
              <React.Fragment key={node.id}>
                <div
                  className="onboarding-loop-node flex flex-1 flex-col items-center justify-center gap-1.5 rounded-xl border border-subtle bg-surface px-2 py-3 text-center min-w-[4.5rem]"
                  style={{ '--onboarding-node-delay': `${120 + index * 420}ms` } as React.CSSProperties}
                >
                  <span className="onboarding-loop-icon grid size-8 place-items-center rounded-lg bg-primary/10 text-primary-text shrink-0">
                    <Icon className="size-4" />
                  </span>
                  <span className="text-xs font-semibold text-text leading-snug">{node.label}</span>
                  {node.sub && (
                    <span className="text-[11px] text-muted leading-tight">{node.sub}</span>
                  )}
                </div>
                {index < nodes.length - 1 && (
                  <div className="onboarding-loop-connector relative mx-1 flex items-center justify-center w-5 sm:w-6 shrink-0">
                    <span className="block h-0.5 w-full rounded-full bg-border overflow-hidden">
                      <span
                        className="onboarding-loop-pulse block h-full w-full rounded-full bg-primary"
                        style={{ '--onboarding-pulse-delay': `${360 + index * 420}ms` } as React.CSSProperties}
                      />
                    </span>
                    <svg
                      viewBox="0 0 10 10"
                      className={`size-2.5 shrink-0 text-primary-text -ms-1 ${dir === 'rtl' ? 'rotate-180' : ''}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M3 2l4 3-4 3" />
                    </svg>
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function OnboardingReadStage({ t, dir }: { t: Translate; dir: 'ltr' | 'rtl' }) {
  return (
    <div data-onboarding-stage="intro-read" className="space-y-5">
      <div className="space-y-1.5">
        <h3 className="font-display text-xl font-bold text-text">{t('onboardingReadTitle')}</h3>
        <p className="text-sm leading-loose text-muted">{t('onboardingReadBody')}</p>
      </div>
      <div
        aria-hidden="true"
        dir={dir}
        className="rounded-2xl border border-subtle bg-canvas p-4 sm:p-5 space-y-4"
      >
        <div className="relative rounded-xl border border-subtle bg-surface p-4 space-y-3 shadow-xs">
          <div className="h-2 w-3/4 rounded-full bg-border/60" />
          <div className="relative py-1">
            <span className="onboarding-highlight-wrap relative inline-block px-1 py-0.5 font-serif text-sm sm:text-base leading-relaxed text-text">
              <span className="onboarding-highlight-sweep pointer-events-none absolute inset-0 rounded-sm" />
              <span className="relative">{t('onboardingSampleLine')}</span>
            </span>
          </div>
          <div className="h-2 w-2/3 rounded-full bg-border/60" />

          <div className="onboarding-highlight-popup inline-flex items-center gap-2 rounded-lg border border-border bg-surface-raised px-2.5 py-1.5 shadow-md">
            <span className="size-2.5 rounded-full bg-warning" />
            <span className="size-2.5 rounded-full bg-success" />
            <span className="size-2.5 rounded-full bg-primary" />
            <span className="mx-0.5 h-3.5 w-px bg-border" />
            <span className="rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-contrast">
              {t('onboardingMakeCard')}
            </span>
          </div>
        </div>

        <div className="onboarding-card-slide rounded-xl border border-primary/30 bg-surface-raised p-3.5 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-semibold text-primary-text">{t('onboardingCardSavedLabel')}</span>
            <span className="size-2 rounded-full bg-success" />
          </div>
          <p className="font-serif text-sm leading-relaxed text-text">{t('onboardingSampleLine')}</p>
        </div>
      </div>
    </div>
  );
}

export function OnboardingRememberStage({ t, dir }: { t: Translate; dir: 'ltr' | 'rtl' }) {
  return (
    <div data-onboarding-stage="intro-remember" className="space-y-5">
      <div className="space-y-1.5">
        <h3 className="font-display text-xl font-bold text-text">{t('onboardingRememberTitle')}</h3>
        <p className="text-sm leading-loose text-muted">{t('onboardingRememberBody')}</p>
      </div>
      <div
        aria-hidden="true"
        dir={dir}
        className="rounded-2xl border border-subtle bg-canvas p-4 sm:p-5 space-y-4"
      >
        <div className="onboarding-flip-scene mx-auto max-w-sm">
          <div className="onboarding-flip-card relative h-24 w-full">
            <div className="onboarding-flip-face onboarding-flip-front absolute inset-0 flex flex-col justify-center rounded-xl border border-subtle bg-surface px-4 py-3 text-center shadow-xs">
              <p className="font-serif text-sm sm:text-base font-semibold text-text leading-relaxed">
                {t('onboardingCardFront')}
              </p>
            </div>
            <div className="onboarding-flip-face onboarding-flip-back absolute inset-0 flex flex-col justify-center rounded-xl border border-primary/35 bg-surface-raised px-4 py-3 text-center shadow-xs">
              <p className="font-serif text-sm sm:text-base text-text leading-relaxed">
                {t('onboardingCardBack')}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-center">
          <span className="onboarding-good-pill inline-flex items-center rounded-lg border border-success/40 bg-success/15 px-4 py-1.5 text-xs font-semibold text-text">
            {t('onboardingGoodLabel')}
          </span>
        </div>

        <div className="space-y-2 pt-1">
          <div className="relative h-2 rounded-full bg-border/70">
            <div className="onboarding-timeline-fill absolute inset-y-0 start-0 rounded-full bg-primary" />
            <span className="onboarding-timeline-marker absolute top-1/2 -translate-y-1/2 size-4 rounded-full border-2 border-surface bg-primary shadow-sm" />
          </div>
          <div className="flex items-center justify-between text-[11px] font-medium text-muted">
            <span>{t('onboardingTimelineToday')}</span>
            <span dir="auto">{t('onboardingTimelineDays4')}</span>
            <span dir="auto" className="font-semibold text-primary-text">{t('onboardingTimelineDays12')}</span>
          </div>
        </div>
      </div>

      <p className="flex items-center gap-2 rounded-xl border border-subtle bg-surface px-3.5 py-2.5 text-xs leading-relaxed text-muted">
        <ShieldCheck className="size-4 shrink-0 text-primary-text" aria-hidden="true" />
        <span>{t('onboardingLocalPrivacyNote')}</span>
      </p>
    </div>
  );
}
