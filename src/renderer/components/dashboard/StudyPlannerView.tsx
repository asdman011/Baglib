'use client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Bell, BookOpen, CalendarDays, ChevronDown, ChevronRight, Circle, Copy, FolderPlus, Lightbulb, List, ListChecks, Menu, MoreHorizontal, PanelLeft, PictureInPicture2, Plus, Printer, Repeat, Route, Search, Settings, Star, StickyNote, Sun, Trash2, X } from 'lucide-react';
import { FeedbackSkeleton } from '../ui/FeedbackSkeleton';
import { useToastOptional } from '../ui/Toast';
import { useWorkspace } from '../context/WorkspaceContext';
import { matchesStudyQuery } from '../../../shared/study-notes';
import { navigateStudyReference, openStudyNote, reportMissingLink } from '../../utils/study-navigation';
import { studyLinkWords } from '../../utils/study-link-words';
import { taskCountLabel } from '../../utils/task-count';
import { matchQueryRanges, parsePlannerTitleDate } from '../../../shared/planner-date-parser';
import { DEFAULT_PLANNER_PREFERENCES, DEFAULT_TASK_LIST, PLANNER_PREFS_KEY, PLANNER_THEMES, addCivilDays, civilDate, currentOccurrence, defaultSortDirection, inferTaskSubject, isInMyDay, nextTaskDate, parsePlannerPreferences, parsePlannerSortConfig, plannerReferenceTarget, sortPlannerTasks, type PlannerPreferences, type PlannerSort, type PlannerSortConfig, type StudyTask, type StudyTaskInput, type TaskList, type TaskStep } from '../../../shared/study-planner';
import type { TranslationKey } from '../../translations';
import { PLANNER_THEME_STYLES } from './planner-themes';
import { openSettingsWindow } from '../../utils/settings-navigation';
import { matchesKeyCode } from '../actions/shortcuts';
import { PlannerCalendar } from './PlannerCalendar';
import { PlannerScheduleFields } from './PlannerScheduleFields';
import { PlannerSuggestionsPanel } from './PlannerSuggestionsPanel';
import { PathwayNav, PathwayTaskCards, pathwayGroups, standsAlone } from './PlannerPathways';
import type { PathwayTask } from '../../../shared/pathways';
import { PlannerTaskDetails, announcePlannerChange } from './PlannerTaskDetails';
import { playPlannerCompletionSound } from './planner-sound';
import { formatNextOccurrenceWhen, formatTaskDueDate, formatTaskRecurrence, formatTaskReminderTime, reorderTaskLists, restoreDeletedTask } from './planner-helpers';

const control = 'rounded-lg border border-subtle bg-surface p-2 text-sm text-main min-w-0 max-w-full';
const GROUPS_KEY = 'planner.groups.v1';
const SORT_SETTINGS_KEY = 'planner.sort.v1';
const COMPLETED_COLLAPSED_KEY = 'planner.completedCollapsed.v1';
const SORT_MENU_ITEMS: readonly Exclude<PlannerSort, 'manual'>[] = ['importance', 'due', 'alpha', 'created'];
const SORT_LABELS: Record<Exclude<PlannerSort, 'manual'>, TranslationKey> = { importance: 'plannerSortImportance', due: 'plannerSortDue', alpha: 'plannerSortAlpha', created: 'plannerSortCreated' };
// KEY-478: below 790 px the lists hide completely behind ☰; below 930 px the edit pane floats over the dimmed list.
const COMPACT_LISTS_BELOW = 790;
const FLOAT_DETAILS_BELOW = 930;
const emptyTask = (listId = DEFAULT_TASK_LIST): StudyTaskInput => ({ title: '', description: '', status: 'open', startDate: null, dueDate: civilDate(new Date()), priority: 0, sortOrder: 0, references: [], listId, subject: '', reminderAt: null, recurrence: null });
type Management = { kind: 'list' | 'group'; original?: string; id?: string; name: string; icon: string; groupName: string; sortOrder: number };
type TaskContextMenuState = { task: StudyTask; x: number; y: number; moveOpen?: boolean; pickDate?: boolean };
type InlineEditState =
  | { mode: 'create-list'; value: string }
  | { mode: 'create-group'; value: string; fallbackName: string }
  | { mode: 'rename-list'; id: string; original: string; value: string }
  | { mode: 'rename-group'; original: string; value: string };

