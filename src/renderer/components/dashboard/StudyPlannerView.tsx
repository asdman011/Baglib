'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, Bell, CalendarDays, ChevronDown, Circle, Lightbulb, List, ListChecks, Menu, MoreHorizontal, PictureInPicture2, Plus, Printer, Copy, Repeat, Star, StickyNote, Sun, X } from 'lucide-react';
import { FeedbackSkeleton } from '../ui/FeedbackSkeleton';
import { useWorkspace } from '../context/WorkspaceContext';
import { matchesStudyQuery } from '../../../shared/study-notes';
import { navigateStudyReference, openStudyNote } from '../../utils/study-navigation';
import { taskCountLabel } from '../../utils/task-count';
import { addCivilDays, civilDate, currentOccurrence, inferTaskSubject, isInMyDay, plannerReferenceTarget, plannerSuggestions, sortPlannerTasks, DEFAULT_TASK_LIST, PLANNER_SORTS, PLANNER_THEMES, type PlannerSort, type StudyTask, type StudyTaskInput, type TaskList } from '../../../shared/study-planner';
import type { TranslationKey } from '../../translations';
import { PLANNER_THEME_STYLES } from './planner-themes';
import { PlannerCalendar } from './PlannerCalendar';
import { PlannerScheduleFields } from './PlannerScheduleFields';
import { PlannerTaskDetails, announcePlannerChange } from './PlannerTaskDetails';

const control = 'rounded-lg border border-subtle bg-surface p-2 text-sm text-main min-w-0 max-w-full';
const GROUPS_KEY = 'planner.groups.v1';
// KEY-469: each list's "Sort by" choice, keyed by list id (or all/today/important).
const SORT_SETTINGS_KEY = 'planner.sort.v1';
const SORT_LABELS: Record<PlannerSort, TranslationKey> = { manual: 'plannerSortManual', importance: 'plannerSortImportance', due: 'plannerSortDue', alpha: 'plannerSortAlpha', created: 'plannerSortCreated' };
// KEY-474: below these widths of the Planner itself, the lists collapse to a rail (as Microsoft To Do's sidebar
// does when its window narrows), and the edit pane floats over the list's inline-end edge instead of squeezing it.
const COMPACT_LISTS_BELOW = 760;
const COMPACT_LISTS_WITH_DETAILS_BELOW = 1000;
const FLOAT_DETAILS_BELOW = 640;
const emptyTask = (listId = DEFAULT_TASK_LIST): StudyTaskInput => ({ title: '', description: '', status: 'open', startDate: null, dueDate: civilDate(new Date()), priority: 0, sortOrder: 0, references: [], listId, subject: '', reminderAt: null, recurrence: null });
type Management = { kind: 'list' | 'group'; original?: string; id?: string; name: string; icon: string; groupName: string; sortOrder: number };

