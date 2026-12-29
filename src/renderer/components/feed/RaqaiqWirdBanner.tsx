'use client';

import React from 'react';
import { Heart, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';

interface RaqaiqWirdBannerProps {
  onEnable: () => Promise<void>;
  onDismiss: () => Promise<void>;
}

export const RaqaiqWirdBanner: React.FC<RaqaiqWirdBannerProps> = ({ onEnable, onDismiss }) => {
  const { t, dir } = useThemeLanguage();

  return (
    <div
      dir={dir}
      className="mx-3 mt-3 rounded-2xl border border-amber-500/30 bg-amber-500/5 px-4 py-3.5 shadow-xs"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1.5 text-start">
          <div className="flex items-center gap-2 text-sm font-bold text-text">
            <Heart className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>{t('feedRaqaiqNudgeTitle')}</span>
          </div>
          <p className="text-base font-semibold leading-loose text-text" dir="rtl">
            {t('feedRaqaiqVerse')}
          </p>
          <p className="text-xs text-text-muted leading-relaxed">{t('feedRaqaiqVerseRef')}</p>
          <p className="text-xs text-text-muted leading-relaxed">{t('feedRaqaiqNudgeBody')}</p>
        </div>

        <button
          type="button"
          onClick={() => void onDismiss()}
          aria-label={t('feedRaqaiqDismiss')}
          className="rounded-lg p-1 text-text-muted hover:bg-surface hover:text-text cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void onEnable()}
          className="rounded-xl bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-contrast hover:bg-primary/90 transition-colors cursor-pointer"
        >
          {t('feedRaqaiqEnable')}
        </button>
        <button
          type="button"
          onClick={() => void onDismiss()}
          className="rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-muted hover:text-text transition-colors cursor-pointer"
        >
          {t('feedRaqaiqDismiss')}
        </button>
      </div>
    </div>
  );
};
