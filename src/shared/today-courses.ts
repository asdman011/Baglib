/**
 * KEY-695: Pure model for the Courses card on Today.
 *
 * Merges BagLib's three existing course sources without database changes:
 * 1. Coursera courses (from `courses.snapshot()`, when the courses add-on is on)
 * 2. Local lecture series (from `lectures.series.list()` + `lectures.list()`)
 * 3. Pathways (user's offline courses for college or self study, from `pathways.list()` + `pathways.get()`)
 *
 * Applies KEY-528 pace end dates, filters finished and stale (60+ days inactive) courses,
 * orders most recently active first, and caps visible rows at 4 before "Show all".
 */

import type { CourseItemKind, CourseNextItem, CourseProgress, CourseSnapshot } from './courses';
import type { LectureSeries } from './lecture-series';
import type { Lecture } from './lectures';
import type { PathwayDetail, PathwayItem } from './pathways';
import { pace, type PaceGoal, type PaceState } from './pace';
import { civilDate } from './study-planner';

export const TODAY_COURSES_MAX_VISIBLE = 4;
export const TODAY_COURSES_STALE_DAYS = 60;

const DAY_MS = 86_400_000;

export type TodayCourseKind = 'coursera' | 'lecture-series' | 'pathway';
export type TodayCourseNextKind = CourseItemKind | 'step';

export type TodayCourseOpenTarget =
  | { kind: 'coursera'; courseId: string; url: string | null }
  | { kind: 'lecture-series'; seriesId: string; lectureId: string; positionSeconds: number }
  | { kind: 'pathway'; pathwayId: string; stepId: string };

export interface TodayCoursePace {
  /** End date in YYYY-MM-DD civil format. */
  endDate: string;
  /** True when the end date has passed (`today > endDate`). Shown calmly as muted "behind pace" (never red). */
  isBehindPace: boolean;
  state: PaceState;
}

export interface TodayCourseRow {
  /** Unique row key across all three sources (`coursera:<id>`, `series:<id>`, `pathway:<id>`). */
  id: string;
  /** Raw source entity id. */
  sourceId: string;
  kind: TodayCourseKind;
  name: string;
  /** Next lecture, reading, assignment, or step title (null when Coursera did not expose item names). */
  nextTitle: string | null;
  nextKind: TodayCourseNextKind;
  /** Optional section or module heading for the next item. */
  nextSection: string | null;
  /**
   * KEY-717: "current" when the learner is partway through that item, "next" when the last one was finished and this
   * one is not opened yet.
   */
  nextState: 'current' | 'next';
  /** KEY-734: how long the next item takes, when the source says (Coursera items). */
  nextMinutes: number | null;
  /** KEY-735: Coursera's finer name for the next item ("Graded Assignment"), when it has one. */
  nextDetail: CourseNextItem['detail'] | null;
  /** KEY-734: the line above the title: the certificate or university, or null to show the kind. */
  provider: string | null;
  /** KEY-735: the provider's logo, shown beside its name. */
  logoUrl: string | null;
  /** KEY-735: "Course 1 of 4" of a certificate. */
  position: { index: number; total: number } | null;
  /** KEY-735: the completion date Coursera estimates (ISO). */
  estimatedCompletion: string | null;
  /** KEY-720: the course's own picture (Coursera), or the one the user chose (KEY-724); null shows the kind's icon. */
  imageUrl: string | null;
  /** Saved resume position in seconds for lecture series (0 when starting at the beginning). */
  resumeSeconds: number;
  done: number;
  total: number;
  /** 0..100 integer progress percentage for the progress bar. */
  percent: number;
  /** True when only a percentage is known (no item count). */
  progressIsPercent: boolean;
  /** Most recent activity epoch in ms; 0 when unknown. */
  lastActivityMs: number;
  /** Pace end date / status from KEY-528, or null when no pace is set for this course. */
  pace: TodayCoursePace | null;
  openTarget: TodayCourseOpenTarget;
}

