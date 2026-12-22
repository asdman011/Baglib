'use client';

import { useState } from 'react';
import { Play, Trash2 } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { openMemorise } from './MemoriseModal';
import { featureEnabled } from '../../../shared/feature-flags';
import { changePlans, taskText, useMemorisePlans } from '../../libs/memorise-plans';
import { nextDue, planLearnt, planTasks, type MemorisePlan, type MemoriseTask } from '../../../shared/memorise-plan';
import { civilDate, parseCivilDate } from '../../../shared/study-planner';
import type { TranslationKey } from '../../translations';

const KIND: Record<MemoriseTask['kind'], TranslationKey> = { learn: 'memorisePlanLearn', again: 'memorisePlanAgain', review: 'memorisePlanReview' };

/** What is memorised over days, and what is due today (KEY-532). */
export function MemorisePlansPanel() {
  const { t, lang } = useThemeLanguage();
  const { showToast } = useToast();
  const plans = useMemorisePlans();
  const [busy, setBusy] = useState(false);
  const today = civilDate(new Date());
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US', { useGrouping: false });
  const date = (day: string) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'long' }).format(parseCivilDate(day));
  const begin = async (task: MemoriseTask) => {
    setBusy(true);
    try { openMemorise(await taskText(task, lang)); }
    catch { showToast({ message: t('memoriseFailed'), type: 'danger' }); }
    finally { setBusy(false); }
  };
  const remove = (plan: MemorisePlan) => void changePlans(all => all.filter(item => item.id !== plan.id)).then(
    () => showToast({ message: t('memorisePlanRemoved', { name: plan.title }), duration: 8000, action: { label: t('undo'), onClick: () => void changePlans(all => [...all.filter(item => item.id !== plan.id), plan]) } }),
    () => showToast({ message: t('feedbackActionFailed'), type: 'danger' }));
  return <div data-memorise-plans className="space-y-3">
    <p className="text-xs leading-relaxed text-text-muted">{t('memorisePlanHint')}</p>
    {!plans.length && <p data-memorise-plans-empty className="text-sm text-text-muted">{t(featureEnabled('quranMemorisation') ? 'memorisePlanEmpty' : 'memorisePlanEmptyNoQuran')}</p>}
    <ul className="space-y-2">{plans.map(plan => {
      const tasks = planTasks(plan, today), learnt = planLearnt(plan), next = nextDue(plan);
      const last = plan.portions.flatMap(portion => portion.log).sort((a, b) => b.day.localeCompare(a.day))[0];
      return <li key={plan.id} data-memorise-plan={plan.id} data-memorise-tasks={tasks.length} className="space-y-2 rounded-2xl border border-border bg-canvas/50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="min-w-0 text-sm font-bold leading-relaxed"><bdi>{plan.title}</bdi> {plan.portions.at(-1)!.to > 1 && <span className="text-xs font-normal text-text-muted">{number(plan.portions[0].from)}–{number(plan.portions.at(-1)!.to)}</span>}</h3>
          <button type="button" data-memorise-plan-remove aria-label={t('memorisePlanRemove') + ' · ' + plan.title} title={t('memorisePlanRemove')} onClick={() => remove(plan)} className="rounded-lg p-1.5 text-text-muted hover:bg-surface hover:text-danger"><Trash2 className="size-4" /></button>
        </div>
        <div role="progressbar" aria-label={plan.title} aria-valuemin={0} aria-valuemax={plan.portions.length} aria-valuenow={learnt} className="flex h-2 gap-px overflow-hidden rounded-full bg-border">{plan.portions.map(portion => <span key={portion.from} className={'h-full flex-1 ' + (portion.stage === 0 ? 'bg-surface' : portion.stage < 3 ? 'bg-amber-500/60' : 'bg-primary')} />)}</div>
        <p className="flex flex-wrap gap-x-4 text-xs text-text-muted"><span>{t('memorisePlanLearnt', { done: number(learnt), total: number(plan.portions.length) })}</span>{last && <span>{t('memorisePlanLast', { seen: number(last.seen), words: number(last.words) })}</span>}{!tasks.length && next && <span>{t('memorisePlanNext', { date: date(next) })}</span>}</p>
        {tasks.length > 0 && <div className="flex flex-wrap gap-2">{tasks.map(task => <Button key={task.index + task.kind} type="button" size="sm" variant={task === tasks[0] ? 'primary' : 'secondary'} data-memorise-task={task.kind} disabled={busy} icon={<Play className="size-3.5" />} onClick={() => void begin(task)}>{t(KIND[task.kind])} <span dir="ltr">{number(task.portion.from)}{task.portion.to > task.portion.from && `–${number(task.portion.to)}`}</span></Button>)}</div>}
      </li>;
    })}</ul>
  </div>;
}
