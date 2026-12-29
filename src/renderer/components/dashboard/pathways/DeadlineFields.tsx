'use client';
// KEY-754: the exam date (curriculum) or deadline (research) of a pathway. Optional; quick presets beside a date
// field; study days with Friday off by default; the last stage kept for final review; and a fit check before saving.

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Pin, Plus, X } from 'lucide-react';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { Button, Modal } from '../../ui';
import { useToast } from '../../ui/Toast';
import { DEADLINE_PRESETS, planFit, presetDate, type DeadlinePresetId } from '../../../../shared/pathway-focus';
import { DEFAULT_WEEKDAY_MINUTES, DEFAULT_STUDY_DAY_MINUTES, MAX_MILESTONES, type CurriculumExamConfig, type PathwayMilestone, type ReplanResult } from '../../../../shared/curriculum-exam';
import { addCivilDays, civilDate, parseCivilDate } from '../../../../shared/study-planner';
import type { PathwayKind } from '../../../../shared/pathways';
import type { TranslationKey } from '../../../translations';
import { Segments } from '../../add-material/add-ui';
import { field, useDates } from './pathway-ui';

export interface DeadlineValue {
  date: string | null;
  minutes: Record<number, number>;
  finalReview: boolean;
  /** KEY-756: earlier exams or deadlines before the main date. */
  milestones: PathwayMilestone[];
}

export const emptyDeadline = (): DeadlineValue => ({ date: null, minutes: { ...DEFAULT_WEEKDAY_MINUTES }, finalReview: true, milestones: [] });
export const deadlineFromConfig = (config: CurriculumExamConfig | null): DeadlineValue => ({
  date: config?.examDate ?? null,
  minutes: { ...DEFAULT_WEEKDAY_MINUTES, ...(config?.availableMinutesPerDay ?? {}) },
  finalReview: config ? Boolean(config.finalReview) : true,
  milestones: config?.milestones ? config.milestones.map(row => ({ ...row })) : [],
});

const newMilestoneId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Saturday first, as the week is laid out in the planner. */
const WEEK = [6, 0, 1, 2, 3, 4, 5];
const PRESET_LABEL: Record<DeadlinePresetId, TranslationKey> = { none: 'pwPresetNone', twoWeeks: 'pwPresetTwoWeeks', month: 'pwPresetMonth', threeMonths: 'pwPresetThreeMonths' };

