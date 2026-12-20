'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { Play, Square, Star, Timer, ListTodo, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { civilDate, isInMyDay, sortPlannerTasks, type StudyTask } from '../../../shared/study-planner';
import { studyTimeLabel } from './PlannerTaskDetails';

/** A running timer survives closing and reopening the small window. */
const RUNNING_KEY = 'baglib-planner-timer-running';
interface Running { taskId: string; startedAt: string }
const readRunning = (): Running | null => {
  try { const value = JSON.parse(localStorage.getItem(RUNNING_KEY) || 'null'); return value && typeof value.taskId === 'string' && typeof value.startedAt === 'string' ? value : null; } catch { return null; }
};
const writeRunning = (value: Running | null) => { try { if (value) localStorage.setItem(RUNNING_KEY, JSON.stringify(value)); else localStorage.removeItem(RUNNING_KEY); } catch { /* convenience */ } };

/**
 * KEY-469: the planner's keep-on-top small window (like Microsoft To Do's compact window): today's tasks to tick off,
 * and a switch to a timer tied to a task, which records study time.
 */
export function PlannerMiniWidget() {
  const { t, lang, dir } = useThemeLanguage();
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [mode, setMode] = useState<'tasks' | 'timer'>(() => (readRunning() ? 'timer' : 'tasks'));
  const [running, setRunning] = useState<Running | null>(() => readRunning());
  const [pick, setPick] = useState<string>(() => readRunning()?.taskId ?? '');
  const [now, setNow] = useState(() => Date.now());
  const [message, setMessage] = useState<string | null>(null);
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
  const toggle = async (task: StudyTask, patch: Partial<StudyTask>) => {
    await window.electronAPI.planner.save({ ...task, ...patch, expectedUpdatedAt: task.updatedAt }).catch(() => undefined);
    await reload();
  };
  const start = () => {
    if (!pick) return;
    const value = { taskId: pick, startedAt: new Date().toISOString() };
    writeRunning(value); setRunning(value); setNow(Date.now()); setMessage(null);
  };
  const stop = async () => {
    if (!running) return;
    const endedAt = new Date().toISOString();
    writeRunning(null); setRunning(null);
    const seconds = Math.round((Date.parse(endedAt) - Date.parse(running.startedAt)) / 1000);
    if (seconds < 1) return;
    const result = await window.electronAPI.planner.logTime({ taskId: running.taskId, startedAt: running.startedAt, endedAt }).catch(() => null);
    if (result) setMessage(t('plannerTimerSaved', { time: studyTimeLabel(result.log.seconds, t, lang) }));
  };
  const elapsed = running ? Math.max(0, Math.floor((now - Date.parse(running.startedAt)) / 1000)) : 0;
  const clock = `${String(Math.floor(elapsed / 3600)).padStart(2, '0')}:${String(Math.floor(elapsed / 60) % 60).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
  const drag = { WebkitAppRegion: 'drag' } as React.CSSProperties;
  const noDrag = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;
  const tab = (value: 'tasks' | 'timer', Icon: typeof Timer, label: string) => (
    <button type="button" role="tab" aria-selected={mode === value} data-planner-mini-tab={value} onClick={() => setMode(value)} style={noDrag}
      className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold ${mode === value ? 'bg-pale-sky-500 text-white' : 'text-muted hover:text-main'}`}><Icon size={13} />{label}</button>
  );

  return <section data-planner-mini dir={dir} className="h-screen w-screen flex flex-col bg-canvas text-main select-none overflow-hidden">
    <header className="flex items-center gap-1.5 border-b border-subtle px-2 py-1.5 cursor-move" style={drag}>
      <span className="text-sm font-bold flex-1 truncate">{t('plannerMyDay')}</span>
      <div role="tablist" className="flex items-center gap-1">{tab('tasks', ListTodo, t('plannerMiniTasks'))}{tab('timer', Timer, t('plannerMiniTimer'))}</div>
      <button type="button" aria-label={t('plannerMiniClose')} title={t('plannerMiniClose')} style={noDrag} onClick={() => void window.electronAPI.planner.toggleMiniWindow()} className="p-1 rounded hover:bg-surface text-muted"><X size={14} /></button>
    </header>
    {mode === 'tasks' ? (
      <ul data-planner-mini-tasks className="flex-1 overflow-y-auto p-2 space-y-1">
        {!shown.length && <li className="p-3 text-sm text-muted">{t('plannerMiniEmpty')}</li>}
        {shown.map(task => <li key={task.id} data-planner-mini-task={task.id} className="flex items-center gap-2 rounded-lg border border-subtle bg-surface px-2 py-1.5 text-sm">
          <input type="checkbox" aria-label={t('plannerCompleted')} checked={false} onChange={() => void toggle(task, { status: 'completed' })} className="size-4 shrink-0 appearance-none rounded-full border-2 border-subtle checked:bg-pale-sky-500" />
          <span className="min-w-0 flex-1 truncate" dir="auto">{task.title}</span>
          <button type="button" aria-label={t(task.important ? 'plannerUnstar' : 'plannerStar')} onClick={() => void toggle(task, { important: !task.important })} className="p-0.5"><Star size={14} className={task.important ? 'fill-pale-sky-500 text-pale-sky-500' : 'text-muted'} /></button>
        </li>)}
      </ul>
    ) : (
      <div data-planner-mini-timer className="flex-1 flex flex-col items-center justify-center gap-3 p-3">
        <select aria-label={t('plannerTimerPick')} value={pick} disabled={!!running} onChange={event => setPick(event.target.value)} className="w-full rounded-lg border border-subtle bg-surface px-2 py-1.5 text-sm" dir="auto">
          <option value="">{t('plannerTimerPick')}</option>
          {open.map(task => <option key={task.id} value={task.id}>{task.title}</option>)}
        </select>
        <p data-planner-mini-clock className="font-mono text-4xl font-bold tabular-nums" dir="ltr">{clock}</p>
        {running
          ? <button type="button" data-planner-timer-stop onClick={() => void stop()} className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white"><Square size={14} />{t('plannerTimerStop')}</button>
          : <button type="button" data-planner-timer-start disabled={!pick} onClick={start} className="inline-flex items-center gap-2 rounded-lg bg-pale-sky-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"><Play size={14} />{t('plannerTimerStart')}</button>}
        {message && <p role="status" data-planner-timer-message className="text-xs text-muted text-center">{message}</p>}
      </div>
    )}
  </section>;
}