export interface TodayCoursesInput {
  /** Coursera snapshot, or null/undefined when unavailable, failed, or add-on disabled. */
  coursera?: CourseSnapshot | null;
  /** Lecture series list, or null/undefined when unavailable, failed, or add-on disabled. */
  lectureSeries?: readonly LectureSeries[] | null;
  /** Optional individual lectures list for fallback position/completed/addedAt lookup. */
  lectures?: readonly Pick<Lecture, 'id' | 'position' | 'addedAt' | 'completed'>[] | null;
  /** Pathway details list, or null/undefined when unavailable or failed. */
  pathways?: readonly PathwayDetail[] | null;
  /** Pace goals from KEY-528 (`study.pace.v1`), or null/undefined when unavailable. */
  paceGoals?: readonly PaceGoal[] | null;
  /** Current timestamp in ms (defaults to `Date.now()`). */
  nowMs?: number;
  /** Current civil date `YYYY-MM-DD` (defaults to `civilDate(new Date(nowMs))`). */
  today?: string;
  /** Maximum rows shown on the card (defaults to 4). */
  limit?: number;
  /** KEY-724: pictures the user chose for lecture series and pathways, by row id. */
  pictures?: Readonly<Record<string, string>> | null;
  /** Inactivity window in days after which a course moves under "Show all" (defaults to 60). */
  staleDays?: number;
}

export interface TodayCoursesResult {
  /** Up to `limit` active courses, most recently active first. */
  visible: TodayCourseRow[];
  /** All unfinished, non-stale courses, most recently active first. */
  active: TodayCourseRow[];
  /** Unfinished courses hidden from the card due to 60+ days without activity. */
  stale: TodayCourseRow[];
  /** True when more active courses exist beyond `limit` OR stale courses exist. */
  hasMore: boolean;
  /** Total unfinished courses across active and stale. */
  totalUnfinished: number;
}

function parseTimestampMs(value: string | null | undefined): number {
  if (!value || typeof value !== 'string') return 0;
  const trimmed = value.trim();
  if (!trimmed) return 0;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function maxTimestampMs(values: readonly (string | null | undefined)[]): number {
  let max = 0;
  for (const value of values) {
    const ms = parseTimestampMs(value);
    if (ms > max) max = ms;
  }
  return max;
}

function safePercent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((done / total) * 100)));
}

function resolveCoursePace(
  goal: PaceGoal | undefined,
  done: number,
  total: number,
  unit: 'items' | 'steps' | 'percent',
  today: string,
): TodayCoursePace | null {
  if (!goal) return null;
  const result = pace(goal, { done, total, unit }, today);
  return {
    endDate: goal.end,
    isBehindPace: today > goal.end || result.state === 'overdue',
    state: result.state,
  };
}

export function fromCourseraCourse(
  course: CourseProgress,
  snapshotImportedAt: string | undefined,
  paceByKey: ReadonlyMap<string, PaceGoal>,
  today: string,
): TodayCourseRow | null {
  if (course.completed) return null;
  const left = course.left;
  if (left?.known && left.total > 0 && left.finished >= left.total) return null;
  if (course.progress >= 100 && (!left || !left.known || left.items.length === 0)) return null;

  const hasItemCounts = Boolean(left && left.total > 0 && left.known);
  const total = hasItemCounts ? left!.total : 100;
  const done = hasItemCounts
    ? Math.max(0, Math.min(total, left!.finished))
    : Math.min(100, Math.max(0, Math.round(course.progress || 0)));
  // KEY-735: with Coursera's own card, its percentage and next item are shown as they are there.
  const own = course.next;
  const percent = own ? safePercent(course.progress, 100) : hasItemCounts ? safePercent(done, total) : done;

  // KEY-718: where the learner is (Coursera's own "up next"), not the first item ever skipped.
  const nextItem = own ? { ...own, module: left?.items.find(item => item.id === own.id)?.module ?? '', started: Boolean(left?.items.find(item => item.id === own.id)?.started) } : left?.items?.length
    ? (left.resumeId ? left.items.find(item => item.id === left.resumeId) : undefined)
      // KEY-734: a copy saved before KEY-718 has no resume mark; an item already started beats a survey skipped early on.
      ?? left.items.find(item => item.started && !item.locked) ?? left.items.find(item => !item.locked) ?? left.items[0]
    : null;

  const lastActivityMs =
    parseTimestampMs(course.lastActivity) || (own ? 0 : parseTimestampMs(snapshotImportedAt));

  const goal = paceByKey.get(`course:${course.id}`);
  const paceInfo = resolveCoursePace(
    goal,
    done,
    total,
    hasItemCounts ? 'items' : 'percent',
    today,
  );

  return {
    id: `coursera:${course.id}`,
    sourceId: course.id,
    kind: 'coursera',
    name: course.name,
    nextTitle: nextItem?.name ?? null,
    nextKind: nextItem?.kind ?? 'lecture',
    nextSection: nextItem?.module || null,
    nextState: nextItem?.started ? 'current' : 'next',
    nextMinutes: nextItem?.minutes ?? null,
    nextDetail: own?.detail ?? null,
    provider: course.program?.trim() || course.partner?.trim() || null,
    logoUrl: course.partnerLogo ?? null,
    position: course.position ?? null,
    estimatedCompletion: course.estimatedCompletion ?? null,
    imageUrl: course.imageUrl ?? null,
    resumeSeconds: 0,
    done,
    total,
    percent,
    progressIsPercent: !hasItemCounts,
    lastActivityMs,
    pace: paceInfo,
    openTarget: {
      kind: 'coursera',
      courseId: course.id,
      url: nextItem?.url || course.url || null,
    },
  };
}

