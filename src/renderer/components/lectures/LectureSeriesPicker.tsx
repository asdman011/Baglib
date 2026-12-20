'use client';
import { useEffect, useState } from 'react';
import { Layers } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';
import type { LibrarySeries } from '../../../shared/library-series';
import { librarySeries } from '../../libs/library-series';

export function LectureSeriesPicker({
  workId,
  onClose,
  onNewSeries,
}: {
  workId: string | null;
  onClose: () => void;
  onNewSeries?: () => void;
}) {
  const { t } = useThemeLanguage();
  const [series, setSeries] = useState<LibrarySeries[]>([]);
  const [selected, setSelected] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!workId) return;
    let alive = true;
    void librarySeries.list().then(rows => { if (alive) { setSeries(rows); setSelected(rows.find(row => row.workIds.includes(workId))?.id ?? ''); } }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [workId]);
  if (!workId) return null;
  return <Modal open onClose={onClose} title={t('lectureAddToSeries')}>
    <div className="space-y-3">
      {series.length > 0 && (
        <>
          <select data-library-series-picker aria-label={t('lectureAddToSeries')} className="w-full rounded border border-subtle bg-surface p-2 text-sm" value={selected} onChange={event => setSelected(event.target.value)}>
            <option value="">{t('lectureNoSeries')}</option>
            {series.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
          {failed && <p role="alert">{t('lectureSeriesError')}</p>}
          <button data-library-series-save type="button" className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-contrast" onClick={() => { const held = series.find(row => row.workIds.includes(workId)); void (selected ? librarySeries.add(selected, [workId]) : held ? librarySeries.take(held.id, workId) : Promise.resolve()).then(onClose).catch(() => setFailed(true)); }}>{t('lectureSeriesApply')}</button>
        </>
      )}
      {onNewSeries && (
        <div className={series.length > 0 ? 'border-t border-subtle pt-3' : ''}>
          <button
            type="button"
            data-library-series-new
            onClick={onNewSeries}
            className="inline-flex items-center gap-2 rounded-lg border border-subtle px-3 py-2 text-sm text-text hover:bg-primary/10"
          >
            <Layers className="size-4" aria-hidden="true" />
            <span>{t('seriesFromBook')}</span>
          </button>
        </div>
      )}
    </div>
  </Modal>;
}
