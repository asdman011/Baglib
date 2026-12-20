'use client';

import React, { useEffect, useState } from 'react';
import type { SearchIndexStatus } from '../../../shared/types/full-text-search';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui/Button';

/** How many books a search in the text can reach, and a way to reach them all (KEY-504). */
export function SearchIndexBar() {
  const { t } = useThemeLanguage();
  const [status, setStatus] = useState<SearchIndexStatus | null>(null);
  useEffect(() => {
    const api = window.electronAPI?.searchIndex;
    if (!api) return;
    let alive = true;
    const read = () => { void api.status().then(value => { if (alive) setStatus(value); }, () => undefined); };
    read();
    const off = api.onChanged(read);
    return () => { alive = false; off(); };
  }, []);
  if (!status || status.books === 0) return null;
  const setAll = (on: boolean) => { void window.electronAPI?.searchIndex?.setAll(on); };
  return (
    <div data-search-index className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-subtle bg-canvas/40 p-3 text-xs leading-relaxed text-muted">
      <span className="min-w-0 flex-1">
        {t('searchIndexCount', { searchable: status.searchable, books: status.books })}
        {status.withoutText > 0 && ` ${t('searchIndexNoText', { count: status.withoutText })}`}
        {status.running && status.title && <> {t('searchIndexRunning', { count: status.left })} <bdi>{status.title}</bdi></>}
      </span>
      {!status.all && status.waiting > 0 && <Button size="sm" variant="secondary" onClick={() => setAll(true)}>{t('searchIndexAll', { count: status.waiting })}</Button>}
      {status.all && status.running && <Button size="sm" variant="secondary" onClick={() => setAll(false)}>{t('searchIndexStop')}</Button>}
      {!status.all && status.waiting > 0 && <span className="w-full text-[11px]">{t('searchIndexAllHint')}</span>}
    </div>
  );
}
