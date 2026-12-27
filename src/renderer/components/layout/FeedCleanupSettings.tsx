'use client';
import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { formatLibraryNumber } from '../../utils/book-count';
import { FEED_CLEANUP_DAY_CHOICES, type FeedCleanupDays } from '../../../shared/feed';
import type { TranslationKey } from '../../translations';

const dayLabels: Record<FeedCleanupDays, TranslationKey> = {
  1: 'feedCleanupDays1',
  7: 'feedCleanupDays7',
  14: 'feedCleanupDays14',
  30: 'feedCleanupDays30',
  0: 'feedCleanupDays0',
};

/**
 * Settings > Clean up old news: how long unread Feed news stays before it is removed (default 14 days). Choosing an
 * age changes nothing until Apply, which asks first when it would remove news that is already there (KEY-860).
 */
export function FeedCleanupSettings() {
  const { t, dir, lang } = useThemeLanguage();
  const [days, setDays] = useState<FeedCleanupDays | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  /** How many old items the chosen age would remove, while the reader is asked about them. */
  const [asking, setAsking] = useState<number | null>(null);
  useEffect(() => {
    void window.electronAPI?.feed?.getCleanup().then(result => setDays(result.days), () => setFailed(true));
  }, []);
  const age = days === null ? '' : t(dayLabels[days]);
  const run = async (work: () => Promise<void>) => {
    setFailed(false);
    setStatus(null);
    setBusy(true);
    try {
      await work();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const save = async (removeOld: boolean) => {
    if (days === null) return;
    const hadOld = asking !== null;
    setAsking(null);
    const { removed } = await window.electronAPI.feed.setCleanup(days, removeOld);
    setStatus(days === 0 ? t('feedCleanupSavedNever')
      : removed > 0 ? t('feedCleanupRemoved', { count: formatLibraryNumber(removed, lang) })
        : t(hadOld && !removeOld ? 'feedCleanupKept' : 'feedCleanupSaved', { age }));
  };
  const apply = async () => {
    if (days === null) return;
    const { count } = await window.electronAPI.feed.previewCleanup(days);
    if (count > 0) setAsking(count);
    else await save(false);
  };
  return <section data-feed-cleanup-settings dir={dir} className="w-full max-w-xl space-y-4 text-start text-main">
    <p className="text-sm leading-loose text-muted">{t('settingFeedCleanupDescription')}</p>
    {days !== null && <div className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-bold"><Trash2 size={15} aria-hidden="true" />{t('feedCleanupChoose')}</h3>
      <div role="radiogroup" aria-label={t('feedCleanupChoose')} className="flex flex-wrap items-center gap-1 text-sm">
        {FEED_CLEANUP_DAY_CHOICES.map(choice => <button key={choice} type="button" role="radio" aria-checked={days === choice} data-feed-cleanup-days={choice}
          disabled={busy} onClick={() => { setStatus(null); setFailed(false); setDays(choice); }}
          className={`rounded-lg border px-3 py-1.5 ${days === choice ? 'border-accent bg-accent/10 font-semibold text-main' : 'border-subtle text-muted hover:bg-canvas'}`}>
          {t(dayLabels[choice])}
        </button>)}
      </div>
      <Button data-feed-cleanup-apply loading={busy} onClick={() => void run(apply)}>{t('feedCleanupApply')}</Button>
    </div>}
    <p className="text-xs leading-loose text-muted">{t('feedCleanupKeeps')}</p>
    {status && <p role="status" data-feed-cleanup-status className="text-xs text-muted">{status}</p>}
    {failed && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{t('studyActionFailed')}</p>}
    <Modal open={asking !== null} onClose={() => setAsking(null)} title={t('feedCleanupAskTitle')}>
      {asking !== null && <div data-feed-cleanup-ask className="space-y-4 text-start text-sm leading-loose">
        <p className="font-semibold">{t(`feedCleanupAsk_${new Intl.PluralRules(lang).select(asking)}` as TranslationKey, { count: formatLibraryNumber(asking, lang), age })}</p>
        <p className="text-text-muted">{t('feedCleanupAskKeep', { age })}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" data-feed-cleanup-no onClick={() => void run(() => save(false))}>{t('feedCleanupNo')}</Button>
          <Button variant="danger" data-feed-cleanup-yes onClick={() => void run(() => save(true))}>{t('feedCleanupYes')}</Button>
        </div>
      </div>}
    </Modal>
  </section>;
}
