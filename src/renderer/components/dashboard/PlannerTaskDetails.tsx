'use client';
import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useToast } from '../ui/Toast';
import { useWorkspace } from '../context/WorkspaceContext';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { StudyLinkPicker } from '../notes/StudyLinkPicker';
import { studyLinks } from '../../../shared/study-notes';
import { referenceTaskSubject, type StudyTask, type StudyTaskInput, type TaskList } from '../../../shared/study-planner';
import { PlannerScheduleFields } from './PlannerScheduleFields';

const control = 'rounded-lg border border-subtle bg-surface p-2 text-sm text-main min-w-0 max-w-full';

/** KEY-466: fired after any task change, so views showing tasks (the dashboard calendar) can reload. */
export const PLANNER_CHANGED_EVENT = 'baglib:planner-changed';
export const announcePlannerChange = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(PLANNER_CHANGED_EVENT)); };

/**
 * The task editor: title, description, subject, dates, list and repeat, reminder, priority, status and study links.
 * Shared by the planner's side pane and the dashboard calendar (KEY-466), which opens a task in place.
 * Remount it (via `key`) to load another task or a newer version of the same one.
 */
export function PlannerTaskDetails({ task, lists, subjects, onSaved, onDeleted, onClose, className = '' }: {
  task: StudyTask;
  lists: TaskList[];
  subjects: string[];
  onSaved: (task: StudyTask) => void | Promise<void>;
  onDeleted: () => void | Promise<void>;
  onClose: () => void;
  className?: string;
}) {
  const { t, books } = useWorkspace();
  const { notes } = useStudyNotes();
  const { showToast } = useToast();
  const [details, setDetails] = useState<StudyTaskInput>(() => ({ ...task, expectedUpdatedAt: task.updatedAt }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const saving = useRef(false);
  const datalistId = `planner-subjects-${task.id}`;

  const perform = async (operation: () => Promise<void>) => {
    if (saving.current) return;
    saving.current = true; setBusy(true); setError(false);
    try { await operation(); } catch { setError(true); }
    finally { saving.current = false; setBusy(false); }
  };

  return <aside data-planner-details className={`min-w-0 self-start rounded-xl border border-subtle bg-surface p-3 space-y-3 ${className}`}>
    <div className="flex justify-between items-center"><h2 className="font-bold">{t('plannerEdit')}</h2><button type="button" aria-label={t('plannerClose')} className={control} onClick={onClose}><X size={16} /></button></div>
    {error && <p role="alert" className="text-sm text-red-500">{t('plannerError')}</p>}
    <form onSubmit={event => { event.preventDefault(); void perform(async () => { const saved = await window.electronAPI.planner.save(details); setDetails({ ...saved, expectedUpdatedAt: saved.updatedAt }); showToast({ message: t('plannerSaved') }); announcePlannerChange(); await onSaved(saved); }); }}>
      <fieldset disabled={busy} className="space-y-3 min-w-0">
        <label className="block text-sm">{t('plannerTaskTitle')}<input data-planner-detail-title type="text" dir="auto" required maxLength={300} className={`${control} block w-full`} value={details.title} onChange={event => setDetails({ ...details, title: event.target.value })} /></label>
        <label className="block text-sm">{t('plannerDescription')}<textarea data-planner-detail-description dir="auto" rows={3} maxLength={20000} className={`${control} block w-full`} value={details.description} onChange={event => setDetails({ ...details, description: event.target.value })} /></label>
        <label className="block text-sm">{t('plannerSubject')}<input data-planner-detail-subject type="text" list={datalistId} dir="auto" maxLength={300} className={`${control} block w-full`} value={details.subject || ''} onChange={event => setDetails({ ...details, subject: event.target.value })} /></label>
        <datalist id={datalistId}>{subjects.map(name => <option key={name} value={name} />)}</datalist>
        <label className="block text-sm">{t('plannerStart')}<input type="date" min="1900-01-01" max="2200-12-31" className={`${control} block w-full`} value={details.startDate || ''} onChange={event => setDetails({ ...details, startDate: event.target.value || null })} /></label>
        <p className="text-xs text-muted leading-relaxed">{t('plannerDateHint')}</p>
        <PlannerScheduleFields value={details} lists={lists} parts={['list', 'repeat']} placement="down" onChange={patch => setDetails(previous => ({ ...previous, ...patch }))} />
        <label className="block text-sm">{t('plannerDue')}<input data-planner-detail-due type="date" min="1900-01-01" max="2200-12-31" className={`${control} block w-full`} value={details.dueDate || ''} onChange={event => setDetails({ ...details, dueDate: event.target.value || null })} /></label>
        <label className="block text-sm">{t('plannerReminder')}<input data-planner-detail-reminder type="datetime-local" min="1900-01-01T00:00" max="2200-12-31T23:59" className={`${control} block w-full`} value={details.reminderAt || ''} onChange={event => setDetails({ ...details, reminderAt: event.target.value || null })} /></label>
        <label className="block text-sm">{t('plannerPriority')}<select className={`${control} block w-full`} value={details.priority} onChange={event => setDetails({ ...details, priority: Number(event.target.value) })}>{[0, 1, 2, 3].map(value => <option key={value} value={value}>{t(value === 0 ? 'plannerNormal' : value === 1 ? 'plannerLow' : value === 2 ? 'plannerHigh' : 'plannerUrgent')}</option>)}</select></label>
        <label className="block text-sm">{t('plannerStatus')}<select className={`${control} block w-full`} value={details.status} onChange={event => setDetails({ ...details, status: event.target.value as StudyTask['status'] })}><option value="open">{t('plannerOpen')}</option><option value="completed">{t('plannerCompleted')}</option><option value="cancelled">{t('plannerCancelled')}</option></select></label>
        <p className="text-sm">{t('plannerLinks')}</p><StudyLinkPicker notes={notes} onInsert={text => {
          const links = studyLinks(text);
          const inferred = links.map(link => referenceTaskSubject(link.target, books, { quran: t('plannerQuranSubject'), sunnah: t('plannerSunnahSubject'), poetry: t('plannerPoetrySubject') })).find(Boolean);
          setDetails(previous => ({ ...previous, subject: previous.subject || inferred || '', references: [...previous.references, ...links.map(link => ({ target: link.target, label: link.label }))].slice(0, 20) }));
        }} />
        {details.references.map((reference, index) => <div key={`${reference.target}-${index}`} className="flex gap-2 flex-wrap text-sm min-w-0"><span dir="auto" className="break-all flex-1">{reference.label}</span>{reference.target.startsWith('quran:') && <label><input type="checkbox" checked={reference.scope === 'surah'} onChange={event => setDetails({ ...details, references: details.references.map((item, position) => position === index ? { target: item.target, label: item.label, ...(event.target.checked ? { scope: 'surah' as const } : {}) } : item) })} /> {t('plannerWholeSurah')}</label>}<button type="button" className="underline" onClick={() => setDetails({ ...details, references: details.references.filter((_, position) => index !== position) })}>{t('plannerRemoveLink')}</button></div>)}
        <button data-planner-detail-save type="submit" className={`${control} w-full bg-pale-sky-500 text-white`}>{t('plannerSave')}</button>
        <button type="button" data-planner-detail-delete className={`${control} w-full text-red-500`} onClick={() => { if (window.confirm(t('plannerDeleteConfirm'))) void perform(async () => { await window.electronAPI.planner.remove(details.id!, details.expectedUpdatedAt!); showToast({ message: t('feedbackRemoved') }); announcePlannerChange(); await onDeleted(); }); }}>{t('plannerDelete')}</button>
      </fieldset>
    </form>
  </aside>;
}
