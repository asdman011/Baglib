'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Folder, FolderOpen, FolderPlus, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { ContextMenu } from '../ui/ContextMenu';
import { requestAssistant } from '../ai/AssistantContext';
import type { Lecture } from '../../../shared/lectures';
import type { LectureSeries } from '../../../shared/lecture-series';
import { CoursePictureButton } from '../courses/CoursePictureButton';

const smallButton = 'rounded-lg border border-subtle px-2 py-1 text-xs disabled:opacity-40';
const LECTURE_DRAG_TYPE = 'application/x-baglib-lecture';

export type LectureFolderSelection = 'all' | 'none' | string;

function SeriesNameForm({
  initial,
  placeholder,
  submitLabel,
  inputAttr,
  submitAttr,
  onSubmit,
  onCancel,
}: {
  initial: string;
  placeholder: string;
  submitLabel: string;
  inputAttr: 'create' | 'rename';
  submitAttr?: boolean;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form
      data-series-form={inputAttr}
      className="flex items-center gap-1 px-1 py-1"
      onSubmit={event => {
        event.preventDefault();
        const trimmed = value.trim();
        if (trimmed) onSubmit(trimmed);
      }}
    >
      <input
        autoFocus
        dir="auto"
        maxLength={200}
        value={value}
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={event => setValue(event.target.value)}
        onFocus={event => event.target.select()}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onCancel();
          }
        }}
        {...(inputAttr === 'create' ? { 'data-series-create-name': true } : { 'data-series-name': true })}
        className="min-w-0 flex-1 rounded-lg border border-subtle bg-canvas px-2 py-1 text-xs leading-relaxed text-main"
      />
      <button
        type="submit"
        disabled={!value.trim()}
        {...(submitAttr ? { 'data-series-create': true } : {})}
        className="shrink-0 rounded-lg bg-primary px-2 py-1 text-xs text-primary-contrast disabled:opacity-50"
      >
        {submitLabel}
      </button>
    </form>
  );
}

function SeriesActionsPopover({
  series,
  anchor,
  onClose,
  onRename,
  onToggleAutoplay,
  onDelete,
}: {
  series: LectureSeries;
  anchor: { x: number; y: number; width: number; height: number };
  onClose: () => void;
  onRename: () => void;
  onToggleAutoplay: (enabled: boolean) => void;
  onDelete: () => void;
}) {
  const { t, dir } = useThemeLanguage();
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose]);

  const width = 240;
  const viewportWidth = typeof window !== 'undefined' && Number.isFinite(window.innerWidth) ? window.innerWidth : 1280;
  const viewportHeight = typeof window !== 'undefined' && Number.isFinite(window.innerHeight) ? window.innerHeight : 800;
  const anchorX = Number.isFinite(anchor.x) ? anchor.x : 8;
  const anchorY = Number.isFinite(anchor.y) ? anchor.y : 8;
  const anchorWidth = Number.isFinite(anchor.width) ? anchor.width : 0;
  const anchorHeight = Number.isFinite(anchor.height) ? anchor.height : 0;
  const maxLeft = Math.max(8, viewportWidth - width - 8);
  const rawLeft = dir === 'rtl' ? anchorX : anchorX + anchorWidth - width;
  const left = Math.max(8, Math.min(maxLeft, rawLeft));
  const maxTop = Math.max(8, viewportHeight - 260);
  const top = Math.max(8, Math.min(maxTop, anchorY + anchorHeight + 4));

  const body = (
    <div
      ref={popoverRef}
      dir={dir}
      role="region"
      aria-label={t('lectureSeriesOptions')}
      data-series-actions-popover={series.id}
      style={{ position: 'fixed', top, left, width }}
      className="z-50 rounded-2xl border border-border bg-surface-raised p-2 shadow-xl space-y-2 text-xs text-main"
    >
      <button
        type="button"
        data-series-rename
        onClick={() => {
          onClose();
          onRename();
        }}
        className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-start font-semibold hover:bg-canvas transition-colors cursor-pointer"
      >
        <Pencil aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        <span>{t('lectureSeriesRename')}</span>
      </button>

      <label className="flex items-center gap-2 rounded-xl px-2.5 py-1.5 leading-relaxed hover:bg-canvas cursor-pointer">
        <input
          data-series-autoplay
          type="checkbox"
          checked={series.autoplayNext}
          onChange={event => onToggleAutoplay(event.target.checked)}
        />
        <span className="min-w-0 flex-1 break-words">{t('lectureSeriesAutoplay')}</span>
      </label>

      <div className="border-t border-subtle pt-2 px-1">
        <CoursePictureButton kind="series" id={series.id} title={series.name} />
      </div>

      <div className="border-t border-subtle pt-1">
        <button
          type="button"
          data-series-delete
          onClick={() => {
            onClose();
            onDelete();
          }}
          className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-start font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
        >
          <Trash2 aria-hidden="true" className="size-3.5 shrink-0" />
          <span>{t('lectureSeriesDelete')}</span>
        </button>
      </div>
    </div>
  );

  if (typeof document === 'undefined' || !document.body) return body;
  return createPortal(body, document.body);
}

