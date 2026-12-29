import { civilDate, addCivilDays, parseCivilDate } from './study-planner';

export type StatisticsRange = 'week' | 'month' | 'year' | 'all';
export type StatisticsViewMode = 'simple' | 'advanced';
export type StatisticsSectionId = 'pace' | 'memorise' | 'reading' | 'books' | 'knowledge' | 'study' | 'quran';
export type StatisticsCategoryFilter = 'all' | 'reading-books' | 'knowledge' | 'pace-plans' | 'study-quran';

export interface StatisticsPreferences {
  mode: StatisticsViewMode;
  sections: Record<StatisticsSectionId, boolean>;
}

export const STATISTICS_SECTION_IDS: readonly StatisticsSectionId[] = [
  'reading',
  'knowledge',
  'books',
  'pace',
  'memorise',
  'study',
  'quran',
];

export const DEFAULT_STATISTICS_PREFERENCES: StatisticsPreferences = {
  mode: 'simple',
  sections: {
    pace: true,
    memorise: true,
    reading: true,
    books: true,
    knowledge: true,
    study: true,
    quran: true,
  },
};

export function parseStatisticsPreferences(raw: unknown): StatisticsPreferences {
  if (!raw || typeof raw !== 'object') {
    return { mode: DEFAULT_STATISTICS_PREFERENCES.mode, sections: { ...DEFAULT_STATISTICS_PREFERENCES.sections } };
  }
  const obj = raw as Record<string, unknown>;
  const mode: StatisticsViewMode = obj.mode === 'advanced' ? 'advanced' : 'simple';
  const rawSections = obj.sections && typeof obj.sections === 'object' ? (obj.sections as Record<string, unknown>) : {};
  const sections = { ...DEFAULT_STATISTICS_PREFERENCES.sections };
  for (const id of STATISTICS_SECTION_IDS) {
    if (typeof rawSections[id] === 'boolean') {
      sections[id] = rawSections[id] as boolean;
    }
  }
  return { mode, sections };
}

const CATEGORY_SECTIONS: Record<StatisticsCategoryFilter, readonly StatisticsSectionId[]> = {
  all: ['pace', 'memorise', 'reading', 'books', 'knowledge', 'study', 'quran'],
  'reading-books': ['reading', 'books'],
  knowledge: ['knowledge'],
  'pace-plans': ['pace', 'memorise'],
  'study-quran': ['study', 'quran'],
};

export function sectionsForCategory(
  category: StatisticsCategoryFilter,
  visible: Record<StatisticsSectionId, boolean>,
): StatisticsSectionId[] {
  return CATEGORY_SECTIONS[category].filter(id => visible[id]);
}
export interface ChartPoint { date: string; value: number }
export interface AiRetentionGroupStats {
  cards: number;
  reviewedCards: number;
  reviews: number;
  retainedReviews: number;
  recallRate: number | null;
  avgStability: number | null;
  totalLapses: number;
  avgLapses: number | null;
}

export interface AiRetentionComparison {
  aiAssisted: AiRetentionGroupStats;
  other: AiRetentionGroupStats;
  minimumRecommendedSample: number;
}

export interface StatisticsSnapshot {
  reading: { date: string; seconds: number; pages: number; activeBooks: number }[];
  knowledge: { date: string; notes: number; cards: number }[];
  reviews: { date: string; total: number; retained: number }[];
  due: { dueAt: string; count: number }[];
  completions: ChartPoint[];
  subjects: { ar: string | null; en: string | null; count: number }[];
  inProgress: number;
  completed: number;
  aiRetention?: AiRetentionComparison;
  trueRetention?: TrueRetentionDay[];
}

/** KEY-520: the first review of each card in a day, of cards whose last interval was a day or more; mature is 21 days or more. */
export interface TrueRetentionDay { date: string; young: number; youngRetained: number; mature: number; matureRetained: number }
export const MATURE_DAYS = 21;

export function trueRetentionTotals(days: TrueRetentionDay[], range: StatisticsRange, today = civilDate(new Date())) {
  const sum = (value: (day: TrueRetentionDay) => number) => buildTimeline(days.map(day => ({ date: day.date, value: value(day) })), range, today).reduce((total, point) => total + point.value, 0);
  const young = { total: sum(day => day.young), retained: sum(day => day.youngRetained) }, mature = { total: sum(day => day.mature), retained: sum(day => day.matureRetained) };
  return { young, mature, all: { total: young.total + mature.total, retained: young.retained + mature.retained } };
}

export function buildTimeline(points: ChartPoint[], range: StatisticsRange, today = civilDate(new Date())): ChartPoint[] {
  const values = new Map<string, number>();
  for (const point of points) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(point.date) && point.date <= today) {
      values.set(point.date, (values.get(point.date) || 0) + Math.max(0, Number.isFinite(point.value) ? point.value : 0));
    }
  }
  const days = { week: 7, month: 30, year: 365 };
  const earliest = [...values.keys()].sort()[0] || today;
  const start = range === 'all' ? earliest : civilDate(addCivilDays(parseCivilDate(today), 1 - days[range]));
  const result: ChartPoint[] = [];
  for (let date = start; date <= today; date = civilDate(addCivilDays(parseCivilDate(date), 1))) {
    result.push({ date, value: values.get(date) || 0 });
  }
  return result;
}

/** The start of a range in Unix seconds, from midnight of its first day here; `undefined` for all time. */
export function rangeStartSeconds(range: StatisticsRange, today: string): number | undefined {
  if (range === 'all') return undefined;
  const [year, month, day] = today.split('-').map(Number) as [number, number, number];
  return Math.floor(new Date(year, month - 1, day + 1 - { week: 7, month: 30, year: 365 }[range]).getTime() / 1000);
}

export function bucketSeries(points: ChartPoint[], maximum = 14): ChartPoint[] {
  const size = Math.max(1, Math.ceil(points.length / Math.max(1, maximum)));
  const result: ChartPoint[] = [];
  for (let index = 0; index < points.length; index += size) {
    result.push({ date: points[index].date, value: points.slice(index, index + size).reduce((sum, point) => sum + point.value, 0) });
  }
  return result;
}

export function progressRatio(value: number, total: number): number {
  return total > 0 && Number.isFinite(value) && Number.isFinite(total) ? Math.min(1, Math.max(0, value / total)) : 0;
}

export function reviewForecast(due: StatisticsSnapshot['due'], today = civilDate(new Date())): ChartPoint[] {
  const points = due.map(item => ({ date: item.dueAt.slice(0, 10) < today ? today : item.dueAt.slice(0, 10), value: item.count }));
  return buildTimeline(points, 'week', civilDate(addCivilDays(parseCivilDate(today), 6)));
}

export function examCountdown(date: string | null, today = civilDate(new Date())): number | null {
  if (!date) return null;
  return Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
}

/** Place civil days into real weekday rows. Arabic calendars start on Saturday. */
export function calendarCells(points: ChartPoint[], weekStartsOn = 0) {
  if (!points.length) return [];
  const offset = (parseCivilDate(points[0].date).getDay() - weekStartsOn + 7) % 7;
  return points.map((point, index) => ({ ...point, column: Math.floor((index + offset) / 7), row: (index + offset) % 7 }));
}

export function areaCoordinates(points: ChartPoint[], rtl = false) {
  const maximum = Math.max(1, ...points.map(point => point.value));
  return points.map((point, index) => ({
    x: rtl ? 390 - (index + 0.5) * 380 / points.length : 10 + (index + 0.5) * 380 / points.length,
    y: 116 - Math.max(0, point.value) / maximum * 104,
  }));
}
