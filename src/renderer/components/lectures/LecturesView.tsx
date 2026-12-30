'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EyeOff } from 'lucide-react';
import { MATERIAL_ADDED_EVENT, openAddMaterial } from '../add-material/open';
import { useOptionalTab, useWorkspace } from '../context/WorkspaceContext';
import { ScreenSettingsMenu } from '../layout/ScreenSettingsMenu';
import { useToastOptional } from '../ui/Toast';
import { isTabEventTarget } from '../../utils/study-navigation';
import { setLectureBlur, useLectureBlur, warmVideoModesty } from '../modesty/VideoModestyOverlay';
import { consumeLecture, LECTURE_OPEN_EVENT } from '../../utils/lecture-navigation';
import { resolveDroppedFilePath } from '../../utils/file-path-helper';
import type { Lecture } from '../../../shared/lectures';
import { nextSeriesLecture, type LectureSeries } from '../../../shared/lecture-series';
import { readSnapshot } from '../../../shared/workspace-tabs';
import { classifyLectureDrop, droppedFileName } from './lecture-drop';
import { LectureHome } from './LectureHome';
import { LecturePage } from './LecturePage';
import { LectureConfirmModal } from './LectureDialogs';
import { offerTranscription } from '../../libs/lecture-transcribing';

interface DropNotice {
  title: string;
  books: string[];
}

