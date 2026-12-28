'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  ListTodo,
} from 'lucide-react';
import { taskCountLabel } from '../../utils/task-count';
import { useWorkspace } from '../context/WorkspaceContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/Card';
import { Skeleton } from '../ui/Skeleton';
import { EmptyState } from '../ui/EmptyState';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { civilDate, parseCivilDate, addCivilDays, type StudyTask, type TaskList } from '../../../shared/study-planner';
import { calculateHijriDate } from '../../../shared/athan-calculator';
import { specialDaysOn, type HijriSpecialDay, type HijriSpecialId } from '../../../shared/hijri-special-days';
import { PLANNER_CHANGED_EVENT, PlannerTaskDetails } from './PlannerTaskDetails';
import { useAddonEnabled } from '../features/useAddons';

/** KEY-466: translation key for each Hijri special day. */
const SPECIAL_DAY_KEYS = {
  'new-year': 'hijriDayNewYear',
  tasua: 'hijriDayTasua',
  ashura: 'hijriDayAshura',
  'ramadan-start': 'hijriDayRamadanStart',
  'last-ten': 'hijriDayLastTen',
  'eid-fitr': 'hijriDayEidFitr',
  'dhulhijjah-ten': 'hijriDayDhulhijjahTen',
  arafah: 'hijriDayArafah',
  'eid-adha': 'hijriDayEidAdha',
  tashreeq: 'hijriDayTashreeq',
  'white-days': 'hijriDayWhiteDays',
} as const satisfies Record<HijriSpecialId, string>;
const SPECIAL_DAY_DOT: Record<HijriSpecialDay['kind'], string> = {
  eid: 'bg-emerald-500',
  fast: 'bg-sky-500',
  season: 'bg-violet-500',
};
import { pathwayDates, type CurriculumExamConfig } from '../../../shared/curriculum-exam';

export interface CalendarExamItem {
  pathwayId: string;
  pathwayTitle: string;
  examDate: string; // YYYY-MM-DD
  /** KEY-756: one pathway can have several dates. */
  key?: string;
}

interface HijriFormatters {
  day: Intl.DateTimeFormat;
  full: Intl.DateTimeFormat;
}

const hijriFormattersCache = new Map<string, HijriFormatters | null>();
const hijriDayLabelCache = new Map<string, { dayStr: string; label: string }>();
const MAX_HIJRI_LABEL_CACHE = 2000;

function getHijriFormatters(lang: string): HijriFormatters | null {
  const key = lang === 'ar' ? 'ar' : 'en';
  if (hijriFormattersCache.has(key)) return hijriFormattersCache.get(key) ?? null;
  try {
    const locale = key === 'ar' ? 'ar-SA-u-ca-islamic-umalqura' : 'en-US-u-ca-islamic-umalqura';
    const pair: HijriFormatters = {
      day: new Intl.DateTimeFormat(locale, { day: 'numeric' }),
      full: new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    };
    hijriFormattersCache.set(key, pair);
    return pair;
  } catch {
    hijriFormattersCache.set(key, null);
    return null;
  }
}

const monthYearFormatters = new Map<string, Intl.DateTimeFormat | null>();
const weekdayNarrowCache = new Map<string, string[]>();
const selectedDayFormatters = new Map<string, Intl.DateTimeFormat | null>();

function formatMonthYear(year: number, month: number, lang: string): string {
  const key = lang === 'ar' ? 'ar' : 'en';
  let formatter = monthYearFormatters.get(key);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat(key === 'ar' ? 'ar-EG' : 'en-US', {
        month: 'long',
        year: 'numeric',
      });
    } catch {
      formatter = null;
    }
    monthYearFormatters.set(key, formatter);
  }
  try {
    return formatter ? formatter.format(new Date(year, month, 1)) : `${month + 1}/${year}`;
  } catch {
    return `${month + 1}/${year}`;
  }
}

function getWeekdayNarrowNames(lang: string): string[] {
  const key = lang === 'ar' ? 'ar' : 'en';
  const cached = weekdayNarrowCache.get(key);
  if (cached) return cached;
  let formatter: Intl.DateTimeFormat | null = null;
  try {
    formatter = new Intl.DateTimeFormat(key === 'ar' ? 'ar-SA' : 'en-US', { weekday: 'narrow' });
  } catch {
    formatter = null;
  }
  const names: string[] = [];
  const sunday = new Date(2026, 10, 1); // Nov 1, 2026 is Sunday
  for (let i = 0; i < 7; i++) {
    const d = addCivilDays(sunday, i);
    try {
      names.push(formatter ? formatter.format(d) : String(i));
    } catch {
      names.push(String(i));
    }
  }
  weekdayNarrowCache.set(key, names);
  return names;
}

