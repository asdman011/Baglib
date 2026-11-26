'use client';
import { useRef, useState } from 'react';
import { Bell, CalendarDays, ChevronDown, Clock, Plus, Star, Sun, Trash2, X } from 'lucide-react';
import { useToast } from '../ui/Toast';
import { useWorkspace } from '../context/WorkspaceContext';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { StudyLinkPicker } from '../notes/StudyLinkPicker';
import { studyLinks } from '../../../shared/study-notes';
import { MAX_TASK_STEPS, civilDate, currentOccurrence, referenceTaskSubject, type StudyTask, type StudyTaskInput, type TaskList } from '../../../shared/study-planner';
import { PlannerScheduleFields } from './PlannerScheduleFields';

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

/**
 * The task editor, laid out like Microsoft To Do (KEY-469): title with its star, steps, My Day, reminder, due date,
 * repeat and list, then notes; subject, start date, priority, status and study links are under "More".
 * Shared by the planner's side pane and the dashboard calendar (KEY-466), which opens a task in place.
 * Remount it (via `key`) to load another task or a newer version of the same one.
 */
export function PlannerTaskDetails({ task, lists, subjects, onSaved, onDeleted, onClose, className = '', studiedSeconds, staleCount = 0, onSkipAll }: {
  task: StudyTask;
  lists: TaskList[];
  subjects: string[];
  onSaved: (task: StudyTask) => void | Promise<void>;
  onDeleted: () => void | Promise<void>;
  onClose: () => void;
  className?: string;
  /** Logged study time for this task (KEY-469 timer). */
  studiedSeconds?: number;
  /** KEY-474: how many repeating tasks in the current view are past their date, and a way to move them all on. */
  staleCount?: number;
  onSkipAll?: () => void | Promise<void>;
}) {
  const { t, books, lang } = useWorkspace();
  const { notes } = useStudyNotes();
  const { showToast } = useToast();
  const [details, setDetails] = useState<StudyTaskInput>(() => ({ ...task, expectedUpdatedAt: task.updatedAt }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [more, setMore] = useState(false);
  const [newStep, setNewStep] = useState('');
  const saving = useRef(false);
  const datalistId = `planner-subjects-${task.id}`;
  const today = civilDate(new Date());
  const inMyDay = details.myDay === today;
  const steps = details.steps ?? [];
  // KEY-474: like Microsoft To Do, the "clean up" offer for a missed repeating task sits in its edit pane.
  const missedUntil = currentOccurrence(task, today);
  const [cleanupHidden, setCleanupHidden] = useState(false);
  const skipThis = () => perform(async () => {
    if (!missedUntil) return;
    const saved = await window.electronAPI.planner.save({ ...details, dueDate: missedUntil, startDate: details.startDate && details.startDate > missedUntil ? null : details.startDate });
    announcePlannerChange();
    await onSaved(saved);
  });

  const perform = async (operation: () => Promise<void>) => {
    if (saving.current) return;
    saving.current = true; setBusy(true); setError(false);
    try { await operation(); } catch { setError(true); }
    finally { saving.current = false; setBusy(false); }
  };
  const addStep = () => {
    const title = newStep.trim();
    if (!title || steps.length >= MAX_TASK_STEPS) return;
    setDetails({ ...details, steps: [...steps, { id: crypto.randomUUID(), title, done: false }] });
    setNewStep('');
  };

  return <aside data-planner-details className={`min-w-0 self-start rounded-xl border border-subtle bg-surface p-3 space-y-3 ${className}`}>
    <div className="flex justify-between items-center"><h2 className="font-bold">{t('plannerEdit')}</h2><button type="button" aria-label={t('plannerClose')} className={control} onClick={onClose}><X size={16} /></button></div>
    {error && <p role="alert" className="text-sm text-red-500">{t('plannerError')}</p>}
    {missedUntil && !cleanupHidden && <div role="status" data-planner-cleanup className="relative rounded-xl border border-amber-500/40 bg-amber-500/15 p-3 pe-8 text-sm space-y-2">
      <button type="button" data-planner-cleanup-close aria-label={t('plannerClose')} title={t('plannerClose')} onClick={() => setCleanupHidden(true)} className="absolute top-2 [inset-inline-end:0.5rem] rounded p-0.5 text-muted hover:text-main"><X size={14} /></button>
      <p className="font-semibold">{t('plannerCleanupTitle')}</p>
      <p className="text-muted leading-relaxed">{t('plannerCleanupTaskText', { date: new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(task.dueDate + 'T12:00:00')) })}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <button type="button" data-planner-cleanup-skip disabled={busy} onClick={() => void skipThis()} className="font-semibold underline underline-offset-4">{t('plannerCleanupSkip')}</button>
        {onSkipAll && staleCount > 1 && <button type="button" data-planner-cleanup-skip-all disabled={busy} onClick={() => void perform(async () => { await onSkipAll(); })} className="underline underline-offset-4">{t('plannerCleanupSkipAll', { count: new Intl.NumberFormat(lang).format(staleCount) })}</button>}
      </div>
    </div>}
    <form onSubmit={event => { event.preventDefault(); void perform(async () => { const saved = await window.electronAPI.planner.save(details); setDetails({ ...saved, expectedUpdatedAt: saved.updatedAt }); showToast({ message: t('plannerSaved') }); announcePlannerChange(); await onSaved(saved); }); }}>
      <fieldset disabled={busy} className="space-y-2 min-w-0">
        {/* Title and star */}
        <div className="flex items-start gap-2">
          <label className="block text-sm flex-1 min-w-0"><span className="sr-only">{t('plannerTaskTitle')}</span><input data-planner-detail-title type="text" dir="auto" required maxLength={300} aria-label={t('plannerTaskTitle')} className={`${control} block w-full text-base font-semibold`} value={details.title} onChange={event => setDetails({ ...details, title: event.target.value })} /></label>
          <button type="button" data-planner-detail-star aria-pressed={!!details.important} aria-label={t(details.important ? 'plannerUnstar' : 'plannerStar')} title={t(details.important ? 'plannerUnstar' : 'plannerStar')} onClick={() => setDetails({ ...details, important: !details.important })} className="p-2 rounded-lg hover:bg-canvas">
            <Star size={18} className={details.important ? 'fill-pale-sky-500 text-pale-sky-500' : 'text-muted'} />
          </button>
        </div>

        {/* Steps */}
        <div data-planner-steps className="space-y-1 ps-1">
          {steps.map((step, index) => <div key={step.id} data-planner-step className="flex items-center gap-2 text-sm">
            <input type="checkbox" aria-label={step.title} checked={step.done} onChange={() => setDetails({ ...details, steps: steps.map((item, position) => position === index ? { ...item, done: !item.done } : item) })} className="size-4 accent-pale-sky-500" />
            <input type="text" dir="auto" maxLength={300} aria-label={t('plannerStep')} value={step.title} onChange={event => setDetails({ ...details, steps: steps.map((item, position) => position === index ? { ...item, title: event.target.value } : item) })} className={`min-w-0 flex-1 bg-transparent outline-none ${step.done ? 'line-through text-muted' : ''}`} />
            <button type="button" aria-label={t('plannerRemoveStep')} title={t('plannerRemoveStep')} onClick={() => setDetails({ ...details, steps: steps.filter((_, position) => position !== index) })} className="p-1 text-muted hover:text-main"><X size={12} /></button>
          </div>)}
          {steps.length < MAX_TASK_STEPS && <div className="flex items-center gap-2 text-sm text-pale-sky-600 dark:text-pale-sky-300">
            <Plus size={14} aria-hidden />
            <input data-planner-add-step type="text" dir="auto" maxLength={300} placeholder={t('plannerAddStep')} aria-label={t('plannerAddStep')} value={newStep} onChange={event => setNewStep(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); addStep(); } }} onBlur={addStep} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-pale-sky-600/80 dark:placeholder:text-pale-sky-300/80" />
          </div>}
        </div>

        {/* My Day */}
        <button type="button" data-planner-detail-my-day aria-pressed={inMyDay} onClick={() => setDetails({ ...details, myDay: inMyDay ? null : today })} className={`${row} w-full text-start ${inMyDay ? 'text-pale-sky-600 dark:text-pale-sky-300' : ''}`}>
          <Sun size={16} aria-hidden />{t(inMyDay ? 'plannerInMyDay' : 'plannerAddToMyDay')}
          {inMyDay && <X size={14} className="ms-auto" aria-label={t('plannerRemoveFromMyDay')} />}
        </button>

        {/* Reminder, due date, repeat and list */}
        <div className="rounded-lg border border-subtle divide-y divide-subtle">
          <label className="flex items-center gap-2 px-3 py-2 text-sm"><Bell size={16} aria-hidden /><span className="shrink-0">{t('plannerReminder')}</span><input data-planner-detail-reminder type="datetime-local" min="1900-01-01T00:00" max="2200-12-31T23:59" className="ms-auto min-w-0 bg-transparent text-sm" value={details.reminderAt || ''} onChange={event => setDetails({ ...details, reminderAt: event.target.value || null })} /></label>
          <label className="flex items-center gap-2 px-3 py-2 text-sm"><CalendarDays size={16} aria-hidden /><span className="shrink-0">{t('plannerDue')}</span><input data-planner-detail-due type="date" min="1900-01-01" max="2200-12-31" className="ms-auto min-w-0 bg-transparent text-sm" value={details.dueDate || ''} onChange={event => setDetails({ ...details, dueDate: event.target.value || null })} /></label>
          <div className="px-3 py-2"><PlannerScheduleFields value={details} lists={lists} parts={['list', 'repeat']} placement="down" onChange={patch => setDetails(previous => ({ ...previous, ...patch }))} /></div>
        </div>

        {/* Notes */}
        <label className="block text-sm"><span className="sr-only">{t('plannerDescription')}</span><textarea data-planner-detail-description dir="auto" rows={4} maxLength={20000} placeholder={t('plannerAddNote')} aria-label={t('plannerDescription')} className={`${control} block w-full`} value={details.description} onChange={event => setDetails({ ...details, description: event.target.value })} /></label>

        {typeof studiedSeconds === 'number' && studiedSeconds > 0 && <p data-planner-studied className="flex items-center gap-2 text-xs text-muted"><Clock size={13} aria-hidden />{t('plannerStudied', { time: studyTimeLabel(studiedSeconds, t, lang) })}</p>}

        {/* Less common fields */}
        <button type="button" data-planner-detail-more aria-expanded={more} onClick={() => setMore(value => !value)} className="flex items-center gap-1 text-xs text-muted hover:text-main"><ChevronDown size={14} className={more ? '' : '-rotate-90 rtl:rotate-90'} />{t('plannerMoreFields')}</button>
        {more && <div className="space-y-2">
          <label className="block text-sm">{t('plannerSubject')}<input data-planner-detail-subject type="text" list={datalistId} dir="auto" maxLength={300} className={`${control} block w-full`} value={details.subject || ''} onChange={event => setDetails({ ...details, subject: event.target.value })} /></label>
          <datalist id={datalistId}>{subjects.map(name => <option key={name} value={name} />)}</datalist>
          <label className="block text-sm">{t('plannerStart')}<input type="date" min="1900-01-01" max="2200-12-31" className={`${control} block w-full`} value={details.startDate || ''} onChange={event => setDetails({ ...details, startDate: event.target.value || null })} /></label>
          <p className="text-xs text-muted leading-relaxed">{t('plannerDateHint')}</p>
          <label className="block text-sm">{t('plannerPriority')}<select className={`${control} block w-full`} value={details.priority} onChange={event => setDetails({ ...details, priority: Number(event.target.value) })}>{[0, 1, 2, 3].map(value => <option key={value} value={value}>{t(value === 0 ? 'plannerNormal' : value === 1 ? 'plannerLow' : value === 2 ? 'plannerHigh' : 'plannerUrgent')}</option>)}</select></label>
          <label className="block text-sm">{t('plannerStatus')}<select className={`${control} block w-full`} value={details.status} onChange={event => setDetails({ ...details, status: event.target.value as StudyTask['status'] })}><option value="open">{t('plannerOpen')}</option><option value="completed">{t('plannerCompleted')}</option><option value="cancelled">{t('plannerCancelled')}</option></select></label>
          <p className="text-sm">{t('plannerLinks')}</p><StudyLinkPicker notes={notes} onInsert={text => {
            const links = studyLinks(text);
            const inferred = links.map(link => referenceTaskSubject(link.target, books, { quran: t('plannerQuranSubject'), sunnah: t('plannerSunnahSubject'), poetry: t('plannerPoetrySubject') })).find(Boolean);
            setDetails(previous => ({ ...previous, subject: previous.subject || inferred || '', references: [...previous.references, ...links.map(link => ({ target: link.target, label: link.label }))].slice(0, 20) }));
          }} />
        </div>}
        {details.references.map((reference, index) => <div key={`${reference.target}-${index}`} className="flex gap-2 flex-wrap text-sm min-w-0"><span dir="auto" className="break-all flex-1">{reference.label}</span>{reference.target.startsWith('quran:') && <label><input type="checkbox" checked={reference.scope === 'surah'} onChange={event => setDetails({ ...details, references: details.references.map((item, position) => position === index ? { target: item.target, label: item.label, ...(event.target.checked ? { scope: 'surah' as const } : {}) } : item) })} /> {t('plannerWholeSurah')}</label>}<button type="button" className="underline" onClick={() => setDetails({ ...details, references: details.references.filter((_, position) => index !== position) })}>{t('plannerRemoveLink')}</button></div>)}
        <button data-planner-detail-save type="submit" className={`${control} w-full bg-pale-sky-500 text-white`}>{t('plannerSave')}</button>
        <button type="button" data-planner-detail-delete className={`${control} w-full text-red-500 inline-flex items-center justify-center gap-2`} onClick={() => { if (window.confirm(t('plannerDeleteConfirm'))) void perform(async () => { await window.electronAPI.planner.remove(details.id!, details.expectedUpdatedAt!); showToast({ message: t('feedbackRemoved') }); announcePlannerChange(); await onDeleted(); }); }}><Trash2 size={14} aria-hidden />{t('plannerDelete')}</button>
      </fieldset>
    </form>
  </aside>;
}
