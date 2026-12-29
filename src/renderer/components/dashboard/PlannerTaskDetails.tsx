'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CalendarDays, ChevronDown, Clock, MoreVertical, Plus, Star, Sun, Trash2, X } from 'lucide-react';
import { useToast } from '../ui/Toast';
import { useWorkspace } from '../context/WorkspaceContext';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { PlannerLinkSearch } from './PlannerLinkSearch';
import { studyLinkWords } from '../../utils/study-link-words';
import { DEFAULT_PLANNER_PREFERENCES, DEFAULT_TASK_LIST, MAX_TASK_STEPS, civilDate, currentOccurrence, daysBetweenCivilDates, referenceTaskSubject, type PlannerPreferences, type StudyTask, type StudyTaskInput, type TaskList, type TaskStep } from '../../../shared/study-planner';
import { PlannerScheduleFields } from './PlannerScheduleFields';
import { playPlannerCompletionSound } from './planner-sound';
import { restoreDeletedTask } from './planner-helpers';

const control = 'rounded-lg border border-subtle bg-surface p-2 text-sm text-main min-w-0 max-w-full';
const row = 'flex items-center gap-2 rounded-lg border border-subtle bg-surface px-3 py-2 text-sm';

/** KEY-466: fired after any task change, so views showing tasks (the dashboard calendar) can reload. */
export const PLANNER_CHANGED_EVENT = 'baglib:planner-changed';
export const announcePlannerChange = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(PLANNER_CHANGED_EVENT)); };

/** "1 h 20 min" style total for logged study time. */
export function studyTimeLabel(seconds: number, t: (key: 'plannerHoursShort' | 'plannerMinutesShort') => string, lang: string): string {
  const minutes = Math.round(seconds / 60);
  const format = (value: number) => new Intl.NumberFormat(lang).format(value);
  const hours = Math.floor(minutes / 60);
  return hours ? `${format(hours)} ${t('plannerHoursShort')} ${format(minutes % 60)} ${t('plannerMinutesShort')}` : `${format(minutes)} ${t('plannerMinutesShort')}`;
}

function relativeCreatedTime(createdAt: string, lang: string): string {
  const diffSeconds = Math.round((new Date(createdAt).getTime() - Date.now()) / 1000);
  if (!Number.isFinite(diffSeconds)) return createdAt;
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  const abs = Math.abs(diffSeconds);
  if (abs < 60) return rtf.format(diffSeconds, 'second');
  const diffMinutes = Math.round(diffSeconds / 60);
  if (Math.abs(diffMinutes) < 60) return rtf.format(diffMinutes, 'minute');
  const diffHours = Math.round(diffMinutes / 60);
  if (Math.abs(diffHours) < 24) return rtf.format(diffHours, 'hour');
  const diffDays = Math.round(diffHours / 24);
  if (Math.abs(diffDays) < 30) return rtf.format(diffDays, 'day');
  const diffMonths = Math.round(diffDays / 30);
  if (Math.abs(diffMonths) < 12) return rtf.format(diffMonths, 'month');
  return rtf.format(Math.round(diffDays / 365), 'year');
}

/**
 * The task editor, laid out like Microsoft To Do (KEY-469): title with its star, steps, My Day, reminder, due date,
 * repeat and list, then notes; subject, start date, priority, status and study links are under "More".
 * Shared by the planner's side pane and the dashboard calendar (KEY-466), which opens a task in place.
 * Remount it (via `key`) to load another task or a newer version of the same one.
 */
