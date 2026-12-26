'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EyeOff } from 'lucide-react';
import { useOptionalTab, useWorkspace } from '../context/WorkspaceContext';
import { ScreenSettingsMenu } from '../layout/ScreenSettingsMenu';
import { isTabEventTarget } from '../../utils/study-navigation';
import { setLectureBlur, useLectureBlur, warmVideoModesty } from '../modesty/VideoModestyOverlay';
import { consumeLecture, LECTURE_OPEN_EVENT } from '../../utils/lecture-navigation';
import { splitLectureDrop } from '../../utils/book-drop';
import { resolveDroppedFilePath } from '../../utils/file-path-helper';
import type { Lecture } from '../../../shared/lectures';
import { nextSeriesLecture, type LectureSeries } from '../../../shared/lecture-series';
import { readSnapshot } from '../../../shared/workspace-tabs';
import { LectureHome } from './LectureHome';
import { LecturePage } from './LecturePage';

/** Local lectures and talks. Audiobooks stay in the reader, paired with their text. */
export function LecturesView() {
  const { t, dir, refreshBooks, refreshTags } = useWorkspace();
  const [dropError, setDropError] = useState(false);
  const dropping = useRef(false);
  const [series, setSeries] = useState<LectureSeries[]>([]);
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const [selected, setSelected] = useState<{ id: string; seek: number | null; autoplay?: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const api = window.electronAPI.lectures;
  const tab = useOptionalTab();
  const tabRef = useRef(tab);
  useEffect(() => { warmVideoModesty(); }, []);
  const lectureBlur = useLectureBlur();
  useEffect(() => { tabRef.current = tab; }, [tab]);
  const selectedRef = useRef(selected);
  useEffect(() => { selectedRef.current = selected; });
  const registerSnapshot = tab?.registerSnapshot;
  const tabId = tab?.id;
  useEffect(() => {
    if (!registerSnapshot) return;
    return registerSnapshot({
      saveState: () => {
        const media = tabId ? document.querySelector<HTMLMediaElement>(`[data-tab-panel="${CSS.escape(tabId)}"] [data-lecture-player]`) : null;
        return {
          version: 1,
          data: {
            lectureId: selectedRef.current?.id,
            seek: media && Number.isFinite(media.currentTime) ? media.currentTime : selectedRef.current?.seek ?? 0,
          },
        };
      },
      restoreState: snapshot => {
        const data = readSnapshot<{ lectureId?: string; seek?: number }>(snapshot, 1, {
          lectureId: v => typeof v === 'string',
          seek: v => typeof v === 'number' && Number.isFinite(v),
        });
        if (data.lectureId) setSelected({ id: data.lectureId, seek: data.seek ?? null, autoplay: false });
      },
    });
  }, [registerSnapshot, tabId]);
  useEffect(() => {
    const open = (event?: Event) => {
      if (event && !isTabEventTarget(tabRef.current, event)) return;
      const target = consumeLecture(tabRef.current);
      if (target) setSelected({ id: target.id, seek: target.seconds });
    };
    void Promise.all([api.list(), api.series.list()]).then(([rows, groups]) => { setLectures(rows); setSeries(groups); setLoaded(true); open(); }).catch(() => setFailed(true));
    window.addEventListener(LECTURE_OPEN_EVENT, open);
    return () => window.removeEventListener(LECTURE_OPEN_EVENT, open);
  }, [api]);
  const refreshSeries = useCallback(async () => { setSeries(await api.series.list()); }, [api]);
  const lecture = lectures.find(item => item.id === selected?.id);
  // One file opens at once; several stand in the list, to choose from.
  const acceptAdded = async (added: Lecture[]) => {
    setLectures(await api.list());
    if (added.length === 1) setSelected({ id: added[0].id, seek: null });
    await refreshBooks();
    await refreshTags();
    await refreshSeries();
  };
  const add = (folder = false) => { void api.add(folder).then(acceptAdded).catch(error => { if (String(error).includes('unsupported-media')) setDropError(true); else setFailed(true); }); };
  const drop = async (event: React.DragEvent) => {
    event.preventDefault(); event.stopPropagation();
    if (dropping.current) return;
    dropping.current = true;
    setDropError(false);
    try {
      const paths = await Promise.all(Array.from(event.dataTransfer.files).map(resolveDroppedFilePath));
      const split = splitLectureDrop(paths);
      if (split.unsupported.length) { setDropError(true); return; }
      await acceptAdded(await api.addPaths(paths));
    } catch { setDropError(true); }
    finally { dropping.current = false; }
  };
  const remove = (id: string) => { if (window.confirm(t('lectureRemoveConfirm'))) void api.remove(id).then(() => { setLectures(current => current.filter(item => item.id !== id)); setSelected(null); void refreshSeries(); void refreshBooks(); }).catch(() => setFailed(true)); };

  /** Back to all lectures: what was heard and how far is read again, once the lecture has kept its place. */
  const back = () => {
    setSelected(null);
    window.setTimeout(() => { void api.list().then(setLectures).catch(() => {}); void refreshSeries().catch(() => {}); }, 60);
  };
  const screenMenu = <ScreenSettingsMenu screen="lectures" items={
    // KEY-732: only when the picture filter is installed and on; otherwise there is nothing to switch.
    lectureBlur.available ? [{ id: 'lecture-face-blur', label: t('lectureFaceBlur'), icon: <EyeOff className="size-3.5" />, checked: lectureBlur.on, onSelect: () => setLectureBlur(!lectureBlur.on) }] : []} />;

  return <div dir={dir} data-lecture-drop onDragOver={event => { if (!event.dataTransfer.types.includes('Files')) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }} onDrop={event => { if (event.dataTransfer.types.includes('Files')) void drop(event); }} className="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas">
    {dropError && <p data-lecture-drop-error role="alert" className="shrink-0 px-5 py-2.5 leading-relaxed text-danger">{t('lectureUnsupportedDrop')}</p>}
    {failed && <p role="alert" className="shrink-0 px-5 py-2.5 text-danger">{t('pathwayError')}</p>}
    {lecture ? <LecturePage key={`${lecture.id}:${selected?.seek}`} lecture={lecture} seek={selected?.seek ?? null} autoplay={!!selected?.autoplay} blur={lectureBlur}
        series={series.find(group => group.items.some(item => item.workId === lecture.id))} next={nextSeriesLecture(series, lecture.id)} onBack={back} onRemove={() => remove(lecture.id)}
        onNext={() => { const next = nextSeriesLecture(series, lecture.id); if (next) setSelected({ id: next.next.workId, seek: 0, autoplay: true }); }}
        onChanged={updated => setLectures(current => current.map(item => item.id === updated.id ? { ...item, ...updated } : item))} onProgress={refreshSeries} />
      : <LectureHome lectures={lectures} series={series} loaded={loaded} menu={screenMenu} onAdd={add} onRemove={remove} onChanged={refreshSeries}
        onOpen={(id, seconds, play) => setSelected({ id, seek: seconds ?? null, autoplay: play })} onLength={(id, duration) => setLectures(current => current.map(item => item.id === id ? { ...item, duration } : item))} />}
  </div>;
}
