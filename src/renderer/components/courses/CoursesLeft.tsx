'use client';

import React, { useEffect, useState } from 'react';
import { BookOpenText, ClipboardCheck, FlaskConical, HelpCircle, Lock, MessageCircle, PlayCircle, Shapes } from 'lucide-react';
import { useWorkspace, useThemeLanguage } from '../context/WorkspaceContext';
import { useAddonEnabled } from '../features/useAddons';
import type { TranslationKey } from '../../translations';
import { COURSE_ITEM_KINDS, type CourseItemKind, type CourseProgress, type CourseSnapshot, type CoursesAPI } from '../../../shared/courses';

export const COURSE_ITEM_ICONS: Record<CourseItemKind, typeof PlayCircle> = { lecture: PlayCircle, reading: BookOpenText, quiz: HelpCircle, assignment: ClipboardCheck, lab: FlaskConical, discussion: MessageCircle, other: Shapes };
export const COURSE_ITEM_LABELS: Record<CourseItemKind, TranslationKey> = { lecture: 'coursesKindLecture', reading: 'coursesKindReading', quiz: 'coursesKindQuiz', assignment: 'coursesKindAssignment', lab: 'coursesKindLab', discussion: 'coursesKindDiscussion', other: 'coursesKindOther' };

/** Fired after a sync, so every place that shows what is left reads it again. */
export const COURSES_SYNCED = 'baglib:courses-synced';

/** KEY-734: a Coursera copy older than this is refreshed quietly in the background when the learner is signed in. */
export const COURSERA_STALE_MS = 6 * 60 * 60 * 1000;
const COURSERA_MIN_GAP_MS = 10 * 60 * 1000;
let refreshing: Promise<CourseSnapshot | null> | null = null;
let lastRefreshAt = 0;

export const courseraSnapshotStale = (snapshot: CourseSnapshot | null, now = Date.now()): boolean => {
  const at = snapshot?.importedAt ? Date.parse(snapshot.importedAt) : NaN;
  return !Number.isFinite(at) || now - at > COURSERA_STALE_MS;
};

/**
 * KEY-734: the Today card and pathways showed the lesson from a copy of Coursera progress taken weeks earlier, because
 * it was only refreshed with the Sync button. This refreshes it in the background: when it is stale, or (force) after
 * the learner leaves the Coursera screen. Never more than once every ten minutes, never when signed out, and a
 * failure changes nothing.
 */
export function refreshCourseraInBackground(force = false, snapshot: CourseSnapshot | null = null): Promise<CourseSnapshot | null> {
  const api = (typeof window !== 'undefined' ? window.electronAPI?.courses : undefined) as CoursesAPI | undefined;
  if (!api?.syncSession || !api.sessionStatus) return Promise.resolve(null);
  if (refreshing) return refreshing;
  if (Date.now() - lastRefreshAt < COURSERA_MIN_GAP_MS) return Promise.resolve(null);
  if (!force && snapshot && !courseraSnapshotStale(snapshot)) return Promise.resolve(null);
  lastRefreshAt = Date.now();
  refreshing = (async () => {
    try {
      if (!(await api.sessionStatus()).signedIn) return null;
      const next = await api.syncSession();
      window.dispatchEvent(new Event(COURSES_SYNCED));
      return next;
    } catch { return null; } finally { refreshing = null; }
  })();
  return refreshing;
}

export const unfinishedCourses = (snapshot: CourseSnapshot | null): CourseProgress[] =>
  (snapshot?.courses ?? []).filter(course => !course.completed && course.left);

export function useCourseSnapshot(): CourseSnapshot | null {
  const coursesEnabled = useAddonEnabled('courses');
  const [snapshot, setSnapshot] = useState<CourseSnapshot | null>(null);
  useEffect(() => {
    if (!coursesEnabled) return;
    const api = window.electronAPI?.courses as CoursesAPI | undefined;
    if (!api) return;
    let alive = true;
    const load = () => { void api.snapshot().then(value => {
      if (!alive) return;
      setSnapshot(value);
      if (value?.courses?.length && courseraSnapshotStale(value)) void refreshCourseraInBackground(false, value);
    }).catch(() => {}); };
    load();
    window.addEventListener(COURSES_SYNCED, load);
    return () => { alive = false; window.removeEventListener(COURSES_SYNCED, load); };
  }, [coursesEnabled]);
  return coursesEnabled ? snapshot : null;
}