function uniqueGroupName(base: string, existing: readonly string[]): string {
  if (!existing.includes(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base} ${n}`;
    if (!existing.includes(candidate)) return candidate;
  }
  return `${base} ${Date.now()}`;
}

export function StudyPlannerView({ adjustment = 0 }: { adjustment?: number }) {
  const { t, lang, dir, books, openBookForReading } = useWorkspace();
  const toast = useToastOptional();
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [lists, setLists] = useState<TaskList[]>([]);
  const [pathwaySteps, setPathwaySteps] = useState<PathwayTask[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [active, setActive] = useState('all');
  // KEY-469: per-list sort, list menu, My Day suggestions and logged study time.
  const [sorts, setSorts] = useState<Record<string, PlannerSortConfig>>({});
  const [completedCollapsed, setCompletedCollapsed] = useState<Record<string, boolean>>({});
  const [prefs, setPrefs] = useState<PlannerPreferences>(() => ({ ...DEFAULT_PLANNER_PREFERENCES }));
  const [listMenu, setListMenu] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [inlineEdit, setInlineEdit] = useState<InlineEditState | null>(null);
  const [dragListId, setDragListId] = useState<string | null>(null);
  const [dragOverListId, setDragOverListId] = useState<string | null>(null);
  const [studied, setStudied] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('');
  const [draft, setDraft] = useState<StudyTaskInput>(() => emptyTask());
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const [details, setDetails] = useState<StudyTask | null>(null);
  const [management, setManagement] = useState<Management | null>(null);
  const [contextMenu, setContextMenu] = useState<TaskContextMenuState | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const quickInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const descriptionInput = useRef<HTMLTextAreaElement>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);
  const inlineCommittingRef = useRef(false);
  const calendarDialog = useRef<HTMLDialogElement>(null);
  const managementDialog = useRef<HTMLDialogElement>(null);
  const listMenuRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const contextSubmenuRef = useRef<HTMLDivElement>(null);
  const autoRecognizedRef = useRef<{ dueDate?: boolean; reminderAt?: boolean }>({});
  // KEY-480 review: whether the user picked the quick-add due date by hand (then a recognised reminder never moves it).
  const manualDueRef = useRef(false);
  const saving = useRef(false);
  // KEY-478: the Planner's own width drives the lists' wide/hidden state and floating details pane.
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
  const narrow = width !== null && width < COMPACT_LISTS_BELOW;
  const compact = narrow || listsHidden;
  const floatDetails = width !== null && width < FLOAT_DETAILS_BELOW;
  useEffect(() => { setFlyout(false); }, [active, narrow]);
  const reload = useCallback(async () => {
    const api = window.electronAPI?.planner;
    if (!api) throw new Error('missing-api');
    const [rows, taskLists] = await Promise.all([api.list(), api.lists()]);
    setTasks(rows); setLists(taskLists);
    void window.electronAPI.pathways?.taskSteps?.().then(setPathwaySteps).catch(() => undefined);
    void api.timeTotals?.().then(setStudied).catch(() => undefined);
    return rows;
  }, []);
  useEffect(() => {
    let alive = true;
    void Promise.resolve().then(reload).then(async () => {
      const names = await window.electronAPI.settings.get(GROUPS_KEY);
      if (alive && Array.isArray(names)) setGroups(names.filter((name): name is string => typeof name === 'string'));
      const savedSorts = await window.electronAPI.settings.get(SORT_SETTINGS_KEY);
      if (alive && savedSorts && typeof savedSorts === 'object') {
        setSorts(Object.fromEntries(Object.entries(savedSorts as Record<string, unknown>).map(([key, value]) => [key, parsePlannerSortConfig(value)])));
      }
      const savedCollapsed = await window.electronAPI.settings.get(COMPLETED_COLLAPSED_KEY);
      if (alive && savedCollapsed && typeof savedCollapsed === 'object') {
        setCompletedCollapsed(Object.fromEntries(Object.entries(savedCollapsed as Record<string, unknown>).filter(([, v]) => typeof v === 'boolean')) as Record<string, boolean>);
      }
      const savedPrefs = await window.electronAPI.settings.get(PLANNER_PREFS_KEY);
      if (alive && savedPrefs) setPrefs(parsePlannerPreferences(savedPrefs));
    }).catch(() => { if (alive) setError(true); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [reload]);
  // KEY-733: pick up Planner settings changed in the standalone Settings window without a restart.
  useEffect(() => {
    const onSettingsChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ key?: string; value?: unknown }>).detail;
      if (detail?.key === PLANNER_PREFS_KEY) {
        setPrefs(parsePlannerPreferences(detail.value));
      }
    };
    const refreshPrefs = () => {
      void window.electronAPI?.settings?.get?.(PLANNER_PREFS_KEY)
        .then(saved => { if (saved !== undefined) setPrefs(parsePlannerPreferences(saved)); })
        .catch(() => undefined);
    };
    window.addEventListener('baglib:settings-changed', onSettingsChanged);
    window.addEventListener('focus', refreshPrefs);
    return () => {
      window.removeEventListener('baglib:settings-changed', onSettingsChanged);
      window.removeEventListener('focus', refreshPrefs);
    };
  }, []);
  // KEY-733: if anything remembered the removed 'important' view, fall back to 'all'.
  const normalizedActive = active === 'important' ? 'all' : active;
  useEffect(() => {
    if (active === 'important') setActive('all');
  }, [active]);
  // KEY-733: focus and select the inline name input when creating or renaming a list/group.
  const inlineEditKey = inlineEdit ? `${inlineEdit.mode}:${inlineEdit.mode === 'rename-list' ? inlineEdit.id : inlineEdit.mode === 'rename-group' ? inlineEdit.original : ''}` : '';
  useEffect(() => {
    if (!inlineEditKey) return;
    requestAnimationFrame(() => {
      const input = inlineInputRef.current;
      if (!input) return;
      input.focus?.();
      input.select?.();
      input.scrollIntoView?.({ block: 'nearest' });
    });
  }, [inlineEditKey]);
  useEffect(() => {
    if (calendarOpen) calendarDialog.current?.showModal();
    else calendarDialog.current?.close();
  }, [calendarOpen]);
  useEffect(() => {
    if (management) managementDialog.current?.showModal();
    else managementDialog.current?.close();
  }, [management]);
  const edit = useCallback((task: StudyTask) => { setSuggestionsOpen(false); setDetails(task); }, []);
  useEffect(() => {
    const newTask = () => { setDraft(emptyTask(lists.some(list => list.id === active) ? active : DEFAULT_TASK_LIST)); manualDueRef.current = false; setDescriptionOpen(false); quickInput.current?.focus(); };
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
  const sortedLists = useMemo(() => [...lists].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt)), [lists]);
  const today = civilDate(new Date());
  const isSearching = search.trim().length > 0;
  const parsedTitleDate = useMemo(() => (prefs.recognizeDatesInTitles ? parsePlannerTitleDate(draft.title) : null), [draft.title, prefs.recognizeDatesInTitles]);
  // KEY-956, TSK-01: a pathway stands as one line; only its steps for today, starred or late ones stand among one's own tasks.
  const pathGroups = useMemo(() => pathwayGroups(tasks, pathwaySteps), [tasks, pathwaySteps]);
  const stepPathway = useMemo(() => new Map(pathwaySteps.map(step => [step.taskId, step])), [pathwaySteps]);
  const grouped = (task: StudyTask) => stepPathway.has(task.id) && !standsAlone(task, today, DEFAULT_TASK_LIST);
  const activePathway = normalizedActive.startsWith('pathway:') ? normalizedActive.slice(8) : null;
  const folds = !isSearching && (normalizedActive === 'all' || normalizedActive === DEFAULT_TASK_LIST);
  const scoped = tasks.filter(task => matchesStudyQuery(`${task.title} ${task.description} ${task.subject || ''}`, search)
    && (!isSearching || !prefs.hideCompletedInSearch || task.status === 'open')
    && (!subject || task.subject === subject)
    && (normalizedActive === 'all' || normalizedActive === 'today' && isInMyDay(task, today, prefs.showDueTodayInMyDay) || (activePathway ? stepPathway.get(task.id)?.pathwayId === activePathway : task.listId === normalizedActive))
    && !(folds && grouped(task)));
  const sortConfig = sorts[normalizedActive] ?? { by: 'manual', dir: 'asc' as const };
  const sort = sortConfig.by;
  const stepOrder = new Map(pathwaySteps.map((step, index) => [step.taskId, index]));
  const visible = activePathway && sort === 'manual' ? [...scoped].sort((a, b) => stepOrder.get(a.id)! - stepOrder.get(b.id)!) : sortPlannerTasks(scoped, sortConfig.by, lang, sortConfig.dir);
  const cards = folds ? pathGroups.map(group => ({ ...group, tasks: group.tasks.filter(task => grouped(task) && (!subject || task.subject === subject)) })).filter(group => group.tasks.length) : [];
  const openTasks = visible.filter(task => task.status === 'open');
  const completedTasks = visible.filter(task => task.status !== 'open');
  const isCompletedCollapsed = !!completedCollapsed[normalizedActive];
  // KEY-469 "Clean up incomplete tasks": repeating tasks left open past their due date in this view.
  const stale = openTasks.filter(task => currentOccurrence(task, today));
  const topSortOrder = () => Math.min(0, ...tasks.filter(task => task.status === 'open').map(task => task.sortOrder)) - 1;
  const bottomSortOrder = () => Math.max(0, ...tasks.filter(task => task.status === 'open').map(task => task.sortOrder)) + 1;
  const newTaskSortOrder = () => (prefs.addNewTasksOnTop ? topSortOrder() : bottomSortOrder());
  const updatePref = <K extends keyof PlannerPreferences>(key: K, value: PlannerPreferences[K]) => {
    setPrefs(prev => {
      const next = { ...prev, [key]: value };
      void window.electronAPI.settings.set(PLANNER_PREFS_KEY, next).catch(() => undefined);
      return next;
    });
  };
  const persistSorts = async (value: Record<string, PlannerSortConfig>) => {
    setSorts(value);
    await window.electronAPI.settings.set(SORT_SETTINGS_KEY, value).catch(() => undefined);
  };
  const chooseSort = async (next: PlannerSort) => {
    setListMenu(false);
    await persistSorts({ ...sorts, [active]: { by: next, dir: defaultSortDirection(next) } });
  };
  const toggleSortDirection = () => {
    if (sort === 'manual') return;
    void persistSorts({ ...sorts, [active]: { by: sort, dir: sortConfig.dir === 'asc' ? 'desc' : 'asc' } });
  };
  const clearSort = () => {
    const next = { ...sorts };
    delete next[active];
    void persistSorts(next);
  };
  const toggleCompletedCollapsed = () => {
    const next = { ...completedCollapsed, [active]: !isCompletedCollapsed };
    setCompletedCollapsed(next);
    void window.electronAPI.settings.set(COMPLETED_COLLAPSED_KEY, next).catch(() => undefined);
  };
  const skipToCurrent = () => perform(async () => {
    for (const task of stale) {
      const due = currentOccurrence(task, today);
      if (due) await window.electronAPI.planner.save({ ...task, dueDate: due, ...(due === today ? { myDay: today } : {}), startDate: task.startDate && task.startDate > due ? null : task.startDate, expectedUpdatedAt: task.updatedAt });
    }
  });
  const toggleImportant = (task: StudyTask) => perform(async () => {
    const nextImportant = !task.important;
    const saved = await window.electronAPI.planner.save({ ...task, important: nextImportant, ...(nextImportant && prefs.moveStarredToTop ? { sortOrder: topSortOrder() } : {}), expectedUpdatedAt: task.updatedAt });
    if (details?.id === saved.id) edit(saved);
  });
  const toggleCompleted = (task: StudyTask) => perform(async () => {
    const nextCompleted = task.status !== 'completed';
    if (nextCompleted && prefs.playCompletionSound) playPlannerCompletionSound();
    const beforeIds = new Set(tasks.map(item => item.id));
    const saved = await window.electronAPI.planner.save({ ...task, status: nextCompleted ? 'completed' : 'open', expectedUpdatedAt: task.updatedAt });
    if (details?.id === saved.id) edit(saved);
    if (nextCompleted && task.recurrence) {
      const fresh = await window.electronAPI.planner.list();
      const successor = fresh.find(item => !beforeIds.has(item.id) && item.status === 'open');
      const nextDue = successor?.dueDate || nextTaskDate(task.dueDate || task.startDate || today, task.recurrence);
      const when = formatNextOccurrenceWhen(nextDue, today, lang, t);
      toast?.showToast({
        message: t('plannerRepeatDoneToast', { when }),
        type: 'success',
        duration: 8000,
        action: {
          label: t('undo'),
          onClick: async () => {
            await window.electronAPI.planner.save({ ...saved, status: 'open', expectedUpdatedAt: saved.updatedAt });
            if (successor) {
              await window.electronAPI.planner.remove(successor.id, successor.updatedAt).catch(() => undefined);
            }
            await reload();
            announcePlannerChange();
          },
        },
      });
    }
  });
  const toggleMyDay = (task: StudyTask) => perform(async () => {
    const saved = await window.electronAPI.planner.save({ ...task, myDay: task.myDay === today ? null : today, expectedUpdatedAt: task.updatedAt });
    if (details?.id === saved.id) edit(saved);
  });
  // TSK-07: delete immediately without a system confirm dialog, and offer Undo restoring note, steps and exact order.
  const deleteTaskWithConfirm = (task: StudyTask) => {
    const snapshot: StudyTask = {
      ...task,
      references: task.references.map(ref => ({ ...ref })),
      steps: task.steps?.map(step => ({ ...step })),
    };
    void perform(async () => {
      await window.electronAPI.planner.remove(task.id, task.updatedAt);
      if (details?.id === task.id) setDetails(null);
      toast?.showToast({
        message: t('plannerTaskDeletedToast', { title: snapshot.title }),
        type: 'success',
        duration: 8000,
        action: {
          label: t('undo'),
          onClick: async () => {
            await restoreDeletedTask(window.electronAPI.planner, snapshot);
            await reload();
            announcePlannerChange();
            toast?.showToast({
              message: t('plannerTaskRestoredToast', { title: snapshot.title }),
              type: 'success',
            });
          },
        },
      });
    });
  };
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
  const selectedList = lists.find(list => list.id === normalizedActive);
  const listName = (list: TaskList) => list.id === DEFAULT_TASK_LIST && list.name === 'Tasks' ? t('plannerTasks') : list.name;
  const heading = normalizedActive === 'all' ? t('plannerAll') : normalizedActive === 'today' ? t('plannerMyDay') : selectedList ? listName(selectedList) : activePathway ? pathwaySteps.find(step => step.pathwayId === activePathway)?.pathway ?? t('plannerTasks') : t('plannerTasks');
  const theme = selectedList?.theme ? PLANNER_THEME_STYLES[selectedList.theme as keyof typeof PLANNER_THEME_STYLES] : undefined;
  // KEY-478: keep the ⋯ menu open after picking a theme so the user can preview others live.
  const chooseTheme = (value: string | null) => { if (!selectedList) return; void perform(() => window.electronAPI.planner.saveList({ ...selectedList, theme: value, expectedUpdatedAt: selectedList.updatedAt })); };
  const localeForDate = lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-GB';
  const gregorianDateLabel = new Intl.DateTimeFormat(localeForDate, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const hijriDateLabel = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-arab' : 'en-GB-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).format(addCivilDays(new Date(), adjustment));
  const dateLabel = `${gregorianDateLabel} · ${hijriDateLabel}`;
  const addSearchAsTask = () => {
    const title = search.trim();
    if (!title) return;
    void perform(async () => {
      await window.electronAPI.planner.save({
        ...emptyTask(selectedList ? selectedList.id : DEFAULT_TASK_LIST),
        title,
        dueDate: normalizedActive === 'today' ? today : null,
        myDay: normalizedActive === 'today' ? today : null,
        subject: subject || inferTaskSubject(title, subjects),
        sortOrder: newTaskSortOrder(),
      });
      setSearch('');
    });
  };
  const handleDropList = (targetId: string) => {
    const draggedId = dragListId;
    setDragListId(null);
    setDragOverListId(null);
    if (!draggedId || draggedId === targetId) return;
    const patches = reorderTaskLists(sortedLists, draggedId, targetId);
    if (!patches.length) return;
    void perform(async () => {
      for (const patch of patches) {
        await window.electronAPI.planner.saveList({
          ...patch.list,
          groupName: patch.groupName,
          sortOrder: patch.sortOrder,
          expectedUpdatedAt: patch.list.updatedAt,
        });
      }
    });
  };
  const saveQuick = () => perform(async () => {
    const finalTitle = parsedTitleDate && prefs.removeDatesFromTitles ? parsedTitleDate.strippedTitle : draft.title;
    const payload: StudyTaskInput = {
      ...draft,
      title: finalTitle,
      sortOrder: newTaskSortOrder(),
      ...(draft.dueDate === today && prefs.showDueTodayInMyDay ? { myDay: today } : {}),
    };
    await window.electronAPI.planner.save(payload);
    autoRecognizedRef.current = {};
    setDraft(emptyTask(draft.listId)); manualDueRef.current = false; autoRecognizedRef.current = {}; setDescriptionOpen(false);
    requestAnimationFrame(() => quickInput.current?.focus());
  });
  const duplicateSelectedList = () => {
    if (!selectedList) return;
    setListMenu(false);
    void perform(async () => {
      const targetOrder = selectedList.sortOrder + 1;
      for (const item of sortedLists) {
        if (item.id !== selectedList.id && item.sortOrder >= targetOrder) {
          await window.electronAPI.planner.saveList({ ...item, sortOrder: item.sortOrder + 1, expectedUpdatedAt: item.updatedAt });
        }
      }
      const created = await window.electronAPI.planner.saveList({
        name: t('plannerDuplicateListName', { name: listName(selectedList) }),
        icon: selectedList.icon,
        groupName: selectedList.groupName,
        theme: selectedList.theme ?? null,
        sortOrder: targetOrder,
      });
      const openInList = sortPlannerTasks(tasks.filter(task => task.listId === selectedList.id && task.status === 'open'), 'manual', lang);
      for (const task of openInList) {
        await window.electronAPI.planner.save({
          title: task.title,
          description: task.description,
          status: 'open',
          startDate: task.startDate,
          dueDate: task.dueDate,
          priority: task.priority,
          sortOrder: task.sortOrder,
          references: task.references,
          listId: created.id,
          recurrence: task.recurrence ?? null,
          reminderAt: task.reminderAt ?? null,
          subject: task.subject ?? '',
          important: !!task.important,
          steps: task.steps?.map(step => ({ id: crypto.randomUUID(), title: step.title, done: false })),
        });
      }
      setActive(created.id);
      setDraft(previous => ({ ...previous, listId: created.id }));
    });
  };
  const moveSelectedList = (direction: -1 | 1) => {
    if (!selectedList) return;
    const siblings = sortedLists.filter(item => (item.groupName || null) === (selectedList.groupName || null));
    const idx = siblings.findIndex(item => item.id === selectedList.id);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return;
    const other = siblings[swapIdx];
    const nextOrderA = other.sortOrder === selectedList.sortOrder ? selectedList.sortOrder + direction : other.sortOrder;
    const nextOrderB = selectedList.sortOrder;
    void perform(async () => {
      await window.electronAPI.planner.saveList({ ...selectedList, sortOrder: nextOrderA, expectedUpdatedAt: selectedList.updatedAt });
      await window.electronAPI.planner.saveList({ ...other, sortOrder: nextOrderB, expectedUpdatedAt: other.updatedAt });
    });
  };
  const promoteStepFromDetails = async (step: TaskStep) => {
    const listId = details?.listId || DEFAULT_TASK_LIST;
    await window.electronAPI.planner.save({
      title: step.title,
      description: '',
      status: 'open',
      startDate: null,
      dueDate: null,
      priority: 0,
      sortOrder: newTaskSortOrder(),
      references: [],
      listId,
    });
  };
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
  const removeListConfirmed = (list: TaskList) => {
    if (!window.confirm(t('plannerDeleteListConfirm', { name: listName(list) }))) return;
    setListMenu(false);
    void perform(async () => {
      await window.electronAPI.planner.removeList(list.id, list.updatedAt);
      if (active === list.id) setActive(DEFAULT_TASK_LIST);
      setDetails(null);
      setManagement(null);
    });
  };
  const deleteManagement = () => {
    if (!management) return;
    if (management.kind === 'group') {
      if (!window.confirm(t('plannerDeleteGroupConfirm'))) return;
      void perform(async () => {
        await window.electronAPI.planner.renameGroup(management.original!, null);
        await persistGroups(groups.filter(name => name !== management.original));
        setManagement(null);
      });
    } else {
      const list = lists.find(item => item.id === management.id);
      if (list) removeListConfirmed(list);
    }
  };
  const openReference = async (target: string, task: StudyTask, position: number) => {
    try { await navigateStudyReference(target, books, openBookForReading, (id, anchor) => openStudyNote({ id, anchor })); }
    catch (failure) { if (!reportMissingLink(failure, () => perform(() => window.electronAPI.planner.save({ ...task, references: task.references.filter((_, index) => index !== position), expectedUpdatedAt: task.updatedAt })))) setError(true); }
  };
  const selectNav = (nextActive: string, listId?: string) => {
    setActive(nextActive);
    if (nextActive !== 'today') setSuggestionsOpen(false);
    if (listId) setDraft(previous => ({ ...previous, listId }));
    setFlyout(false);
  };
  const startCreateList = () => {
    if (compact && !flyout) setFlyout(true);
    inlineCommittingRef.current = false;
    setInlineEdit({ mode: 'create-list', value: t('plannerUntitledList') });
  };
  const startCreateGroup = () => {
    if (compact && !flyout) setFlyout(true);
    const fallbackName = uniqueGroupName(t('plannerUntitledGroup'), groupNames);
    inlineCommittingRef.current = false;
    setInlineEdit({ mode: 'create-group', value: fallbackName, fallbackName });
  };
  const startRenameList = (list: TaskList) => {
    if (compact && !flyout) setFlyout(true);
    inlineCommittingRef.current = false;
    setInlineEdit({ mode: 'rename-list', id: list.id, original: list.name, value: listName(list) });
  };
  const startRenameGroup = (group: string) => {
    if (compact && !flyout) setFlyout(true);
    inlineCommittingRef.current = false;
    setInlineEdit({ mode: 'rename-group', original: group, value: group });
  };
  const commitInlineEdit = (useFallbackForCreate = false) => {
    if (!inlineEdit || inlineCommittingRef.current) return;
    inlineCommittingRef.current = true;
    const current = inlineEdit;
    setInlineEdit(null);
    if (current.mode === 'create-list') {
      const finalName = useFallbackForCreate ? t('plannerUntitledList') : (current.value.trim() || t('plannerUntitledList'));
      void perform(async () => {
        const created = await window.electronAPI.planner.saveList({ name: finalName, icon: null, groupName: null, sortOrder: lists.length });
        setActive(created.id);
        setDraft(previous => ({ ...previous, listId: created.id }));
      });
    } else if (current.mode === 'create-group') {
      const typed = useFallbackForCreate ? '' : current.value.trim();
      const finalName = typed ? uniqueGroupName(typed, groupNames) : current.fallbackName;
      void perform(async () => {
        await persistGroups([...groups, finalName]);
      });
    } else if (current.mode === 'rename-list') {
      if (useFallbackForCreate) return;
      const finalName = current.value.trim();
      if (!finalName || finalName === current.original) return;
      const target = lists.find(item => item.id === current.id);
      if (!target) return;
      void perform(async () => {
        await window.electronAPI.planner.saveList({ ...target, name: finalName, expectedUpdatedAt: target.updatedAt });
      });
    } else if (current.mode === 'rename-group') {
      if (useFallbackForCreate) return;
      const finalName = current.value.trim();
      if (!finalName || finalName === current.original || groupNames.includes(finalName)) return;
      void perform(async () => {
        await window.electronAPI.planner.renameGroup(current.original, finalName);
        const idx = groups.indexOf(current.original);
        const next = groups.filter(value => value !== current.original && value !== finalName);
        next.splice(idx >= 0 ? idx : next.length, 0, finalName);
        await persistGroups(next);
      });
    }
  };
  const renderInlineInput = (value: string, ariaLabel: string) => (
    <input
      ref={inlineInputRef}
      type="text"
      data-planner-inline-name
      dir="auto"
      maxLength={100}
      aria-label={ariaLabel}
      value={value}
      onChange={event => setInlineEdit(prev => prev ? { ...prev, value: event.target.value } : null)}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          commitInlineEdit(false);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          commitInlineEdit(true);
        }
      }}
      onBlur={() => commitInlineEdit(false)}
      className="min-w-0 flex-1 rounded border border-pale-sky-500 bg-canvas px-1.5 py-0.5 text-sm text-main outline-none"
    />
  );
  const listButton = (list: TaskList) => {
    const isRenaming = inlineEdit?.mode === 'rename-list' && inlineEdit.id === list.id;
    if (isRenaming) {
      return (
        <div key={list.id} data-planner-list-id={list.id} className="flex items-center gap-2 rounded-lg bg-pale-sky-500/10 px-3 py-1.5">
          <span aria-hidden="true" className="shrink-0">{list.icon || <List size={16} />}</span>
          {renderInlineInput(inlineEdit.value, t('plannerRenameList'))}
        </div>
      );
    }
    const openCount = tasks.filter(task => task.listId === list.id && task.status === 'open' && !grouped(task)).length;
    const isDropTarget = dragOverListId === list.id && dragListId !== null && dragListId !== list.id;
    return (
      <button
        key={list.id}
        data-planner-list-id={list.id}
        draggable
        onDragStart={event => {
          setDragListId(list.id);
          try {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', list.id);
          } catch {}
        }}
        onDragOver={event => {
          if (!dragListId || dragListId === list.id) return;
          event.preventDefault();
          if (dragOverListId !== list.id) setDragOverListId(list.id);
        }}
        onDragLeave={() => {
          if (dragOverListId === list.id) setDragOverListId(null);
        }}
        onDrop={event => {
          event.preventDefault();
          handleDropList(list.id);
        }}
        onDragEnd={() => {
          setDragListId(null);
          setDragOverListId(null);
        }}
        aria-pressed={normalizedActive === list.id}
        className={`w-full text-start px-3 py-2 rounded-lg flex gap-2 items-center text-sm ${normalizedActive === list.id ? 'bg-pale-sky-500/15 text-pale-sky-500 font-medium' : 'hover:bg-surface-hover'} ${isDropTarget ? 'ring-2 ring-primary/50' : ''}`}
        onClick={() => selectNav(list.id, list.id)}
        onDoubleClick={() => startRenameList(list)}
      >
        <span aria-hidden="true" className="shrink-0">{list.icon || <List size={16} />}</span>
        <span className="break-words min-w-0 flex-1" dir="auto">{listName(list)}</span>
        {openCount > 0 && <span className="text-xs text-muted">{new Intl.NumberFormat(lang).format(openCount)}</span>}
      </button>
    );
  };

  // Keyboard shortcuts (Ctrl+1, Ctrl+N, Ctrl+L, Ctrl+F, Alt+Shift+Up/Down, Escape, Ctrl+T, Ctrl+D) and outside click for menus.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (listMenu && !listMenuRef.current?.contains(target)) setListMenu(false);
      if (contextMenu && !contextMenuRef.current?.contains(target)) setContextMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const inside = sectionRef.current?.contains(document.activeElement) || (event.target instanceof Node && sectionRef.current?.contains(event.target)) || document.activeElement === document.body;
      const mod = event.ctrlKey || event.metaKey;
      const lower = event.key.toLowerCase();
      if (mod && !event.altKey && !event.shiftKey && event.key === '1' && inside) {
        event.preventDefault();
        if (narrow) setFlyout(value => !value);
        else setListsHidden(value => !value);
        return;
      }
      if (mod && !event.altKey && !event.shiftKey && !calendarOpen && !management && inside) {
        if (lower === 'n' || event.code === 'KeyN') {
          event.preventDefault();
          quickInput.current?.focus();
          return;
        }
        if (lower === 'l' || event.code === 'KeyL') {
          event.preventDefault();
          startCreateList();
          return;
        }
        if (lower === 'f' || event.code === 'KeyF') {
          event.preventDefault();
          if (compact && !flyout) setFlyout(true);
          requestAnimationFrame(() => searchInput.current?.focus());
          return;
        }
      }
      if (event.altKey && event.shiftKey && !mod && !calendarOpen && !management && inside && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        if (selectedList) {
          event.preventDefault();
          moveSelectedList(event.key === 'ArrowUp' ? -1 : 1);
          return;
        }
      }
      if (event.key === 'Escape' && !event.defaultPrevented) {
        if (contextMenu) { event.preventDefault(); setContextMenu(null); return; }
        if (listMenu) { event.preventDefault(); setListMenu(false); return; }
        if (suggestionsOpen) { event.preventDefault(); setSuggestionsOpen(false); return; }
        if (flyout) { event.preventDefault(); setFlyout(false); return; }
        if (details && !calendarOpen && !management) {
          event.preventDefault();
          setDetails(null);
          requestAnimationFrame(() => quickInput.current?.focus());
          return;
        }
      }
      if (details && !calendarOpen && !management) {
        const target = event.target as HTMLElement | null;
        const inInput = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
        if ((event.ctrlKey || event.metaKey) && matchesKeyCode(event, 't')) {
          event.preventDefault();
          void toggleMyDay(details);
        } else if ((event.ctrlKey || event.metaKey) && matchesKeyCode(event, 'd')) {
          event.preventDefault();
          void toggleCompleted(details);
        } else if (event.key === 'Delete' && !inInput) {
          event.preventDefault();
          deleteTaskWithConfirm(details);
        }
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  useLayoutEffect(() => {
    const el = contextMenuRef.current;
    if (!contextMenu || !el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const rect = el.getBoundingClientRect();
    const left = contextMenu.x + rect.width + margin > vw ? Math.max(margin, contextMenu.x - rect.width) : Math.max(margin, contextMenu.x);
    const top = contextMenu.y + rect.height + margin > vh ? Math.max(margin, contextMenu.y - rect.height) : Math.max(margin, contextMenu.y);
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    const sub = contextSubmenuRef.current;
    if (sub) {
      const subRect = sub.getBoundingClientRect();
      const parentRect = el.getBoundingClientRect();
      const openLeft = parentRect.right + subRect.width + margin > vw;
      sub.style.left = openLeft ? `${Math.round(Math.max(margin, parentRect.left - subRect.width))}px` : `${Math.round(Math.min(vw - subRect.width - margin, parentRect.right))}px`;
      sub.style.top = `${Math.round(Math.max(margin, Math.min(vh - subRect.height - margin, parentRect.top + 120)))}px`;
    }
  }, [contextMenu]);
  const headerText = theme ? (theme.isLight ? 'text-slate-900' : 'text-white') : 'text-main';
  const headerSubtle = theme ? (theme.isLight ? 'text-slate-700' : 'text-white/85') : 'text-muted';
  const rowSurface = theme ? 'bg-surface/90 backdrop-blur-sm text-main' : 'bg-surface';
  const renderHighlightedTitle = (title: string) => {
    if (!isSearching) return title;
    const ranges = matchQueryRanges(title, search);
    if (!ranges.length) return title;
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    ranges.forEach(([start, end], i) => {
      if (start > cursor) parts.push(title.slice(cursor, start));
      parts.push(<strong key={i} className="font-bold text-main">{title.slice(start, end)}</strong>);
      cursor = end;
    });
    if (cursor < title.length) parts.push(title.slice(cursor));
    return parts;
  };
  const renderTaskRow = (task: StudyTask, index: number, listForMove: StudyTask[]) => {
    const taskList = lists.find(l => l.id === (task.listId || DEFAULT_TASK_LIST));
    const dueInfo = task.dueDate ? formatTaskDueDate(task.dueDate, today, task.status, lang, t) : null;
    const showMyDayBadge = task.myDay === today && normalizedActive !== 'today';
    const showPathway = !activePathway && !(folds && grouped(task)) && stepPathway.has(task.id);
    const hasMeta = Boolean(isSearching || dueInfo || task.recurrence || task.reminderAt || task.subject || task.description.trim() || task.references.length > 0 || showMyDayBadge || showPathway || (task.steps?.length ?? 0) > 0);
    return (
    <article key={task.id} data-planner-task data-task-id={task.id} tabIndex={0}
      onContextMenu={event => { event.preventDefault(); setContextMenu({ task, x: event.clientX, y: event.clientY }); }}
      onKeyDown={event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 't') { event.preventDefault(); event.stopPropagation(); void toggleMyDay(task); }
        else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') { event.preventDefault(); event.stopPropagation(); void toggleCompleted(task); }
        else if (event.key === 'Delete') { event.preventDefault(); event.stopPropagation(); deleteTaskWithConfirm(task); }
      }}
      className={`group flex items-center gap-3 rounded-lg border ${rowSurface} px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-pale-sky-500 ${details?.id === task.id ? 'border-pale-sky-500' : 'border-subtle'}`}>
      <input type="checkbox" aria-label={t('plannerCompleted')} className="size-5 appearance-none rounded-full border-2 border-subtle checked:bg-primary checked:border-primary focus-visible:outline-2 shrink-0" disabled={busy} checked={task.status === 'completed'} onChange={() => void toggleCompleted(task)} />
      <div className="min-w-0 flex-1">
        <button data-planner-edit className={`block w-full text-start break-words leading-relaxed ${task.status === 'completed' ? 'line-through text-muted' : ''}`} dir="auto" onClick={() => edit(task)}>{renderHighlightedTitle(task.title)}</button>
        {hasMeta && <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-xs text-muted items-center leading-relaxed">
          {showPathway && <span data-planner-task-pathway className="inline-flex items-center gap-1"><Route size={12} aria-hidden="true" /><bdi>{stepPathway.get(task.id)!.pathway}</bdi></span>}
          {isSearching && taskList && <span data-planner-result-list dir="auto">{listName(taskList)}</span>}
          {dueInfo && task.dueDate && <time dateTime={task.dueDate} data-planner-due-label className={`inline-flex items-center gap-1 ${dueInfo.overdue ? 'text-danger font-medium' : ''}`}><CalendarDays size={12} aria-hidden="true" />{dueInfo.label}</time>}
          {showMyDayBadge && <span className="inline-flex items-center gap-1"><Sun size={12} aria-hidden="true" />{t('plannerMyDay')}</span>}
          {task.steps && task.steps.length > 0 && <span className="inline-flex items-center gap-1"><ListChecks size={12} aria-hidden="true" />{t('plannerStepsCount', { done: new Intl.NumberFormat(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US').format(task.steps.filter(step => step.done).length), total: new Intl.NumberFormat(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US').format(task.steps.length) })}</span>}
          {task.recurrence && <span data-planner-recurrence-label className="inline-flex items-center gap-1"><Repeat size={12} aria-hidden="true" />{formatTaskRecurrence(task.recurrence, lang, t)}</span>}
          {task.reminderAt && <span data-planner-reminder-label className="inline-flex items-center gap-1 tabular-nums"><Bell size={12} aria-hidden="true" />{formatTaskReminderTime(task.reminderAt, lang)}</span>}
          {task.subject && <span dir="auto">{task.subject}</span>}
          {task.description.trim() && <span className="inline-flex items-center gap-1"><StickyNote size={12} aria-hidden="true" />{t('plannerHasNote')}</span>}
          {task.references.map((reference, position) => <button key={`${reference.target}-${position}`} className="inline-flex items-center gap-1 text-citation hover:underline break-all cursor-pointer" dir="auto" onClick={() => void openReference(plannerReferenceTarget(reference), task, position)}><BookOpen size={12} aria-hidden="true" className="shrink-0" />{studyLinkWords(reference.target, reference.label, lang)}{reference.scope === 'surah' && ` (${t('plannerWholeSurah')})`}</button>)}
        </div>}
      </div>
      <button aria-label={t('plannerMoveEarlier')} title={t('plannerMoveEarlier')} disabled={busy || index === 0 || sort !== 'manual' || task.status !== 'open'} className="shrink-0 rounded-md p-1 text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-surface-hover disabled:hidden" onClick={() => void perform(() => window.electronAPI.planner.save({ ...task, sortOrder: listForMove[index - 1].sortOrder - 1, expectedUpdatedAt: task.updatedAt }))}><ArrowUp size={16} /></button>
      <button type="button" data-planner-star aria-pressed={!!task.important} aria-label={t(task.important ? 'plannerUnstar' : 'plannerStar')} title={t(task.important ? 'plannerUnstar' : 'plannerStar')} disabled={busy} onClick={() => void toggleImportant(task)} className="shrink-0 rounded-md p-1 hover:bg-surface-hover"><Star size={16} className={task.important ? 'fill-primary-text text-primary-text' : 'text-muted'} /></button>
    </article>
  );
  };

  // KEY-474/478: one fixed-height row, so the lists and the edit pane stay at the sides and only the tasks scroll.
  return <section ref={sectionRef} data-study-planner data-planner-lists={compact ? (flyout ? 'flyout' : 'compact') : 'wide'} dir={dir} className="relative flex flex-1 min-h-0 min-w-0 overflow-hidden text-main">
      {flyout && <div data-planner-flyout-backdrop aria-hidden="true" className="absolute inset-0 z-30 bg-black/20" onClick={() => setFlyout(false)} />}
      {(!compact || flyout) && <aside data-planner-start className={`${flyout ? 'absolute inset-y-0 [inset-inline-start:0] z-40 w-64 shadow-xl' : 'shrink-0 w-64'} flex flex-col min-w-0 overflow-hidden border-e border-subtle bg-surface`}>
        <div className="shrink-0 p-2 pb-1 space-y-1.5">
          <div className="flex items-center justify-between gap-1">
            <button type="button" data-planner-lists-toggle aria-expanded={true} aria-label={t('plannerHideLists')} title={t('plannerHideLists')} onClick={() => { if (flyout) setFlyout(false); else setListsHidden(true); }} className="grid size-9 place-items-center rounded-lg hover:bg-surface-hover"><Menu size={18} /></button>
          </div>
          <label className="block text-sm px-1">
            <span className="sr-only">{t('plannerSearch')}</span>
            <input ref={searchInput} data-planner-search type="search" placeholder={t('plannerSearch')} aria-label={t('plannerSearch')} className={`${control} block w-full`} value={search} onChange={event => setSearch(event.target.value)} />
          </label>
        </div>
        <div data-planner-sidebar-scroll className="flex-1 min-h-0 overflow-y-auto px-2 py-1 space-y-0.5">
          <button data-planner-my-day className={`w-full flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm ${normalizedActive === 'today' ? 'bg-pale-sky-500/15 text-pale-sky-500 font-medium' : 'hover:bg-surface-hover'}`} aria-pressed={normalizedActive === 'today'} onClick={() => selectNav('today')}><Sun size={16} className="shrink-0" /><span className="flex-1">{t('plannerMyDay')}</span><span className="text-xs text-muted">{new Intl.NumberFormat(lang).format(tasks.filter(task => isInMyDay(task, today, prefs.showDueTodayInMyDay) && task.status === 'open').length)}</span></button>
          <button data-planner-all className={`w-full flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm ${normalizedActive === 'all' ? 'bg-pale-sky-500/15 text-pale-sky-500 font-medium' : 'hover:bg-surface-hover'}`} aria-pressed={normalizedActive === 'all'} onClick={() => selectNav('all')}><List size={16} className="shrink-0" /><span className="flex-1">{t('plannerAll')}</span><span className="text-xs text-muted" aria-label={taskCountLabel(tasks.filter(task => task.status === 'open' && !grouped(task)).length, lang, t)}>{new Intl.NumberFormat(lang).format(tasks.filter(task => task.status === 'open' && !grouped(task)).length)}</span></button>
          <div data-planner-sidebar-separator className="my-2 border-t border-subtle" />
          {sortedLists.filter(list => !list.groupName).map(listButton)}
          {inlineEdit?.mode === 'create-list' && (
            <div data-planner-inline-list-row className="flex items-center gap-2 rounded-lg bg-pale-sky-500/10 px-3 py-1.5">
              <List size={16} aria-hidden="true" className="shrink-0 text-pale-sky-500" />
              {renderInlineInput(inlineEdit.value, t('plannerNewList'))}
            </div>
          )}
          {groupNames.map(group => {
            const isRenamingGroup = inlineEdit?.mode === 'rename-group' && inlineEdit.original === group;
            const isCollapsed = collapsed.includes(group);
            return (
              <div key={group} data-planner-group={group} className="pt-0.5 space-y-0.5">
                {isRenamingGroup ? (
                  <div className="flex items-center gap-2 rounded-lg bg-pale-sky-500/10 px-3 py-1.5">
                    <PanelLeft size={15} aria-hidden="true" className="shrink-0 text-muted" />
                    {renderInlineInput(inlineEdit.value, t('plannerEditGroup'))}
                  </div>
                ) : (
                  <div className="group/grp flex items-center gap-1 rounded-lg hover:bg-surface-hover">
                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      className="flex flex-1 min-w-0 items-center gap-2 px-3 py-2 text-start text-sm"
                      onClick={() => setCollapsed(previous => previous.includes(group) ? previous.filter(name => name !== group) : [...previous, group])}
                      onDoubleClick={event => { event.stopPropagation(); startRenameGroup(group); }}
                    >
                      <PanelLeft size={15} aria-hidden="true" className="shrink-0 text-muted" />
                      <span dir="auto" className="min-w-0 flex-1 break-words">{group}</span>
                      <ChevronDown size={14} className={`shrink-0 text-muted transition-transform ${isCollapsed ? '-rotate-90 rtl:rotate-90' : ''}`} />
                    </button>
                    <button
                      type="button"
                      data-planner-group-edit={group}
                      aria-label={t('plannerEditGroup')}
                      title={t('plannerEditGroup')}
                      className="me-1 grid size-7 shrink-0 place-items-center rounded text-muted opacity-0 group-hover/grp:opacity-100 focus-visible:opacity-100 hover:bg-canvas hover:text-main"
                      onClick={() => setManagement({ kind: 'group', original: group, name: group, icon: '', groupName: '', sortOrder: groupNames.indexOf(group) })}
                    >
                      <MoreHorizontal size={14} />
                    </button>
                  </div>
                )}
                {!isCollapsed && (
                  <div className="ps-4 space-y-0.5">
                    {sortedLists.filter(list => list.groupName === group).map(listButton)}
                  </div>
                )}
              </div>
            );
          })}
          {inlineEdit?.mode === 'create-group' && (
            <div data-planner-inline-group-row className="flex items-center gap-2 rounded-lg bg-pale-sky-500/10 px-3 py-1.5">
              <PanelLeft size={15} aria-hidden="true" className="shrink-0 text-pale-sky-500" />
              {renderInlineInput(inlineEdit.value, t('plannerNewGroup'))}
            </div>
          )}
          <PathwayNav groups={pathGroups} active={normalizedActive} onSelect={selectNav} />
        </div>
        <div data-planner-sidebar-footer className="shrink-0 flex items-center border-t border-subtle bg-surface">
          <button
            type="button"
            data-planner-new-list
            className="flex flex-1 items-center gap-2 px-3 py-2.5 text-start text-sm hover:bg-surface-hover"
            onClick={startCreateList}
          >
            <Plus size={16} aria-hidden="true" className="shrink-0" />
            <span className="truncate">{t('plannerNewList')}</span>
          </button>
          <button
            type="button"
            data-planner-new-group
            aria-label={t('plannerNewGroup')}
            title={t('plannerNewGroup')}
            className="grid size-10 shrink-0 place-items-center text-muted hover:bg-surface-hover hover:text-main"
            onClick={startCreateGroup}
          >
            <FolderPlus size={16} aria-hidden="true" />
          </button>
        </div>
      </aside>}
      <main data-planner-centre data-planner-theme={selectedList?.theme || undefined} style={theme?.style} className={`flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col ${theme ? theme.className : ''}`}>
        <div className="shrink-0 px-3 pt-3 pb-2 sm:px-5 sm:pt-5 space-y-2">
        {error && <div role="alert" className="p-3 border border-danger rounded-lg bg-surface text-main">{t('plannerError')} <button className="underline" onClick={() => void perform(reload)}>{t('plannerReload')}</button></div>}
        {loading && <FeedbackSkeleton />}
        {tasks.length >= 5000 && <p role="status">{t('plannerLimit')}</p>}
        <header data-planner-header data-planner-theme={selectedList?.theme || undefined} className={`flex items-start justify-between gap-2 ${headerText}`}>
          <div className="min-w-0">
            {compact && !flyout && <button type="button" data-planner-lists-toggle aria-expanded={flyout} aria-label={t('plannerShowLists')} title={t('plannerShowLists')} onClick={() => { if (narrow) setFlyout(value => !value); else setListsHidden(false); }} className={`mb-1 grid size-9 place-items-center rounded-lg ${theme ? (theme.isLight ? 'hover:bg-black/10' : 'hover:bg-white/15') : 'hover:bg-surface-hover'}`}><Menu size={18} /></button>}
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h1 className="text-xl font-bold break-words" dir="auto">{heading}</h1>
              <p className={`text-xs leading-relaxed ${headerSubtle}`}>{dateLabel}</p>
            </div>
            {(subject || sort !== 'manual') && <div className="mt-1 flex flex-wrap items-center gap-2">
              {subject && <div data-planner-subject-chip className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${rowSurface} border-subtle`}>
                <span dir="auto">{subject}</span>
                <button type="button" aria-label={t('clearAllFilters')} onClick={() => setSubject('')} className="rounded p-0.5 hover:bg-surface-hover"><X size={12} /></button>
              </div>}
              {sort !== 'manual' && <div data-planner-sort-chip className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${rowSurface} border-subtle`}>
                <button type="button" data-planner-sort-dir aria-label={t('plannerToggleSortDirection')} title={t('plannerToggleSortDirection')} onClick={toggleSortDirection} className="rounded p-0.5 hover:bg-surface-hover">
                  {sortConfig.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                </button>
                <span>{t('plannerSortedBy', { name: t(SORT_LABELS[sort]) })}</span>
                <button type="button" data-planner-sort-clear aria-label={t('plannerClearSort')} title={t('plannerClearSort')} onClick={clearSort} className="rounded p-0.5 hover:bg-surface-hover"><X size={12} /></button>
              </div>}
            </div>}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {normalizedActive === 'today' && <button type="button" data-planner-suggestions-open aria-expanded={suggestionsOpen} className={control} aria-label={t('plannerSuggestions')} title={t('plannerSuggestions')} onClick={() => { setDetails(null); setSuggestionsOpen(value => !value); }}><Lightbulb size={18} /></button>}
            <button type="button" data-planner-mini-open className={control} aria-label={t('plannerMiniWindow')} title={t('plannerMiniWindow')} onClick={() => void window.electronAPI.planner.toggleMiniWindow?.()}><PictureInPicture2 size={18} /></button>
            <button data-planner-calendar-open className={control} aria-label={t('plannerCalendar')} onClick={() => setCalendarOpen(true)}><CalendarDays size={18} /></button>
            <div className="relative" ref={listMenuRef}>
              <button type="button" data-planner-list-menu aria-haspopup="menu" aria-expanded={listMenu} className={control} aria-label={t('plannerListOptions')} title={t('plannerListOptions')} onClick={() => setListMenu(value => !value)}><MoreHorizontal size={18} /></button>
              {listMenu && <div role="menu" data-planner-list-menu-panel className="absolute z-50 top-full mt-1 [inset-inline-end:0] w-64 rounded-xl border border-subtle bg-surface text-main p-2 shadow-xl text-sm space-y-1">
                {selectedList && <button type="button" role="menuitem" data-planner-rename-list className="block w-full text-start rounded px-2 py-1.5 hover:bg-canvas" onClick={() => { setListMenu(false); startRenameList(selectedList); }}>{t('plannerRenameList')}</button>}
                {selectedList && <button type="button" role="menuitem" data-planner-edit-list className="block w-full text-start rounded px-2 py-1.5 hover:bg-canvas" onClick={() => { setListMenu(false); setManagement({ kind: 'list', id: selectedList.id, name: selectedList.name, icon: selectedList.icon || '', groupName: selectedList.groupName || '', sortOrder: selectedList.sortOrder }); }}>{t('plannerEditList')}</button>}
                {selectedList && <button type="button" role="menuitem" data-planner-duplicate-list className="flex w-full items-center gap-2 text-start rounded px-2 py-1.5 hover:bg-canvas" onClick={duplicateSelectedList}><Copy size={14} />{t('plannerDuplicateList')}</button>}
                <button type="button" role="menuitemcheckbox" aria-checked={prefs.hideCompletedInSearch} data-planner-hide-completed className="flex w-full items-center justify-between gap-2 text-start rounded px-2 py-1.5 hover:bg-canvas" onClick={() => { updatePref('hideCompletedInSearch', !prefs.hideCompletedInSearch); setListMenu(false); }}><span>{t('plannerHideCompleted')}</span><span>{prefs.hideCompletedInSearch ? '✓' : ''}</span></button>
                <label className="block px-2 pt-1 text-xs text-muted">
                  {t('plannerSubject')}
                  <select data-planner-subject-filter className={`${control} block w-full mt-1`} value={subject} onChange={event => { setSubject(event.target.value); setListMenu(false); }}>
                    <option value="">{t('plannerAllSubjects')}</option>
                    {subjects.map(name => <option key={name}>{name}</option>)}
                  </select>
                </label>
                <p className="px-2 pt-1 text-xs text-muted">{t('plannerSortBy')}</p>
                {SORT_MENU_ITEMS.map(value => <button type="button" role="menuitemradio" aria-checked={sort === value} key={value} data-planner-sort={value} className="block w-full text-start rounded px-2 py-1 hover:bg-canvas" onClick={() => void chooseSort(value)}>{sort === value ? '✓ ' : ''}{t(SORT_LABELS[value])}</button>)}
                {selectedList && <><p className="px-2 pt-1 text-xs text-muted">{t('plannerTheme')}</p>
                  <div className="grid grid-cols-5 gap-1.5 px-2 pb-1">
                    <button type="button" data-planner-theme-option="none" aria-label={t('plannerThemeNone')} title={t('plannerThemeNone')} aria-pressed={!selectedList.theme} onClick={() => chooseTheme(null)} className={`h-8 rounded-md border bg-surface ${!selectedList.theme ? 'ring-2 ring-pale-sky-500' : 'border-subtle'}`} />
                    {PLANNER_THEMES.map(value => <button type="button" key={value} data-planner-theme-option={value} aria-label={value} title={value} aria-pressed={selectedList.theme === value} onClick={() => chooseTheme(value)} className={`h-8 rounded-md ${PLANNER_THEME_STYLES[value].className} ${selectedList.theme === value ? 'ring-2 ring-pale-sky-500' : ''}`} style={PLANNER_THEME_STYLES[value].style} />)}
                  </div></>}
                <div className="border-t border-subtle pt-1" />
                <button type="button" role="menuitem" data-planner-print className="flex w-full items-center gap-2 text-start rounded px-2 py-1.5 hover:bg-canvas" onClick={printList}><Printer size={14} />{t('plannerPrintList')}</button>
                <button type="button" role="menuitem" data-planner-copy className="flex w-full items-center gap-2 text-start rounded px-2 py-1.5 hover:bg-canvas" onClick={() => { void navigator.clipboard?.writeText(listAsText()); setListMenu(false); }}><Copy size={14} />{t('plannerCopyList')}</button>
                <div className="border-t border-subtle pt-1" />
                <button type="button" role="menuitem" data-screen-settings-entry="planner" className="flex w-full items-center gap-2 text-start rounded px-2 py-1.5 hover:bg-canvas" onClick={() => { setListMenu(false); openSettingsWindow({ section: 'planner' }); }}><Settings size={14} />{t('settingsForThisScreen')}</button>
                {selectedList && selectedList.id !== DEFAULT_TASK_LIST && <><div className="border-t border-subtle pt-1" /><button type="button" role="menuitem" data-planner-menu-delete-list className="flex w-full items-center gap-2 text-start rounded px-2 py-1.5 text-danger hover:bg-canvas" onClick={() => removeListConfirmed(selectedList)}><Trash2 size={14} />{t('plannerDeleteList')}</button></>}
              </div>}
            </div>
          </div>
        </header>
        </div>
        <div data-planner-task-list className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-2 space-y-2 min-w-0">
          {!visible.length && !cards.length && !loading && (isSearching ? (
            <div data-planner-search-empty className="flex flex-col items-center justify-center py-16 text-center space-y-3">
              <Search size={28} aria-hidden="true" className="text-text-muted" />
              <p data-planner-empty-text className="text-base font-bold text-text">{t('plannerSearchNoMatch', { query: search.trim() })}</p>
              <p className="text-sm text-text-muted">{t(prefs.hideCompletedInSearch ? 'plannerSearchExcludedCompleted' : 'plannerSearchIncludedCompleted')}</p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button type="button" data-planner-search-add disabled={busy} onClick={addSearchAsTask} className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-contrast hover:bg-primary/90 disabled:opacity-40 cursor-pointer">
                  <Plus size={15} aria-hidden="true" />
                  <span>{t('plannerSearchAddAsTask', { query: search.trim() })}</span>
                </button>
                <button type="button" data-planner-search-clear onClick={() => { setSearch(''); searchInput.current?.focus(); }} className="rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-text hover:bg-surface-raised cursor-pointer">
                  {t('plannerSearchClear')}
                </button>
              </div>
            </div>
          ) : (
            <div className={`rounded-xl p-4 space-y-2 ${rowSurface}`}><p data-planner-empty-text>{t('plannerEmpty')}</p><button className={control} onClick={() => { setSearch(''); setSubject(''); quickInput.current?.focus(); }}>{t(subject ? 'clearAllFilters' : 'plannerNew')}</button></div>
          ))}
          {openTasks.map((task, index) => renderTaskRow(task, index, openTasks))}
          <PathwayTaskCards groups={cards} surface={rowSurface} renderTask={task => renderTaskRow(task, 0, [task])} />
          {completedTasks.length > 0 && <div data-planner-completed-section className="pt-2 space-y-2">
            <button type="button" data-planner-completed-toggle aria-expanded={!isCompletedCollapsed} onClick={toggleCompletedCollapsed} className={`inline-flex items-center gap-1.5 rounded-lg border border-subtle ${rowSurface} px-3 py-1.5 text-sm font-medium hover:bg-surface-hover`}>
              <ChevronDown size={14} className={isCompletedCollapsed ? '-rotate-90 rtl:rotate-90' : ''} />
              <span>{t('plannerCompletedSection', { count: new Intl.NumberFormat(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US').format(completedTasks.length) })}</span>
            </button>
            {!isCompletedCollapsed && <div className="space-y-2">{completedTasks.map((task, index) => renderTaskRow(task, index, completedTasks))}</div>}
          </div>}
        </div>
        {activePathway ? null : <div data-planner-quick-add-bar className="shrink-0 border-t border-subtle/60 px-3 py-2.5 sm:px-5 sm:py-3">
        <form data-planner-quick-add className={`me-16 rounded-xl border border-subtle ${rowSurface} px-2 py-1 shadow-xs space-y-1`} onSubmit={event => { event.preventDefault(); void saveQuick(); }}>
          <fieldset disabled={busy || loading} className="space-y-2 min-w-0">
            <div data-planner-quick-row className="flex min-h-12 gap-1 items-center">
              {draft.title ? <Circle size={18} className="shrink-0" /> : <Plus size={18} className="shrink-0" />}
              <div className="relative min-w-0 flex-1">
                {parsedTitleDate && <div aria-hidden="true" dir="auto" className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre p-2 leading-relaxed text-transparent">
                  {draft.title.slice(0, parsedTitleDate.start)}
                  <span data-planner-quick-underline className="underline decoration-pale-sky-500 decoration-2 underline-offset-4">{draft.title.slice(parsedTitleDate.start, parsedTitleDate.end)}</span>
                  {draft.title.slice(parsedTitleDate.end)}
                </div>}
                <input ref={quickInput} data-planner-quick-title data-planner-recognized-date={parsedTitleDate?.matchedText || undefined} type="text" required maxLength={300} dir="auto" aria-label={t('plannerTaskTitle')} placeholder={t('plannerAddTask')} className="relative block w-full bg-transparent p-2 leading-relaxed outline-none" value={draft.title} onChange={event => {
                  const nextTitle = event.target.value;
                  const parsed = prefs.recognizeDatesInTitles ? parsePlannerTitleDate(nextTitle) : null;
                  setDraft(previous => {
                    const next: StudyTaskInput = { ...previous, title: nextTitle, subject: inferTaskSubject(nextTitle, subjects) };
                    if (parsed) {
                      if (parsed.reminderAt) {
                        next.reminderAt = parsed.reminderAt;
                        autoRecognizedRef.current.reminderAt = true;
                        // The due date follows the reminder's day unless the user picked a due date by hand, so "tomorrow at
                        // 5pm" is not left due today (quick add's default).
                        if (!manualDueRef.current) { next.dueDate = parsed.reminderAt.slice(0, 10); autoRecognizedRef.current.dueDate = true; }
                      } else {
                        next.dueDate = parsed.dueDate;
                        autoRecognizedRef.current.dueDate = true;
                        if (autoRecognizedRef.current.reminderAt) { next.reminderAt = null; autoRecognizedRef.current.reminderAt = false; }
                      }
                    } else {
                      if (autoRecognizedRef.current.dueDate) { next.dueDate = civilDate(new Date()); autoRecognizedRef.current.dueDate = false; }
                      if (autoRecognizedRef.current.reminderAt) { next.reminderAt = null; autoRecognizedRef.current.reminderAt = false; }
                    }
                    return next;
                  });
                }} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); if (event.ctrlKey) { setDescriptionOpen(true); requestAnimationFrame(() => descriptionInput.current?.focus()); } else if (draft.title.trim()) void saveQuick(); } }} />
              </div>
              {!!draft.title && <PlannerScheduleFields value={draft} lists={sortedLists} showDueTodayInMyDay={prefs.showDueTodayInMyDay} onChange={patch => {
                if ('dueDate' in patch) { autoRecognizedRef.current.dueDate = false; manualDueRef.current = true; }
                if ('reminderAt' in patch) autoRecognizedRef.current.reminderAt = false;
                setDraft(previous => ({ ...previous, ...patch }));
              }} onPicked={() => requestAnimationFrame(() => quickInput.current?.focus())} />}
            </div>
            {descriptionOpen && <label className="block text-sm ps-7 border-s-2 border-subtle">{t('plannerDescription')}<textarea ref={descriptionInput} data-planner-quick-description dir="auto" maxLength={20000} rows={2} className={`${control} block w-full mt-1`} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (draft.title.trim()) void saveQuick(); } }} /></label>}
            {!!draft.title && <><p className="text-xs text-muted leading-relaxed">{t('plannerQuickHint')}{draft.subject && <span dir="auto"> · {draft.subject}</span>}</p></>}
          </fieldset>
        </form>
        </div>}
      </main>
      {floatDetails && (details || (suggestionsOpen && normalizedActive === 'today')) && <div data-planner-details-backdrop aria-hidden="true" className="absolute inset-0 z-20 bg-black/20" onClick={() => { setDetails(null); setSuggestionsOpen(false); }} />}
      {suggestionsOpen && normalizedActive === 'today' && !details && <div data-planner-suggestions-pane data-floating={floatDetails ? 'true' : undefined} className={`${floatDetails ? 'absolute inset-y-0 [inset-inline-end:0] z-30 w-[min(340px,100%)] shadow-xl' : 'shrink-0 w-[340px]'} min-w-0 overflow-y-auto border-s border-subtle bg-surface`}>
        <PlannerSuggestionsPanel
          tasks={tasks}
          lists={sortedLists}
          today={today}
          includeDueTodayInMyDay={prefs.showDueTodayInMyDay}
          busy={busy}
          onAddToMyDay={task => void addToMyDay(task)}
          onToggleCompleted={task => void toggleCompleted(task)}
          onSelectTask={task => edit(task)}
          onClose={() => setSuggestionsOpen(false)}
        />
      </div>}
      {details && <div data-planner-details-pane data-floating={floatDetails ? 'true' : undefined} className={`${floatDetails ? 'absolute inset-y-0 [inset-inline-end:0] z-30 w-[min(340px,100%)] shadow-xl' : 'shrink-0 w-[340px]'} min-w-0 overflow-y-auto border-s border-subtle bg-surface`}>
        <PlannerTaskDetails key={details.id} task={details} lists={sortedLists} subjects={subjects} studiedSeconds={studied[details.id]} prefs={prefs} onPromoteStep={promoteStepFromDetails} onDeleteTask={deleteTaskWithConfirm} className="border-0 rounded-none min-h-full"
          staleCount={stale.length} onSkipAll={async () => { await skipToCurrent(); const fresh = (await reload()).find(task => task.id === details.id); if (fresh) setDetails(fresh); }}
          onSaved={async saved => { await reload(); setDetails(saved); }}
          onDeleted={async () => { setDetails(null); await reload(); }}
          onClose={() => setDetails(null)} />
      </div>}
      {contextMenu && <div ref={contextMenuRef} role="menu" data-planner-context-menu style={{ left: contextMenu.x, top: contextMenu.y }} className="fixed z-50 w-64 rounded-xl border border-subtle bg-surface p-1.5 text-sm text-main shadow-xl space-y-0.5">
        <button type="button" role="menuitem" data-planner-ctx-myday className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start hover:bg-surface-hover" onClick={() => { const tsk = contextMenu.task; setContextMenu(null); void toggleMyDay(tsk); }}>
          <span>{t(contextMenu.task.myDay === today ? 'plannerRemoveFromMyDay' : 'plannerAddToMyDay')}</span>
          <kbd className="text-xs text-muted">Ctrl+T</kbd>
        </button>
        <button type="button" role="menuitem" data-planner-ctx-important className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start hover:bg-surface-hover" onClick={() => { const tsk = contextMenu.task; setContextMenu(null); void toggleImportant(tsk); }}>
          <span>{t(contextMenu.task.important ? 'plannerRemoveImportance' : 'plannerMarkImportant')}</span>
        </button>
        <button type="button" role="menuitem" data-planner-ctx-complete className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start hover:bg-surface-hover" onClick={() => { const tsk = contextMenu.task; setContextMenu(null); void toggleCompleted(tsk); }}>
          <span>{t(contextMenu.task.status === 'completed' ? 'plannerMarkNotCompleted' : 'plannerMarkCompleted')}</span>
          <kbd className="text-xs text-muted">Ctrl+D</kbd>
        </button>
        <div className="my-1 border-t border-subtle" />
        <button type="button" role="menuitem" data-planner-ctx-due-today className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start hover:bg-surface-hover" onClick={() => { const tsk = contextMenu.task; setContextMenu(null); void perform(async () => { const saved = await window.electronAPI.planner.save({ ...tsk, dueDate: today, ...(prefs.showDueTodayInMyDay ? { myDay: today } : {}), expectedUpdatedAt: tsk.updatedAt }); if (details?.id === saved.id) edit(saved); }); }}>
          <span>{t('plannerDueToday')}</span>
        </button>
        <button type="button" role="menuitem" data-planner-ctx-due-tomorrow className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start hover:bg-surface-hover" onClick={() => { const tsk = contextMenu.task; const tomorrow = civilDate(addCivilDays(new Date(), 1)); setContextMenu(null); void perform(async () => { const saved = await window.electronAPI.planner.save({ ...tsk, dueDate: tomorrow, expectedUpdatedAt: tsk.updatedAt }); if (details?.id === saved.id) edit(saved); }); }}>
          <span>{t('plannerDueTomorrow')}</span>
        </button>
        <button type="button" role="menuitem" data-planner-ctx-pick-date className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start hover:bg-surface-hover" onClick={() => setContextMenu(prev => prev ? { ...prev, pickDate: !prev.pickDate } : null)}>
          <span>{t('plannerPickDate')}</span>
        </button>
        {contextMenu.pickDate && <div className="px-2 py-1"><input type="date" data-planner-ctx-date-input min="1900-01-01" max="2200-12-31" className={`${control} block w-full`} value={contextMenu.task.dueDate || ''} onChange={event => { const tsk = contextMenu.task; const nextDue = event.target.value || null; setContextMenu(null); void perform(async () => { const saved = await window.electronAPI.planner.save({ ...tsk, dueDate: nextDue, ...(nextDue === today && prefs.showDueTodayInMyDay ? { myDay: today } : {}), expectedUpdatedAt: tsk.updatedAt }); if (details?.id === saved.id) edit(saved); }); }} /></div>}
        <div className="my-1 border-t border-subtle" />
        <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={!!contextMenu.moveOpen} data-planner-ctx-move className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start hover:bg-surface-hover" onClick={() => setContextMenu(prev => prev ? { ...prev, moveOpen: !prev.moveOpen } : null)}>
          <span>{t('plannerMoveTaskTo')}</span>
          <ChevronRight size={14} className="rtl:rotate-180 text-muted" />
        </button>
        {contextMenu.moveOpen && <div ref={contextSubmenuRef} role="menu" data-planner-context-submenu className="fixed z-50 w-52 max-h-64 overflow-auto rounded-xl border border-subtle bg-surface p-1.5 text-sm text-main shadow-xl space-y-0.5">
          {lists.map(list => <button key={list.id} type="button" role="menuitem" data-planner-ctx-move-list={list.id} className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-start hover:bg-surface-hover" onClick={() => { const tsk = contextMenu.task; setContextMenu(null); void perform(async () => { const saved = await window.electronAPI.planner.save({ ...tsk, listId: list.id, expectedUpdatedAt: tsk.updatedAt }); if (details?.id === saved.id) edit(saved); }); }}>
            <span aria-hidden="true">{list.icon || <List size={14} />}</span>
            <span className="truncate" dir="auto">{listName(list)}</span>
          </button>)}
        </div>}
        <div className="my-1 border-t border-subtle" />
        <button type="button" role="menuitem" data-planner-ctx-delete className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start text-red-500 hover:bg-surface-hover" onClick={() => { const tsk = contextMenu.task; setContextMenu(null); deleteTaskWithConfirm(tsk); }}>
          <span>{t('plannerDeleteTask')}</span>
          <kbd className="text-xs">{t('uiKeyDelete')}</kbd>
        </button>
      </div>}
    <dialog ref={calendarDialog} data-planner-calendar-dialog dir={dir} onCancel={() => setCalendarOpen(false)} onClose={event => { if (!event.currentTarget.open) setCalendarOpen(false); }} className="m-auto w-[min(64rem,calc(100vw-1rem))] max-h-[90vh] overflow-auto rounded-xl border border-subtle bg-surface p-3 text-main backdrop:bg-black/50">
      <div className="flex justify-between items-center mb-3"><h2 className="font-bold">{t('plannerCalendar')}{subject && <span dir="auto"> · {subject}</span>}</h2><button data-planner-calendar-close className={control} aria-label={t('plannerClose')} onClick={() => setCalendarOpen(false)}><X size={18} /></button></div>
      {calendarOpen && <PlannerCalendar tasks={scoped} adjustment={adjustment} onSelectTask={task => { edit(task); setCalendarOpen(false); }} onPickDate={date => { setDraft(previous => ({ ...previous, dueDate: date, ...(date === today && prefs.showDueTodayInMyDay ? { myDay: today } : {}) })); setCalendarOpen(false); quickInput.current?.focus(); }} />}
    </dialog>
    <dialog ref={managementDialog} dir={dir} onCancel={() => setManagement(null)} className="m-auto w-[min(26rem,calc(100vw-1rem))] max-h-[90vh] overflow-auto rounded-2xl border border-subtle bg-surface p-5 text-main shadow-xl backdrop:bg-black/40">
      {management && <form data-planner-management onSubmit={event => { event.preventDefault(); void saveManagement(); }} className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-text truncate" dir="auto">
            {management.kind === 'group'
              ? (management.original ? t('plannerGroupDialogTitle', { name: management.original }) : t('plannerEditGroup'))
              : (management.name.trim() ? t('plannerListDialogTitle', { name: management.name.trim() }) : t('plannerEditList'))}
          </h2>
          <button type="button" aria-label={t('plannerClose')} title={t('plannerClose')} onClick={() => setManagement(null)} className="rounded-lg p-1.5 text-text-muted hover:bg-canvas hover:text-text cursor-pointer"><X size={16} aria-hidden="true" /></button>
        </div>
        <label className="block space-y-1 text-sm font-medium text-text">
          <span>{t('plannerName')}</span>
          <input data-planner-management-name autoFocus required maxLength={100} dir="auto" className={`${control} block w-full`} value={management.name} onChange={event => setManagement({ ...management, name: event.target.value })} />
        </label>
        {management.kind === 'list' && <>
          <div className="grid grid-cols-[5.5rem_1fr] gap-3">
            <label className="block space-y-1 text-sm font-medium text-text">
              <span>{t('plannerSign')}</span>
              <input maxLength={100} dir="auto" className={`${control} block w-full text-center`} value={management.icon} onChange={event => setManagement({ ...management, icon: event.target.value })} />
            </label>
            <label className="block space-y-1 text-sm font-medium text-text">
              <span>{t('plannerGroup')}</span>
              <select data-planner-management-group className={`${control} block w-full`} value={management.groupName} onChange={event => setManagement({ ...management, groupName: event.target.value })}><option value="">{t('plannerNoGroup')}</option>{groupNames.map(name => <option key={name}>{name}</option>)}</select>
            </label>
          </div>
          <p className="text-xs text-text-muted">{t('plannerDragListHint')}</p>
        </>}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-subtle/60">
          {(management.original || (management.id && management.id !== DEFAULT_TASK_LIST)) ? (
            <button data-planner-management-delete type="button" disabled={busy} className="rounded-lg px-2.5 py-2 text-sm text-danger hover:bg-canvas cursor-pointer disabled:opacity-40" onClick={deleteManagement}>
              {t(management.kind === 'group' ? 'plannerDeleteGroupEllipsis' : 'plannerDeleteListEllipsis')}
            </button>
          ) : <span />}
          <button data-planner-management-save type="submit" disabled={busy} className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-contrast hover:bg-primary/90 cursor-pointer disabled:opacity-40">
            {t(management.kind === 'group' ? 'plannerSaveGroup' : 'plannerSaveList')}
          </button>
        </div>
      </form>}
    </dialog>
  </section>;
}
