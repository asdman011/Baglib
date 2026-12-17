'use client';

import React from 'react';
import { GraduationCap, ListChecks, PlayCircle, Route } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { BookCoverThumbnail } from '../library/BookCoverThumbnail';
import { COURSE_ITEM_ICONS } from './CoursesLeft';
import { openLecture } from '../../utils/lecture-navigation';
import { openPathway } from '../../utils/pathway-navigation';
import type { TranslationKey } from '../../translations';
import type { CoursesAPI } from '../../../shared/courses';
import type { TodayCourseKind, TodayCourseRow } from '../../../shared/today-courses';

const KIND_ICON: Record<TodayCourseKind, React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>> = {
  coursera: GraduationCap,
  'lecture-series': PlayCircle,
  pathway: Route,
};
const KIND_LABEL: Record<TodayCourseKind, TranslationKey> = {
  coursera: 'todayCoursesKindOnline',
  'lecture-series': 'todayCoursesKindSeries',
  pathway: 'todayCoursesKindPathway',
};
/** What the next item is, singular ("Lecture", not the "Lectures" filter label). */
const ITEM_LABEL: Record<TodayCourseRow['nextKind'], TranslationKey> = {
  lecture: 'todayCoursesItemLecture', reading: 'todayCoursesItemReading', quiz: 'todayCoursesItemQuiz', assignment: 'todayCoursesItemAssignment',
  lab: 'todayCoursesItemLab', discussion: 'todayCoursesItemDiscussion', other: 'todayCoursesItemOther', step: 'todayCoursesStepLabel',
};
const DETAIL_LABEL: Record<NonNullable<TodayCourseRow['nextDetail']>, TranslationKey> = {
  video: 'todayCoursesItemVideo', graded: 'todayCoursesItemGraded', peer: 'todayCoursesItemPeer', practice: 'todayCoursesItemPractice',
};

const RESUME = 'inline-flex shrink-0 items-center justify-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-focus cursor-pointer';
const RESUME_MAIN = 'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-700 dark:hover:bg-emerald-600';
const RESUME_QUIET = 'border border-border bg-surface text-text hover:bg-surface-raised';

/** m:ss or h:mm:ss for a saved lecture position. */
function clockTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Opens a course where the learner is in it. */
export function useOpenCourse(): (row: TodayCourseRow) => void {
  const { setViewMode } = useWorkspace();
  return row => {
    const target = row.openTarget;
    if (target.kind === 'coursera') {
      setViewMode('coursera');
      if (target.url) void (window.electronAPI?.courses as CoursesAPI | undefined)?.viewOpen(target.url).catch(() => {});
    } else if (target.kind === 'lecture-series') {
      openLecture({ id: target.lectureId, seconds: target.positionSeconds });
    } else {
      openPathway({ id: target.pathwayId, stepId: target.stepId });
    }
  };
}

/**
 * KEY-734 / KEY-735: one course, laid out like Coursera's "In Progress" card for every kind (Coursera, lecture series,
 * the user's own course). It follows its own width, as Coursera's does: compact (the next item under the course, with a
 * full-width Resume), medium (Resume beside the next item) and wide (the next item beside the course, as in its list).
 */
