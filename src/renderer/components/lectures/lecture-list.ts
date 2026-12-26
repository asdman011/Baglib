import type { Lecture } from '../../../shared/lectures';
import type { LectureSeries } from '../../../shared/lecture-series';

export type LectureOrder = 'series' | 'title' | 'newest' | 'heard';
export type LectureShown = 'all' | 'unheard' | 'heard' | 'noted';
export interface LectureGroup { /** Null for the lectures that are in no series. */ series: LectureSeries | null; lectures: Lecture[]; heard: number; total: number }

/** Every series with its lectures in their order, then the lectures that are in none; narrowed and ordered as the reader chose. */
export function lectureGroups(lectures: readonly Lecture[], series: readonly LectureSeries[], options: { order: LectureOrder; shown: LectureShown; noted: (id: string) => boolean; fits: (value: string) => boolean; searching: boolean }): LectureGroup[] {
  const byId = new Map(lectures.map(item => [item.id, item])), filed = new Set<string>();
  const { order, shown, noted, fits } = options;
  const keep = (item: Lecture) => shown === 'all' || (shown === 'heard' ? !!item.completed : shown === 'unheard' ? !item.completed : noted(item.id));
  const collator = new Intl.Collator('ar', { numeric: true, sensitivity: 'base' });
  const arrange = (items: Lecture[]) => order === 'series' ? items : [...items].sort((a, b) => order === 'title' ? collator.compare(a.title, b.title)
    : order === 'newest' ? b.addedAt.localeCompare(a.addedAt) : (b.lastPlayedAt ?? '').localeCompare(a.lastPlayedAt ?? ''));
  const group = (owner: LectureSeries | null, all: Lecture[]): LectureGroup => ({
    series: owner, total: all.length, heard: all.filter(item => item.completed).length,
    // A series that is found by its own name is shown whole.
    lectures: arrange(all.filter(item => keep(item) && (owner && options.searching && fits(owner.name) || fits(item.title)))),
  });
  const groups = series.map(owner => group(owner, owner.items.flatMap(entry => { const found = byId.get(entry.workId); if (!found || filed.has(found.id)) return []; filed.add(found.id); return [found]; })));
  const rest = group(null, lectures.filter(item => !filed.has(item.id)));
  const narrowed = options.searching || shown !== 'all';
  // An empty series stays on the screen, to be filled; one that nothing was found in does not.
  return [...groups.filter(item => item.lectures.length || !narrowed), ...rest.lectures.length ? [rest] : []];
}

/** What to go on with: the lecture that was heard last, or, when it is finished, the one after it. */
export function lectureToGoOn(lectures: readonly Lecture[], series: readonly LectureSeries[]): { lecture: Lecture; begun: boolean } | null {
  const last = lectures.filter(item => item.lastPlayedAt).sort((a, b) => b.lastPlayedAt!.localeCompare(a.lastPlayedAt!))[0];
  if (!last) return null;
  if (!last.completed && !last.missing) return { lecture: last, begun: (last.position ?? 0) >= 1 };
  const items = series.find(group => group.items.some(item => item.workId === last.id))?.items ?? [];
  for (const item of items.slice(items.findIndex(entry => entry.workId === last.id) + 1)) {
    const next = lectures.find(entry => entry.id === item.workId);
    if (next && !next.completed && !next.missing) return { lecture: next, begun: (next.position ?? 0) >= 1 };
  }
  return null;
}

/** The lecture of a series that comes next: the first one not heard, once another was begun. */
export function nextInSeries(group: LectureGroup): string | null {
  if (!group.series || !group.heard) return null;
  return group.series.items.find(item => group.lectures.some(entry => entry.id === item.workId && !entry.completed && !((entry.position ?? 0) >= 1)))?.workId ?? null;
}

/** 18 min, 1 hr 12 min; in the letters and numbers of the language. */
export function lectureLength(seconds: number, lang: string): string {
  const unit = (value: number, name: 'hour' | 'minute') => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en', { style: 'unit', unit: name, unitDisplay: lang === 'ar' ? 'long' : 'short' }).format(value);
  const minutes = Math.max(1, Math.round(seconds / 60)), hours = Math.floor(minutes / 60);
  return [hours && unit(hours, 'hour'), (minutes % 60 || !hours) && unit(minutes % 60, 'minute')].filter(Boolean).join(lang === 'ar' ? ' و' : ' ');
}

/** The two rows a long list shows at first; a list that is hardly longer is shown whole. */
export function firstRows(total: number, columns: number): number {
  const first = Math.max(columns * 2, 3);
  return total > first + 1 ? first : total;
}

export const LECTURES_FOLDED_KEY = 'baglib.lectures.folded.v1';
/** The series whose lectures are folded away under their title. */
export function readFolded(raw: string | null): string[] {
  try { const value: unknown = JSON.parse(raw ?? '[]'); return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []; } catch { return []; }
}
