'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FolderOpen, HardDrive, RefreshCw, Trash2, Truck } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui';
import type { TranslationKey } from '../../translations';
import { GB, STORAGE_CATEGORIES, formatStorageSize, type AppStorageReport, type MoveCheckResult, type StorageCategory } from '../../../shared/app-storage';

type Report = AppStorageReport & { moveError?: string };
const LIMITS = [0, 5, 10, 15, 20, 30, 50, 100];
const CATEGORY_LABEL: Record<StorageCategory, TranslationKey> = {
  library: 'storageCatLibrary', backups: 'storageCatBackups', quran: 'storageCatQuran', references: 'storageCatReferences',
  feed: 'storageCatFeed', browserData: 'storageCatBrowserData', browserCache: 'storageCatBrowserCache', other: 'storageCatOther',
};
const REASON_LABEL: Record<Extract<MoveCheckResult, { reason: string }>['reason'], TranslationKey> = {
  same: 'storageMoveSame', inside: 'storageMoveInside', 'not-writable': 'storageMoveNotWritable', 'no-space': 'storageMoveNoSpace', 'not-empty': 'storageMoveNotEmpty',
};

/** Settings > Space and storage (KEY-623). */
export function AppStorageSettings() {
  const { t, lang, dir } = useThemeLanguage();
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState<null | 'measure' | 'caches' | 'move'>('measure');
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [moveTo, setMoveTo] = useState<string | null>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (moveTo) confirmRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [moveTo]);
  const size = (bytes: number) => formatStorageSize(bytes, lang);
  const api = typeof window === 'undefined' ? undefined : window.electronAPI?.appStorage;

  const run = useCallback(async (kind: 'measure' | 'caches' | 'move', work: () => Promise<void>) => {
    setBusy(kind); setFailed(false); setNotice(null);
    try { await work(); } catch { setFailed(true); } finally { setBusy(null); }
  }, []);
  useEffect(() => {
    if (!api) return;
    let alive = true;
    void api.report().then(next => { if (alive) { setReport(next); if (next.moveError) setNotice(t('storageMoveFailedLast', { error: next.moveError })); } }, () => { if (alive) setFailed(true); })
      .finally(() => { if (alive) setBusy(null); });
    return () => { alive = false; };
  }, [api, t]);
  if (!api) return null;

  const explain = (check: MoveCheckResult | null) => {
    if (!check) return;
    if ('reason' in check) setNotice(t(REASON_LABEL[check.reason]));
    else setMoveTo(check.target);
  };
  const total = report?.totalBytes ?? 0;
  const movable = report ? report.totalBytes - report.categories.browserCache : 0;
  const stateKey: TranslationKey | null = report?.state === 'near' ? 'storageStateNear' : report?.state === 'over' ? 'storageStateOver' : report?.state === 'ok' ? 'storageStateOk' : null;

  return <section data-app-storage-settings dir={dir} className="w-full max-w-2xl space-y-6 text-start text-main">
    <p className="text-sm leading-loose text-muted">{t('settingAppStorageDescription')}</p>

    {!report && busy === 'measure' && <p role="status" className="text-sm text-muted">{t('storageMeasuring')}</p>}
    {report && <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="flex items-center gap-2 text-lg font-semibold"><HardDrive size={18} aria-hidden="true" />
          <span data-app-storage-total>{t('storageUsedTotal', { size: size(total) })}</span></p>
        {report.freeBytes !== null && <p className="text-sm text-muted" data-app-storage-free>{t('storageFreeOnDrive', { size: size(report.freeBytes) })}</p>}
      </div>
      {report.limitGb > 0 && <div className="space-y-1">
        <div className="h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10" role="presentation">
          <div className={`h-full rounded-full ${report.state === 'over' ? 'bg-red-600' : report.state === 'near' ? 'bg-amber-500' : 'bg-accent'}`}
            style={{ inlineSize: `${Math.min(100, total / (report.limitGb * 1024 ** 3) * 100)}%` }} />
        </div>
        {stateKey && <p data-app-storage-state={report.state} className={`text-xs ${report.state === 'ok' ? 'text-muted' : 'font-semibold text-red-700 dark:text-red-300'}`}>{t(stateKey)}</p>}
      </div>}
      <ul className="divide-y divide-black/5 rounded-lg border border-black/10 text-sm dark:divide-white/10 dark:border-white/10">
        {STORAGE_CATEGORIES.filter(c => report.categories[c] > 0).sort((a, b) => report.categories[b] - report.categories[a]).map(c =>
          <li key={c} data-app-storage-category={c} className="flex items-center justify-between gap-3 px-3 py-2">
            <span>{t(CATEGORY_LABEL[c])}</span><span className="tabular-nums text-muted">{size(report.categories[c])}</span>
          </li>)}
      </ul>
      <div className="space-y-1 text-sm">
        <p className="text-muted">{t('storageLocation')}{report.moved ? ` · ${t('storageMovedNote')}` : ''}</p>
        <p dir="ltr" className="break-all text-start font-mono text-xs" data-app-storage-location>{report.location}</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button variant="secondary" onClick={() => void api.openFolder()}><FolderOpen size={14} aria-hidden="true" />{t('storageOpenFolder')}</Button>
          <Button variant="secondary" disabled={!!busy} data-app-storage-refresh onClick={() => void run('measure', async () => setReport(await api.report(true)))}>
            <RefreshCw size={14} aria-hidden="true" className={busy === 'measure' ? 'animate-spin' : ''} />{t('storageRefresh')}</Button>
        </div>
      </div>
    </div>}

    {report && <label className="flex flex-wrap items-center gap-2 text-sm">
      <span>{t('storageLimitLabel')}</span>
      <select data-app-storage-limit value={report.limitGb} disabled={!!busy}
        onChange={e => { const gb = Number(e.target.value); void run('measure', async () => setReport({ ...report, ...await api.setLimit(gb) })); }}
        className="rounded-md border border-black/15 bg-transparent px-2 py-1 dark:border-white/15">
        {(LIMITS.includes(report.limitGb) ? LIMITS : [...LIMITS, report.limitGb].sort((a, b) => a - b)).map(gb =>
          <option key={gb} value={gb}>{gb ? size(gb * GB) : t('storageLimitNone')}</option>)}
      </select>
    </label>}

    {report && <div className="space-y-2">
      <h3 className="text-sm font-semibold">{t('storageCachesTitle')}</h3>
      <p className="text-sm leading-loose text-muted">{t('storageCachesHint')}</p>
      <Button variant="secondary" disabled={!!busy} data-app-storage-clear-caches
        onClick={() => void run('caches', async () => { setReport(await api.clearCaches()); setNotice(t('storageCachesCleared')); })}>
        <Trash2 size={14} aria-hidden="true" />{t('storageClearCaches')}
      </Button>
    </div>}

    {report && <div className="space-y-2">
      <h3 className="text-sm font-semibold">{t('storageMoveTitle')}</h3>
      <p className="text-sm leading-loose text-muted">{t('storageMoveHint')}</p>
      {!moveTo && <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={!!busy} data-app-storage-move
          onClick={() => void run('move', async () => explain(await api.chooseMove()))}>
          <Truck size={14} aria-hidden="true" />{t('storageMoveChoose')}
        </Button>
        {report.moved && <Button variant="secondary" disabled={!!busy} data-app-storage-move-back
          onClick={() => void run('move', async () => explain(await api.moveBackCheck()))}>{t('storageMoveBack')}</Button>}
      </div>}
      {moveTo && <div ref={confirmRef} role="alertdialog" aria-live="polite" data-app-storage-move-confirm className="space-y-3 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
        <p className="leading-loose">{t('storageMoveConfirm', { path: '⁨' + moveTo + '⁩', size: size(movable) })}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={!!busy} onClick={() => void run('move', async () => {
            const result = await api.move(moveTo);
            if ('reason' in result) { setMoveTo(null); explain(result); }
          })}>{t('storageMoveStart')}</Button>
          <Button variant="secondary" disabled={!!busy} onClick={() => setMoveTo(null)}>{t('storageMoveCancel')}</Button>
        </div>
      </div>}
    </div>}

    {notice && <p role="status" data-app-storage-notice className="text-sm">{notice}</p>}
    {failed && <p role="alert" className="text-sm text-red-600 dark:text-red-300">{t('storageFailed')}</p>}
  </section>;
}