function fromLectureSeries(
  series: LectureSeries,
  lectureById: ReadonlyMap<string, Pick<Lecture, 'id' | 'position' | 'addedAt' | 'completed'>>,
  paceByKey: ReadonlyMap<string, PaceGoal>,
  today: string,
): TodayCourseRow | null {
  const items = Array.isArray(series.items) ? series.items : [];
  if (items.length === 0) return null;

  const isCompleted = (item: LectureSeries['items'][number]) =>
    Boolean(item.completed || lectureById.get(item.workId)?.completed);

  const done = items.filter(isCompleted).length;
  const total = items.length;
  if (done >= total) return null;

  const nextItem = items.find(item => !isCompleted(item));
  if (!nextItem) return null;

  const rawPos = nextItem.position ?? lectureById.get(nextItem.workId)?.position ?? 0;
  const resumeSeconds = Number.isFinite(rawPos) && rawPos > 0 ? Math.floor(rawPos) : 0;

  const lastActivityMs = maxTimestampMs([
    ...items.map(item => item.lastPlayedAt),
    series.updatedAt,
    series.createdAt,
    ...items.map(item => lectureById.get(item.workId)?.addedAt),
  ]);

  const goal = paceByKey.get(`course:${series.id}`);
  const paceInfo = resolveCoursePace(goal, done, total, 'items', today);

  return {
    id: `series:${series.id}`,
    sourceId: series.id,
    kind: 'lecture-series',
    name: series.name,
    nextTitle: nextItem.title,
    nextKind: 'lecture',
    nextSection: null,
    nextState: resumeSeconds > 0 ? 'current' : 'next',
    nextMinutes: null,
    nextDetail: null,
    provider: null,
    logoUrl: null,
    position: null,
    estimatedCompletion: null,
    imageUrl: null,
    resumeSeconds,
    done,
    total,
    percent: safePercent(done, total),
    progressIsPercent: false,
    lastActivityMs,
    pace: paceInfo,
    openTarget: {
      kind: 'lecture-series',
      seriesId: series.id,
      lectureId: nextItem.workId,
      positionSeconds: resumeSeconds,
    },
  };
}

/**
 * Orders pathway items in section order (sections ordered by first appearance in `sortOrder`)
 * and by `sortOrder` within each section.
 */
