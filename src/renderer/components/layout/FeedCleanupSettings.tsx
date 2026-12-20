'use client';
import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { FEED_CLEANUP_DAY_CHOICES, type FeedCleanupDays } from '../../../shared/feed';
import type { TranslationKey } from '../../translations';

const dayLabels: Record<FeedCleanupDays, TranslationKey> = {
  1: 'feedCleanupDays1',
  7: 'feedCleanupDays7',
  14: 'feedCleanupDays14',
  30: 'feedCleanupDays30',
  0: 'feedCleanupDays0',
};

/** Settings > Clean up old news: how long unread Feed news stays before it is removed (default 14 days). */
export function FeedCleanupSettings() {
  const { t, dir } = useThemeLanguage();
  const [days, setDays] = useState<FeedCleanupDays | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void window.electronAPI?.feed?.getCleanup().then(result => setDays(result.days), () => setFailed(true));
  }, []);
  const choose = async (next: FeedCleanupDays) => {
    setFailed(false);
    setStatus(null);
    setDays(next);
    try {
      const result = await window.electronAPI.feed.setCleanup(next);
      setDays(result.days);
      if (result.days !== 0) {
        setStatus(result.removed > 0 ? t('feedCleanupRemoved', { count: result.removed }) : t('feedCleanupNothing'));
      }
    } catch {
      setFailed(true);
    }
  };
  return <section data-feed-cleanup-settings dir={dir} className="w-full max-w-xl space-y-4 text-start text-main">
    <p className="text-sm leading-loose text-muted">{t('settingFeedCleanupDescription')}</p>
    {days !== null && <div className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-bold"><Trash2 size={15} aria-hidden="true" />{t('feedCleanupChoose')}</h3>
      <div role="radiogroup" aria-label={t('feedCleanupChoose')} className="flex flex-wrap items-center gap-1 text-sm">
        {FEED_CLEANUP_DAY_CHOICES.map(choice => <button key={choice} type="button" role="radio" aria-checked={days === choice} data-feed-cleanup-days={choice}
          onClick={() => void choose(choice)}
          className={`rounded-lg border px-3 py-1.5 ${days === choice ? 'border-accent bg-accent/10 font-semibold text-main' : 'border-subtle text-muted hover:bg-canvas'}`}>
          {t(dayLabels[choice])}
        </button>)}
      </div>
    </div>}
    <p className="text-xs leading-loose text-muted">{t('feedCleanupKeeps')}</p>
    {status && <p role="status" data-feed-cleanup-status className="text-xs text-muted">{status}</p>}
    {failed && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{t('studyActionFailed')}</p>}
  </section>;
}
