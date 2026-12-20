'use client';
import React, { useEffect, useState } from 'react';
import { ListChecks, RefreshCw } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { FeedRegistryStatus } from '../../../shared/feed';

/** Settings > Feed source list: the suggested-sources list that updates itself online (KEY-616). */
export function FeedSourceListSettings() {
  const { t, lang, dir } = useThemeLanguage();
  const [state, setState] = useState<FeedRegistryStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<'new' | 'same' | 'failed' | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void window.electronAPI?.feed?.registryStatus().then(setState, () => setFailed(true));
  }, []);
  const day = (iso: string | null) => {
    if (!iso) return t('feedSourceListNever');
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? t('feedSourceListNever') : d.toLocaleDateString(lang === 'ar' ? 'ar' : 'en', { year: 'numeric', month: 'long', day: 'numeric' });
  };
  const checkNow = async () => {
    setChecking(true);
    setMessage(null);
    setFailed(false);
    try {
      const next = await window.electronAPI.feed.registryCheck();
      setState(next);
      setMessage(next.failed ? 'failed' : next.changed ? 'new' : 'same');
    } catch {
      setFailed(true);
    } finally {
      setChecking(false);
    }
  };
  const toggle = async (on: boolean) => {
    setFailed(false);
    try {
      setState(await window.electronAPI.feed.setRegistryAuto(on));
    } catch {
      setFailed(true);
    }
  };
  return <section data-feed-source-list-settings dir={dir} className="w-full max-w-xl space-y-4 text-start text-main">
    <p className="text-sm leading-loose text-muted">{t('settingFeedSourceListDescription')}</p>
    {state && <div className="space-y-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">{t('feedSourceListCount')}</dt><dd data-feed-source-list-count>{state.sourceCount.toLocaleString(lang === 'ar' ? 'ar' : 'en')}</dd>
        <dt className="text-muted">{t('feedSourceListUpdated')}</dt><dd data-feed-source-list-updated>{day(state.catalogUpdatedAt)}</dd>
        <dt className="text-muted">{t('feedSourceListChecked')}</dt><dd data-feed-source-list-checked>{day(state.lastCheckedAt)}</dd>
      </dl>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" data-feed-source-list-auto checked={state.autoUpdate} onChange={e => void toggle(e.target.checked)} />
        <ListChecks size={15} aria-hidden="true" />{t('feedSourceListAuto')}
      </label>
      <button type="button" data-feed-source-list-check disabled={checking} onClick={() => void checkNow()}
        className="inline-flex items-center gap-2 rounded-lg border border-accent bg-accent/10 px-3 py-1.5 text-sm font-semibold disabled:opacity-60">
        <RefreshCw size={14} aria-hidden="true" className={checking ? 'animate-spin' : ''} />{t(checking ? 'feedSourceListChecking' : 'feedSourceListCheckNow')}
      </button>
      {message && <p role="status" data-feed-source-list-message={message} className="text-xs text-muted">
        {t(message === 'new' ? 'feedSourceListGotNew' : message === 'same' ? 'feedSourceListUpToDate' : 'feedSourceListCheckFailed')}
      </p>}
    </div>}
    {failed && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{t('studyActionFailed')}</p>}
  </section>;
}
