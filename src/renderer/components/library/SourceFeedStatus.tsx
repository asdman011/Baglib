'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { SourceFeedState } from '../../../shared/source-feed';
import type { SourceUrlsAPI } from '../../../shared/source-urls';

/** KEY-260: the links file that arrives by itself, without a BagLib update. */
export function SourceFeedStatus({ onChanged }: { onChanged?: () => void } = {}) {
  const { t, lang } = useThemeLanguage();
  const api = window.electronAPI?.sources as SourceUrlsAPI | undefined;
  const [state, setState] = useState<SourceFeedState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void api?.feed?.().then(value => { if (alive) setState(value); }).catch(() => {});
    return () => { alive = false; };
  }, [api]);
  if (!state) return null;
  const run = async (action: () => Promise<SourceFeedState>) => { setBusy(true); try { setState(await action()); onChanged?.(); } catch { /* the state shown stays true */ } finally { setBusy(false); } };
  const date = (value: string) => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  return <section className="space-y-2 rounded-xl border border-subtle p-3 text-xs" data-source-feed>
    <h4 className="font-semibold">{t('sourceFeedTitle')}</h4>
    <p className="leading-relaxed text-muted">{t(state.configured ? 'sourceFeedHint' : 'sourceFeedNotReady')}</p>
    {state.configured && <>
      <p className="text-muted" data-source-feed-state>{state.serial ? t('sourceFeedVersion', { version: state.serial, date: state.updated ?? '' }) : t('sourceFeedNone')}{state.checkedAt && <> · {t(state.failed ? 'sourceFeedFailed' : 'sourceFeedChecked', { date: date(state.checkedAt) })}</>}</p>
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-2"><input type="checkbox" data-source-feed-auto checked={state.automatic} disabled={busy} onChange={event => void run(() => api!.setFeedAutomatic(event.target.checked))} />{t('sourceFeedAuto')}</label>
        <button type="button" data-source-feed-check disabled={busy} onClick={() => void run(() => api!.checkFeed())} className="inline-flex items-center gap-1.5 rounded-lg border border-subtle px-3 py-1.5 font-semibold disabled:opacity-50"><RefreshCw className={`size-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />{t('sourceFeedCheck')}</button>
      </div>
    </>}
  </section>;
}