export function LectureSeriesList({
  lectures,
  series,
  selected,
  onSelect,
  onRemove,
  onChanged,
}: {
  lectures: Lecture[];
  series: LectureSeries[];
  selected?: string;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onChanged: () => Promise<void>;
}) {
  const { t, lang } = useThemeLanguage();
  const [folder, setFolder] = useState<LectureFolderSelection>('all');
  const [creating, setCreating] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [menuState, setMenuState] = useState<{ id: string; anchor: { x: number; y: number; width: number; height: number } } | null>(null);
  const [droppingFolder, setDroppingFolder] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const activeFolder: LectureFolderSelection =
    folder === 'all' || folder === 'none' || series.some(group => group.id === folder)
      ? folder
      : 'all';

  const apply = async (operation: Promise<unknown>) => {
    try {
      await operation;
      await onChanged();
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };

  const lectureById = useMemo(() => new Map(lectures.map(item => [item.id, item])), [lectures]);
  const groupByLectureId = useMemo(() => {
    const map = new Map<string, LectureSeries>();
    for (const group of series) {
      for (const item of group.items) {
        map.set(item.workId, group);
      }
    }
    return map;
  }, [series]);

  const unfiledLectures = useMemo(
    () => lectures.filter(item => !groupByLectureId.has(item.id)),
    [lectures, groupByLectureId],
  );

  const activeSeries = useMemo(
    () => (activeFolder !== 'all' && activeFolder !== 'none' ? series.find(group => group.id === activeFolder) ?? null : null),
    [activeFolder, series],
  );

  const visibleEntries = useMemo<Array<{ lecture: Lecture; group?: LectureSeries; index: number }>>(() => {
    if (activeSeries) {
      return activeSeries.items
        .map((item, index) => {
          const found = lectureById.get(item.workId);
          return found ? { lecture: found, group: activeSeries, index } : null;
        })
        .filter((entry): entry is { lecture: Lecture; group: LectureSeries; index: number } => entry !== null);
    }
    if (activeFolder === 'none') {
      return unfiledLectures.map((lecture, index) => ({ lecture, index }));
    }
    return lectures.map((lecture, index) => ({
      lecture,
      group: groupByLectureId.get(lecture.id),
      index,
    }));
  }, [activeFolder, activeSeries, groupByLectureId, lectureById, lectures, unfiledLectures]);

  const formatCount = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');

  const createSeries = async (name: string) => {
    try {
      const created = await window.electronAPI.lectures.series.create(name);
      await onChanged();
      setFailed(false);
      setCreating(false);
      if (created && typeof created === 'object' && 'id' in created && typeof created.id === 'string') {
        setFolder(created.id);
      }
    } catch {
      setFailed(true);
    }
  };

  const renameSeries = (id: string, name: string) => {
    setRenamingId(null);
    void apply(window.electronAPI.lectures.series.update(id, { name }));
  };

  const toggleAutoplay = (group: LectureSeries, enabled: boolean) => {
    void apply(window.electronAPI.lectures.series.update(group.id, { autoplayNext: enabled }));
  };

  const deleteSeries = (group: LectureSeries) => {
    if (!window.confirm(t('lectureSeriesDeleteConfirm'))) return;
    if (activeFolder === group.id) setFolder('all');
    void apply(window.electronAPI.lectures.series.remove(group.id));
  };

  const reorder = (group: LectureSeries, workId: string, before: string) => {
    if (workId === before || !group.items.some(item => item.workId === workId)) return;
    const ids = group.items.map(item => item.workId).filter(id => id !== workId);
    ids.splice(ids.indexOf(before), 0, workId);
    void apply(window.electronAPI.lectures.series.reorder(group.id, ids));
  };

  const move = (group: LectureSeries, index: number, delta: number) => {
    const ids = group.items.map(item => item.workId);
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
    void apply(window.electronAPI.lectures.series.reorder(group.id, ids));
  };

  const handleFolderDrop = (targetSeriesId: string | null) => ({
    onDragOver: (event: React.DragEvent) => {
      if (!event.dataTransfer.types.includes(LECTURE_DRAG_TYPE)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'move';
      setDroppingFolder(targetSeriesId ?? 'none');
    },
    onDragLeave: () => setDroppingFolder(null),
    onDrop: (event: React.DragEvent) => {
      if (!event.dataTransfer.types.includes(LECTURE_DRAG_TYPE)) return;
      event.preventDefault();
      event.stopPropagation();
      setDroppingFolder(null);
      const lectureId = event.dataTransfer.getData(LECTURE_DRAG_TYPE);
      if (lectureId) void apply(window.electronAPI.lectures.series.assign(lectureId, targetSeriesId));
    },
  });

  const activeMenuSeries = menuState ? series.find(group => group.id === menuState.id) ?? null : null;
  const activeTitle = activeSeries ? activeSeries.name : activeFolder === 'none' ? t('lectureNoSeries') : t('lectureFolderAll');
  const finishedInActive = activeSeries ? activeSeries.items.filter(item => item.completed).length : 0;

  return (
    <>
      <aside
        data-lecture-folder-pane
        className="w-44 lg:w-52 shrink-0 flex flex-col border-e border-subtle bg-surface min-h-0 select-none"
      >
        <div className="flex items-center justify-between gap-2 border-b border-subtle px-3 py-2.5">
          <h2 className="min-w-0 flex-1 break-words text-sm font-bold leading-relaxed">
            {t('lectureFoldersLabel')}
          </h2>
          <button
            type="button"
            data-series-create-toggle
            onClick={() => setCreating(current => !current)}
            aria-label={t('lectureSeriesCreate')}
            title={t('lectureSeriesCreate')}
            className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main cursor-pointer"
          >
            <FolderPlus className="size-4" />
          </button>
        </div>

        <nav
          aria-label={t('lectureFoldersLabel')}
          data-lecture-folder-tree
          className="min-h-0 flex-1 overflow-y-auto p-2 space-y-0.5"
        >
          {creating && (
            <SeriesNameForm
              initial=""
              placeholder={t('lectureSeriesName')}
              submitLabel={t('lectureSeriesCreate')}
              inputAttr="create"
              submitAttr
              onSubmit={value => void createSeries(value)}
              onCancel={() => setCreating(false)}
            />
          )}

          <button
            type="button"
            data-lecture-folder="all"
            aria-current={activeFolder === 'all' ? 'true' : undefined}
            onClick={() => setFolder('all')}
            className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors cursor-pointer ${
              activeFolder === 'all'
                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
                : 'hover:bg-canvas'
            }`}
          >
            {activeFolder === 'all'
              ? <FolderOpen className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
              : <Folder className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden="true" />}
            <span className="min-w-0 flex-1 break-words text-start leading-relaxed">
              {t('lectureFolderAll')}
            </span>
            <span className="mt-0.5 shrink-0 text-xs tabular-nums text-muted">
              {formatCount(lectures.length)}
            </span>
          </button>

          <ul role="list" className="space-y-0.5">
            {series.map(group => {
              const isSelected = activeFolder === group.id;
              const isRenaming = renamingId === group.id;
              const count = group.items.filter(item => lectureById.has(item.workId)).length;
              const FolderIcon = isSelected ? FolderOpen : Folder;

              if (isRenaming) {
                return (
                  <li key={group.id}>
                    <SeriesNameForm
                      initial={group.name}
                      placeholder={t('lectureSeriesName')}
                      submitLabel={t('save')}
                      inputAttr="rename"
                      onSubmit={value => renameSeries(group.id, value)}
                      onCancel={() => setRenamingId(null)}
                    />
                  </li>
                );
              }

              return (
                <ContextMenu
                  as="li"
                  key={group.id}
                  tabIndex={-1}
                  items={[
                    { id: 'rename', label: t('lectureSeriesRename'), onClick: () => setRenamingId(group.id) },
                    {
                      id: 'autoplay',
                      label: `${group.autoplayNext ? '✓ ' : ''}${t('lectureSeriesAutoplay')}`,
                      onClick: () => toggleAutoplay(group, !group.autoplayNext),
                    },
                    { id: 'delete', label: t('lectureSeriesDelete'), danger: true, onClick: () => deleteSeries(group) },
                  ]}
                >
                  <div
                    className={`flex items-start gap-1 rounded-lg pe-1 text-sm transition-colors ${
                      droppingFolder === group.id ? 'ring-2 ring-primary' : ''
                    } ${
                      isSelected
                        ? 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
                        : 'hover:bg-canvas'
                    }`}
                    {...handleFolderDrop(group.id)}
                  >
                    <button
                      type="button"
                      data-lecture-folder={group.id}
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => setFolder(group.id)}
                      className="flex min-w-0 flex-1 items-start gap-2 ps-2 pe-1 py-1.5 text-start cursor-pointer"
                    >
                      <FolderIcon
                        className={`mt-0.5 size-4 shrink-0 ${isSelected ? 'text-amber-600' : 'text-muted'}`}
                        aria-hidden="true"
                      />
                      <span dir="auto" className="min-w-0 flex-1 break-words leading-relaxed">
                        {group.name}
                      </span>
                      <span className="mt-0.5 shrink-0 text-xs tabular-nums text-muted">
                        {formatCount(count)}
                      </span>
                    </button>
                    {isSelected && (
                      <button
                        type="button"
                        data-series-more-menu={group.id}
                        aria-label={t('lectureSeriesOptions')}
                        title={t('lectureSeriesOptions')}
                        aria-expanded={menuState?.id === group.id}
                        onClick={event => {
                          event.stopPropagation();
                          if (menuState?.id === group.id) {
                            setMenuState(null);
                            return;
                          }
                          const rect = event.currentTarget.getBoundingClientRect();
                          setMenuState({
                            id: group.id,
                            anchor: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
                          });
                        }}
                        className="mt-1 shrink-0 rounded-md p-1 text-amber-800/80 hover:bg-amber-500/20 dark:text-amber-200 cursor-pointer"
                      >
                        <MoreHorizontal className="size-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </ContextMenu>
              );
            })}
          </ul>

          <div
            className={`rounded-lg transition-colors ${droppingFolder === 'none' ? 'ring-2 ring-primary' : ''}`}
            {...handleFolderDrop(null)}
          >
            <button
              type="button"
              data-lecture-folder="none"
              aria-current={activeFolder === 'none' ? 'true' : undefined}
              onClick={() => setFolder('none')}
              className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors cursor-pointer ${
                activeFolder === 'none'
                  ? 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
                  : 'hover:bg-canvas'
              }`}
            >
              {activeFolder === 'none'
                ? <FolderOpen className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
                : <Folder className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden="true" />}
              <span className="min-w-0 flex-1 break-words text-start leading-relaxed">
                {t('lectureNoSeries')}
              </span>
              <span className="mt-0.5 shrink-0 text-xs tabular-nums text-muted">
                {formatCount(unfiledLectures.length)}
              </span>
            </button>
          </div>
        </nav>

        {failed && <p role="alert" className="px-3 pb-2 text-xs text-danger">{t('lectureSeriesError')}</p>}
      </aside>

      {activeMenuSeries && menuState && (
        <SeriesActionsPopover
          series={activeMenuSeries}
          anchor={menuState.anchor}
          onClose={() => setMenuState(null)}
          onRename={() => setRenamingId(activeMenuSeries.id)}
          onToggleAutoplay={enabled => toggleAutoplay(activeMenuSeries, enabled)}
          onDelete={() => deleteSeries(activeMenuSeries)}
        />
      )}

      <aside
        data-lecture-series-list
        className="w-56 xl:w-64 shrink-0 flex flex-col border-e border-subtle bg-surface min-h-0"
      >
        <div
          data-lecture-series={activeSeries?.id}
          className="shrink-0 border-b border-subtle px-3 py-2.5 space-y-1"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h3 dir="auto" className="min-w-0 flex-1 break-words text-sm font-bold leading-relaxed">
              {activeTitle}
            </h3>
            <span className="shrink-0 text-xs tabular-nums text-muted">
              {formatCount(visibleEntries.length)}
            </span>
          </div>
          {activeSeries && (
            <>
              <p className="text-xs text-muted leading-relaxed">
                {t('lectureSeriesProgress', { finished: finishedInActive, total: activeSeries.items.length })}
              </p>
              <progress
                aria-label={t('lectureSeriesProgress', { finished: finishedInActive, total: activeSeries.items.length })}
                max={activeSeries.items.length || 1}
                value={finishedInActive}
                className="h-1 w-full accent-sky-500"
              />
            </>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          <ul className="space-y-1.5">
            {visibleEntries.map(({ lecture, group, index }) => {
              const canReorder = Boolean(activeSeries && group && activeSeries.id === group.id);
              return (
                <ContextMenu
                  as="li"
                  key={lecture.id}
                  data-lecture-row={lecture.id}
                  draggable
                  items={[
                    {
                      id: 'add-to-ai',
                      label: t('ctxAddToAiConversation'),
                      onClick: () => requestAssistant({ sources: [{ target: `media:${lecture.id}`, label: lecture.title }] }),
                    },
                  ]}
                  onDragStart={event => {
                    event.stopPropagation();
                    event.dataTransfer.setData(LECTURE_DRAG_TYPE, lecture.id);
                    event.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={event => {
                    if (canReorder && event.dataTransfer.types.includes(LECTURE_DRAG_TYPE)) {
                      event.preventDefault();
                      event.stopPropagation();
                    }
                  }}
                  onDrop={event => {
                    if (!canReorder || !activeSeries || !event.dataTransfer.types.includes(LECTURE_DRAG_TYPE)) return;
                    event.preventDefault();
                    event.stopPropagation();
                    reorder(activeSeries, event.dataTransfer.getData(LECTURE_DRAG_TYPE), lecture.id);
                  }}
                  className="space-y-1 rounded-lg border border-subtle bg-canvas/40 p-1.5"
                >
                  <div className="flex items-start gap-1">
                    <button
                      data-lecture-select
                      type="button"
                      aria-current={selected === lecture.id}
                      onClick={() => onSelect(lecture.id)}
                      className="min-w-0 flex-1 rounded px-2 py-1.5 text-start cursor-pointer aria-current:bg-sky-500/10"
                    >
                      <span dir="auto" className="block break-words text-sm font-bold leading-relaxed">
                        {lecture.title}
                      </span>
                      <span className="block text-xs text-muted leading-relaxed">
                        {t(lecture.kind === 'audio' ? 'lectureAudio' : 'lectureVideo')} · <bdi>{lecture.path.split('.').pop()?.toUpperCase()}</bdi>
                        {lecture.sections.length > 0 && ` · ${t('lectureSectionCount', { count: lecture.sections.length })}`}
                        {lecture.completed && (
                          <span data-lecture-completed-badge className="ms-1 font-semibold text-emerald-600 dark:text-emerald-400">
                            · {t('lectureCompleted')}
                          </span>
                        )}
                        {lecture.missing && (
                          <span data-lecture-missing-badge className="ms-1 font-semibold text-rose-600 dark:text-rose-400">
                            · {t('storageStatusMissing')}
                          </span>
                        )}
                      </span>
                    </button>
                    <button
                      data-lecture-remove
                      type="button"
                      className={`${smallButton} mt-1 shrink-0 cursor-pointer`}
                      aria-label={t('lectureRemove')}
                      title={t('lectureRemove')}
                      onClick={() => onRemove(lecture.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <select
                      data-series-assign
                      className="min-w-0 flex-1 rounded border border-subtle bg-surface p-1 text-xs leading-relaxed"
                      aria-label={t('lectureAddToSeries') + ' · ' + lecture.title}
                      value={group?.id ?? ''}
                      onChange={event => void apply(window.electronAPI.lectures.series.assign(lecture.id, event.target.value || null))}
                    >
                      <option value="">{t('lectureNoSeries')}</option>
                      {series.map(item => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                      ))}
                    </select>
                    {canReorder && activeSeries && (
                      <>
                        <button
                          data-series-up
                          type="button"
                          className={`${smallButton} cursor-pointer`}
                          disabled={index === 0}
                          aria-label={t('lectureSeriesUp')}
                          title={t('lectureSeriesUp')}
                          onClick={() => move(activeSeries, index, -1)}
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          data-series-down
                          type="button"
                          className={`${smallButton} cursor-pointer`}
                          disabled={index === activeSeries.items.length - 1}
                          aria-label={t('lectureSeriesDown')}
                          title={t('lectureSeriesDown')}
                          onClick={() => move(activeSeries, index, 1)}
                        >
                          <ArrowDown size={12} />
                        </button>
                      </>
                    )}
                  </div>
                </ContextMenu>
              );
            })}
          </ul>

          {visibleEntries.length === 0 && (
            <p className="p-2 text-xs text-muted leading-relaxed">
              {activeSeries ? t('lectureSeriesEmpty') : t('lecturesEmpty')}
            </p>
          )}
        </div>

        <p className="shrink-0 border-t border-subtle px-3 py-2 text-[11px] text-muted leading-relaxed">
          {t('lectureDropHint')}
        </p>
      </aside>
    </>
  );
}
