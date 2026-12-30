'use client';
import { useEffect, useRef, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui';
import { useToast } from '../ui/Toast';
import { AdvancedUserTools } from './AdvancedUserTools';
import { formatByteSize } from './storage-format';
import type { DatabaseHealth, RebuildProgress } from '../../../shared/catalog-export';

export function AdvancedSettings() {
  const { t, lang } = useThemeLanguage();
  const { showToast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [health, setHealth] = useState<DatabaseHealth | null>(null);
  const [progress, setProgress] = useState<RebuildProgress | null>(null);
  const pending = useRef(false);
  useEffect(() => window.electronAPI.advanced.onRebuildProgress(setProgress), []);
  const run = async (action: 'json' | 'csv' | 'rebuild' | 'health') => {
    if (pending.current) return;
    pending.current = true;
    setBusy(action);
    try {
      if (action === 'health') setHealth(await window.electronAPI.advanced.health());
      else if (action === 'rebuild') {
        setProgress({ completed: 0, total: 1 });
        await window.electronAPI.advanced.rebuildSearch();
        showToast({ message: t('advancedRebuilt'), type: 'success' });
      } else {
        const saved = await window.electronAPI.advanced.exportCatalog(action, lang);
        if (saved) showToast({ message: t('advancedExported'), type: 'success' });
      }
    } catch { showToast({ message: t('studyActionFailed'), type: 'danger' }); }
    finally { pending.current = false; setBusy(null); }
  };
  const number = (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(value);
  const healthy = health ? health.integrity.length === 1 && health.integrity[0] === 'ok' : false;
  return <div data-advanced-settings className="min-w-0 space-y-6 text-start">
    <section className="space-y-3">
      <h3 className="font-semibold leading-loose">{t('advancedExport')}</h3>
      <p className="text-sm leading-loose text-muted">{t('advancedExportHint')}</p>
      <div className="flex flex-wrap gap-3">
        <Button data-catalog-export="json" disabled={!!busy} onClick={() => void run('json')}>{t('advancedExportJson')}</Button>
        <Button data-catalog-export="csv" disabled={!!busy} onClick={() => void run('csv')}>{t('advancedExportCsv')}</Button>
      </div>
    </section>
    <section className="space-y-3">
      <h3 className="font-semibold leading-loose">{t('advancedRebuild')}</h3>
      <p className="text-sm leading-loose text-muted">{t('advancedRebuildHint')}</p>
      <Button data-search-rebuild disabled={!!busy} onClick={() => void run('rebuild')}>{t('advancedRebuild')}</Button>
      {busy === 'rebuild' && <div role="status" className="space-y-2"><p>{t('advancedRebuilding')}</p><progress aria-label={t('advancedRebuilding')} max={progress?.total || 1} value={progress?.completed || 0} className="w-full" /></div>}
    </section>
    <section className="space-y-3">
      <h3 className="font-semibold leading-loose">{t('advancedHealth')}</h3>
      <Button data-database-health disabled={!!busy} onClick={() => void run('health')}>{t('advancedHealthCheck')}</Button>
      {health && <div data-database-health-result className="space-y-3">
        <p data-database-health-summary role="status" className={`text-sm font-medium leading-loose ${healthy ? 'text-success' : 'text-danger'}`}>
          {healthy ? t('advancedHealthOkSummary', { size: formatByteSize(health.sizeBytes, lang) }) : t('advancedUnhealthy')}
        </p>
        {!healthy && <pre dir="auto" className="whitespace-pre-wrap break-all rounded-lg border border-danger/30 bg-danger/10 p-3 text-xs text-danger">{health.integrity.join('\n')}</pre>}
        <details data-database-health-details className="rounded-xl border border-border bg-canvas/50 p-3">
          <summary className="cursor-pointer select-none text-xs font-semibold text-text-muted hover:text-text">
            {t('advancedHealthDetails')}
          </summary>
          <div className="mt-3 space-y-3">
            <dl className="grid grid-cols-2 gap-3 text-xs leading-loose">
              <dt className="text-text-muted">{t('advancedIntegrity')}</dt><dd>{t(healthy ? 'advancedHealthy' : 'advancedUnhealthy')}</dd>
              <dt className="text-text-muted">{t('advancedPages')}</dt><dd>{number(health.pageCount)}</dd>
              <dt className="text-text-muted">{t('advancedPageSize')}</dt><dd>{number(health.pageSize)}</dd>
              <dt className="text-text-muted">{t('advancedSize')}</dt><dd>{number(health.sizeBytes)}</dd>
            </dl>
            <table className="w-full table-fixed text-start text-xs leading-loose"><thead><tr><th scope="col" className="text-start">{t('advancedTable')}</th><th scope="col" className="text-end">{t('advancedRows')}</th></tr></thead><tbody>{health.rows.map(row => <tr key={row.table}><th scope="row" className="break-all text-start font-mono font-normal" dir="ltr">{row.table}</th><td className="text-end">{number(row.count)}</td></tr>)}</tbody></table>
          </div>
        </details>
      </div>}
    </section>
    <AdvancedUserTools />
    {busy && busy !== 'rebuild' && <p role="status">{t('advancedBusy')}</p>}
  </div>;
}
