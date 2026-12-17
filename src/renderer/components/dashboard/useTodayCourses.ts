'use client';
// KEY-695: loads the three course sources for the Today courses card. Each source loads on its own,
// so one that fails or is switched off only hides its own rows.

import { useEffect, useMemo, useState } from 'react';
import { useCourseSnapshot } from '../courses/CoursesLeft';
import { buildTodayCourses, type TodayCoursesResult } from '../../../shared/today-courses';
import { PACE_SETTING, readPaceGoals, type PaceGoal } from '../../../shared/pace';
import type { LectureSeries } from '../../../shared/lecture-series';
import type { Lecture } from '../../../shared/lectures';
import type { PathwayDetail } from '../../../shared/pathways';
import { COURSE_PICTURES_KEY, readCoursePictures, type CoursePictures } from '../../../shared/course-pictures';

export interface TodayCoursesState {
  /** False until every local source has answered (or failed). */
  loaded: boolean;
  result: TodayCoursesResult;
  /** True when the user has at least one course of any kind, finished or not. */
  hasAnyCourse: boolean;
}

export function useTodayCourses(): TodayCoursesState {
  const coursera = useCourseSnapshot();
  const [series, setSeries] = useState<LectureSeries[] | null>(null);
  const [lectures, setLectures] = useState<Lecture[] | null>(null);
  const [pathways, setPathways] = useState<PathwayDetail[] | null>(null);
  const [paceGoals, setPaceGoals] = useState<PaceGoal[] | null>(null);
  const [pictures, setPictures] = useState<CoursePictures>({});
  const [pending, setPending] = useState(5);

  useEffect(() => {
    let alive = true;
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    const settle = () => { if (alive) setPending(value => Math.max(0, value - 1)); };
    const run = <T,>(load: (() => Promise<T>) | undefined, apply: (value: T) => void) => {
      if (!load) { settle(); return; }
      void load().then(value => { if (alive) apply(value); }).catch(() => {}).finally(settle);
    };
    run(api?.lectures?.series?.list ? () => api.lectures.series.list() : undefined, value => setSeries(Array.isArray(value) ? value : null));
    run(api?.lectures?.list ? () => api.lectures.list() : undefined, value => setLectures(Array.isArray(value) ? value : null));
    run(
      api?.pathways?.list
        ? async () => {
            const list: { id: string }[] = await api.pathways.list();
            const details = await Promise.all(list.map(row => api.pathways.get(row.id).catch((): null => null)));
            return details.filter((row): row is PathwayDetail => Boolean(row));
          }
        : undefined,
      value => setPathways(value),
    );
    run(api?.settings?.get ? () => api.settings.get(PACE_SETTING) : undefined, value => setPaceGoals(readPaceGoals(value)));
    run(api?.settings?.get ? () => api.settings.get(COURSE_PICTURES_KEY, {}) : undefined, value => setPictures(readCoursePictures(value)));
    return () => { alive = false; };
  }, []);

  const result = useMemo(
    () => buildTodayCourses({ coursera, lectureSeries: series, lectures, pathways, paceGoals, pictures }),
    [coursera, series, lectures, pathways, paceGoals, pictures],
  );

  const hasAnyCourse =
    (coursera?.courses?.length ?? 0) > 0 ||
    (series ?? []).some(row => (row.items?.length ?? 0) > 0) ||
    (pathways ?? []).some(row => row.items.some(item => item.kind === 'step'));

  return { loaded: pending === 0, result, hasAnyCourse };
}