/** The lectures, assignments and other items not finished yet in one course. */
export function CourseLeftList({ course, limit = 5 }: { course: CourseProgress; limit?: number }) {
  const { t, lang, setViewMode } = useWorkspace();
  const [kind, setKind] = useState<CourseItemKind | 'all'>('all');
  const [all, setAll] = useState(false);
  const left = course.left;
  if (!left) return null;
  const number = (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-GB').format(value);
  const duration = (minutes: number) => minutes < 60 ? t('coursesMinutes', { minutes: number(minutes) }) : t('coursesHours', { hours: number(Math.floor(minutes / 60)), minutes: number(minutes % 60) });
  const open = (url: string) => {
    setViewMode('coursera');
    void (window.electronAPI.courses as CoursesAPI).viewOpen(url).catch(() => {});
  };
  if (!left.known) return <p className="text-xs leading-relaxed text-muted" data-course-left-unknown>{t('coursesLeftUnknown', { count: number(left.total) })}</p>;
  const count = left.total - left.finished;
  if (!count) return <p className="text-xs text-muted">{t('coursesNothingLeft')}</p>;
  // KEY-735: the list starts where the learner is; what was skipped before it comes after.
  const here = left.items.findIndex(item => item.id === (course.next?.id ?? left.resumeId));
  const inOrder = here > 0 ? [...left.items.slice(here), ...left.items.slice(0, here)] : left.items;
  const shown = inOrder.filter(item => kind === 'all' || item.kind === kind);
  const chip = (active: boolean) => `rounded-full border px-2 py-0.5 text-xs ${active ? 'border-primary bg-primary/10 text-primary-text' : 'border-subtle text-muted hover:bg-canvas'}`;
  return <div className="space-y-2" data-course-left={course.id}>
    <p className="text-xs text-muted" data-course-left-summary>
      {t('coursesLeftSummary', { left: number(count), total: number(left.total) })}{left.minutesLeft > 0 && <> · {duration(left.minutesLeft)}</>}
    </p>
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('coursesLeftFilter')}>
      <button type="button" aria-pressed={kind === 'all'} className={chip(kind === 'all')} onClick={() => setKind('all')}>{t('coursesKindAll')}</button>
      {COURSE_ITEM_KINDS.filter(value => left.counts[value]).map(value =>
        <button key={value} type="button" data-course-left-kind={value} aria-pressed={kind === value} className={chip(kind === value)} onClick={() => setKind(value)}>{t(COURSE_ITEM_LABELS[value])} · {number(left.counts[value]!)}</button>)}
    </div>
    <ol className="space-y-1">
      {shown.slice(0, all ? undefined : limit).map(item => {
        const Icon = COURSE_ITEM_ICONS[item.kind];
        return <li key={item.id}>
          <button type="button" data-course-left-item={item.id} onClick={() => open(item.url)} title={t('coursesOpenItem')} className="flex w-full min-w-0 items-start gap-2 rounded-lg p-1.5 text-start text-sm hover:bg-canvas focus-visible:outline-2 focus-visible:outline-pale-sky-500">
            <Icon className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block break-words leading-relaxed"><bdi>{item.name}</bdi></span>
              <span className="block text-xs text-muted">
                {t(COURSE_ITEM_LABELS[item.kind])}{item.minutes !== null && <> · {duration(item.minutes)}</>}{item.optional && <> · {t('coursesOptional')}</>}{item.module && <> · <span dir="auto">{item.module}</span></>}
              </span>
            </span>
            {item.locked && <Lock className="mt-1 size-3.5 shrink-0 text-muted" aria-label={t('coursesLocked')} />}
          </button>
        </li>;
      })}
    </ol>
    {shown.length > limit && <button type="button" data-course-left-all className="text-xs font-semibold text-primary-text hover:underline" aria-expanded={all} onClick={() => setAll(value => !value)}>{all ? t('coursesShowLess') : t('coursesShowAll', { count: number(shown.length) })}</button>}
  </div>;
}

/** Every enrolled course that is not finished, each with what is left in it. */
export function CoursesLeft({ snapshot, limit = 3 }: { snapshot: CourseSnapshot | null; limit?: number }) {
  const { t, lang } = useThemeLanguage();
  const courses = unfinishedCourses(snapshot);
  if (!snapshot || !courses.length) return <p className="text-sm leading-relaxed text-muted" data-courses-left-empty>{t(snapshot?.courses.length ? 'coursesLeftNone' : 'coursesLeftSync')}</p>;
  return <ul className="space-y-4" data-courses-left>
    {courses.map(course => <li key={course.id} className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="min-w-0 break-words text-sm font-bold leading-relaxed"><bdi>{course.name}</bdi></h3>
        <bdi className="shrink-0 text-xs text-muted">{new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { style: 'percent' }).format(course.progress / 100)}</bdi>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-subtle" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={course.progress} aria-label={course.name}><div className="h-full bg-emerald-600" style={{ width: `${course.progress}%` }} /></div>
      <CourseLeftList course={course} limit={limit} />
    </li>)}
  </ul>;
}

/** Dashboard module. */
export function CoursesLeftModule() {
  const { t, lang, setViewMode } = useWorkspace();
  const snapshot = useCourseSnapshot();
  return <section className="space-y-3 rounded-2xl border border-border bg-surface p-4" aria-label={t('coursesLeftTitle')} data-courses-left-module>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-bold">{t('coursesLeftTitle')}</h2>
      <button type="button" className="text-xs font-semibold text-primary-text hover:underline" onClick={() => setViewMode('coursera')}>{t('coursesOpenInBaglib')}</button>
    </header>
    <CoursesLeft snapshot={snapshot} />
    {snapshot && <p className="text-xs text-muted">{t('coursesLeftSyncedAt', { date: new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(snapshot.importedAt)) })}</p>}
  </section>;
}
