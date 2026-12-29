'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Square, Star, Timer, ListTodo, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { civilDate, isInMyDay, sortPlannerTasks, type StudyTask } from '../../../shared/study-planner';
import { studyTimeLabel } from './PlannerTaskDetails';

/** A running timer survives closing and reopening the small window. */
const RUNNING_KEY = 'baglib-planner-timer-running';
const FREE_TASK = '__none__';
const DURATION_PRESETS: ReadonlyArray<number | null> = [15, 25, 50, null];

interface Running {
  taskId: string | null;
  startedAt: string;
  /** Target duration in minutes for countdown mode, or null for open stopwatch mode. */
  targetMinutes: number | null;
}

const readRunning = (): Running | null => {
  try {
    const value = JSON.parse(localStorage.getItem(RUNNING_KEY) || 'null');
    if (!value || typeof value.startedAt !== 'string') return null;
    const taskId = typeof value.taskId === 'string' && value.taskId ? value.taskId : null;
    const targetMinutes = typeof value.targetMinutes === 'number' && value.targetMinutes > 0 ? value.targetMinutes : null;
    return { taskId, startedAt: value.startedAt, targetMinutes };
  } catch {
    return null;
  }
};
const writeRunning = (value: Running | null) => {
  try {
    if (value) localStorage.setItem(RUNNING_KEY, JSON.stringify(value));
    else localStorage.removeItem(RUNNING_KEY);
  } catch {
    /* convenience */
  }
};

