'use client';
import { useMemo, useState } from 'react';
import { CalendarDays, Plus, Repeat, Star, StickyNote, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import {
  DEFAULT_TASK_LIST,
  plannerSuggestionSections,
  type StudyTask,
  type TaskList,
} from '../../../shared/study-planner';
import type { TranslationKey } from '../../translations';

const INITIAL_VISIBLE = 5;

type SectionKey = 'earlier' | 'later' | 'recent';

export function PlannerSuggestionsPanel({
  tasks,
  lists,
  today,
  includeDueTodayInMyDay,
  busy,
  onAddToMyDay,
  onToggleCompleted,
  onSelectTask,
  onClose,
}: {
  tasks: StudyTask[];
  lists: TaskList[];
  today: string;
  includeDueTodayInMyDay: boolean;
  busy: boolean;
  onAddToMyDay: (task: StudyTask) => void;
  onToggleCompleted: (task: StudyTask) => void;
  onSelectTask: (task: StudyTask) => void;
  onClose: () => void;
}) {
  const { t, lang } = useThemeLanguage();
  const [expanded, setExpanded] = useState<Record<SectionKey, boolean>>({
    earlier: false,
    later: false,
    recent: false,
  });

  const sections = useMemo(
    () => plannerSuggestionSections(tasks, today, { includeDueTodayInMyDay }),
    [tasks, today, includeDueTodayInMyDay],
  );

  const listMap = useMemo(() => new Map(lists.map(list => [list.id, list])), [lists]);
  const listLabel = (listId?: string) => {
    const list = listMap.get(listId || DEFAULT_TASK_LIST);
    if (!list) return t('plannerTasks');
    return list.id === DEFAULT_TASK_LIST && list.name === 'Tasks' ? t('plannerTasks') : list.name;
  };
  const listIcon = (listId?: string) => listMap.get(listId || DEFAULT_TASK_LIST)?.icon ?? null;

  const sectionDefs: readonly { key: SectionKey; labelKey: TranslationKey; items: StudyTask[] }[] = [
    { key: 'earlier', labelKey: 'plannerSuggestionsEarlier', items: sections.earlier },
    { key: 'later', labelKey: 'plannerSuggestionsLater', items: sections.later },
    { key: 'recent', labelKey: 'plannerSuggestionsRecent', items: sections.recent },
  ];

  const totalCount = sections.earlier.length + sections.later.length + sections.recent.length;

  return (
    <aside
      data-planner-suggestions
      aria-label={t('plannerSuggestions')}
      className="flex min-h-full flex-col bg-surface text-main"
    >
      <div className="flex items-center justify-between gap-2 border-b border-subtle px-4 py-3">
        <h2 className="text-base font-bold">{t('plannerSuggestions')}</h2>
        <button
          type="button"
          data-planner-suggestions-close
          aria-label={t('plannerClose')}
          title={t('plannerClose')}
          onClick={onClose}
          className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-hover hover:text-main"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {totalCount === 0 && (
          <p data-planner-suggestions-empty className="px-1 text-xs leading-relaxed text-muted">
            {t('plannerNoSuggestions')}
          </p>
        )}

        {sectionDefs.map(({ key, labelKey, items }) => {
          if (!items.length) return null;
          const isExpanded = expanded[key];
          const shown = isExpanded ? items : items.slice(0, INITIAL_VISIBLE);
          const hasMore = items.length > INITIAL_VISIBLE;

          return (
            <section
              key={key}
              data-planner-suggestions-section={key}
              aria-label={t(labelKey)}
              className="space-y-1"
            >
              <h3 className="px-1 pb-1 text-xs font-semibold text-muted">{t(labelKey)}</h3>
              <div className="divide-y divide-subtle/60">
                {shown.map(task => {
                  const overdue = !!task.dueDate && task.dueDate < today;
                  const icon = listIcon(task.listId);
                  return (
                    <div
                      key={task.id}
                      data-planner-suggestion={task.id}
                      className="flex items-start gap-2.5 py-2.5 px-1"
                    >
                      <input
                        type="checkbox"
                        data-planner-suggestion-complete={task.id}
                        aria-label={t('plannerCompleted')}
                        disabled={busy}
                        checked={task.status === 'completed'}
                        onChange={() => onToggleCompleted(task)}
                        className="mt-0.5 size-4 shrink-0 appearance-none rounded-full border-2 border-subtle checked:border-pale-sky-500 checked:bg-pale-sky-500 focus-visible:outline-2"
                      />
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => onSelectTask(task)}
                          dir="auto"
                          className="block w-full text-start text-sm leading-snug break-words hover:underline"
                        >
                          {task.title}
                        </button>
                        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted leading-relaxed">
                          <span className="inline-flex items-center gap-1" dir="auto">
                            {icon && <span aria-hidden="true">{icon}</span>}
                            <span>{listLabel(task.listId)}</span>
                          </span>
                          {task.important && (
                            <Star size={11} aria-label={t('plannerStar')} className="fill-pale-sky-500 text-pale-sky-500 shrink-0" />
                          )}
                          {task.dueDate && (
                            <time
                              dateTime={task.dueDate}
                              className={`inline-flex items-center gap-1 ${overdue ? 'text-red-500 font-medium' : ''}`}
                            >
                              <CalendarDays size={11} aria-hidden="true" className="shrink-0" />
                              {new Intl.DateTimeFormat(lang, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(task.dueDate + 'T12:00:00'))}
                            </time>
                          )}
                          {task.recurrence && <Repeat size={11} aria-label={t('plannerRepeat')} className="shrink-0" />}
                          {task.description && <StickyNote size={11} aria-label={t('plannerDescription')} className="shrink-0" />}
                        </div>
                      </div>
                      <button
                        type="button"
                        data-planner-suggestion-add={task.id}
                        aria-label={t('plannerAddToMyDay')}
                        title={t('plannerAddToMyDay')}
                        disabled={busy}
                        onClick={() => onAddToMyDay(task)}
                        className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md text-pale-sky-500 hover:bg-surface-hover"
                      >
                        <Plus size={16} />
                      </button>
                    </div>
                  );
                })}
              </div>
              {hasMore && (
                <button
                  type="button"
                  data-planner-suggestions-more={key}
                  onClick={() => setExpanded(prev => ({ ...prev, [key]: !prev[key] }))}
                  className="block w-full rounded-lg py-1.5 text-center text-xs font-medium text-pale-sky-500 hover:bg-surface-hover"
                >
                  {t(isExpanded ? 'plannerSuggestionsLess' : 'plannerSuggestionsMore')}
                </button>
              )}
            </section>
          );
        })}
      </div>
    </aside>
  );
}
