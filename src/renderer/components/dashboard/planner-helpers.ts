import {
  daysBetweenCivilDates,
  parseCivilDate,
  type PlannerAPI,
  type StudyTask,
  type TaskList,
  type TaskRecurrence,
} from '../../../shared/study-planner';
import type { TranslationKey } from '../../translations';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
export function localizeDigits(value: string, lang: string): string {
  return lang === 'ar' ? value.replace(/\d/g, d => ARABIC_DIGITS[Number(d)]) : value;
}

export function formatTaskDueDate(
  dueDate: string,
  today: string,
  status: StudyTask['status'],
  lang: string,
  t: Translate,
): { label: string; overdue: boolean } {
  const diff = daysBetweenCivilDates(today, dueDate);
  if (diff === 0) return { label: t('plannerToday'), overdue: false };
  if (diff === 1) return { label: t('plannerTomorrow'), overdue: false };
  if (diff < 0 && status !== 'completed') {
    const days = Math.abs(diff);
    const count = new Intl.NumberFormat(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US').format(days);
    const form = new Intl.PluralRules(lang === 'ar' ? 'ar' : 'en').select(days);
    const key: TranslationKey =
      form === 'one'
        ? 'plannerLateOne'
        : form === 'two'
          ? 'plannerLateTwo'
          : form === 'few'
            ? 'plannerLateFew'
            : 'plannerLateOther';
    return { label: t(key, { count }), overdue: true };
  }
  if (diff === -1) return { label: t('plannerYesterday'), overdue: false };
  const date = parseCivilDate(dueDate);
  const locale = lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-GB';
  if (diff >= 2 && diff <= 6) {
    return {
      label: new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(date),
      overdue: false,
    };
  }
  const sameYear = dueDate.slice(0, 4) === today.slice(0, 4);
  return {
    label: new Intl.DateTimeFormat(
      locale,
      sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' },
    ).format(date),
    overdue: false,
  };
}

export function formatTaskRecurrence(recurrence: TaskRecurrence, lang: string, t: Translate): string {
  switch (recurrence.kind) {
    case 'daily':
      return t('plannerRepeatEveryDay');
    case 'weekdays':
      return t('plannerWeekdays');
    case 'weekly':
      return t('plannerRepeatEveryWeek');
    case 'monthly':
      return t('plannerRepeatEveryMonth');
    case 'yearly':
      return t('plannerRepeatEveryYear');
    case 'custom': {
      const interval = recurrence.interval ?? 1;
      const n = new Intl.NumberFormat(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US').format(interval);
      const unitKey: TranslationKey =
        recurrence.unit === 'days'
          ? 'plannerDays'
          : recurrence.unit === 'months'
            ? 'plannerMonths'
            : 'plannerWeeks';
      return `${t('plannerEvery')} ${n} ${t(unitKey).toLocaleLowerCase()}`;
    }
  }
}

export function formatTaskReminderTime(reminderAt: string, lang: string): string {
  const match = /T(\d{2}):(\d{2})$/.exec(reminderAt);
  if (!match) return reminderAt;
  const hour = Number(match[1]);
  const text = `${hour}:${match[2]}`;
  return localizeDigits(text, lang);
}

export function formatNextOccurrenceWhen(nextDueDate: string, today: string, lang: string, t: Translate): string {
  const diff = daysBetweenCivilDates(today, nextDueDate);
  if (diff === 1) {
    return lang === 'ar' ? t('plannerTomorrow') : t('plannerTomorrow').toLowerCase();
  }
  const date = parseCivilDate(nextDueDate);
  const locale = lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-GB';
  if (diff >= 2 && diff <= 13) {
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(date);
    return diff >= 7 ? t('plannerNextWeekday', { day: weekday }) : weekday;
  }
  const sameYear = nextDueDate.slice(0, 4) === today.slice(0, 4);
  const formatted = new Intl.DateTimeFormat(
    locale,
    sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' },
  ).format(date);
  return t('plannerOnDate', { date: formatted });
}

export interface ListOrderPatch {
  list: TaskList;
  groupName: string | null;
  sortOrder: number;
}

/**
 * TSK-02: pure drag-and-drop list reordering within or across groups.
 * Returns only the lists whose groupName or sortOrder changed.
 */
export function reorderTaskLists(
  sortedLists: readonly TaskList[],
  draggedId: string,
  targetId: string,
): ListOrderPatch[] {
  if (!draggedId || !targetId || draggedId === targetId) return [];
  const dragged = sortedLists.find(item => item.id === draggedId);
  const target = sortedLists.find(item => item.id === targetId);
  if (!dragged || !target) return [];

  const targetGroup = target.groupName || null;
  const sameGroup = (dragged.groupName || null) === targetGroup;
  const siblings = sortedLists.filter(item => (item.groupName || null) === targetGroup);
  const fromIdx = siblings.findIndex(item => item.id === draggedId);
  const withoutDragged = siblings.filter(item => item.id !== draggedId);
  const targetIdxAfterRemove = withoutDragged.findIndex(item => item.id === targetId);
  if (targetIdxAfterRemove < 0) return [];

  const insertAt = sameGroup && fromIdx >= 0 && fromIdx <= targetIdxAfterRemove
    ? targetIdxAfterRemove + 1
    : targetIdxAfterRemove;
  withoutDragged.splice(insertAt, 0, dragged);

  const patches: ListOrderPatch[] = [];
  withoutDragged.forEach((list, index) => {
    const nextGroup = targetGroup;
    if ((list.groupName || null) !== nextGroup || list.sortOrder !== index) {
      patches.push({ list, groupName: nextGroup, sortOrder: index });
    }
  });
  return patches;
}

/** TSK-07: brings a deleted task back exactly as it was, with words typed just before it was deleted. */
export async function restoreDeletedTask(api: Pick<PlannerAPI, 'restore' | 'save'>, snapshot: StudyTask): Promise<StudyTask> {
  const restored = await api.restore(snapshot.id);
  const same = restored.title === snapshot.title && restored.description === snapshot.description;
  return same ? restored : api.save({ ...restored, title: snapshot.title, description: snapshot.description, expectedUpdatedAt: restored.updatedAt });
}