function formatSelectedDayHeading(date: Date, lang: string): string {
  const key = lang === 'ar' ? 'ar' : 'en';
  let formatter = selectedDayFormatters.get(key);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat(key === 'ar' ? 'ar-EG' : 'en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    } catch {
      formatter = null;
    }
    selectedDayFormatters.set(key, formatter);
  }
  try {
    return formatter ? formatter.format(date) : date.toLocaleDateString();
  } catch {
    return date.toLocaleDateString();
  }
}

export function formatHijriForDay(date: Date, lang: string, adjustmentDays = 0): { dayStr: string; label: string } {
  const target = adjustmentDays ? addCivilDays(date, Math.round(adjustmentDays)) : date;
  const langKey = lang === 'ar' ? 'ar' : 'en';
  const y = target.getFullYear();
  const m = target.getMonth();
  const d = target.getDate();
  const cacheKey = Number.isFinite(y) ? `${langKey}|${y}-${m}-${d}` : '';
  if (cacheKey) {
    const cached = hijriDayLabelCache.get(cacheKey);
    if (cached) return cached;
  }

  let result: { dayStr: string; label: string } | null = null;
  const formatters = getHijriFormatters(langKey);
  if (formatters) {
    try {
      result = {
        dayStr: formatters.day.format(target),
        label: formatters.full.format(target),
      };
    } catch {
      result = null;
    }
  }
  if (!result) {
    const info = calculateHijriDate(target);
    result = {
      dayStr: langKey === 'ar' ? String(info.day).replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]) : String(info.day),
      label: langKey === 'ar' ? info.formattedAr : info.formattedEn,
    };
  }
  if (cacheKey) {
    if (hijriDayLabelCache.size >= MAX_HIJRI_LABEL_CACHE) hijriDayLabelCache.clear();
    hijriDayLabelCache.set(cacheKey, result);
  }
  return result;
}

