'use client';
/** KEY-956, TSK-01: the steps of a pathway stand as one line in Tasks, and have a place of their own at the side. */
import { useState } from 'react';
import { Route } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { openPathway } from '../../utils/pathway-navigation';
import { selectPluralCategory } from '../../../shared/count-format';
import type { TranslationKey } from '../../translations';
import type { PathwayTask } from '../../../shared/pathways';
import type { StudyTask } from '../../../shared/study-planner';

export interface PathwayGroup { id: string; name: string; tasks: StudyTask[] }

/** The open steps by pathway, in the order the pathway has them. */
export function pathwayGroups(tasks: StudyTask[], steps: PathwayTask[]): PathwayGroup[] {
  const byId = new Map(tasks.filter(task => task.status === 'open').map(task => [task.id, task]));
  const groups = new Map<string, PathwayGroup>();
  for (const step of steps) {
    const task = byId.get(step.taskId);
    if (!task) continue;
    const group = groups.get(step.pathwayId) ?? { id: step.pathwayId, name: step.pathway, tasks: [] };
    group.tasks.push(task);
    groups.set(step.pathwayId, group);
  }
  return [...groups.values()];
}

/** Whether a step stands among one's own tasks: when it is for today or late, starred, or put in another list. */
export const standsAlone = (task: StudyTask, today: string, defaultList: string) =>
  task.status === 'open' && (!!task.important || task.myDay === today || !!task.dueDate && task.dueDate <= today) || !!task.listId && task.listId !== defaultList;

const moreKey = (count: number, lang: string): TranslationKey => {
  const form = selectPluralCategory(count, lang === 'ar' ? 'ar' : 'en');
  return form === 'one' ? 'plannerMoreStepsOne' : form === 'two' ? 'plannerMoreStepsTwo' : form === 'few' ? 'plannerMoreStepsFew' : form === 'many' ? 'plannerMoreStepsMany' : 'plannerMoreStepsOther';
};

export function PathwayTaskCards({ groups, surface, renderTask }: { groups: PathwayGroup[]; surface: string; renderTask: (task: StudyTask) => React.ReactNode }) {
  const { t, lang, setViewMode } = useWorkspace();
  const [shown, setShown] = useState<string[]>([]);
  if (!groups.length) return null;
  const number = (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US').format(value);
  return <section data-planner-pathways className="space-y-2 pt-3">
    <h2 className="text-sm font-bold">{t('plannerFromPathways')}</h2>
    {groups.map(group => {
      const open = shown.includes(group.id), more = group.tasks.length - 1;
      return <div key={group.id} className="space-y-2">
        <div data-planner-pathway-card={group.id} className={`flex flex-wrap items-center gap-3 rounded-lg border border-subtle ${surface} px-3 py-2.5`}>
          <Route size={18} aria-hidden="true" className="shrink-0 text-primary-text" />
          <div className="min-w-40 flex-1">
            <p dir="auto" className="break-words font-semibold leading-relaxed">{group.name}</p>
            <p className="text-xs leading-relaxed text-muted">{t('plannerPathwayNext')} <bdi>{group.tasks[0].title}</bdi>{more > 0 && <> · <span>{t(moreKey(more, lang), { count: number(more) })}</span></>}</p>
          </div>
          <button type="button" data-planner-pathway-steps aria-expanded={open} className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-sm hover:bg-surface-hover" onClick={() => setShown(current => open ? current.filter(id => id !== group.id) : [...current, group.id])}>{t(open ? 'plannerHideSteps' : 'plannerShowSteps')}</button>
          <button type="button" data-planner-pathway-open className="rounded-lg px-3 py-1.5 text-sm text-primary-text hover:bg-surface-hover" onClick={() => { setViewMode('pathways'); openPathway({ id: group.id }); }}>{t('plannerOpenPathway')}</button>
        </div>
        {open && <div className="space-y-2 ps-6">{group.tasks.map(renderTask)}</div>}
      </div>;
    })}
  </section>;
}

export function PathwayNav({ groups, active, onSelect }: { groups: PathwayGroup[]; active: string; onSelect: (id: string) => void }) {
  const { t, lang } = useWorkspace();
  if (!groups.length) return null;
  return <div data-planner-pathway-nav className="pt-2">
    <p className="px-3 pb-1 text-xs text-muted">{t('pathwaysTitle')}</p>
    {groups.map(group => <button key={group.id} type="button" data-planner-pathway={group.id} aria-pressed={active === `pathway:${group.id}`} onClick={() => onSelect(`pathway:${group.id}`)}
      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm ${active === `pathway:${group.id}` ? 'bg-pale-sky-500/15 font-medium text-pale-sky-500' : 'hover:bg-surface-hover'}`}>
      <Route size={16} aria-hidden="true" className="shrink-0" /><span dir="auto" className="min-w-0 flex-1 break-words">{group.name}</span>
      <span className="text-xs text-muted">{new Intl.NumberFormat(lang).format(group.tasks.length)}</span>
    </button>)}
  </div>;
}