export function PlannerTaskDetails({ task, lists, subjects, onSaved, onDeleted, onDeleteTask, onClose, className = '', studiedSeconds, staleCount = 0, onSkipAll, prefs = DEFAULT_PLANNER_PREFERENCES, onPromoteStep }: {
  task: StudyTask;
  lists: TaskList[];
  subjects: string[];
  onSaved: (task: StudyTask) => void | Promise<void>;
  onDeleted: () => void | Promise<void>;
  onDeleteTask?: (task: StudyTask) => void | Promise<void>;
  onClose: () => void;
  className?: string;
  /** Logged study time for this task (KEY-469 timer). */
  studiedSeconds?: number;
  /** KEY-474: how many repeating tasks in the current view are past their date, and a way to move them all on. */
  staleCount?: number;
  onSkipAll?: () => void | Promise<void>;
  prefs?: PlannerPreferences;
  onPromoteStep?: (step: TaskStep) => Promise<void>;
}) {
  const { t, books, lang } = useWorkspace();
  const { notes } = useStudyNotes();
  const { showToast } = useToast();
  const [details, setDetails] = useState<StudyTaskInput>(() => ({ ...task, expectedUpdatedAt: task.updatedAt }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [more, setMore] = useState(false);
  const [newStep, setNewStep] = useState('');
  const [openStepMenu, setOpenStepMenu] = useState<string | null>(null);
  const [skippedDaysToast, setSkippedDaysToast] = useState<number | null>(null);
  const saving = useRef(false);
  const dirtyRef = useRef(false);
  const pendingRetryRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestRef = useRef<StudyTaskInput>(details);
  const lastAckUpdatedAtRef = useRef(task.updatedAt);
  const addStepInputRef = useRef<HTMLInputElement>(null);
  const datalistId = `planner-subjects-${task.id}`;
  const today = civilDate(new Date());
  const inMyDay = details.myDay === today;
  const steps = details.steps ?? [];
  const missedUntil = currentOccurrence(task, today);

  useEffect(() => {
    if (task.updatedAt !== lastAckUpdatedAtRef.current && !dirtyRef.current) {
      lastAckUpdatedAtRef.current = task.updatedAt;
      const next = { ...task, expectedUpdatedAt: task.updatedAt };
      latestRef.current = next;
      setDetails(next);
    }
  }, [task]);

  const flushSave = useCallback(async () => {
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
    if (!dirtyRef.current) return;
    if (saving.current) { pendingRetryRef.current = true; return; }
    const payload = latestRef.current;
    if (!payload.title.trim()) return;
    dirtyRef.current = false;
    saving.current = true;
    setError(false);
    try {
      const saved = await window.electronAPI.planner.save(payload);
      lastAckUpdatedAtRef.current = saved.updatedAt;
      latestRef.current = { ...latestRef.current, expectedUpdatedAt: saved.updatedAt };
      setDetails(prev => ({ ...prev, expectedUpdatedAt: saved.updatedAt }));
      announcePlannerChange();
      await onSaved(saved);
    } catch {
      setError(true);
    } finally {
      saving.current = false;
      if (pendingRetryRef.current) {
        pendingRetryRef.current = false;
        void flushSave();
      }
    }
  }, [onSaved]);

  useEffect(() => () => {
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
    if (dirtyRef.current && latestRef.current.title.trim()) void flushSave();
  }, [flushSave]);

  const updateDetails = (updater: StudyTaskInput | ((prev: StudyTaskInput) => StudyTaskInput)) => {
    setDetails(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      latestRef.current = next;
      dirtyRef.current = true;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => { void flushSave(); }, 400);
      return next;
    });
  };

  const perform = async (operation: () => Promise<void>) => {
    if (saving.current) return;
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
    dirtyRef.current = false;
    saving.current = true; setBusy(true); setError(false);
    try { await operation(); } catch { setError(true); }
    finally { saving.current = false; setBusy(false); }
  };

  const skipThis = () => perform(async () => {
    if (!missedUntil) return;
    const movedDays = task.dueDate ? Math.max(0, daysBetweenCivilDates(task.dueDate, missedUntil)) : 0;
    const nextPayload: StudyTaskInput = {
      ...latestRef.current,
      dueDate: missedUntil,
      myDay: missedUntil === today ? today : latestRef.current.myDay,
      startDate: latestRef.current.startDate && latestRef.current.startDate > missedUntil ? null : latestRef.current.startDate,
    };
    const saved = await window.electronAPI.planner.save(nextPayload);
    lastAckUpdatedAtRef.current = saved.updatedAt;
    const synced = { ...saved, expectedUpdatedAt: saved.updatedAt };
    latestRef.current = synced;
    setDetails(synced);
    setSkippedDaysToast(movedDays);
    announcePlannerChange();
    await onSaved(saved);
  });

  useEffect(() => {
    if (!openStepMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest('[data-planner-step-menu-wrap]')) setOpenStepMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); setOpenStepMenu(null); }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => { document.removeEventListener('pointerdown', onPointerDown); window.removeEventListener('keydown', onKeyDown, true); };
  }, [openStepMenu]);

  const addStep = (keepFocus = false) => {
    const title = newStep.trim();
    if (!title || steps.length >= MAX_TASK_STEPS) return;
    updateDetails(prev => ({ ...prev, steps: [...(prev.steps ?? []), { id: crypto.randomUUID(), title, done: false }] }));
    setNewStep('');
    if (keepFocus) requestAnimationFrame(() => addStepInputRef.current?.focus());
  };

  const promoteStep = (step: TaskStep) => perform(async () => {
    setOpenStepMenu(null);
    const nextSteps = (latestRef.current.steps ?? []).filter(item => item.id !== step.id);
    const nextPayload: StudyTaskInput = { ...latestRef.current, steps: nextSteps };
    const saved = await window.electronAPI.planner.save(nextPayload);
    lastAckUpdatedAtRef.current = saved.updatedAt;
    const synced = { ...saved, expectedUpdatedAt: saved.updatedAt };
    latestRef.current = synced;
    setDetails(synced);
    if (onPromoteStep) {
      await onPromoteStep(step);
    } else {
      await window.electronAPI.planner.save({
        title: step.title, description: '', status: 'open', startDate: null, dueDate: null,
        priority: 0, sortOrder: 0, references: [], listId: saved.listId || DEFAULT_TASK_LIST,
      });
    }
    const targetList = lists.find(l => l.id === (saved.listId || DEFAULT_TASK_LIST));
    const listLabel = targetList ? (targetList.id === DEFAULT_TASK_LIST && targetList.name === 'Tasks' ? t('plannerTasks') : targetList.name) : t('plannerTasks');
    showToast({ message: t('plannerStepPromotedToast', { list: listLabel }) });
    announcePlannerChange();
    await onSaved(saved);
  });

  const isCompleted = details.status === 'completed';
  const overdueDue = !isCompleted && !!details.dueDate && details.dueDate < today;
  const completedDate = task.completedAt ? civilDate(new Date(task.completedAt)) : today;

  return <aside data-planner-details className={`min-w-0 flex flex-col self-start rounded-xl border border-subtle bg-surface p-3 space-y-3 ${className}`}>
    <div className="flex justify-between items-center"><h2 className="font-bold">{t('plannerEdit')}</h2><button type="button" aria-label={t('plannerClose')} className={control} onClick={onClose}><X size={16} /></button></div>
    {error && <p role="alert" className="text-sm text-red-500">{t('plannerError')}</p>}
    <form onSubmit={event => { event.preventDefault(); void flushSave(); }}>
      <fieldset disabled={busy} className="space-y-2 min-w-0">
        {/* 1. Title with circle and star, plus steps and "Add step" */}
        <div className="rounded-lg border border-subtle bg-surface p-2 space-y-2">
          <div className="flex items-center gap-2">
            <input type="checkbox" data-planner-detail-complete aria-label={t('plannerCompleted')} checked={isCompleted} onChange={() => {
              const nextCompleted = !isCompleted;
              if (nextCompleted && prefs.playCompletionSound) playPlannerCompletionSound();
              updateDetails(prev => ({ ...prev, status: nextCompleted ? 'completed' : 'open' }));
            }} className="size-5 appearance-none rounded-full border-2 border-subtle checked:bg-pale-sky-500 checked:border-pale-sky-500 focus-visible:outline-2 shrink-0" />
            <label className="block text-sm flex-1 min-w-0"><span className="sr-only">{t('plannerTaskTitle')}</span><input data-planner-detail-title type="text" dir="auto" required maxLength={300} aria-label={t('plannerTaskTitle')} className={`block w-full bg-transparent text-base font-semibold outline-none ${isCompleted ? 'line-through text-muted' : 'text-main'}`} value={details.title} onChange={event => updateDetails(prev => ({ ...prev, title: event.target.value }))} /></label>
            <button type="button" data-planner-detail-star aria-pressed={!!details.important} aria-label={t(details.important ? 'plannerUnstar' : 'plannerStar')} title={t(details.important ? 'plannerUnstar' : 'plannerStar')} onClick={() => updateDetails(prev => ({ ...prev, important: !prev.important }))} className="p-1.5 rounded-lg hover:bg-canvas shrink-0">
              <Star size={18} className={details.important ? 'fill-pale-sky-500 text-pale-sky-500' : 'text-muted'} />
            </button>
          </div>
          <div data-planner-steps className="space-y-1 ps-1">
            {steps.map((step, index) => <div key={step.id} data-planner-step className="flex items-center gap-2 text-sm">
              <input type="checkbox" aria-label={step.title} checked={step.done} onChange={() => {
                const nextDone = !step.done;
                if (nextDone && prefs.playCompletionSound) playPlannerCompletionSound();
                updateDetails(prev => ({ ...prev, steps: (prev.steps ?? []).map((item, position) => position === index ? { ...item, done: nextDone } : item) }));
              }} className="size-4 accent-pale-sky-500" />
              <input type="text" dir="auto" maxLength={300} aria-label={t('plannerStep')} value={step.title} onChange={event => updateDetails(prev => ({ ...prev, steps: (prev.steps ?? []).map((item, position) => position === index ? { ...item, title: event.target.value } : item) }))} className={`min-w-0 flex-1 bg-transparent outline-none ${step.done ? 'line-through text-muted' : ''}`} />
              <div className="relative" data-planner-step-menu-wrap>
                <button type="button" data-planner-step-menu aria-haspopup="menu" aria-expanded={openStepMenu === step.id} aria-label={t('plannerStepOptions')} title={t('plannerStepOptions')} onClick={() => setOpenStepMenu(prev => prev === step.id ? null : step.id)} className="p-1 text-muted hover:text-main rounded"><MoreVertical size={14} /></button>
                {openStepMenu === step.id && <div role="menu" data-planner-step-menu-panel className="absolute [inset-inline-end:0] top-full mt-1 z-50 w-48 rounded-xl border border-subtle bg-surface p-1 text-sm text-main shadow-xl space-y-0.5">
                  <button type="button" role="menuitem" data-planner-step-complete className="block w-full text-start rounded-md px-2.5 py-1.5 hover:bg-surface-hover" onClick={() => {
                    const nextDone = !step.done;
                    if (nextDone && prefs.playCompletionSound) playPlannerCompletionSound();
                    setOpenStepMenu(null);
                    updateDetails(prev => ({ ...prev, steps: (prev.steps ?? []).map((item, position) => position === index ? { ...item, done: nextDone } : item) }));
                  }}>{t(step.done ? 'plannerMarkNotCompleted' : 'plannerMarkCompleted')}</button>
                  <button type="button" role="menuitem" data-planner-step-promote className="block w-full text-start rounded-md px-2.5 py-1.5 hover:bg-surface-hover" onClick={() => void promoteStep(step)}>{t('plannerPromoteStep')}</button>
                  <button type="button" role="menuitem" data-planner-step-delete className="block w-full text-start rounded-md px-2.5 py-1.5 text-red-500 hover:bg-surface-hover" onClick={() => {
                    setOpenStepMenu(null);
                    updateDetails(prev => ({ ...prev, steps: (prev.steps ?? []).filter((_, position) => position !== index) }));
                  }}>{t('plannerRemoveStep')}</button>
                </div>}
              </div>
            </div>)}
            {steps.length < MAX_TASK_STEPS && <div className="flex items-center gap-2 text-sm text-pale-sky-600 dark:text-pale-sky-300">
              <Plus size={14} aria-hidden />
              <input ref={addStepInputRef} data-planner-add-step type="text" dir="auto" maxLength={300} placeholder={t('plannerAddStep')} aria-label={t('plannerAddStep')} value={newStep} onChange={event => setNewStep(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); addStep(true); } }} onBlur={() => addStep(false)} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-pale-sky-600/80 dark:placeholder:text-pale-sky-300/80" />
            </div>}
          </div>
        </div>

        {/* 2. Add to My Day */}
        <button type="button" data-planner-detail-my-day aria-pressed={inMyDay} onClick={() => updateDetails(prev => ({ ...prev, myDay: inMyDay ? null : today }))} className={`${row} w-full text-start ${inMyDay ? 'text-pale-sky-600 dark:text-pale-sky-300' : ''}`}>
          <Sun size={16} aria-hidden />{t(inMyDay ? 'plannerInMyDay' : 'plannerAddToMyDay')}
          {inMyDay && <X size={14} className="ms-auto" aria-label={t('plannerRemoveFromMyDay')} />}
        </button>

        {/* 3. Grouped card: Reminder, Due, Repeat */}
        <div className="rounded-lg border border-subtle bg-surface divide-y divide-subtle">
          <div className="flex items-center gap-2 px-3 py-2 text-sm">
            <Bell size={16} aria-hidden className={isCompleted ? 'text-muted shrink-0' : details.reminderAt ? 'text-pale-sky-500 shrink-0' : 'text-muted shrink-0'} />
            <label className="flex flex-1 items-center gap-2 min-w-0">
              <span className={`shrink-0 ${isCompleted ? 'text-muted' : details.reminderAt ? 'text-pale-sky-600 dark:text-pale-sky-300' : ''}`}>{t('plannerReminder')}</span>
              <input data-planner-detail-reminder type="datetime-local" min="1900-01-01T00:00" max="2200-12-31T23:59" className={`ms-auto min-w-0 bg-transparent text-sm ${isCompleted ? 'text-muted' : details.reminderAt ? 'text-pale-sky-600 dark:text-pale-sky-300' : ''}`} value={details.reminderAt || ''} onChange={event => updateDetails(prev => ({ ...prev, reminderAt: event.target.value || null }))} />
            </label>
            {details.reminderAt && <button type="button" data-planner-clear-reminder aria-label={t('plannerNoReminder')} title={t('plannerNoReminder')} onClick={() => updateDetails(prev => ({ ...prev, reminderAt: null }))} className="p-0.5 text-muted hover:text-main shrink-0"><X size={14} /></button>}
          </div>
          <div className="flex items-center gap-2 px-3 py-2 text-sm">
            <CalendarDays size={16} aria-hidden className={overdueDue ? 'text-red-500 shrink-0' : details.dueDate ? 'text-pale-sky-500 shrink-0' : 'text-muted shrink-0'} />
            <label className="flex flex-1 items-center gap-2 min-w-0">
              <span className={`shrink-0 ${overdueDue ? 'text-red-500' : details.dueDate ? 'text-pale-sky-600 dark:text-pale-sky-300' : ''}`}>{t('plannerDue')}</span>
              <input data-planner-detail-due type="date" min="1900-01-01" max="2200-12-31" className={`ms-auto min-w-0 bg-transparent text-sm ${overdueDue ? 'text-red-500' : details.dueDate ? 'text-pale-sky-600 dark:text-pale-sky-300' : ''}`} value={details.dueDate || ''} onChange={event => { const nextDue = event.target.value || null; updateDetails(prev => ({ ...prev, dueDate: nextDue, ...(nextDue === today && prefs.showDueTodayInMyDay ? { myDay: today } : {}) })); }} />
            </label>
            {details.dueDate && <button type="button" data-planner-clear-due aria-label={t('plannerClearDue')} title={t('plannerClearDue')} onClick={() => updateDetails(prev => ({ ...prev, dueDate: null }))} className="p-0.5 text-muted hover:text-main shrink-0"><X size={14} /></button>}
          </div>
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <PlannerScheduleFields value={details} lists={lists} parts={['repeat']} placement="down" showDueTodayInMyDay={prefs.showDueTodayInMyDay} onChange={patch => updateDetails(prev => ({ ...prev, ...patch }))} />
            {details.recurrence && <button type="button" data-planner-clear-repeat aria-label={t('plannerNeverRepeat')} title={t('plannerNeverRepeat')} onClick={() => updateDetails(prev => ({ ...prev, recurrence: null }))} className="p-0.5 text-muted hover:text-main shrink-0"><X size={14} /></button>}
          </div>
        </div>

        {/* Clean up incomplete tasks: directly under Reminder/Due/Repeat card, no close button */}
        {missedUntil && <div role="status" data-planner-cleanup className="rounded-xl border border-amber-500/40 bg-amber-500/15 p-3 text-sm space-y-2">
          <p className="font-semibold">{t('plannerCleanupTitle')}</p>
          <p className="text-muted leading-relaxed">{t('plannerCleanupTaskText')}</p>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {onSkipAll && staleCount > 1 && <button type="button" data-planner-cleanup-skip-all disabled={busy} onClick={() => void perform(async () => { await onSkipAll(); })} className="text-xs text-muted underline underline-offset-4 me-auto">{t('plannerCleanupSkipAll', { count: new Intl.NumberFormat(lang).format(staleCount) })}</button>}
            <button type="button" data-planner-cleanup-skip disabled={busy} onClick={() => void skipThis()} className="rounded-md bg-amber-500/20 px-2.5 py-1 font-semibold hover:bg-amber-500/30">{t('plannerCleanupSkip')}</button>
          </div>
        </div>}

        {/* 4. List */}
        <div className={row}><PlannerScheduleFields value={details} lists={lists} parts={['list']} placement="down" onChange={patch => updateDetails(prev => ({ ...prev, ...patch }))} /></div>

        {/* 5. Notes */}
        <label className="block text-sm"><span className="sr-only">{t('plannerDescription')}</span><textarea data-planner-detail-description dir="auto" rows={4} maxLength={20000} placeholder={t('plannerAddNote')} aria-label={t('plannerDescription')} className={`${control} block w-full`} value={details.description} onChange={event => updateDetails(prev => ({ ...prev, description: event.target.value }))} /></label>

        {typeof studiedSeconds === 'number' && studiedSeconds > 0 && <p data-planner-studied className="flex items-center gap-2 text-xs text-muted"><Clock size={13} aria-hidden />{t('plannerStudied', { time: studyTimeLabel(studiedSeconds, t, lang) })}</p>}

        {/* Less common fields under notes */}
        <button type="button" data-planner-detail-more aria-expanded={more} onClick={() => setMore(value => !value)} className="flex items-center gap-1 text-xs text-muted hover:text-main"><ChevronDown size={14} className={more ? '' : '-rotate-90 rtl:rotate-90'} />{t('plannerMoreFields')}</button>
        {more && <div className="space-y-2">
          <label className="block text-sm">{t('plannerSubject')}<input data-planner-detail-subject type="text" list={datalistId} dir="auto" maxLength={300} className={`${control} block w-full`} value={details.subject || ''} onChange={event => updateDetails(prev => ({ ...prev, subject: event.target.value }))} /></label>
          <datalist id={datalistId}>{subjects.map(name => <option key={name} value={name} />)}</datalist>
          <label className="block text-sm">{t('plannerPriority')}<select data-planner-detail-priority className={`${control} block w-full`} value={details.priority} onChange={event => updateDetails(prev => ({ ...prev, priority: Number(event.target.value) }))}>{[0, 1, 2, 3].map(value => <option key={value} value={value}>{t(value === 0 ? 'plannerNormal' : value === 1 ? 'plannerLow' : value === 2 ? 'plannerHigh' : 'plannerUrgent')}</option>)}</select></label>
          <div className="space-y-1">
            <p className="text-sm">{t('plannerLinks')}</p>
            <PlannerLinkSearch notes={notes} onSelect={match => {
              const inferred = referenceTaskSubject(match.target, books, { quran: t('plannerQuranSubject'), sunnah: t('plannerSunnahSubject'), poetry: t('plannerPoetrySubject') });
              updateDetails(previous => ({
                ...previous,
                subject: previous.subject || inferred || '',
                references: [...previous.references, { target: match.target, label: match.label }].slice(0, 20),
              }));
            }} />
          </div>
        </div>}
        {details.references.map((reference, index) => <div key={`${reference.target}-${index}`} className="flex gap-2 flex-wrap text-sm min-w-0"><span dir="auto" className="break-all flex-1">{studyLinkWords(reference.target, reference.label, lang)}</span>{reference.target.startsWith('quran:') && <label><input type="checkbox" checked={reference.scope === 'surah'} onChange={event => updateDetails(prev => ({ ...prev, references: prev.references.map((item, position) => position === index ? { target: item.target, label: item.label, ...(event.target.checked ? { scope: 'surah' as const } : {}) } : item) }))} /> {t('plannerWholeSurah')}</label>}<button type="button" className="underline" onClick={() => updateDetails(prev => ({ ...prev, references: prev.references.filter((_, position) => index !== position) }))}>{t('plannerRemoveLink')}</button></div>)}
      </fieldset>
    </form>
    {skippedDaysToast !== null && <div role="status" data-planner-cleanup-toast className="flex items-center justify-between gap-2 rounded-lg border border-subtle bg-canvas px-3 py-2 text-xs text-main shadow">
      <span>{t('plannerSkippedDays', { count: new Intl.NumberFormat(lang).format(skippedDaysToast) })}</span>
      <button type="button" aria-label={t('plannerClose')} onClick={() => setSkippedDaysToast(null)} className="p-0.5 text-muted hover:text-main"><X size={12} /></button>
    </div>}
    {/* KEY-478 fix: room at the inline end so the floating assistant button (fixed, end-5) never covers Delete. */}
    <footer data-planner-detail-footer className="mt-auto flex items-center justify-between gap-2 border-t border-subtle pt-3 pe-16 text-xs text-muted">
      <span data-planner-detail-created>{isCompleted
        ? (completedDate === today
          ? t('plannerCompletedToday')
          : t('plannerCompletedOn', { date: new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(completedDate + 'T12:00:00')) }))
        : t('plannerCreatedAgo', { time: relativeCreatedTime(task.createdAt, lang) })}</span>
      <button type="button" data-planner-detail-delete aria-label={t('plannerDeleteTask')} title={t('plannerDeleteTask')} className="rounded-lg p-1.5 text-danger hover:bg-surface-hover cursor-pointer" onClick={() => {
        if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
        dirtyRef.current = false;
        const latest = latestRef.current;
        const snapshot: StudyTask = {
          ...task,
          ...latest,
          id: task.id,
          updatedAt: latest.expectedUpdatedAt || task.updatedAt,
          references: latest.references.map(ref => ({ ...ref })),
          steps: (latest.steps ?? task.steps ?? []).map(step => ({ ...step })),
        };
        if (onDeleteTask) {
          void onDeleteTask(snapshot);
          return;
        }
        void perform(async () => {
          await window.electronAPI.planner.remove(snapshot.id, snapshot.updatedAt);
          showToast({
            message: t('plannerTaskDeletedToast', { title: snapshot.title }),
            type: 'success',
            duration: 8000,
            action: {
              label: t('undo'),
              onClick: async () => {
                await restoreDeletedTask(window.electronAPI.planner, snapshot);
                announcePlannerChange();
                showToast({
                  message: t('plannerTaskRestoredToast', { title: snapshot.title }),
                  type: 'success',
                });
              },
            },
          });
          announcePlannerChange();
          await onDeleted();
        });
      }}><Trash2 size={15} aria-hidden /></button>
    </footer>
  </aside>;
}