export function formatMiniClock(elapsedSeconds: number, targetMinutes: number | null): string {
  if (targetMinutes !== null) {
    const remaining = Math.max(0, targetMinutes * 60 - Math.max(0, elapsedSeconds));
    const mins = Math.floor(remaining / 60);
    const secs = remaining % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  const safe = Math.max(0, elapsedSeconds);
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return hours > 0
    ? `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * KEY-469 / TSK-09: the planner's keep-on-top small window: today's tasks to tick off,
 * and a timer with today's tasks + "Nothing from the list" + 15/25/50/Open durations.
 */
export function PlannerMiniWidget() {
  const { t, lang, dir } = useThemeLanguage();
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [mode, setMode] = useState<'tasks' | 'timer'>(() => (readRunning() ? 'timer' : 'tasks'));
  const [running, setRunning] = useState<Running | null>(() => readRunning());
  const [pick, setPick] = useState<string>(() => {
    const existing = readRunning();
    return existing ? (existing.taskId ?? FREE_TASK) : '';
  });
  const [targetMinutes, setTargetMinutes] = useState<number | null>(() => {
    const existing = readRunning();
    return existing ? existing.targetMinutes : 25;
  });
  const [now, setNow] = useState(() => Date.now());
  const [message, setMessage] = useState<string | null>(null);
  const stoppingRef = useRef(false);
  const today = civilDate(new Date());

  const reload = useCallback(async () => {
    const rows = await window.electronAPI?.planner?.list?.().catch(() => null);
    if (Array.isArray(rows)) setTasks(rows);
  }, []);
  useEffect(() => {
    void Promise.resolve().then(reload);
    const timer = setInterval(() => void reload(), 30_000);
    window.addEventListener('focus', reload);
    return () => { clearInterval(timer); window.removeEventListener('focus', reload); };
  }, [reload]);
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [running]);

  const open = sortPlannerTasks(tasks.filter(task => task.status === 'open'), 'due', lang);
  const myDay = open.filter(task => isInMyDay(task, today));
  const shown = myDay.length ? myDay : open.slice(0, 12);
  const effectivePick = pick && (pick === FREE_TASK || open.some(task => task.id === pick))
    ? pick
    : (shown[0]?.id ?? FREE_TASK);

  const toggle = async (task: StudyTask, patch: Partial<StudyTask>) => {
    await window.electronAPI.planner.save({ ...task, ...patch, expectedUpdatedAt: task.updatedAt }).catch(() => undefined);
    await reload();
  };
  const start = () => {
    const taskId = effectivePick === FREE_TASK ? null : effectivePick;
    const value: Running = { taskId, startedAt: new Date().toISOString(), targetMinutes };
    writeRunning(value);
    setRunning(value);
    setPick(effectivePick);
    setNow(Date.now());
    setMessage(null);
    stoppingRef.current = false;
  };
  const stop = useCallback(async (finishedCountdown = false) => {
    if (!running || stoppingRef.current) return;
    stoppingRef.current = true;
    const current = running;
    const endedAt = new Date().toISOString();
    writeRunning(null);
    setRunning(null);
    const seconds = Math.round((Date.parse(endedAt) - Date.parse(current.startedAt)) / 1000);
    if (seconds < 1) {
      stoppingRef.current = false;
      return;
    }
    const result = await window.electronAPI?.planner?.logTime?.({
      taskId: current.taskId,
      startedAt: current.startedAt,
      endedAt,
    }).catch(() => null);
    if (result) {
      const savedMsg = t('plannerTimerSaved', { time: studyTimeLabel(result.log.seconds, t, lang) });
      setMessage(finishedCountdown ? `${t('plannerTimerFinished')} ${savedMsg}` : savedMsg);
    } else if (finishedCountdown) {
      setMessage(t('plannerTimerFinished'));
    }
    stoppingRef.current = false;
  }, [running, t, lang]);

  const elapsed = running ? Math.max(0, Math.floor((now - Date.parse(running.startedAt)) / 1000)) : 0;
  const activeTarget = running ? running.targetMinutes : targetMinutes;

  useEffect(() => {
    if (running && running.targetMinutes !== null && elapsed >= running.targetMinutes * 60) {
      void stop(true);
    }
  }, [running, elapsed, stop]);

  const clock = formatMiniClock(elapsed, activeTarget);
  const formatNum = (n: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US').format(n);
  const drag = { WebkitAppRegion: 'drag' } as React.CSSProperties;
  const noDrag = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;
  const tab = (value: 'tasks' | 'timer', Icon: typeof Timer, label: string) => (
    <button type="button" role="tab" aria-selected={mode === value} data-planner-mini-tab={value} onClick={() => setMode(value)} style={noDrag}
      className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${mode === value ? 'bg-surface text-text border border-border shadow-xs' : 'text-text-muted hover:text-text'}`}><Icon size={13} aria-hidden="true" />{label}</button>
  );

  return <section data-planner-mini dir={dir} className="h-screen w-screen flex flex-col bg-canvas text-main select-none overflow-hidden">
    <header className="flex items-center gap-1.5 border-b border-subtle px-3 py-2 cursor-move" style={drag}>
      <span className="text-sm font-bold flex-1 truncate">{t('plannerMyDay')}</span>
      <div role="tablist" className="flex items-center gap-1">{tab('tasks', ListTodo, t('plannerMiniTasks'))}{tab('timer', Timer, t('plannerMiniTimer'))}</div>
      <button type="button" aria-label={t('plannerMiniClose')} title={t('plannerMiniClose')} style={noDrag} onClick={() => void window.electronAPI.planner.toggleMiniWindow()} className="p-1 rounded-lg hover:bg-surface text-muted cursor-pointer"><X size={14} aria-hidden="true" /></button>
    </header>
    {mode === 'tasks' ? (
      <ul data-planner-mini-tasks className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        {!shown.length && <li className="p-3 text-sm text-muted">{t('plannerMiniEmpty')}</li>}
        {shown.map(task => <li key={task.id} data-planner-mini-task={task.id} className="flex items-center gap-2 rounded-xl border border-subtle bg-surface px-2.5 py-2 text-sm">
          <input type="checkbox" aria-label={t('plannerCompleted')} checked={false} onChange={() => void toggle(task, { status: 'completed' })} className="size-4 shrink-0 appearance-none rounded-full border-2 border-subtle checked:bg-primary checked:border-primary" />
          <span className="min-w-0 flex-1 truncate text-start" dir="auto">{task.title}</span>
          <button type="button" aria-label={t(task.important ? 'plannerUnstar' : 'plannerStar')} onClick={() => void toggle(task, { important: !task.important })} className="p-0.5 cursor-pointer"><Star size={14} className={task.important ? 'fill-primary-text text-primary-text' : 'text-muted'} /></button>
        </li>)}
      </ul>
    ) : (
      <div data-planner-mini-timer className="flex-1 min-h-0 flex flex-col gap-3 p-3 overflow-y-auto">
        <p className="text-xs font-medium text-text-muted text-start">{t('plannerTimerWorkingOn')}</p>
        <div role="radiogroup" aria-label={t('plannerTimerWorkingOn')} data-planner-timer-choices className="space-y-1.5 max-h-44 overflow-y-auto">
          {shown.map(task => {
            const selected = effectivePick === task.id;
            return (
              <button
                key={task.id}
                type="button"
                role="radio"
                aria-checked={selected}
                data-planner-timer-choice={task.id}
                disabled={!!running}
                onClick={() => setPick(task.id)}
                className={`w-full flex items-center gap-2.5 rounded-xl border px-3 py-2 text-start text-sm transition-colors cursor-pointer disabled:opacity-60 ${selected ? 'border-primary bg-here text-text font-medium' : 'border-border bg-surface text-text hover:bg-surface-raised'}`}
              >
                <span aria-hidden="true" className={`size-4 shrink-0 rounded-full border-2 flex items-center justify-center ${selected ? 'border-primary' : 'border-border-hover'}`}>
                  {selected && <span className="size-2 rounded-full bg-primary" />}
                </span>
                <span className="min-w-0 flex-1 truncate" dir="auto">{task.title}</span>
              </button>
            );
          })}
          <button
            type="button"
            role="radio"
            aria-checked={effectivePick === FREE_TASK}
            data-planner-timer-choice={FREE_TASK}
            disabled={!!running}
            onClick={() => setPick(FREE_TASK)}
            className={`w-full flex items-center gap-2.5 rounded-xl border px-3 py-2 text-start text-sm transition-colors cursor-pointer disabled:opacity-60 ${effectivePick === FREE_TASK ? 'border-primary bg-here text-text font-medium' : 'border-border bg-surface text-text hover:bg-surface-raised'}`}
          >
            <span aria-hidden="true" className={`size-4 shrink-0 rounded-full border-2 flex items-center justify-center ${effectivePick === FREE_TASK ? 'border-primary' : 'border-border-hover'}`}>
              {effectivePick === FREE_TASK && <span className="size-2 rounded-full bg-primary" />}
            </span>
            <span className="min-w-0 flex-1 truncate">{t('plannerTimerNothingFromList')}</span>
          </button>
        </div>
        <div className="mt-auto flex flex-col items-center gap-3 pt-1">
          <p data-planner-mini-clock className="font-mono text-4xl font-bold tabular-nums text-text" dir="ltr">{clock}</p>
          <div data-planner-timer-presets className="flex items-center justify-center gap-1.5">
            {DURATION_PRESETS.map(preset => {
              const active = activeTarget === preset;
              const label = preset === null ? t('plannerTimerOpenMode') : formatNum(preset);
              return (
                <button
                  key={preset ?? 'open'}
                  type="button"
                  data-planner-timer-preset={preset ?? 'open'}
                  aria-pressed={active}
                  disabled={!!running}
                  onClick={() => setTargetMinutes(preset)}
                  className={`rounded-lg px-2.5 py-1 text-xs transition-colors cursor-pointer disabled:opacity-50 ${active ? 'bg-surface border border-border font-bold text-text shadow-xs' : 'text-text-muted hover:text-text hover:bg-surface/60'}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {running
            ? <button type="button" data-planner-timer-stop onClick={() => void stop(false)} className="inline-flex items-center gap-2 rounded-xl bg-danger-fill px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 cursor-pointer"><Square size={14} aria-hidden="true" />{t('plannerTimerStop')}</button>
            : <button type="button" data-planner-timer-start onClick={start} className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-contrast hover:bg-primary/90 cursor-pointer"><Play size={14} aria-hidden="true" />{t('plannerTimerStart')}</button>}
          {message && <p role="status" data-planner-timer-message className="text-xs text-muted text-center">{message}</p>}
        </div>
      </div>
    )}
  </section>;
}
