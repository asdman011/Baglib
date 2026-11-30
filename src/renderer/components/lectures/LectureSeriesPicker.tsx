'use client';
import { useEffect, useState } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';
import type { LibrarySeries } from '../../../shared/library-series';
import { librarySeries } from '../../libs/library-series';
export function LectureSeriesPicker({ workId, onClose }: { workId: string | null; onClose: () => void }) {
  const { t } = useWorkspace();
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
    <div className="space-y-3"><select data-library-series-picker aria-label={t('lectureAddToSeries')} className="w-full rounded border border-subtle bg-surface p-2 text-sm" value={selected} onChange={event => setSelected(event.target.value)}><option value="">{t('lectureNoSeries')}</option>{series.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select>
    {failed && <p role="alert">{t('lectureSeriesError')}</p>}
    <button data-library-series-save type="button" className="rounded border border-subtle px-3 py-2" onClick={() => { const held = series.find(row => row.workIds.includes(workId)); void (selected ? librarySeries.add(selected, [workId]) : held ? librarySeries.take(held.id, workId) : Promise.resolve()).then(onClose).catch(() => setFailed(true)); }}>{t('lectureSeriesApply')}</button></div>
  </Modal>;
}
