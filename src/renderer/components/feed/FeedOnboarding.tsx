'use client';

import React, { useState } from 'react';
import { BookOpen, Check, Heart, Sparkles } from 'lucide-react';
import {
  SCHOLARLY_DISCIPLINES,
  type ScholarlyInterestTag,
} from '../../../shared/feed';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { TranslationKey } from '../../translations';

interface FeedOnboardingProps {
  loading?: boolean;
  onComplete: (interests: ScholarlyInterestTag[], enableRaqaiqWird: boolean) => Promise<void>;
}

export const FeedOnboarding: React.FC<FeedOnboardingProps> = ({ loading, onComplete }) => {
  const { t, dir } = useThemeLanguage();
  const [selected, setSelected] = useState<ScholarlyInterestTag[]>(['quran', 'cs_ai', 'physics']);
  const [raqaiqEnabled, setRaqaiqEnabled] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState(false);

  const akhirahDisciplines = SCHOLARLY_DISCIPLINES.filter((d) => d.pillar === 'akhirah');
  const dunyaDisciplines = SCHOLARLY_DISCIPLINES.filter((d) => d.pillar === 'dunya');

  const toggleInterest = (tag: ScholarlyInterestTag) => {
    setSelected((prev) => (prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]));
  };

  const handleSubmit = async (interests: ScholarlyInterestTag[], enableRaqaiq: boolean) => {
    setSubmitting(true);
    try {
      await onComplete(interests, enableRaqaiq);
    } finally {
      setSubmitting(false);
    }
  };

  const busy = Boolean(loading || submitting);

  return (
    <div
      dir={dir}
      className="flex-1 flex items-center justify-center overflow-y-auto bg-canvas/50 p-4 sm:p-8"
    >
      <div className="w-full max-w-3xl rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-primary/10 border border-primary/20 text-primary-text flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div className="space-y-1 text-start">
            <h1 className="text-xl font-bold text-text leading-relaxed">{t('feedOnboardingTitle')}</h1>
            <p className="text-sm text-text-muted leading-relaxed">{t('feedOnboardingSubtitle')}</p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="text-xs font-bold uppercase tracking-wider text-text-muted text-start">
            {t('feedOnboardingSelectPrompt')}
          </div>

          <div className="space-y-2">
            <div className="text-sm font-bold text-text text-start">{t('feedPillarAkhirah')}</div>
            <div className="flex flex-wrap gap-2">
              {akhirahDisciplines.map((d) => {
                const active = selected.includes(d.tag);
                return (
                  <button
                    key={d.tag}
                    type="button"
                    disabled={busy}
                    onClick={() => toggleInterest(d.tag)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-primary/15 border-primary text-primary-text'
                        : 'bg-surface-raised border-border text-text hover:border-primary/40'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    <span>{t(d.titleKey as TranslationKey)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-sm font-bold text-text text-start">{t('feedPillarDunya')}</div>
            <div className="flex flex-wrap gap-2">
              {dunyaDisciplines.map((d) => {
                const active = selected.includes(d.tag);
                return (
                  <button
                    key={d.tag}
                    type="button"
                    disabled={busy}
                    onClick={() => toggleInterest(d.tag)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-primary/15 border-primary text-primary-text'
                        : 'bg-surface-raised border-border text-text hover:border-primary/40'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    <span>{t(d.titleKey as TranslationKey)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <label className="flex items-start gap-3 rounded-xl border border-border bg-canvas/50 p-4 cursor-pointer">
          <input
            type="checkbox"
            checked={raqaiqEnabled}
            disabled={busy}
            onChange={(e) => setRaqaiqEnabled(e.target.checked)}
            className="mt-1 h-4 w-4 accent-primary"
          />
          <div className="space-y-1 text-start">
            <div className="flex items-center gap-1.5 text-sm font-bold text-text">
              <Heart className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>{t('feedOnboardingRaqaiqOptIn')}</span>
            </div>
            <p className="text-xs text-text-muted leading-relaxed">{t('feedOnboardingRaqaiqDesc')}</p>
          </div>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit([], true)}
            className="rounded-xl border border-border bg-surface-raised px-4 py-2 text-xs font-bold text-text-muted hover:text-text transition-colors cursor-pointer"
          >
            {t('feedOnboardingSkip')}
          </button>

          <button
            type="button"
            disabled={busy}
            data-feed-onboarding-start
            onClick={() => void handleSubmit(selected, raqaiqEnabled)}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:opacity-95 disabled:opacity-50 transition-opacity cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>{t('feedOnboardingStart')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
