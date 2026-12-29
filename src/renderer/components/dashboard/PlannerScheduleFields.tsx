import { useEffect, useRef, useState } from 'react';
import { Bell, CalendarDays, ChevronDown, List, Repeat, X, type LucideIcon } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { addCivilDays, civilDate, localDateTime, DEFAULT_TASK_LIST, type StudyTaskInput, type TaskList, type TaskRecurrence } from '../../../shared/study-planner';
import { formatTaskDueDate, formatTaskRecurrence, formatTaskReminderTime } from './planner-helpers';
const control = 'rounded-lg border border-subtle bg-surface p-2 text-sm text-main min-w-0 max-w-full';
type SchedulePart = 'list' | 'due' | 'reminder' | 'repeat';
/** The To Do-style list, due, reminder and repeat menus. The details pane shows only list and repeat (its due date and reminder have their own fields) and opens its menus downwards. */
export function PlannerScheduleFields({ value, onChange, lists, parts = ['list', 'due', 'reminder', 'repeat'], placement = 'up', showDueTodayInMyDay = true, onPicked, rows = false, completed = false }: { value: StudyTaskInput; onChange: (patch: Partial<StudyTaskInput>) => void; lists: TaskList[]; parts?: SchedulePart[]; placement?: 'up' | 'down'; showDueTodayInMyDay?: boolean; onPicked?: () => void; /** The details pane: every choice in a row with its name and its answer (KEY-956, TSK-03). */ rows?: boolean; completed?: boolean }) {
  const { t, lang } = useThemeLanguage();
  const root = useRef<HTMLDivElement>(null);
  const [pickDue, setPickDue] = useState(false);
  const [pickReminder, setPickReminder] = useState(false);
  const close = () => root.current?.querySelectorAll('details[open]').forEach(element => element.removeAttribute('open'));
  const positionOpenMenu = () => {
    const openDetails = root.current?.querySelector('details[open]');
    const summary = openDetails?.querySelector('summary') as HTMLElement | null;
    const panel = summary?.nextElementSibling as HTMLElement | null;
    if (!openDetails || !summary || !panel) return;
    const rect = summary.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 8;
    const rtl = getComputedStyle(summary).direction === 'rtl';
    panel.style.position = 'fixed';
    panel.style.zIndex = '60';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
    panel.style.maxHeight = '320px';
    const menuWidth = Math.min(panel.offsetWidth || 256, vw - margin * 2);
    const naturalHeight = Math.min(panel.scrollHeight || 240, 320);
    const spaceBelow = vh - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const openBelow = placement === 'down' ? spaceBelow >= naturalHeight || spaceBelow >= spaceAbove : !(spaceAbove >= naturalHeight || spaceAbove >= spaceBelow);
    const maxHeight = Math.max(80, Math.min(320, openBelow ? spaceBelow : spaceAbove));
    const actualHeight = Math.min(naturalHeight, maxHeight);
    const rawLeft = rtl ? rect.left : rect.right - menuWidth;
    const left = Math.max(margin, Math.min(rawLeft, vw - menuWidth - margin));
    const top = openBelow ? Math.min(rect.bottom + gap, vh - margin - actualHeight) : Math.max(margin, rect.top - gap - actualHeight);
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
    panel.style.maxHeight = `${Math.round(maxHeight)}px`;
  };
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !root.current?.querySelector('details[open]')) return;
      const summary = root.current.querySelector('details[open] summary') as HTMLElement;
      close(); summary?.focus(); event.stopPropagation();
    };
    const reposition = () => positionOpenMenu();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [placement]);
  const toggle = (event: React.SyntheticEvent<HTMLDetailsElement>) => {
    if (event.currentTarget.open) {
      document.querySelectorAll('[data-planner-schedule] details[open]').forEach(element => { if (element !== event.currentTarget) element.removeAttribute('open'); });
      requestAnimationFrame(positionOpenMenu);
    }
  };
  const menu = 'fixed w-64 max-w-[calc(100vw-1rem)] max-h-80 overflow-auto rounded-xl border border-subtle bg-surface p-2 text-sm text-main shadow-xl z-[60]';
  const item = 'flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-start leading-relaxed hover:bg-surface-hover';
  const trigger = 'flex cursor-pointer list-none items-center gap-1 rounded-md p-1.5 text-muted hover:bg-surface-hover [&::-webkit-details-marker]:hidden';
  const listName = (list: TaskList) => list.id === DEFAULT_TASK_LIST && list.name === 'Tasks' ? t('plannerTasks') : list.name;
  const selected = lists.find(list => list.id === (value.listId || DEFAULT_TASK_LIST));
  const date = (offset: number) => civilDate(addCivilDays(new Date(), offset));
  const weekday = (offset: number) => new Intl.DateTimeFormat(lang, { weekday: 'long' }).format(addCivilDays(new Date(), offset));
  const remind = (offset: number) => {
    const next = addCivilDays(new Date(), offset);
    next.setHours(offset === 0 ? 19 : 9, 0, 0, 0);
    return localDateTime(next);
  };
  const recurrence = value.recurrence;
  const repeatLabels = { daily: 'plannerDaily', weekdays: 'plannerWeekdays', weekly: 'plannerWeekly', monthly: 'plannerMonthly', yearly: 'plannerYearly', custom: 'plannerCustom' } as const;
  const updateRepeat = (patch: Partial<TaskRecurrence>) => onChange({ recurrence: { ...recurrence!, ...patch } });
  const pickDueDate = (nextDue: string | null) => {
    const today = date(0);
    onChange(nextDue === today && showDueTodayInMyDay ? { dueDate: nextDue, myDay: today } : { dueDate: nextDue });
  };
  const setRecurrence = (next: TaskRecurrence | null) => {
    if (!next) { onChange({ recurrence: null }); return; }
    const today = date(0);
    onChange({ recurrence: next, ...(value.dueDate ? {} : { dueDate: today }) });
  };
  const finishPick = () => { close(); onPicked?.(); };
  const now = date(0);
  const day = (iso: string) => formatTaskDueDate(iso, now, 'open', lang, t);
  const due = value.dueDate ? day(value.dueDate) : null;
  const shown: Record<SchedulePart, { icon: LucideIcon; name: string; value: string | null; none: string; clear?: () => void; clearName?: string; late?: boolean }> = {
    list: { icon: List, name: t('plannerList'), value: selected ? `${selected.icon ? selected.icon + ' ' : ''}${listName(selected)}` : t('plannerTasks'), none: '' },
    due: { icon: CalendarDays, name: t('plannerDue'), value: due?.label ?? null, none: t('plannerNone'), late: !completed && !!due?.overdue, clear: () => onChange({ dueDate: null }), clearName: t('plannerClearDue') },
    reminder: { icon: Bell, name: t('plannerReminder'), value: value.reminderAt ? `${day(value.reminderAt.slice(0, 10)).label} · ${formatTaskReminderTime(value.reminderAt, lang)}` : null, none: t('plannerNone'), clear: () => onChange({ reminderAt: null }), clearName: t('plannerNoReminder') },
    repeat: { icon: Repeat, name: t('plannerRepeat'), value: recurrence ? formatTaskRecurrence(recurrence, lang, t) : null, none: t('plannerNever'), clear: () => onChange({ recurrence: null }), clearName: t('plannerNeverRepeat') },
  };
  const answer = (part: SchedulePart) => {
    const { icon: Icon, name, value: said, none, late } = shown[part];
    return <summary {...{ [`data-planner-detail-${part}`]: '' }} className={`flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden ${completed ? 'text-muted' : ''}`}>
      <Icon size={16} aria-hidden className={`shrink-0 ${late ? 'text-danger' : 'text-muted'}`} />
      <span className="w-24 shrink-0 text-muted">{name}</span>
      <span dir="auto" className={`min-w-0 flex-1 break-words text-start ${late ? 'text-danger' : said && !completed ? 'text-main' : 'text-muted'}`}>{said ?? none}</span>
      {!(said && shown[part].clear) && <ChevronDown size={14} aria-hidden className="shrink-0 text-muted" />}
    </summary>;
  };
  const clearing = (part: SchedulePart) => {
    const { value: said, clear, clearName } = shown[part];
    return said && clear ? <button type="button" {...{ [`data-planner-clear-${part}`]: '' }} aria-label={clearName} title={clearName} onClick={clear} className="shrink-0 rounded-md p-1.5 text-muted hover:bg-surface-hover hover:text-main"><X size={14} /></button> : null;
  };
  const listPart = parts.includes('list') && <div className={rows ? 'flex items-center gap-1 pe-2' : 'contents'}><details className={rows ? 'relative min-w-0 flex-1' : 'relative'} onToggle={toggle} data-planner-list-menu>{rows ? answer('list') : <summary className={trigger} aria-label={t('plannerList')} title={t('plannerList')}><List size={16} /><span dir="auto" className="max-w-20 truncate text-xs">{selected ? listName(selected) : t('plannerTasks')}</span></summary>}
      <div className={menu} role="group" aria-label={t('plannerList')}>{lists.map(list => <button key={list.id} type="button" data-planner-list={list.id} aria-pressed={list.id === value.listId} className={item} onClick={() => { onChange({ listId: list.id }); finishPick(); }}><span className="flex gap-2 items-center"><span aria-hidden="true">{list.icon || <List size={16} />}</span><bdi>{listName(list)}</bdi></span></button>)}</div>
    </details></div>;
  return <div ref={root} className={rows ? 'divide-y divide-subtle' : 'flex shrink-0 items-center gap-0.5'} data-planner-schedule>
    {!rows && listPart}
    {parts.includes('due') && <div className={rows ? 'flex items-center gap-1 pe-2' : 'contents'}><details className={rows ? 'relative min-w-0 flex-1' : 'relative'} onToggle={toggle} data-planner-due-menu>{rows ? answer('due') : <summary className={trigger} aria-label={t('plannerDue')} title={t('plannerDue')}><CalendarDays size={16} className={value.dueDate ? 'text-pale-sky-500' : ''} />{value.dueDate && <span className="max-w-16 truncate rounded bg-pale-sky-500/10 px-1 text-xs text-pale-sky-600 dark:text-pale-sky-300">{value.dueDate === date(0) ? t('plannerToday') : value.dueDate === date(1) ? t('plannerTomorrow') : new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric' }).format(new Date(value.dueDate + 'T12:00:00'))}</span>}</summary>}
      <div className={menu}>{[0, 1, 7].map((offset, index) => <button type="button" key={offset} className={item} onClick={() => { pickDueDate(date(offset)); finishPick(); }}><span>{t(index === 0 ? 'plannerToday' : index === 1 ? 'plannerTomorrow' : 'plannerNextWeek')}</span><span className="text-xs text-muted">{weekday(offset)}</span></button>)}
        <div className="border-t border-subtle pt-1"><button type="button" className={item} onClick={() => setPickDue(true)}>{t('plannerPickDate')}</button>{pickDue && <label>{t('plannerPickDate')}<input data-planner-due type="date" min="1900-01-01" max="2200-12-31" className={`${control} block w-full`} value={value.dueDate || ''} onChange={event => { pickDueDate(event.target.value || null); finishPick(); }} /></label>}</div>
      </div>
    </details>{rows && clearing('due')}</div>}
    {parts.includes('reminder') && <div className={rows ? 'flex items-center gap-1 pe-2' : 'contents'}><details className={rows ? 'relative min-w-0 flex-1' : 'relative'} onToggle={toggle} data-planner-reminder-menu>{rows ? answer('reminder') : <summary className={trigger} aria-label={t('plannerReminder')} title={t('plannerReminder')}><Bell size={16} className={value.reminderAt ? 'text-pale-sky-500' : ''} />{value.reminderAt && <span className="max-w-16 truncate rounded bg-pale-sky-500/10 px-1 text-xs text-pale-sky-600 dark:text-pale-sky-300">{new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value.reminderAt))}</span>}</summary>}
      <div className={menu}>{[0, 1, 7].map((offset, index) => <button key={offset} type="button" aria-label={t(index === 0 ? 'plannerLaterToday' : index === 1 ? 'plannerTomorrowNine' : 'plannerNextWeekNine')} className={item} onClick={() => { onChange({ reminderAt: remind(offset) }); finishPick(); }}><span>{t(index === 0 ? 'plannerLaterToday' : index === 1 ? 'plannerTomorrow' : 'plannerNextWeek')}</span><span className="text-xs text-muted">{new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit' }).format(new Date(remind(offset)))}</span></button>)}
        <div className="border-t border-subtle pt-1"><button type="button" className={item} onClick={() => setPickReminder(true)}>{t('plannerPickDateTime')}</button>{pickReminder && <label>{t('plannerPickDateTime')}<input data-planner-reminder type="datetime-local" min="1900-01-01T00:00" max="2200-12-31T23:59" className={`${control} block w-full`} value={value.reminderAt || ''} onChange={event => { onChange({ reminderAt: event.target.value || null }); finishPick(); }} /></label>}</div>
        <button type="button" className="text-start p-1 underline" onClick={() => { onChange({ reminderAt: null }); finishPick(); }}>{t('plannerNoReminder')}</button>
      </div>
    </details>{rows && clearing('reminder')}</div>}
    {parts.includes('repeat') && <div className={rows ? 'flex items-center gap-1 pe-2' : 'contents'}><details className={rows ? 'relative min-w-0 flex-1' : 'relative'} onToggle={toggle} data-planner-repeat-menu>{rows ? answer('repeat') : <summary className={trigger} aria-label={t('plannerRepeat')} title={t('plannerRepeat')}><Repeat size={16} className={recurrence ? 'text-pale-sky-500' : ''} />{recurrence && <span className="max-w-16 truncate rounded bg-pale-sky-500/10 px-1 text-xs text-pale-sky-600 dark:text-pale-sky-300">{t(repeatLabels[recurrence.kind])}</span>}</summary>}
      <div className={menu} role="group" aria-label={t('plannerRepeat')}>
        <button type="button" className={item} onClick={() => { setRecurrence(null); finishPick(); }}>{t('plannerNeverRepeat')}</button>
        {(['daily', 'weekdays', 'weekly', 'monthly', 'yearly', 'custom'] as const).map(kind => <button type="button" key={kind} data-planner-repeat={kind} className={item} aria-pressed={recurrence?.kind === kind} onClick={() => { setRecurrence({ kind, ...(kind === 'custom' ? { interval: 1, unit: 'days' as const } : {}) }); if (kind !== 'custom') finishPick(); }}>{t(repeatLabels[kind])}</button>)}
      {recurrence?.kind === 'custom' && <div className="space-y-2 mt-2">
        <label className="block">{t('plannerEvery')}<input type="number" min={1} max={365} className={`${control} w-20 ms-2`} value={recurrence.interval} onChange={event => updateRepeat({ interval: Number(event.target.value) })} /></label>
        <select aria-label={t('plannerRepeatUnit')} className={control} value={recurrence.unit} onChange={event => updateRepeat({ unit: event.target.value as TaskRecurrence['unit'] })}><option value="days">{t('plannerDays')}</option><option value="weeks">{t('plannerWeeks')}</option><option value="months">{t('plannerMonths')}</option></select>
        {recurrence.unit === 'weeks' && <div className="flex flex-wrap gap-2">{Array.from({ length: 7 }, (_, day) => <label key={day}><input type="checkbox" checked={recurrence.weekdays?.includes(day) ?? false} onChange={event => updateRepeat({ weekdays: event.target.checked ? [...recurrence.weekdays ?? [], day] : recurrence.weekdays?.filter(value => value !== day) })} /> {new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(new Date(2024, 0, 7 + day))}</label>)}</div>}
      </div>}
      </div>
    </details>{rows && clearing('repeat')}</div>}
    {rows && listPart}
  </div>;
}