export function DeadlineFields({ kind, value, onChange, outline, stageCount, children }: {
  /** Shown below the sentence that says whether it fits. */
  children?: React.ReactNode;
  kind: PathwayKind;
  value: DeadlineValue;
  onChange: (next: DeadlineValue) => void;
  /** Steps with their stage, for the fit check. */
  outline: { section: string }[];
  stageCount: number;
}) {
  const { t, lang } = useThemeLanguage();
  const dates = useDates();
  const today = civilDate(new Date());
  const [picking, setPicking] = useState(false);
  const preset = DEADLINE_PRESETS.find(row => (row.days === null ? value.date === null : value.date === presetDate(today, row.id)))?.id ?? null;
  const fit = useMemo(() => value.date ? planFit(outline, today, value.date, { availableMinutesPerDay: value.minutes, defaultStepMinutes: 30 }, value.finalReview && kind === 'curriculum') : null,
    [outline, today, value, kind]);
  const dayName = (weekday: number) => {
    // 2026-12-19 is a Saturday; walk from it to name each weekday in the user's language.
    const base = parseCivilDate('2026-12-19');
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en-GB', { weekday: 'short' }).format(addCivilDays(base, (weekday + 1) % 7));
  };
  const legend = t(kind === 'research' ? 'pwDeadline' : 'pwDeadlineLegend');
  const stages = useMemo(() => [...new Set(outline.map(row => row.section))].filter(Boolean), [outline]);
  return <fieldset className="flex flex-col gap-4" data-pathway-deadline>
    <legend id="pw-deadline" className="mb-3 text-[15px] font-bold">{legend} <span className="font-normal text-text-muted">{t('pwOptional')}</span></legend>
    <Segments labelledBy="pw-deadline" mark="deadline-preset" value={picking || preset === null ? 'pick' : preset} options={[...DEADLINE_PRESETS.map(row => ({ id: row.id as DeadlinePresetId | 'pick', label: t(PRESET_LABEL[row.id]) })), { id: 'pick' as const, label: t('pwPresetPick') }]}
      onChange={id => { setPicking(id === 'pick'); if (id !== 'pick') onChange({ ...value, date: presetDate(today, id) }); }} />
    {(picking || value.date) && <label className="flex flex-col gap-1.5 text-[15px]">{t('pwDate')}
      <input type="date" className={field} min={civilDate(addCivilDays(parseCivilDate(today), 1))} value={value.date ?? ''} data-deadline-date
        onChange={event => onChange({ ...value, date: event.target.value || null })} />
      {value.date && <span className="text-xs text-text-muted">{dates.long(value.date)}</span>}
    </label>}
    {value.date && <>
      <div className="flex flex-col gap-1.5">
        <span className="text-[15px]" id="pw-study-days">{t('pwStudyDays')}</span>
        <div role="group" aria-labelledby="pw-study-days" className="flex flex-wrap gap-1.5">
          {WEEK.map(day => {
            const on = (value.minutes[day] ?? 0) > 0;
            return <button key={day} type="button" aria-pressed={on} data-deadline-day={day}
              onClick={() => onChange({ ...value, minutes: { ...value.minutes, [day]: on ? 0 : DEFAULT_STUDY_DAY_MINUTES } })}
              className={`h-9 min-w-11 rounded-lg px-2 text-xs ${on ? 'bg-primary text-primary-contrast' : 'border border-dashed border-border-hover bg-canvas text-text-muted'}`}>{dayName(day)}</button>;
          })}
        </div>
      </div>
      {kind === 'curriculum' && stageCount >= 2 && <label className="flex items-start gap-2.5 text-sm leading-relaxed">
        <input type="checkbox" checked={value.finalReview} onChange={event => onChange({ ...value, finalReview: event.target.checked })} data-deadline-final-review className="mt-1 size-5 shrink-0 accent-[var(--color-primary)]" />
        <span><strong>{t('pwKeepFinalReview')}</strong> {t('pwKeepFinalReviewHint')}</span>
      </label>}
      <Milestones kind={kind} value={value} onChange={onChange} stages={stages} />
      {fit && outline.length > 0 && <p role="status" data-deadline-fit={fit.fits ? 'fits' : 'tight'}
        className={`rounded-xl px-3 py-2.5 text-sm leading-relaxed ${fit.fits ? 'bg-primary/10 text-primary-text' : 'bg-accent/12 text-text'}`}>
        {fit.studyDays === 0 ? t('pwNoDays')
          : fit.fits ? `${t('pwFits', { steps: dates.number(fit.steps), days: dates.number(fit.studyDays) })}${fit.reviewStart ? ` ${t('pwFitsReview', { date: dates.short(fit.reviewStart) })}` : ''}`
          : t('pwTooTight', { steps: dates.number(fit.steps), days: dates.number(fit.studyDays) })}
      </p>}
      {children}
    </>}
  </fieldset>;
}

