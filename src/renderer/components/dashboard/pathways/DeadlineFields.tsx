'use client';
// KEY-754: the exam date (curriculum) or deadline (research) of a pathway. Optional; quick presets beside a date
// field; study days with Friday off by default; the last stage kept for final review; and a fit check before saving.

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { Button, Modal } from '../../ui';
import { useToast } from '../../ui/Toast';
import { DEADLINE_PRESETS, planFit, presetDate, type DeadlinePresetId } from '../../../../shared/pathway-focus';
import { DEFAULT_WEEKDAY_MINUTES, DEFAULT_STUDY_DAY_MINUTES, MAX_MILESTONES, type CurriculumExamConfig, type PathwayMilestone } from '../../../../shared/curriculum-exam';
import { addCivilDays, civilDate, parseCivilDate } from '../../../../shared/study-planner';
import type { PathwayKind } from '../../../../shared/pathways';
import type { TranslationKey } from '../../../translations';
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

export function DeadlineFields({ kind, value, onChange, outline, stageCount }: {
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
  return <fieldset className="flex flex-col gap-3" data-pathway-deadline>
    <legend className="mb-1 text-sm font-bold">{legend} <span className="font-normal text-text-muted">{t('pwOptional')}</span></legend>
    <div className="flex flex-wrap gap-2">
      {DEADLINE_PRESETS.map(row => <button key={row.id} type="button" aria-pressed={preset === row.id && !picking} data-deadline-preset={row.id}
        onClick={() => { setPicking(false); onChange({ ...value, date: presetDate(today, row.id) }); }}
        className={`h-9 rounded-full px-3.5 text-sm ${preset === row.id && !picking ? 'border-2 border-primary bg-primary/10 font-bold text-primary-text' : 'border border-border bg-surface-raised'}`}>{t(PRESET_LABEL[row.id])}</button>)}
      <button type="button" aria-pressed={picking || (preset === null && value.date !== null)} data-deadline-preset="pick" onClick={() => setPicking(true)}
        className={`h-9 rounded-full px-3.5 text-sm ${picking || (preset === null && value.date !== null) ? 'border-2 border-primary bg-primary/10 font-bold text-primary-text' : 'border border-border bg-surface-raised'}`}>{t('pwPresetPick')}</button>
    </div>
    {(picking || value.date) && <label className="flex flex-col gap-1.5 text-sm">{t('pwDate')}
      <input type="date" className={field} min={civilDate(addCivilDays(parseCivilDate(today), 1))} value={value.date ?? ''} data-deadline-date
        onChange={event => onChange({ ...value, date: event.target.value || null })} />
      {value.date && <span className="text-xs text-text-muted">{dates.long(value.date)}</span>}
    </label>}
    {value.date && <>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm" id="pw-study-days">{t('pwStudyDays')}</span>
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
    <div>
      <span className="text-sm font-bold">{t(kind === 'research' ? 'pwEarlierDeadlines' : 'pwEarlierExams')}</span>
      <p className="text-xs text-text-muted">{t('pwEarlierHint')}</p>
    </div>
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

export async function saveDeadline(pathwayId: string, value: DeadlineValue): Promise<CurriculumExamConfig | null> {
  // An earlier date with no day picked is left out; with no main date there are no earlier ones either.
  const milestones = value.date ? value.milestones.filter(row => row.date).map(row => ({ id: row.id, label: row.label.trim(), date: row.date, ...(row.untilStage ? { untilStage: row.untilStage } : {}) })) : [];
  return await window.electronAPI.pathwayExam?.saveConfig?.({ pathwayId, examDate: value.date, availableMinutesPerDay: value.minutes, finalReview: value.finalReview, milestones }) ?? null;
}

/** The date of an existing pathway, changed from its own page. */
export function DeadlineDialog({ open, onClose, kind, pathwayId, config, outline, stageCount, onSaved }: {
  open: boolean; onClose: () => void; kind: PathwayKind; pathwayId: string; config: CurriculumExamConfig | null;
  outline: { section: string }[]; stageCount: number; onSaved: () => void;
}) {
  const { t, dir } = useThemeLanguage();
  const { showToast } = useToast();
  const [value, setValue] = useState<DeadlineValue>(() => deadlineFromConfig(config));
  useEffect(() => { if (open) setValue(deadlineFromConfig(config)); }, [open, config]);
  if (!open) return null;
  const save = async () => {
    try { await saveDeadline(pathwayId, value); showToast({ message: t('pwDeadlineSaved') }); onSaved(); onClose(); }
    catch { showToast({ message: t('pathwayError') }); }
  };
  return <Modal asChild open onClose={onClose} label={t(kind === 'research' ? 'pwDeadline' : 'pwDeadlineLegend')}>
    <div dir={dir} data-pathway-deadline-dialog className="fixed inset-0 z-[200] flex items-start justify-center overflow-auto bg-black/40 p-4 pt-[10vh] outline-none"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="w-full max-w-lg space-y-5 rounded-2xl bg-surface p-6 shadow-xl">
        <DeadlineFields kind={kind} value={value} onChange={setValue} outline={outline} stageCount={stageCount} />
        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button data-deadline-save onClick={() => void save()}>{t('save')}</Button>
        </div>
      </div>
    </div>
  </Modal>;
}