export function CourseCard({ row, main = false, muted = false, large = false, className = '', corner, onOpen }: {
  row: TodayCourseRow;
  /** The one course whose Resume stands out. */
  main?: boolean;
  /** A course left aside for long. */
  muted?: boolean;
  large?: boolean;
  className?: string;
  /** Small controls in the card's top corner. */
  corner?: React.ReactNode;
  onOpen(row: TodayCourseRow): void;
}) {
  const { t, lang, books } = useWorkspace();
  const locale = lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US';
  const n = (value: number) => value.toLocaleString(locale);
  const date = (value: Date) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(value);
  const kind = t(KIND_LABEL[row.kind]);

  const picture = () => {
    const full = 'h-full w-full object-cover';
    if (row.logoUrl && /^https:/u.test(row.logoUrl)) return <img src={row.logoUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" data-course-logo className="h-full w-full bg-white object-contain p-0.5" />;
    if (row.imageUrl && /^https:/u.test(row.imageUrl)) return <img src={row.imageUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className={full} />;
    const lectureId = row.openTarget.kind === 'lecture-series' ? row.openTarget.lectureId : null;
    const cover = row.imageUrl ?? (lectureId ? books.find(book => book.id === lectureId)?.coverImage : undefined);
    if (cover) return <BookCoverThumbnail url={cover} title={row.name} className={full} />;
    const Icon = KIND_ICON[row.kind];
    return <Icon aria-hidden="true" className="size-4" />;
  };

  // "Course 1 of 4 · 1% complete · Estimated completion: 12 Sep 2025", as on Coursera. BagLib's own kinds say how many
  // lectures or steps are done instead, and the end date the user planned.
  const meta: React.ReactNode[] = [
    ...(row.position ? [t('todayCoursesPosition', { index: n(row.position.index), total: n(row.position.total) })] : row.provider ? [t('todayCoursesKindCourse')] : []),
    row.percent > 0 || row.done > 0 ? t('todayCoursesPercentDone', { percent: `${n(row.percent)}%` }) : t('todayCoursesNotStarted'),
    ...(row.kind !== 'coursera' && !row.progressIsPercent ? [t('todayCoursesProgress', { done: n(row.done), total: n(row.total) })] : []),
    ...(row.pace
      ? [<span key="pace" data-today-course-pace={row.pace.isBehindPace ? 'behind' : 'on'}>{row.pace.isBehindPace ? t('todayCoursesBehindPace') : t('todayCoursesEnds', { date: date(new Date(`${row.pace.endDate}T00:00:00`)) })}</span>]
      : row.estimatedCompletion
        ? [<span key="estimate" data-course-estimate>{t('todayCoursesEstimated', { date: date(new Date(row.estimatedCompletion)) })}</span>]
        : []),
  ];

  const started = row.percent > 0 || row.done > 0 || row.resumeSeconds > 0;
  const resume = (
    <button
      type="button"
      data-today-course-open={row.id}
      aria-label={`${t(started ? 'todayCoursesResume' : 'todayCoursesStart')}: ${row.name}`}
      className={`${RESUME} w-full @min-[24rem]:w-auto ${main && !muted ? RESUME_MAIN : RESUME_QUIET}`}
      onClick={() => onOpen(row)}
    >
      {t(started ? 'todayCoursesResume' : 'todayCoursesStart')}
    </button>
  );
  const ItemIcon = row.nextKind === 'step' ? ListChecks : COURSE_ITEM_ICONS[row.nextKind];

  return (
    <div
      data-today-course={row.id}
      data-today-course-kind={row.kind}
      {...(large ? { 'data-today-course-spotlight': '' } : {})}
      className={`@container group relative min-w-0 rounded-xl border border-border bg-surface/70 ${large ? 'p-3' : 'p-2.5'} ${className}`}
    >
      <div className={`flex flex-col @min-[38rem]:flex-row @min-[38rem]:items-center ${large ? 'gap-3' : 'gap-2'}`}>
        <div className={`min-w-0 flex-1 ${large ? 'space-y-1.5' : 'space-y-1'}`}>
          <div className={`flex items-center gap-2 ${corner ? 'pe-12 @min-[38rem]:pe-0' : ''}`}>
            <span className={`flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border ${muted ? 'bg-border/40 text-text-muted' : 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-200'}`}>{picture()}</span>
            <p dir="auto" data-course-provider className="min-w-0 truncate text-xs text-text" title={row.provider ?? undefined}>{row.provider ?? kind}</p>
          </div>
          <p dir="auto" className={`line-clamp-2 text-start font-bold leading-snug text-text ${large ? 'text-[15px]' : 'text-[13px]'}`} title={row.name}>{row.name}</p>
          <p data-today-course-amount className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-text-muted tabular-nums">
            {meta.map((part, index) => <React.Fragment key={index}>{index > 0 && <span aria-hidden="true">·</span>}<span>{part}</span></React.Fragment>)}
          </p>
          <div role="progressbar" aria-valuenow={row.percent} aria-valuemin={0} aria-valuemax={100} aria-label={t('todayCoursesProgressLabel', { name: row.name })} className={`overflow-hidden rounded-full bg-border/60 ${large ? 'h-2' : 'h-1.5'}`}>
            <div className={`h-full rounded-full ${muted ? 'bg-text-muted/50' : 'bg-emerald-500/70'}`} style={{ width: `${row.percent}%` }} />
          </div>
        </div>
        {row.nextTitle ? (
          <div data-today-course-next-box className={`flex min-w-0 flex-col gap-2 rounded-lg border border-border/70 bg-canvas/50 @min-[24rem]:flex-row @min-[24rem]:items-center @min-[38rem]:w-[46%] @min-[38rem]:shrink-0 ${large ? 'p-2.5' : 'p-2'} ${corner ? '@min-[38rem]:me-10' : ''}`}>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p data-today-course-next={row.nextState} dir="auto" className="line-clamp-2 text-[13px] font-semibold leading-snug text-text" title={row.nextTitle}>
                <span className="sr-only">{t(row.nextState === 'current' ? 'todayCoursesCurrent' : 'todayCoursesNext')} </span>{row.nextTitle}
              </p>
              <p className="flex min-w-0 items-center gap-1 text-[11px] text-text-muted">
                <ItemIcon aria-hidden="true" className="size-3.5 shrink-0" />
                <span data-course-next-meta className="truncate">
                  {t(row.nextDetail ? DETAIL_LABEL[row.nextDetail] : ITEM_LABEL[row.nextKind])}
                  {row.nextMinutes ? ` (${t('coursesMinutes', { minutes: n(row.nextMinutes) })})` : ''}
                  {row.resumeSeconds > 0 && <> · {t('todayCoursesResumeAt', { time: clockTime(row.resumeSeconds).replace(/\d/g, digit => n(Number(digit))) })}</>}
                </span>
              </p>
            </div>
            {resume}
          </div>
        ) : resume}
      </div>
      {corner && <div className="absolute top-2 end-2 @min-[38rem]:top-1/2 @min-[38rem]:-translate-y-1/2">{corner}</div>}
    </div>
  );
}