/** KEY-756: earlier exams (a midterm before the final), each with a name, a date and the stage it covers up to. */
function Milestones({ kind, value, onChange, stages }: { kind: PathwayKind; value: DeadlineValue; onChange: (next: DeadlineValue) => void; stages: string[] }) {
  const { t } = useThemeLanguage();
  const dates = useDates();
  const today = civilDate(new Date());
  const set = (id: string, patch: Partial<PathwayMilestone>) => onChange({ ...value, milestones: value.milestones.map(row => row.id === id ? { ...row, ...patch } : row) });
  const add = () => onChange({ ...value, milestones: [...value.milestones, { id: newMilestoneId(), label: '', date: '' }] });
  const remove = (id: string) => onChange({ ...value, milestones: value.milestones.filter(row => row.id !== id) });
  const showStages = kind === 'curriculum' && stages.length >= 2;
  return <div className="flex flex-col gap-2" data-deadline-milestones>
    {value.milestones.length > 0 && <div>
      <span className="text-[15px]">{t(kind === 'research' ? 'pwEarlierDeadlines' : 'pwEarlierExams')}</span>
      <p className="text-[13px] text-text-muted">{t('pwEarlierHint')}</p>
    </div>}
    {value.milestones.map(row => <div key={row.id} data-deadline-milestone={row.id} className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-canvas/50 p-2.5">
      <label className="flex min-w-36 flex-1 flex-col gap-1 text-xs">{t('pwMilestoneName')}
        <input className={field} value={row.label} maxLength={80} dir="auto" placeholder={t('pwMilestonePlaceholder')} data-milestone-name
          onChange={event => set(row.id, { label: event.target.value })} />
      </label>
      <label className="flex flex-col gap-1 text-xs">{t('pwDate')}
        <input type="date" className={field} min={civilDate(addCivilDays(parseCivilDate(today), 1))} value={row.date} data-milestone-date
          onChange={event => set(row.id, { date: event.target.value })} />
      </label>
      {showStages && <label className="flex min-w-36 flex-col gap-1 text-xs">{t('pwMilestoneCovers')}
        <select className={field} value={row.untilStage ?? ''} data-milestone-stage onChange={event => set(row.id, { untilStage: event.target.value || undefined })}>
          <option value="">{t('pwMilestoneWhole')}</option>
          {stages.map(stage => <option key={stage} value={stage}>{stage}</option>)}
        </select>
      </label>}
      <button type="button" aria-label={t('pwMilestoneRemove')} title={t('pwMilestoneRemove')} data-milestone-remove onClick={() => remove(row.id)}
        className="mb-1 rounded-lg p-2 text-text-muted hover:bg-surface-hover hover:text-text"><X className="size-4" aria-hidden="true" /></button>
      {row.date && <span className="basis-full text-xs text-text-muted">{dates.long(row.date)}</span>}
    </div>)}
    {value.milestones.length < MAX_MILESTONES && <button type="button" data-deadline-milestone-add onClick={add}
      className="inline-flex items-center gap-1.5 self-start rounded-lg px-2 py-1.5 text-sm font-semibold text-primary-text hover:bg-primary/10">
      <Plus className="size-4" aria-hidden="true" />{t(kind === 'research' ? 'pwAddEarlierDeadline' : 'pwAddEarlierExam')}
    </button>}
  </div>;
}

const deadlineConfig = (value: DeadlineValue) => {
  // An earlier date with no day picked is left out; with no main date there are no earlier ones either.
  const milestones = value.date ? value.milestones.filter(row => row.date).map(row => ({ id: row.id, label: row.label.trim(), date: row.date, ...(row.untilStage ? { untilStage: row.untilStage } : {}) })) : [];
  return { examDate: value.date, availableMinutesPerDay: value.minutes, finalReview: value.finalReview, milestones };
};

export async function saveDeadline(pathwayId: string, value: DeadlineValue, finished = false): Promise<CurriculumExamConfig | null> {
  return await window.electronAPI.pathwayExam?.saveConfig?.({ pathwayId, ...deadlineConfig(value), finished }) ?? null;
}

/** KEY-956 (PTH-03): the plan day by day, made from what is chosen now; nothing is saved by looking at it. */
function DayByDay({ pathwayId, value, plan, onPlan, write, onWrite }: {
  pathwayId: string; value: DeadlineValue; plan: ReplanResult | null; onPlan: (plan: ReplanResult | null) => void; write: boolean; onWrite: (write: boolean) => void;
}) {
  const { t, lang } = useThemeLanguage();
  const dates = useDates();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const timer = setTimeout(() => {
      void window.electronAPI.pathwayExam.previewReplan(pathwayId, lang, deadlineConfig(value)).then(made => { if (alive) onPlan(made); }, () => { if (alive) onPlan(null); });
    }, 150);
    return () => { alive = false; clearTimeout(timer); };
  }, [open, pathwayId, lang, value, onPlan]);
  const rows = plan?.suggestedSchedule ?? [];
  return <div data-deadline-days className="flex flex-col gap-2">
    <button type="button" aria-expanded={open} data-deadline-days-toggle onClick={() => { if (open) onWrite(false); setOpen(!open); }} className="inline-flex min-h-9 items-center gap-2 self-start rounded-lg px-1 text-sm font-semibold hover:text-primary-text focus-visible:outline-2 focus-visible:outline-focus">
      <ChevronDown className={`size-4 ${open ? '' : '-rotate-90 rtl:rotate-90'}`} aria-hidden="true" />{t('pwDayByDay')}
    </button>
    {open && plan && <>
      {rows.length > 0 && <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-xl border border-border text-sm">
        {rows.map(row => <li key={row.itemId} data-deadline-day-row className="flex items-center justify-between gap-3 px-3.5 py-2">
          <span dir="auto" className="min-w-0 truncate">{row.title}</span>
          <span className="flex shrink-0 items-center gap-1.5 text-text-muted">{row.isPinnedDate && <Pin className="size-3.5" role="img" aria-label={t('pathwayExamPinnedDate')} />}{dates.short(row.suggestedDate)}</span>
        </li>)}
      </ul>}
      {!plan.fits && plan.droppedOrShortenedSuggestions.length > 0 && <div className="text-sm leading-relaxed text-text-muted"><p>{t('pathwayExamDropSuggestionsTitle')}</p>
        <ul className="list-disc ps-5">{plan.droppedOrShortenedSuggestions.map(row => <li key={row.section}>{t(row.reason === 'already_mastered' ? 'pathwayExamDropMastered' : 'pathwayExamDropProficient', { section: row.section })}</li>)}</ul></div>}
      {rows.some(row => row.taskId) && <label className="flex items-start gap-2.5 text-sm leading-relaxed">
        <input type="checkbox" data-deadline-days-write checked={write} onChange={event => onWrite(event.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--color-primary)]" />
        <span><strong>{t('pwWriteDays')}</strong> {t('pwWriteDaysHint')}</span>
      </label>}
    </>}
  </div>;
}