export function orderPathwayItemsBySection(items: readonly PathwayItem[]): PathwayItem[] {
  const bySort = [...items].sort(
    (a, b) =>
      a.sortOrder - b.sortOrder ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
  const sections: string[] = [];
  const seen = new Set<string>();
  for (const item of bySort) {
    if (!seen.has(item.section)) {
      seen.add(item.section);
      sections.push(item.section);
    }
  }
  const ordered: PathwayItem[] = [];
  for (const section of sections) {
    for (const item of bySort) {
      if (item.section === section) ordered.push(item);
    }
  }
  return ordered;
}

function fromPathway(
  pathway: PathwayDetail,
  paceByKey: ReadonlyMap<string, PaceGoal>,
  today: string,
): TodayCourseRow | null {
  const ordered = orderPathwayItemsBySection(Array.isArray(pathway.items) ? pathway.items : []);
  const steps = ordered.filter(item => item.kind === 'step' && !item.cancelled);
  if (steps.length === 0) return null;

  const done = steps.filter(step => step.done).length;
  const total = steps.length;
  if (done >= total) return null;

  const nextStep = steps.find(step => !step.done);
  if (!nextStep) return null;

  const lastActivityMs = maxTimestampMs([
    pathway.lastActivity,
    ...ordered.map(item => item.createdAt),
  ]);

  const goal = paceByKey.get(`pathway:${pathway.id}`);
  const paceInfo = resolveCoursePace(goal, done, total, 'steps', today);

  return {
    id: `pathway:${pathway.id}`,
    sourceId: pathway.id,
    kind: 'pathway',
    name: pathway.name,
    nextTitle: nextStep.title,
    nextKind: 'step',
    nextSection: nextStep.section || null,
    nextState: 'next',
    nextMinutes: null,
    nextDetail: null,
    provider: null,
    logoUrl: null,
    position: null,
    estimatedCompletion: null,
    imageUrl: null,
    resumeSeconds: 0,
    done,
    total,
    percent: safePercent(done, total),
    progressIsPercent: false,
    lastActivityMs,
    pace: paceInfo,
    openTarget: {
      kind: 'pathway',
      pathwayId: pathway.id,
      stepId: nextStep.id,
    },
  };
}

/**
 * Merges Coursera courses, local lecture series, and pathways into the Courses card list:
 * - hides finished courses;
 * - hides courses with no activity for `staleDays` (60) days from `visible` (keeps them in `stale`);
 * - sorts most recently active first;
 * - caps `visible` at `limit` (4) and sets `hasMore` for "Show all".
 */
export function buildTodayCourses(input: TodayCoursesInput): TodayCoursesResult {
  const nowMs = input.nowMs ?? Date.now();
  const today = input.today ?? civilDate(new Date(nowMs));
  const limit = Math.max(0, input.limit ?? TODAY_COURSES_MAX_VISIBLE);
  const staleDays = Math.max(1, input.staleDays ?? TODAY_COURSES_STALE_DAYS);
  const staleThresholdMs = staleDays * DAY_MS;

  const paceByKey = new Map<string, PaceGoal>();
  for (const goal of input.paceGoals ?? []) {
    if (goal && (goal.kind === 'course' || goal.kind === 'pathway')) {
      paceByKey.set(`${goal.kind}:${goal.target}`, goal);
    }
  }

  const lectureById = new Map<string, Pick<Lecture, 'id' | 'position' | 'addedAt' | 'completed'>>();
  for (const lecture of input.lectures ?? []) {
    if (lecture?.id) lectureById.set(lecture.id, lecture);
  }

  const rows: TodayCourseRow[] = [];

  if (input.coursera && Array.isArray(input.coursera.courses)) {
    for (const course of input.coursera.courses) {
      const row = fromCourseraCourse(course, input.coursera.importedAt, paceByKey, today);
      if (row) rows.push(row);
    }
  }

  if (Array.isArray(input.lectureSeries)) {
    for (const series of input.lectureSeries) {
      const row = fromLectureSeries(series, lectureById, paceByKey, today);
      if (row) rows.push(row);
    }
  }

  if (Array.isArray(input.pathways)) {
    for (const pathway of input.pathways) {
      const row = fromPathway(pathway, paceByKey, today);
      if (row) rows.push(row);
    }
  }

  const pictures = input.pictures ?? {};
  for (const row of rows) {
    const chosen = row.kind !== 'coursera' ? pictures[row.id] : undefined;
    if (chosen) row.imageUrl = chosen;
  }

  const byRecent = (a: TodayCourseRow, b: TodayCourseRow) =>
    b.lastActivityMs - a.lastActivityMs ||
    a.name.localeCompare(b.name) ||
    a.id.localeCompare(b.id);

  const active: TodayCourseRow[] = [];
  const stale: TodayCourseRow[] = [];

  for (const row of rows) {
    if (row.lastActivityMs > 0 && nowMs - row.lastActivityMs >= staleThresholdMs) {
      stale.push(row);
    } else {
      active.push(row);
    }
  }

  active.sort(byRecent);
  stale.sort(byRecent);

  const visible = active.slice(0, limit);
  const hasMore = active.length > visible.length || stale.length > 0;

  return {
    visible,
    active,
    stale,
    hasMore,
    totalUnfinished: active.length + stale.length,
  };
}