export const DashboardCalendarModule: React.FC = () => {
  const { lang, dir, t, setViewMode, books } = useWorkspace();
  const athanEnabled = useAddonEnabled('athan');
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  const [selectedDate, setSelectedDate] = useState<string>(() => civilDate(new Date()));
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [exams, setExams] = useState<CalendarExamItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  // KEY-466: a task opens in place (no planner tab); lists feed its list picker.
  const [lists, setLists] = useState<TaskList[]>([]);
  const [openTask, setOpenTask] = useState<StudyTask | null>(null);
  const [adjustment, setAdjustment] = useState(0);
  const taskDialog = useRef<HTMLDialogElement>(null);
  const reloadTasks = useCallback(async () => {
    const api = window.electronAPI?.planner;
    if (!api?.list) return;
    const [rows, taskLists] = await Promise.all([api.list(), api.lists ? api.lists() : Promise.resolve([])]);
    if (Array.isArray(rows)) setTasks(rows);
    if (Array.isArray(taskLists)) setLists(taskLists);
  }, []);
  useEffect(() => {
    const dialog = taskDialog.current;
    // Older DOMs (and test DOMs) may lack the dialog methods.
    if (openTask) { if (dialog && !dialog.open && typeof dialog.showModal === 'function') dialog.showModal(); }
    else if (dialog && typeof dialog.close === 'function') dialog.close();
  }, [openTask]);
  useEffect(() => {
    if (!athanEnabled) return;
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    void api?.athan?.getState?.().then(state => setAdjustment(state?.settings?.hijriAdjustmentDays ?? 0)).catch(() => undefined);
    const off = api?.athan?.onStateChanged?.(state => setAdjustment(state?.settings?.hijriAdjustmentDays ?? 0));
    return () => { off?.(); };
  }, [athanEnabled]);
  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    void api?.planner?.lists?.().then(rows => { if (Array.isArray(rows)) setLists(rows); }).catch(() => undefined);
    // Tasks change in the planner (another tab) or the quick-add box; reload them here when that happens.
    const refresh = () => { void reloadTasks().catch(() => undefined); };
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener(PLANNER_CHANGED_EVENT, refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.removeEventListener(PLANNER_CHANGED_EVENT, refresh); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', onVisible); };
  }, [reloadTasks]);


  const year = currentDate.getFullYear();
  const month = currentDate.getMonth(); // 0-based

  useEffect(() => {
    let alive = true;
    const fetchAll = async () => {
      try {
        const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
        const taskPromise = api?.planner?.list ? api.planner.list() : Promise.resolve([]);
        const pathwaysPromise = api?.pathways?.list ? api.pathways.list() : Promise.resolve([]);

        const [loadedTasks, loadedPathways] = await Promise.all([taskPromise, pathwaysPromise]);
        if (!alive) return;
        if (Array.isArray(loadedTasks)) {
          setTasks(loadedTasks);
        }

        if (Array.isArray(loadedPathways) && api?.pathwayExam?.getConfig) {
          const examResults: CalendarExamItem[] = [];
          // Only curriculum pathways have an exam; asking for a research pathway's config is an invalid request.
          for (const p of loadedPathways.filter(row => row?.kind === 'curriculum')) {
            try {
              const config: CurriculumExamConfig = await api.pathwayExam.getConfig(p.id);
              // KEY-756: every date of the pathway, earlier exams (named) as well as the main one.
              for (const row of pathwayDates(config)) {
                const name = p.name || p.title || p.id; // KEY-308: pathways carry `name`; `title` was always undefined, so the UUID showed.
                examResults.push({
                  pathwayId: p.id,
                  pathwayTitle: row.label ? `${name} · ${row.label}` : name,
                  examDate: row.date,
                  key: `${p.id}:${row.id}`,
                });
              }
            } catch {}
          }
          if (alive) {
            setExams(examResults);
          }
        }
      } catch {
      } finally {
        if (alive) {
          setLoading(false);
        }
      }
    };
    void fetchAll();
    return () => {
      alive = false;
    };
  }, []);

  // Calendar days grid
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfWeek = new Date(year, month, 1).getDay(); // 0=Sun..6=Sat

  // Month navigation
  const handlePrevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };
  const handleNextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };
  const handleToday = () => {
    const now = new Date();
    setCurrentDate(now);
    setSelectedDate(civilDate(now));
  };

  const monthYearLabel = formatMonthYear(year, month, lang);
  const weekdayNames = getWeekdayNarrowNames(lang);

  // Pre-compute per-day Gregorian, Hijri, and special-day metadata once per month/lang/adjustment.
  const monthDays = useMemo(() => {
    const y = currentDate.getFullYear();
    const m = currentDate.getMonth();
    const count = new Date(y, m + 1, 0).getDate();
    const out: Array<{
      dayNum: number;
      cellIso: string;
      hijri: { dayStr: string; label: string };
      special: HijriSpecialDay[];
      gregDayStr: string;
    }> = [];
    for (let index = 0; index < count; index++) {
      const dayNum = index + 1;
      const cellDate = new Date(y, m, dayNum);
      const cellIso = civilDate(cellDate);
      const hijri = formatHijriForDay(cellDate, lang, adjustment);
      const special = specialDaysOn(cellDate, adjustment);
      const gregDayStr =
        lang === 'ar'
          ? String(dayNum).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)])
          : String(dayNum);
      out.push({ dayNum, cellIso, hijri, special, gregDayStr });
    }
    return out;
  }, [currentDate, lang, adjustment]);

  // Filter tasks & exams for selected day
  const selectedDayTasks = useMemo(() => {
    return tasks.filter((t) => t.dueDate === selectedDate || t.startDate === selectedDate);
  }, [tasks, selectedDate]);

  const selectedDayExams = useMemo(() => {
    return exams.filter((e) => e.examDate === selectedDate);
  }, [exams, selectedDate]);

  const selectedDateObj = useMemo(() => {
    try {
      return parseCivilDate(selectedDate);
    } catch {
      return new Date();
    }
  }, [selectedDate]);

  const selectedHijriInfo = useMemo(() => {
    return formatHijriForDay(selectedDateObj, lang, adjustment);
  }, [selectedDateObj, lang, adjustment]);
  const selectedSpecialDays = useMemo(() => specialDaysOn(selectedDateObj, adjustment), [selectedDateObj, adjustment]);
  const subjects = useMemo(() => [...new Set([...tasks.map(task => task.subject || ''), ...books.flatMap(book => book.categories || [])].filter(Boolean))], [tasks, books]);

  const todayIso = useMemo(() => civilDate(new Date()), []);

  return (
    <Card
      data-dashboard-module="calendar"
      className="p-0 overflow-hidden"
      dir={dir}
    >
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border bg-surface-raised/40">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2.5 rounded-2xl bg-primary/10 border border-primary/20 text-primary-text shrink-0">
            <CalendarIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <CardTitle className="truncate">{t('dashCalendarTitle')}</CardTitle>
            <CardDescription className="truncate">
              {t('dashCalendarSubtitle')}
            </CardDescription>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleToday}
            className="text-xs px-2.5 py-1"
          >
            {t('dashCalendarToday')}
          </Button>

          <button
            type="button"
            aria-label={t('dashCalendarPrevious')}
            title={t('dashCalendarPrevious')}
            onClick={handlePrevMonth}
            className="p-1.5 rounded-xl border border-border bg-canvas hover:bg-surface text-text-muted hover:text-text transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
          </button>

          <span className="font-display font-bold text-xs text-text px-2 min-w-[7rem] text-center">
            {monthYearLabel}
          </span>

          <button
            type="button"
            aria-label={t('dashCalendarNext')}
            title={t('dashCalendarNext')}
            onClick={handleNextMonth}
            className="p-1.5 rounded-xl border border-border bg-canvas hover:bg-surface text-text-muted hover:text-text transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4 rtl:rotate-180" />
          </button>
        </div>
      </CardHeader>

      <CardContent className="p-3 sm:p-5 space-y-4">
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : (
          <>
            {/* 7-column Calendar Grid */}
            <div className="overflow-x-auto">
              <div className="min-w-[18rem] space-y-1">
                {/* Weekday headers */}
                <div className="grid grid-cols-7 gap-1 text-center pb-1">
                  {weekdayNames.map((name, i) => (
                    <div
                      key={i}
                      className="text-[11px] font-bold text-text-muted uppercase tracking-wider"
                    >
                      {name}
                    </div>
                  ))}
                </div>

                {/* Day cells */}
                <div className="grid grid-cols-7 gap-1">
                  {/* Empty offset days */}
                  {Array.from({ length: firstDayOfWeek }).map((_, index) => (
                    <div
                      key={`empty-${index}`}
                      className="min-h-[3.25rem] p-1 rounded-xl bg-canvas/20 border border-transparent"
                      aria-hidden="true"
                    />
                  ))}

                  {/* Month days */}
                  {monthDays.map(({ cellIso, hijri, special, gregDayStr }) => {
                    const isSelected = cellIso === selectedDate;
                    const isToday = cellIso === todayIso;

                    const dayTasks = tasks.filter(
                      (t) => t.dueDate === cellIso || t.startDate === cellIso
                    );
                    const dayExams = exams.filter((e) => e.examDate === cellIso);
                    const hasEvents = dayTasks.length > 0 || dayExams.length > 0;

                    return (
                      <button
                        key={cellIso}
                        type="button"
                        data-calendar-day={cellIso}
                        data-hijri-special={special.length ? special.map(day => day.id).join(' ') : undefined}
                        title={special.length ? special.map(day => t(SPECIAL_DAY_KEYS[day.id])).join(' · ') : undefined}
                        onClick={() => setSelectedDate(cellIso)}
                        className={`min-h-[3.5rem] p-1.5 rounded-xl border flex flex-col justify-between items-center transition-all cursor-pointer text-center relative ${
                          isSelected
                            ? 'border-primary ring-2 ring-primary/30 bg-primary/10 shadow-xs'
                            : isToday
                            ? 'border-accent/60 bg-accent/5'
                            : 'border-border/60 bg-surface hover:border-border hover:bg-surface-raised'
                        }`}
                      >
                        {/* Gregorian Day (Top) */}
                        <div className="flex items-center justify-between w-full">
                          <span
                            className={`text-xs font-bold ${
                              isSelected
                                ? 'text-primary-text'
                                : isToday
                                ? 'text-accent font-black'
                                : 'text-text'
                            }`}
                          >
                            {gregDayStr}
                          </span>
                          {hasEvents && (
                            <span className="flex items-center gap-0.5">
                              {dayExams.length > 0 && (
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              )}
                              {dayTasks.length > 0 && (
                                <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                              )}
                            </span>
                          )}
                        </div>

                        {/* Hijri Date (Under each Gregorian day) */}
                        <span
                          data-hijri-date
                          className={`text-[10px] leading-tight font-medium ${
                            isSelected
                              ? 'text-primary-text font-bold'
                              : 'text-text-muted/80'
                          }`}
                          title={hijri.label}
                        >
                          {hijri.dayStr}
                        </span>
                        {special.length > 0 && (
                          <span className="absolute top-1 end-1 flex gap-0.5" aria-hidden="true">
                            {special.map(day => <span key={day.id} className={`w-1.5 h-1.5 rounded-full ${SPECIAL_DAY_DOT[day.kind]}`} />)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Selected Day Inspector */}
            <div
              data-calendar-selected-day-inspector
              className="p-3 sm:p-4 rounded-xl bg-canvas border border-border space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 pb-2">
                <div className="flex items-center gap-2">
                  <span className="font-display font-bold text-sm text-text">
                    {formatSelectedDayHeading(selectedDateObj, lang)}
                  </span>
                  <span className="text-xs text-text-muted">·</span>
                  <span
                    data-selected-hijri-badge
                    className="text-xs font-medium text-primary-text bg-primary/10 px-2 py-0.5 rounded-md border border-primary/20"
                  >
                    {selectedHijriInfo.label}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {selectedDayTasks.length > 0 && (
                    <span className="text-xs text-text-muted font-medium">
                      {taskCountLabel(selectedDayTasks.length, lang, t)}
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setViewMode('planner')}
                    className="text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <ListTodo className="w-3.5 h-3.5" />
                    <span>{t('dashCalendarOpenPlanner')}</span>
                  </Button>
                </div>
              </div>

              {selectedSpecialDays.length > 0 && (
                <ul data-calendar-special-days className="flex flex-wrap gap-1.5">
                  {selectedSpecialDays.map(day => (
                    <li key={day.id} className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-text">
                      <span className={`w-2 h-2 rounded-full ${SPECIAL_DAY_DOT[day.kind]}`} aria-hidden="true" />
                      {t(SPECIAL_DAY_KEYS[day.id])}
                    </li>
                  ))}
                </ul>
              )}

              {selectedDayTasks.length === 0 && selectedDayExams.length === 0 ? (
                <EmptyState
                  className="p-4 sm:p-6"
                  icon={<CalendarIcon className="w-5 h-5 text-text-muted" />}
                  title={t('dashCalendarNoEvents')}
                  action={<Button size="sm" onClick={() => setViewMode('planner')}>{t('plannerNew')}</Button>}
                />
              ) : (
                <div className="space-y-2">
                  {/* Exams */}
                  {selectedDayExams.map((exam) => (
                    <div
                      key={exam.key ?? exam.pathwayId}
                      className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-between gap-2 text-xs font-medium text-amber-700 dark:text-amber-300"
                    >
                      <div className="flex items-center gap-2">
                        <GraduationCap className="w-4 h-4 text-amber-500 shrink-0" />
                        <span>{t('dashCalendarExamBadge', { title: exam.pathwayTitle })}</span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setViewMode('pathways')}
                        className="text-xs h-6 px-2 text-amber-700 dark:text-amber-300"
                      >
                        {t('dashCalendarOpenCurriculum')}
                      </Button>
                    </div>
                  ))}

                  {/* Tasks */}
                  {selectedDayTasks.map((task) => (
                    <button
                      type="button"
                      key={task.id}
                      data-calendar-task={task.id}
                      onClick={() => setOpenTask(task)}
                      title={t('plannerEdit')}
                      className="w-full text-start p-2.5 rounded-lg bg-surface border border-border flex items-center justify-between gap-2 text-xs text-text hover:border-primary/60 hover:bg-surface-raised cursor-pointer focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <ListTodo className="w-4 h-4 text-primary-text shrink-0" />
                        <span className="font-medium truncate" dir="auto">
                          {task.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {task.status === 'completed' ? (
                          <Badge variant="success">
                            {t('plannerCompleted')}
                          </Badge>
                        ) : (
                          <Badge variant="primary">
                            {taskCountLabel(1, lang, t)}
                          </Badge>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
      <dialog ref={taskDialog} data-calendar-task-dialog dir={dir} onCancel={() => setOpenTask(null)} onClose={event => { if (!event.currentTarget.open) setOpenTask(null); }}
        className="m-auto w-[min(28rem,calc(100vw-1rem))] max-h-[90vh] overflow-auto rounded-xl border border-subtle bg-transparent p-0 text-main backdrop:bg-black/50">
        {openTask && <PlannerTaskDetails key={`${openTask.id}:${openTask.updatedAt}`} task={openTask} lists={lists} subjects={subjects} className="border-0 rounded-none"
          onSaved={async saved => { await reloadTasks(); setOpenTask(saved); }}
          onDeleted={async () => { setOpenTask(null); await reloadTasks(); }}
          onClose={() => setOpenTask(null)} />}
      </dialog>
    </Card>
  );
};