/** The date of an existing pathway, changed from its own page. */
export function DeadlineDialog({ open, onClose, kind, pathwayId, name, config, outline, stageCount, onSaved }: {
  open: boolean; onClose: () => void; kind: PathwayKind; pathwayId: string; name: string; config: CurriculumExamConfig | null;
  outline: { section: string }[]; stageCount: number; onSaved: () => void;
}) {
  const { t, dir, lang } = useThemeLanguage();
  const { showToast } = useToast();
  const [value, setValue] = useState<DeadlineValue>(() => deadlineFromConfig(config));
  const [plan, setPlan] = useState<ReplanResult | null>(null), [write, setWrite] = useState(false);
  useEffect(() => { if (open) { setValue(deadlineFromConfig(config)); setPlan(null); setWrite(false); } }, [open, config]);
  if (!open) return null;
  const save = async () => {
    try {
      await saveDeadline(pathwayId, value);
      // Made once more from what was just saved, so the steps never get dates of an older choice.
      if (write && value.date) {
        const made = await window.electronAPI.pathwayExam.previewReplan(pathwayId, lang);
        await window.electronAPI.pathwayExam.applyReplan(pathwayId, made.suggestedSchedule.filter(row => row.taskId).map(row => ({ taskId: row.taskId, date: row.suggestedDate })));
      }
      showToast({ message: t('pwDeadlineSaved') }); onSaved(); onClose();
    } catch { showToast({ message: t('pathwayError') }); }
  };
  return <Modal asChild open onClose={onClose} label={t(kind === 'research' ? 'pwDeadline' : 'pwDeadlineLegend')}>
    <div dir={dir} data-pathway-deadline-dialog className="fixed inset-0 z-[200] flex items-start justify-center overflow-auto bg-black/40 p-4 pt-[10vh] outline-none"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="w-full max-w-xl space-y-5 rounded-2xl bg-surface p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><h2 className="font-display text-xl font-bold">{t(kind === 'research' ? 'pwDeadline' : 'pwExamSchedule')}</h2><p dir="auto" className="truncate text-sm text-text-muted">{name}</p></div>
          <button type="button" onClick={onClose} aria-label={t('close')} title={t('close')} className="grid size-9 shrink-0 place-items-center rounded-lg text-text-muted hover:bg-surface-hover hover:text-text"><X className="size-5" aria-hidden="true" /></button>
        </div>
        <DeadlineFields kind={kind} value={value} onChange={setValue} outline={outline} stageCount={stageCount}>
          {kind === 'curriculum' && outline.length > 0 && <DayByDay pathwayId={pathwayId} value={value} plan={plan} onPlan={setPlan} write={write} onWrite={setWrite} />}
        </DeadlineFields>
        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button data-deadline-save onClick={() => void save()}>{t('save')}</Button>
        </div>
      </div>
    </div>
  </Modal>;
}