/** Local lectures and talks. Audiobooks stay in the reader, paired with their text. */
export function LecturesView() {
  const { t, lang, dir, refreshBooks, refreshTags } = useWorkspace();
  const toast = useToastOptional();
  const [dropNotice, setDropNotice] = useState<DropNotice | null>(null);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const dragDepth = useRef(0);
  const dropping = useRef(false);
  const [series, setSeries] = useState<LectureSeries[]>([]);
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const [selected, setSelected] = useState<{ id: string; seek: number | null; autoplay?: boolean } | null>(null);
  const [removingLecture, setRemovingLecture] = useState<Lecture | null>(null);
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
        const panel = tabId ? `[data-tab-panel="${CSS.escape(tabId)}"]` : null;
        const media = panel ? document.querySelector<HTMLMediaElement>(`${panel} [data-lecture-player]`) : null;
        const online = panel ? document.querySelector<HTMLElement>(`${panel} [data-lecture-at]`) : null;
        return {
          version: 1,
          data: {
            lectureId: selectedRef.current?.id,
            seek: media && Number.isFinite(media.currentTime) ? media.currentTime : online ? Number(online.dataset.lectureAt) || 0 : selectedRef.current?.seek ?? 0,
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
  // What came in from "Add material", or was taken back there.
  useEffect(() => {
    const again = () => { void Promise.all([api.list(), api.series.list()]).then(([rows, groups]) => { setLectures(rows); setSeries(groups); }).catch(() => {}); };
    window.addEventListener(MATERIAL_ADDED_EVENT, again);
    return () => window.removeEventListener(MATERIAL_ADDED_EVENT, again);
  }, [api]);
  const lecture = lectures.find(item => item.id === selected?.id);
  const next = lecture ? nextSeriesLecture(series, lecture.id) : null;
  const nextDuration = next ? lectures.find(item => item.id === next.next.workId)?.duration : undefined;

  const showDropNotice = useCallback((notice: DropNotice) => {
    if (toast) {
      setDropNotice(null);
      toast.showToast({
        type: 'warning',
        duration: notice.books.length ? 10000 : 8000,
        message: (
          <div data-lecture-drop-error>
            <p className="font-medium text-text">{notice.title}</p>
            <p className="text-text-muted">{t('lectureDropTakesAudioVideo')}</p>
          </div>
        ),
        ...(notice.books.length
          ? {
              action: {
                label: t(notice.books.length === 1 ? 'lectureDropAddToLibrary' : 'lectureDropAddAllToLibrary'),
                onClick: () => openAddMaterial({ paths: notice.books }),
              },
            }
          : {}),
      });
      return;
    }
    setDropNotice(notice);
  }, [t, toast]);

  const formatBookDropTitle = useCallback((books: string[]) => {
    const name = droppedFileName(books[0]);
    if (books.length === 1) return t('lectureDropIsBook', { name });
    if (books.length === 2) return t('lectureDropAreBooksTwo', { name });
    const locale = lang === 'ar' ? 'ar-EG' : 'en';
    const form = new Intl.PluralRules(lang).select(books.length);
    const key = form === 'few' ? 'lectureDropAreBooksFew' : form === 'many' ? 'lectureDropAreBooksMany' : 'lectureDropAreBooksOther';
    return t(key, {
      name,
      count: (books.length - 1).toLocaleString(locale),
      total: books.length.toLocaleString(locale),
    });
  }, [lang, t]);

  // One file opens at once; several stand in the list, to choose from.
  const acceptAdded = async (added: string[], open = added.length === 1) => {
    const all = await api.list();
    setLectures(all);
    void offerTranscription(all.filter((item: Lecture) => added.includes(item.id)));
    if (open && added[0]) setSelected({ id: added[0], seek: null });
    await refreshBooks();
    await refreshTags();
    await refreshSeries();
  };
  const add = (folder = false) => {
    void api.add(folder)
      .then(added => acceptAdded(added.map((item: Lecture) => item.id)))
      .catch(error => {
        if (String(error).includes('unsupported-media')) showDropNotice({ title: t('lectureDropTakesAudioVideo'), books: [] });
        else setFailed(true);
      });
  };
  const drop = async (event: React.DragEvent) => {
    event.preventDefault(); event.stopPropagation();
    dragDepth.current = 0;
    setDraggingFiles(false);
    if (dropping.current) return;
    dropping.current = true;
    setDropNotice(null);
    try {
      const files = Array.from(event.dataTransfer.files);
      const resolved = await Promise.all(files.map(resolveDroppedFilePath));
      const paths = resolved.map((filePath, index) => filePath || files[index]?.name || '').filter(Boolean);
      const { media, books, folders, other } = classifyLectureDrop(paths);
      const candidates = [...media, ...folders];
      const rejected = [...other];
      if (candidates.length > 0) {
        try {
          const added = await api.addPaths(candidates);
          if (added.length > 0) await acceptAdded(added.map((item: Lecture) => item.id), books.length === 0 && rejected.length === 0 && added.length === 1);
        } catch {
          rejected.push(...(folders.length ? folders : candidates));
        }
      }
      if (books.length > 0) {
        showDropNotice({ title: formatBookDropTitle(books), books });
      } else if (rejected.length > 0) {
        showDropNotice({ title: t('lectureDropNotRecording', { name: droppedFileName(rejected[0]) }), books: [] });
      }
    } catch {
      showDropNotice({ title: t('lectureDropTakesAudioVideo'), books: [] });
    } finally {
      dropping.current = false;
    }
  };
  const remove = (id: string) => {
    const target = lectures.find(item => item.id === id);
    if (target) setRemovingLecture(target);
  };
  const confirmRemove = () => {
    const target = removingLecture;
    setRemovingLecture(null);
    if (!target) return;
    void api.remove(target.id).then(() => {
      setLectures(current => current.filter(item => item.id !== target.id));
      setSelected(current => current?.id === target.id ? null : current);
      void refreshSeries();
      void refreshBooks();
    }).catch(() => setFailed(true));
  };
  const handleLectureUpdated = useCallback((updated: Lecture) => {
    setLectures(current => current.map(item => item.id === updated.id ? { ...item, ...updated } : item));
    void refreshSeries().catch(() => {});
    void refreshBooks().catch(() => {});
  }, [refreshBooks, refreshSeries]);

  /** Back to all lectures: what was heard and how far is read again, once the lecture has kept its place. */
  const back = () => {
    setSelected(null);
    window.setTimeout(() => { void api.list().then(setLectures).catch(() => {}); void refreshSeries().catch(() => {}); }, 60);
  };
  const screenMenu = <ScreenSettingsMenu screen="lectures" items={
    // KEY-732: only when the picture filter is installed and on; otherwise there is nothing to switch.
    lectureBlur.available ? [{ id: 'lecture-face-blur', label: t('lectureFaceBlur'), icon: <EyeOff className="size-3.5" />, checked: lectureBlur.on, onSelect: () => setLectureBlur(!lectureBlur.on) }] : []} />;

  return <div
    dir={dir}
    data-lecture-drop
    onDragEnter={event => { if (!event.dataTransfer.types.includes('Files')) return; dragDepth.current += 1; setDraggingFiles(true); }}
    onDragLeave={event => { if (!event.dataTransfer.types.includes('Files')) return; dragDepth.current = Math.max(0, dragDepth.current - 1); if (dragDepth.current === 0) setDraggingFiles(false); }}
    onDragOver={event => { if (!event.dataTransfer.types.includes('Files')) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }}
    onDrop={event => { if (event.dataTransfer.types.includes('Files')) void drop(event); }}
    className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas"
  >
    {draggingFiles && (
      <div
        data-lecture-drop-overlay
        aria-hidden="true"
        className="pointer-events-none absolute inset-3 z-40 grid place-items-center rounded-2xl border-2 border-dashed border-primary bg-surface/90 text-text shadow-lg"
      >
        <p className="font-display text-xl font-semibold text-primary-text">{t('lectureDropHere')}</p>
      </div>
    )}
    {dropNotice && (
      <div data-lecture-drop-error role="alert" className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border bg-surface px-5 py-2.5 text-sm text-text">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{dropNotice.title}</p>
          <p className="text-xs text-text-muted">{t('lectureDropTakesAudioVideo')}</p>
        </div>
        {dropNotice.books.length > 0 && (
          <button
            type="button"
            data-lecture-drop-to-library
            onClick={() => { openAddMaterial({ paths: dropNotice.books }); setDropNotice(null); }}
            className="shrink-0 cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-focus"
          >
            {t(dropNotice.books.length === 1 ? 'lectureDropAddToLibrary' : 'lectureDropAddAllToLibrary')}
          </button>
        )}
      </div>
    )}
    {failed && <p role="alert" className="shrink-0 px-5 py-2.5 text-danger">{t('pathwayError')}</p>}
    {lecture ? <LecturePage key={`${lecture.id}:${selected?.seek}`} lecture={lecture} seek={selected?.seek ?? null} autoplay={!!selected?.autoplay} blur={lectureBlur}
        series={series.find(group => group.items.some(item => item.workId === lecture.id))} next={next} nextDuration={nextDuration} onBack={back} onRemove={() => remove(lecture.id)}
        onNext={() => { if (next) setSelected({ id: next.next.workId, seek: 0, autoplay: true }); }}
        onChanged={handleLectureUpdated} onProgress={refreshSeries} />
      : <LectureHome lectures={lectures} series={series} loaded={loaded} menu={screenMenu} onAdd={add} onOnline={online => acceptAdded(online.lectureIds, !online.seriesId)} onRemove={remove} onChanged={refreshSeries} onUpdated={handleLectureUpdated}
        onOpen={(id, seconds, play) => setSelected({ id, seek: seconds ?? null, autoplay: play })} onLength={(id, duration) => setLectures(current => current.map(item => item.id === id ? { ...item, duration } : item))} />}
    <LectureConfirmModal
      open={Boolean(removingLecture)}
      mark="lecture-remove"
      title={t('lectureRemove')}
      subject={removingLecture?.title}
      message={t(removingLecture?.online ? 'lectureOnlineRemoveConfirm' : 'lectureRemoveConfirm')}
      confirmLabel={t('lectureRemove')}
      onCancel={() => setRemovingLecture(null)}
      onConfirm={confirmRemove}
    />
  </div>;
}
