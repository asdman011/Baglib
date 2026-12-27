'use client';

import React, { useEffect, useState } from 'react';
import { Puzzle } from 'lucide-react';
import { FEED_PARTITION } from '../../../shared/feed';
import { useThemeLanguage } from '../context/WorkspaceContext';

/** The extensions of the built-in browser, at the end of its bar. */
export function BrowserExtensionStrip({ tabId, big = false }: { tabId?: number; big?: boolean }) {
  const { t } = useThemeLanguage();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    const wait = window.baglib?.extensions?.waitUntilReady ?? window.electronAPI?.browserExtensions?.waitUntilReady;
    void Promise.resolve(wait ? wait().catch(() => {}) : undefined).finally(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);
  return <div className="flex shrink-0 items-center gap-1" data-feed-browser-extensions-strip>
    {ready && <browser-action-list partition={FEED_PARTITION} tab={tabId} />}
    <button type="button" data-feed-manage-extensions aria-label={t('browserExtensionsManageShortcut')} title={t('browserExtensionsManageShortcut')}
      onClick={() => window.dispatchEvent(new CustomEvent('baglib:open-settings-panel', { detail: 'browserExtensions' }))}
      className={big ? 'grid size-11 cursor-pointer place-items-center rounded-xl text-text-muted hover:bg-text/6 hover:text-text focus-visible:outline-2 focus-visible:outline-focus' : 'cursor-pointer rounded-lg p-1 text-text-muted hover:bg-surface-raised hover:text-text'}><Puzzle className={big ? 'size-5' : 'size-4'} aria-hidden="true" /></button>
  </div>;
}