export function StudyPlannerView({ adjustment = 0 }: { adjustment?: number }) {
  const { t, lang, dir, books, openBookForReading } = useWorkspace();
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [lists, setLists] = useState<TaskList[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [active, setActive] = useState('all');
  // KEY-469: per-list sort, list menu, My Day suggestions and logged study time.
  const [sorts, setSorts] = useState<Record<string, PlannerSort>>({});
  const [listMenu, setListMenu] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [studied, setStudied] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('');
  const [draft, setDraft] = useState<StudyTaskInput>(() => emptyTask());
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const [details, setDetails] = useState<StudyTask | null>(null);
  const [management, setManagement] = useState<Management | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [hijri, setHijri] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const quickInput = useRef<HTMLInputElement>(null);
  const descriptionInput = useRef<HTMLTextAreaElement>(null);
  const calendarDialog = useRef<HTMLDialogElement>(null);
  const managementDialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);
  // KEY-474: the Planner's own width drives the lists' wide or compact state.
  const sectionRef = useRef<HTMLElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [listsHidden, setListsHidden] = useState(false);
  const [flyout, setFlyout] = useState(false);
  useEffect(() => {
    const element = sectionRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const narrow = width !== null && width < (details ? COMPACT_LISTS_WITH_DETAILS_BELOW : COMPACT_LISTS_BELOW);
  const compact = narrow || listsHidden;
  const floatDetails = width !== null && width < FLOAT_DETAILS_BELOW;
  useEffect(() => { setFlyout(false); }, [active, narrow]);
  const reload = useCallback(async () => {
    const api = window.electronAPI?.planner;
    if (!api) throw new Error('missing-api');
    const [rows, taskLists] = await Promise.all([api.list(), api.lists()]);
    setTasks(rows); setLists(taskLists);
    void api.timeTotals?.().then(setStudied).catch(() => undefined);
    return rows;
  }, []);
  useEffect(() => {
    let alive = true;
    void Promise.resolve().then(reload).then(async () => {
      const names = await window.electronAPI.settings.get(GROUPS_KEY);
      if (alive && Array.isArray(names)) setGroups(names.filter((name): name is string => typeof name === 'string'));
      const savedSorts = await window.electronAPI.settings.get(SORT_SETTINGS_KEY);
      if (alive && savedSorts && typeof savedSorts === 'object') setSorts(Object.fromEntries(Object.entries(savedSorts as Record<string, string>).filter(([, value]) => (PLANNER_SORTS as readonly string[]).includes(value))) as Record<string, PlannerSort>);
    }).catch(() => { if (alive) setError(true); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [reload]);
  useEffect(() => {
    if (calendarOpen) calendarDialog.current?.showModal();
    else calendarDialog.current?.close();
  }, [calendarOpen]);
  useEffect(() => {
    if (management) managementDialog.current?.showModal();
    else managementDialog.current?.close();
  }, [management]);
  const edit = useCallback((task: StudyTask) => setDetails(task), []);
  useEffect(() => {
    const newTask = () => { setDraft(emptyTask(lists.some(list => list.id === active) ? active : DEFAULT_TASK_LIST)); setDescriptionOpen(false); quickInput.current?.focus(); };
    const openTask = async () => {
      const id = sessionStorage.getItem('baglib.planner.open-task');
      if (!id) return;
      sessionStorage.removeItem('baglib.planner.open-task');
      try {
        const task = (await reload()).find(item => item.id === id);
        if (task) { setActive('all'); setSearch(''); setSubject(''); edit(task); } else setError(true);
      } catch { setError(true); }
    };
    void openTask();
    window.addEventListener('baglib:new-task', newTask);
    window.addEventListener('baglib:open-task', openTask);
    return () => { window.removeEventListener('baglib:new-task', newTask); window.removeEventListener('baglib:open-task', openTask); };
  }, [active, lists, edit, reload]);
  const perform = async (operation: () => Promise<unknown>) => {
    if (saving.current) return;
    saving.current = true; setBusy(true); setError(false);
    try { await operation(); await reload(); announcePlannerChange(); } catch { setError(true); }
    finally { saving.current = false; setBusy(false); }
  };
  const subjects = useMemo(() => [...new Set([...tasks.map(task => task.subject || ''), ...books.flatMap(book => book.categories || [])].filter(Boolean))], [tasks, books]);
  const today = civilDate(new Date());
  const scoped = tasks.filter(task => matchesStudyQuery(`${task.title} ${task.description} ${task.subject || ''}`, search)
    && (!subject || task.subject === subject)
    && (active === 'all' || active === 'today' && isInMyDay(task, today) || active === 'important' && !!task.important || task.listId === active));
  const sort = sorts[active] ?? 'manual';
  const visible = sortPlannerTasks(scoped, sort, lang);
  // KEY-469 "Clean up incomplete tasks": repeating tasks left open past their due date in this view.
  const stale = visible.filter(task => currentOccurrence(task, today));
  const suggestions = active === 'today' ? plannerSuggestions(tasks, today) : [];
  const chooseSort = async (next: PlannerSort) => { const value = { ...sorts, [active]: next }; setSorts(value); setListMenu(false); await window.electronAPI.settings.set(SORT_SETTINGS_KEY, value).catch(() => undefined); };
  const skipToCurrent = () => perform(async () => {
    for (const task of stale) {
      const due = currentOccurrence(task, today);
      if (due) await window.electronAPI.planner.save({ ...task, dueDate: due, startDate: task.startDate && task.startDate > due ? null : task.startDate, expectedUpdatedAt: task.updatedAt });
    }
  });
  const toggleImportant = (task: StudyTask) => perform(async () => { const saved = await window.electronAPI.planner.save({ ...task, important: !task.important, expectedUpdatedAt: task.updatedAt }); if (details?.id === saved.id) edit(saved); });
  const addToMyDay = (task: StudyTask) => perform(() => window.electronAPI.planner.save({ ...task, myDay: today, expectedUpdatedAt: task.updatedAt }));
  const listAsText = () => visible.map(task => `${task.status === 'completed' ? '☑' : '☐'} ${task.important ? '★ ' : ''}${task.title}${task.dueDate ? ` — ${task.dueDate}` : ''}`).join('\n');
  const printList = () => {
    // A small printable page of this list, printed from a hidden frame.
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;inset:auto;width:0;height:0;border:0';
    document.body.appendChild(frame);
    const doc = frame.contentDocument!;
    const escape = (text: string) => text.replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]!));
    doc.open();
    doc.write(`<!doctype html><html dir="${dir}" lang="${lang}"><head><meta charset="utf-8"><title>${escape(heading)}</title><style>body{font-family:system-ui,'Segoe UI',Tahoma,sans-serif;padding:24px}li{margin:6px 0}</style></head><body><h1>${escape(heading)}</h1><ul style="list-style:none;padding:0">${visible.map(task => `<li>${task.status === 'completed' ? '☑' : '☐'} ${escape(task.title)}${task.dueDate ? ` <small>(${task.dueDate})</small>` : ''}</li>`).join('')}</ul></body></html>`);
    doc.close();
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 1000);
    setListMenu(false);
  };
  const groupNames = [...new Set([...groups, ...lists.map(list => list.groupName).filter((name): name is string => !!name)])];
  const selectedList = lists.find(list => list.id === active);
  const listName = (list: TaskList) => list.id === DEFAULT_TASK_LIST && list.name === 'Tasks' ? t('plannerTasks') : list.name;
  const heading = active === 'all' ? t('plannerAll') : active === 'today' ? t('plannerMyDay') : active === 'important' ? t('plannerImportant') : selectedList ? listName(selectedList) : t('plannerTasks');
  const theme = selectedList?.theme ? PLANNER_THEME_STYLES[selectedList.theme as keyof typeof PLANNER_THEME_STYLES] : undefined;
  const chooseTheme = (value: string | null) => { if (!selectedList) return; setListMenu(false); void perform(() => window.electronAPI.planner.saveList({ ...selectedList, theme: value, expectedUpdatedAt: selectedList.updatedAt })); };
  const dateLabel = new Intl.DateTimeFormat(lang, { calendar: hijri ? 'islamic-umalqura' : 'gregory', dateStyle: 'full' }).format(hijri ? addCivilDays(new Date(), adjustment) : new Date());
  const saveQuick = () => perform(async () => {
    await window.electronAPI.planner.save(draft);
    setDraft(emptyTask(draft.listId)); setDescriptionOpen(false); quickInput.current?.focus();
  });
  const persistGroups = async (names: string[]) => { await window.electronAPI.settings.set(GROUPS_KEY, names); setGroups(names); };
  const saveManagement = () => perform(async () => {
    if (!management) return;
    const name = management.name.trim();
    if (management.kind === 'group') {
      if (management.original) await window.electronAPI.planner.renameGroup(management.original, name);
      const next = groups.filter(value => value !== management.original && value !== name);
      next.splice(Math.max(0, management.sortOrder), 0, name);
      await persistGroups(next);
    } else {
      const previous = lists.find(list => list.id === management.id);
      await window.electronAPI.planner.saveList({ name, icon: management.icon || null, groupName: management.groupName || null, sortOrder: management.sortOrder, ...(previous ? { id: previous.id, expectedUpdatedAt: previous.updatedAt } : {}) });
    }
    setManagement(null);
  });
  const deleteManagement = () => {
    if (!management || !window.confirm(t(management.kind === 'group' ? 'plannerDeleteGroupConfirm' : 'plannerDeleteListConfirm'))) return;
    void perform(async () => {
      if (management.kind === 'group') {
        await window.electronAPI.planner.renameGroup(management.original!, null);
        await persistGroups(groups.filter(name => name !== management.original));
      } else {
        const list = lists.find(item => item.id === management.id)!;
        await window.electronAPI.planner.removeList(list.id, list.updatedAt);
        if (active === list.id) setActive(DEFAULT_TASK_LIST);
        setDetails(null);
      }
      setManagement(null);
    });
  };
  const openReference = async (target: string) => {
    try { await navigateStudyReference(target, books, openBookForReading, (id, anchor) => openStudyNote({ id, anchor })); }
    catch { setError(true); }
  };
  const listButton = (list: TaskList) => <button key={list.id} data-planner-list-id={list.id} aria-pressed={active === list.id} className={`w-full text-start px-3 py-2 rounded-lg flex gap-2 items-start ${active === list.id ? 'bg-pale-sky-500/15 text-pale-sky-500' : 'hover:bg-surface-hover'}`} onClick={() => { setActive(list.id); setDraft(previous => ({ ...previous, listId: list.id })); }}><span aria-hidden="true">{list.icon || <List size={16} />}</span><span className="break-words min-w-0 flex-1" dir="auto">{listName(list)}</span><span className="text-xs text-muted">{new Intl.NumberFormat(lang).format(tasks.filter(task => task.listId === list.id && task.status === 'open').length)}</span></button>;
  const countOf = (value: number) => new Intl.NumberFormat(lang).format(value);
  const railButton = (key: string, label: string, pressed: boolean, icon: ReactNode, onClick: () => void) =>
    <button key={key} type="button" data-planner-rail-item={key} aria-label={label} title={label} aria-pressed={pressed} onClick={onClick} className={`grid size-9 place-items-center rounded-lg ${pressed ? 'bg-pale-sky-500/15 text-pale-sky-500' : 'text-muted hover:bg-surface-hover hover:text-main'}`}>{icon}</button>;
  // KEY-474: one fixed-height row, so the lists and the edit pane stay at the sides and only the tasks scroll.
  return <section ref={sectionRef} data-study-planner data-planner-lists={compact ? (flyout ? 'flyout' : 'compact') : 'wide'} dir={dir} className="relative flex flex-1 min-h-0 min-w-0 overflow-hidden text-main">
      {compact && <nav data-planner-rail aria-label={t('plannerTasks')} className="shrink-0 w-14 flex flex-col items-center gap-1 overflow-y-auto border-e border-subtle bg-surface py-2">
        <button type="button" data-planner-lists-toggle aria-expanded={flyout} aria-label={t('plannerShowLists')} title={t('plannerShowLists')} onClick={() => { if (narrow) setFlyout(value => !value); else setListsHidden(false); }} className="grid size-9 place-items-center rounded-lg hover:bg-surface-hover"><Menu size={18} /></button>
        {railButton('today', t('plannerMyDay'), active === 'today', <Sun size={16} />, () => setActive('today'))}
        {railButton('important', t('plannerImportant'), active === 'important', <Star size={16} />, () => setActive('important'))}
        {railButton('all', t('plannerAll'), active === 'all', <List size={16} />, () => setActive('all'))}
        <div className="my-1 w-6 border-t border-subtle" />
        {lists.map(list => railButton(list.id, listName(list), active === list.id, <span aria-hidden="true" className="text-sm">{list.icon || <List size={16} />}</span>, () => { setActive(list.id); setDraft(previous => ({ ...previous, listId: list.id })); }))}
      </nav>}
      {flyout && <div data-planner-flyout-backdrop aria-hidden="true" className="absolute inset-0 z-30 bg-black/20" onClick={() => setFlyout(false)} />}
      {(!compact || flyout) && <aside data-planner-start className={`${flyout ? 'absolute inset-y-0 [inset-inline-start:0] z-40 w-64 shadow-xl' : 'shrink-0 w-60'} min-w-0 overflow-y-auto border-e border-subtle bg-surface p-2 space-y-1`}>
        <button type="button" data-planner-lists-toggle aria-expanded={true} aria-label={t('plannerHideLists')} title={t('plannerHideLists')} onClick={() => { if (flyout) setFlyout(false); else setListsHidden(true); }} className="grid size-9 place-items-center rounded-lg hover:bg-surface-hover"><Menu size={18} /></button>
        <label className="block text-sm p-1">{t('plannerSearch')}<input type="search" className={`${control} block w-full mt-1`} value={search} onChange={event => setSearch(event.target.value)} /></label>
        <button data-planner-my-day className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm hover:bg-surface-hover" aria-pressed={active === 'today'} onClick={() => setActive('today')}><Sun size={16} /><span className="flex-1">{t('plannerMyDay')}</span><span className="text-xs text-muted">{new Intl.NumberFormat(lang).format(tasks.filter(task => isInMyDay(task, today) && task.status === 'open').length)}</span></button>
        <button data-planner-important className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm hover:bg-surface-hover" aria-pressed={active === 'important'} onClick={() => setActive('important')}><Star size={16} /><span className="flex-1">{t('plannerImportant')}</span><span className="text-xs text-muted">{new Intl.NumberFormat(lang).format(tasks.filter(task => task.important && task.status === 'open').length)}</span></button>
        <button data-planner-all className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm hover:bg-surface-hover" aria-pressed={active === 'all'} onClick={() => setActive('all')}><List size={16} /><span className="flex-1">{t('plannerAll')}</span><span className="text-xs text-muted" aria-label={taskCountLabel(tasks.filter(task => task.status === 'open').length, lang, t)}>{new Intl.NumberFormat(lang).format(tasks.filter(task => task.status === 'open').length)}</span></button>
        {lists.filter(list => !list.groupName).map(listButton)}
        {groupNames.map(group => <div key={group} className="border-t border-subtle pt-1">
          <div className="flex items-start gap-1"><button aria-expanded={!collapsed.includes(group)} className="flex-1 min-w-0 text-start p-2 flex gap-1 items-center" onClick={() => setCollapsed(previous => previous.includes(group) ? previous.filter(name => name !== group) : [...previous, group])}><ChevronDown size={14} className={`shrink-0 ${collapsed.includes(group) ? '-rotate-90 rtl:rotate-90' : ''}`} /><span dir="auto" className="break-words">{group}</span></button><button data-planner-group-edit={group} aria-label={t('plannerEditGroup')} className="p-2" onClick={() => setManagement({ kind: 'group', original: group, name: group, icon: '', groupName: '', sortOrder: groupNames.indexOf(group) })}><MoreHorizontal size={14} /></button></div>
          {!collapsed.includes(group) && lists.filter(list => list.groupName === group).map(listButton)}
        </div>)}
        <label className="block text-sm p-1">{t('plannerSubject')}<select data-planner-subject-filter className={`${control} block w-full mt-1`} value={subject} onChange={event => setSubject(event.target.value)}><option value="">{t('plannerAllSubjects')}</option>{subjects.map(name => <option key={name}>{name}</option>)}</select></label>
        {selectedList && <button data-planner-edit-list className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm hover:bg-surface-hover" onClick={() => setManagement({ kind: 'list', id: selectedList.id, name: selectedList.name, icon: selectedList.icon || '', groupName: selectedList.groupName || '', sortOrder: selectedList.sortOrder })}>{t('plannerEditList')}</button>}
        <button data-planner-new-list className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm hover:bg-surface-hover" onClick={() => setManagement({ kind: 'list', name: '', icon: '', groupName: '', sortOrder: lists.length })}><Plus size={14} className="inline" /> {t('plannerNewList')}</button>
        <button data-planner-new-group className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm hover:bg-surface-hover" onClick={() => setManagement({ kind: 'group', name: '', icon: '', groupName: '', sortOrder: groupNames.length })}>{t('plannerNewGroup')}</button>
      </aside>}
      <main data-planner-centre className="flex-1 min-w-0 overflow-y-auto flex flex-col gap-3 p-3 sm:p-5">
        {error && <div role="alert" className="p-3 border border-red-500 rounded-lg">{t('plannerError')} <button className="underline" onClick={() => void perform(reload)}>{t('plannerReload')}</button></div>}
        {loading && <FeedbackSkeleton />}
        {tasks.length >= 5000 && <p role="status">{t('plannerLimit')}</p>}
        <header data-planner-header data-planner-theme={selectedList?.theme || undefined} className={`flex items-start justify-between gap-2 rounded-xl ${theme ? `${theme.className} p-4` : ''}`} style={theme?.style}><div className="min-w-0"><h1 className="text-xl font-bold break-words" dir="auto">{heading}</h1><p className="text-sm leading-relaxed text-muted">{dateLabel}</p><button type="button" data-planner-hijri aria-pressed={hijri} className={`mt-1 rounded-full border px-2 py-0.5 text-xs ${hijri ? 'border-pale-sky-500 bg-pale-sky-500/10' : 'border-subtle text-muted'}`} onClick={() => setHijri(value => !value)}>{t('plannerHijri')}</button></div><div className="flex items-center gap-1 shrink-0">
          {active === 'today' && <button type="button" data-planner-suggestions-open aria-expanded={suggestionsOpen} className={control} aria-label={t('plannerSuggestions')} title={t('plannerSuggestions')} onClick={() => setSuggestionsOpen(value => !value)}><Lightbulb size={18} /></button>}
          <button type="button" data-planner-mini-open className={control} aria-label={t('plannerMiniWindow')} title={t('plannerMiniWindow')} onClick={() => void window.electronAPI.planner.toggleMiniWindow?.()}><PictureInPicture2 size={18} /></button>
          <button data-planner-calendar-open className={control} aria-label={t('plannerCalendar')} onClick={() => setCalendarOpen(true)}><CalendarDays size={18} /></button>
          <div className="relative">
            <button type="button" data-planner-list-menu aria-haspopup="menu" aria-expanded={listMenu} className={control} aria-label={t('plannerListOptions')} title={t('plannerListOptions')} onClick={() => setListMenu(value => !value)}><MoreHorizontal size={18} /></button>
            {listMenu && <div role="menu" data-planner-list-menu-panel className="absolute z-50 top-full mt-1 [inset-inline-end:0] w-64 rounded-xl border border-subtle bg-surface p-2 shadow-xl text-sm space-y-1">
              {selectedList && <button type="button" role="menuitem" className="block w-full text-start rounded px-2 py-1.5 hover:bg-canvas" onClick={() => { setListMenu(false); setManagement({ kind: 'list', id: selectedList.id, name: selectedList.name, icon: selectedList.icon || '', groupName: selectedList.groupName || '', sortOrder: selectedList.sortOrder }); }}>{t('plannerRenameList')}</button>}
              <p className="px-2 pt-1 text-xs text-muted">{t('plannerSortBy')}</p>
              {PLANNER_SORTS.map(value => <button type="button" role="menuitemradio" aria-checked={sort === value} key={value} data-planner-sort={value} className="block w-full text-start rounded px-2 py-1 hover:bg-canvas" onClick={() => void chooseSort(value)}>{sort === value ? '✓ ' : ''}{t(SORT_LABELS[value])}</button>)}
              {selectedList && <><p className="px-2 pt-1 text-xs text-muted">{t('plannerTheme')}</p>
                <div className="grid grid-cols-5 gap-1.5 px-2 pb-1">
                  <button type="button" data-planner-theme-option="none" aria-label={t('plannerThemeNone')} title={t('plannerThemeNone')} aria-pressed={!selectedList.theme} onClick={() => chooseTheme(null)} className={`h-8 rounded-md border bg-surface ${!selectedList.theme ? 'ring-2 ring-pale-sky-500' : 'border-subtle'}`} />
                  {PLANNER_THEMES.map(value => <button type="button" key={value} data-planner-theme-option={value} aria-label={value} title={value} aria-pressed={selectedList.theme === value} onClick={() => chooseTheme(value)} className={`h-8 rounded-md ${PLANNER_THEME_STYLES[value].className} ${selectedList.theme === value ? 'ring-2 ring-pale-sky-500' : ''}`} style={PLANNER_THEME_STYLES[value].style} />)}
                </div></>}
              <div className="border-t border-subtle pt-1" />
              <button type="button" role="menuitem" data-planner-print className="flex w-full items-center gap-2 text-start rounded px-2 py-1.5 hover:bg-canvas" onClick={printList}><Printer size={14} />{t('plannerPrintList')}</button>
              <button type="button" role="menuitem" data-planner-copy className="flex w-full items-center gap-2 text-start rounded px-2 py-1.5 hover:bg-canvas" onClick={() => { void navigator.clipboard?.writeText(listAsText()); setListMenu(false); }}><Copy size={14} />{t('plannerCopyList')}</button>
            </div>}
          </div>
        </div></header>
        {suggestionsOpen && active === 'today' && <section data-planner-suggestions aria-label={t('plannerSuggestions')} className="rounded-xl border border-subtle bg-surface p-3 space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Lightbulb size={15} />{t('plannerSuggestions')}</h2>
          {!suggestions.length && <p className="text-xs text-muted">{t('plannerNoSuggestions')}</p>}
          {suggestions.map(task => <div key={task.id} data-planner-suggestion={task.id} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate" dir="auto">{task.title}</span>
            {task.dueDate && <time className={`text-xs ${task.dueDate < today ? 'text-red-500' : 'text-muted'}`} dateTime={task.dueDate}>{new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(task.dueDate + 'T12:00:00'))}</time>}
            <button type="button" aria-label={t('plannerAddToMyDay')} title={t('plannerAddToMyDay')} onClick={() => void addToMyDay(task)} className="p-1 rounded hover:bg-canvas"><Plus size={14} /></button>
          </div>)}
        </section>}
        <div className="space-y-2 flex-1 min-w-0">
          {!visible.length && !loading && <div className="p-4 space-y-2"><p>{t('plannerEmpty')}</p><button className={control} onClick={() => { setSearch(''); setSubject(''); quickInput.current?.focus(); }}>{t(search || subject ? 'clearAllFilters' : 'plannerNew')}</button></div>}
          {visible.map((task, index) => <article key={task.id} data-planner-task data-task-id={task.id} className={`group flex items-center gap-3 rounded-lg border bg-surface px-3 py-2 ${details?.id === task.id ? 'border-pale-sky-500' : 'border-subtle'}`}>
            <input type="checkbox" aria-label={t('plannerCompleted')} className="size-5 appearance-none rounded-full border-2 border-subtle checked:bg-pale-sky-500 checked:border-pale-sky-500 focus-visible:outline-2 shrink-0" disabled={busy} checked={task.status === 'completed'} onChange={() => void perform(async () => { const saved = await window.electronAPI.planner.save({ ...task, status: task.status === 'completed' ? 'open' : 'completed', expectedUpdatedAt: task.updatedAt }); if (details?.id === saved.id) edit(saved); })} />
            <div className="min-w-0 flex-1">
              <button data-planner-edit className={`block w-full text-start break-words leading-relaxed ${task.status === 'completed' ? 'line-through text-muted' : ''}`} dir="auto" onClick={() => edit(task)}>{task.title}</button>
              {(task.dueDate || task.recurrence || task.reminderAt || task.subject || task.description || task.references.length > 0 || task.myDay === today || (task.steps?.length ?? 0) > 0) && <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted items-center leading-relaxed">{task.dueDate && <time dateTime={task.dueDate} className={task.status !== 'completed' && task.dueDate < civilDate(new Date()) ? 'text-red-500' : ''}>{new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(task.dueDate + 'T12:00:00'))}</time>}{task.myDay === today && <Sun size={12} aria-label={t('plannerMyDay')} />}{task.steps && task.steps.length > 0 && <span className="inline-flex items-center gap-0.5"><ListChecks size={12} aria-hidden />{t('plannerStepsCount', { done: new Intl.NumberFormat(lang).format(task.steps.filter(step => step.done).length), total: new Intl.NumberFormat(lang).format(task.steps.length) })}</span>}{task.recurrence && <Repeat size={12} aria-label={t('plannerRepeat')} />}{task.reminderAt && <Bell size={12} aria-label={t('plannerReminder')} />}{task.subject && <span dir="auto">{task.subject}</span>}{task.description && <StickyNote size={12} aria-label={t('plannerDescription')} />}{task.references.map((reference, position) => <button key={`${reference.target}-${position}`} className="underline break-all" dir="auto" onClick={() => void openReference(plannerReferenceTarget(reference))}>{reference.label}{reference.scope === 'surah' && ` (${t('plannerWholeSurah')})`}</button>)}</div>}
            </div>
            <button type="button" data-planner-star aria-pressed={!!task.important} aria-label={t(task.important ? 'plannerUnstar' : 'plannerStar')} title={t(task.important ? 'plannerUnstar' : 'plannerStar')} disabled={busy} onClick={() => void toggleImportant(task)} className="shrink-0 rounded-md p-1 hover:bg-surface-hover"><Star size={16} className={task.important ? 'fill-pale-sky-500 text-pale-sky-500' : 'text-muted'} /></button>
            <button aria-label={t('plannerMoveEarlier')} title={t('plannerMoveEarlier')} disabled={busy || index === 0 || sort !== 'manual'} className="shrink-0 rounded-md p-1 text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-surface-hover disabled:hidden" onClick={() => void perform(() => window.electronAPI.planner.save({ ...task, sortOrder: visible[index - 1].sortOrder - 1, expectedUpdatedAt: task.updatedAt }))}><ArrowUp size={16} /></button>
          </article>)}
        </div>
        <form data-planner-quick-add className="sticky bottom-0 z-10 rounded-xl border border-subtle bg-surface px-2 py-1 shadow-lg space-y-1" onSubmit={event => { event.preventDefault(); void saveQuick(); }}>
          <fieldset disabled={busy || loading} className="space-y-2 min-w-0">
            <div data-planner-quick-row className="flex min-h-12 gap-1 items-center">{draft.title ? <Circle size={18} className="shrink-0" /> : <Plus size={18} className="shrink-0" />}<input ref={quickInput} data-planner-quick-title type="text" required maxLength={300} dir="auto" aria-label={t('plannerTaskTitle')} placeholder={t('plannerAddTask')} className="min-w-0 flex-1 bg-transparent p-2 leading-relaxed outline-none" value={draft.title} onChange={event => setDraft(previous => ({ ...previous, title: event.target.value, subject: inferTaskSubject(event.target.value, subjects) }))} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); if (event.ctrlKey) { setDescriptionOpen(true); requestAnimationFrame(() => descriptionInput.current?.focus()); } else if (draft.title.trim()) void saveQuick(); } }} />{!!draft.title && <PlannerScheduleFields value={draft} lists={lists} onChange={patch => setDraft(previous => ({ ...previous, ...patch }))} />}</div>
            {descriptionOpen && <label className="block text-sm ps-7 border-s-2 border-subtle">{t('plannerDescription')}<textarea ref={descriptionInput} data-planner-quick-description dir="auto" maxLength={20000} rows={2} className={`${control} block w-full mt-1`} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (draft.title.trim()) void saveQuick(); } }} /></label>}
            {!!draft.title && <><p className="text-xs text-muted leading-relaxed">{t('plannerQuickHint')}{draft.subject && <span dir="auto"> · {draft.subject}</span>}</p></>}
          </fieldset>
        </form>
      </main>
      {details && <div data-planner-details-pane data-floating={floatDetails ? 'true' : undefined} className={`${floatDetails ? 'absolute inset-y-0 [inset-inline-end:0] z-30 w-[min(20rem,100%)] shadow-xl' : 'shrink-0 w-80'} min-w-0 overflow-y-auto border-s border-subtle bg-surface`}>
        <PlannerTaskDetails key={`${details.id}:${details.updatedAt}`} task={details} lists={lists} subjects={subjects} studiedSeconds={studied[details.id]} className="border-0 rounded-none"
          staleCount={stale.length} onSkipAll={async () => { await skipToCurrent(); const fresh = (await reload()).find(task => task.id === details.id); if (fresh) setDetails(fresh); }}
          onSaved={async saved => { await reload(); setDetails(saved); }}
          onDeleted={async () => { setDetails(null); await reload(); }}
          onClose={() => setDetails(null)} />
      </div>}
    <dialog ref={calendarDialog} data-planner-calendar-dialog dir={dir} onCancel={() => setCalendarOpen(false)} onClose={event => { if (!event.currentTarget.open) setCalendarOpen(false); }} className="m-auto w-[min(64rem,calc(100vw-1rem))] max-h-[90vh] overflow-auto rounded-xl border border-subtle bg-surface p-3 text-main backdrop:bg-black/50">
      <div className="flex justify-between items-center mb-3"><h2 className="font-bold">{t('plannerCalendar')}{subject && <span dir="auto"> · {subject}</span>}</h2><button data-planner-calendar-close className={control} aria-label={t('plannerClose')} onClick={() => setCalendarOpen(false)}><X size={18} /></button></div>
      {calendarOpen && <PlannerCalendar tasks={scoped} adjustment={adjustment} onSelectTask={task => { edit(task); setCalendarOpen(false); }} onPickDate={date => { setDraft(previous => ({ ...previous, dueDate: date })); setCalendarOpen(false); quickInput.current?.focus(); }} />}
    </dialog>
    <dialog ref={managementDialog} dir={dir} onCancel={() => setManagement(null)} className="m-auto w-[min(26rem,calc(100vw-1rem))] max-h-[90vh] overflow-auto rounded-xl border border-subtle bg-surface p-4 text-main backdrop:bg-black/50">
      {management && <form data-planner-management onSubmit={event => { event.preventDefault(); void saveManagement(); }} className="space-y-3">
        <h2 className="font-bold">{t(management.kind === 'group' ? 'plannerEditGroup' : 'plannerEditList')}</h2>
        <label className="block">{t('plannerName')}<input data-planner-management-name autoFocus required maxLength={100} dir="auto" className={`${control} block w-full`} value={management.name} onChange={event => setManagement({ ...management, name: event.target.value })} /></label>
        {management.kind === 'list' && <><label className="block">{t('plannerIcon')}<input maxLength={100} dir="auto" className={`${control} block w-full`} value={management.icon} onChange={event => setManagement({ ...management, icon: event.target.value })} /></label><label className="block">{t('plannerGroup')}<select data-planner-management-group className={`${control} block w-full`} value={management.groupName} onChange={event => setManagement({ ...management, groupName: event.target.value })}><option value="">{t('plannerNoGroup')}</option>{groupNames.map(name => <option key={name}>{name}</option>)}</select></label></>}
        <label className="block">{t('plannerOrder')}<input data-planner-management-order type="number" step={1} min={0} required className={`${control} block w-full`} value={management.sortOrder} onChange={event => setManagement({ ...management, sortOrder: Number(event.target.value) })} /></label>
        <div className="flex flex-wrap gap-2"><button data-planner-management-save disabled={busy} className={control}>{t('plannerSave')}</button><button type="button" className={control} onClick={() => setManagement(null)}>{t('plannerClose')}</button>{(management.original || management.id && management.id !== DEFAULT_TASK_LIST) && <button data-planner-management-delete type="button" disabled={busy} className={`${control} text-red-500`} onClick={deleteManagement}>{t('plannerDelete')}</button>}</div>
      </form>}
    </dialog>
  </section>;
}
