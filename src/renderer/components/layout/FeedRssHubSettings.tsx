'use client';
import React, { useEffect, useState } from 'react';
import { Rss } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';

/** Settings > RSSHub servers: the user's own RSSHub server(s), tried before the public mirrors (KEY-615). */
export function FeedRssHubSettings() {
  const { t, dir } = useThemeLanguage();
  const [state, setState] = useState<{ custom: string[]; all: string[] } | null>(null);
  const [draft, setDraft] = useState('');
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void window.electronAPI?.feed?.getRssHub().then(next => { setState(next); setDraft(next.custom.join('\n')); }, () => setFailed(true));
  }, []);
  const save = async () => {
    setFailed(false);
    setSaved(false);
    try {
      const next = await window.electronAPI.feed.setRssHub(draft.split(/[\s,]+/u).filter(Boolean));
      setState(next);
      setDraft(next.custom.join('\n'));
      setSaved(true);
    } catch {
      setFailed(true);
    }
  };
  return <section data-feed-rsshub-settings dir={dir} className="w-full max-w-xl space-y-4 text-start text-main">
    <p className="text-sm leading-loose text-muted">{t('settingFeedRssHubDescription')}</p>
    {state && <div className="space-y-2">
      <label className="flex items-center gap-2 text-sm font-bold" htmlFor="feed-rsshub-own"><Rss size={15} aria-hidden="true" />{t('feedRssHubOwn')}</label>
      <textarea id="feed-rsshub-own" data-feed-rsshub-input dir="ltr" rows={2} value={draft} onChange={e => { setDraft(e.target.value); setSaved(false); }}
        placeholder="https://rsshub.example.org" className="w-full rounded-lg border border-subtle bg-canvas px-3 py-2 text-sm text-main" />
      <button type="button" data-feed-rsshub-save onClick={() => void save()} className="rounded-lg border border-accent bg-accent/10 px-3 py-1.5 text-sm font-semibold">{t('feedRssHubSave')}</button>
      <h3 className="pt-2 text-sm font-bold">{t('feedRssHubServers')}</h3>
      <ul data-feed-rsshub-list className="space-y-1 text-xs text-muted" dir="ltr">
        {state.all.map(server => <li key={server}>{server}</li>)}
      </ul>
    </div>}
    {saved && <p role="status" className="text-xs text-muted">{t('feedRssHubSaved')}</p>}
    {failed && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{t('studyActionFailed')}</p>}
  </section>;
}
