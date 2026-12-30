'use client';
// KEY-754, KEY-866: one pathway on its own page, a curriculum or a research project: progress by stage, the next step, then the stages.
// A research project has its question on top; everything else is the same.
// Finished stages fold away, the current one is open, and a locked one says what it waits for. In its final review
// the earlier stages fold away so the learner tests themself on the last one (testing and spacing research, see the plan).

import React, { useMemo, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, CalendarDays, Check, ChevronDown, LayoutGrid, List, Lock, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { ContextMenu } from '../../ui/ContextMenu';
import { Button, Menu } from '../../ui';
import type { MenuItemProps } from '../../ui';
import { useToast } from '../../ui/Toast';
import { CoursePictureButton } from '../../courses/CoursePictureButton';
import { sourceOfStep } from './pathway-sources';
import { reorderStageIds, type PathwayFocusEntry, type PathwayStage } from '../../../../shared/pathway-focus';
import { selectPluralCategory, type PluralCategory } from '../../../../shared/count-format';
import type { CurriculumExamConfig } from '../../../../shared/curriculum-exam';
import type { PrerequisitesMap } from '../../../../shared/study-prerequisites';
import type { PathwayDetail, PathwayItem, PathwayTemplate } from '../../../../shared/pathways';
import type { TranslationKey } from '../../../translations';
import { StageMargin, VerbIcon, type OpenSource, type PathwaySourcesModel } from './PathwaySources';
import type { Choice } from './ChoiceMenu';
import { usePartWords } from './part-words';
import { AddStep, dotsButton, field, KindTag, RenamePathwayForm, StepRow, useDates, useDeadlineText, useRemoved, type PathwayActions } from './pathway-ui';
import { PathwayPageTop, topButton } from './PathwayPageTop';
import { DeadlineDialog } from './DeadlineFields';
import { applyOutlineToExistingPathway, buildTemplateChoices, formatPlanSummary, OutlinePlanInput, StagesInOrderToggle, TemplateChoiceList } from './PathwayPlanPicker';
import { summarizeOutline } from '../../../../shared/pathway-model';
import { parseOutline } from '../../../../shared/pathways';

const PAST_PROGRESS_KEY: Record<PluralCategory, TranslationKey> = {
  zero: 'pwPastProgress_zero',
  one: 'pwPastProgress_one',
  two: 'pwPastProgress_two',
  few: 'pwPastProgress_few',
  many: 'pwPastProgress_many',
  other: 'pwPastProgress_other',
};

/** What a research project sets out to answer. */
function Question({ pathway, question, actions }: { pathway: PathwayDetail; question: string; actions: PathwayActions }) {
  const { t } = useThemeLanguage();
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(question);
  const save = () => { void window.electronAPI.pathways.save({ id: pathway.id, name: pathway.name, description: draft.trim(), kind: 'research' }).then(() => { setEditing(false); actions.refresh(); }).catch(actions.fail); };
  if (editing) return <form className="flex flex-col gap-2 rounded-2xl border border-border bg-surface-raised p-4" onSubmit={event => { event.preventDefault(); save(); }}>
    <label className="text-xs font-bold text-text-muted" htmlFor="pw-question">{t('pwResearchQuestion')}</label>
    <textarea id="pw-question" autoFocus rows={3} maxLength={2000} value={draft} onChange={event => setDraft(event.target.value)} placeholder={t('pwQuestionPlaceholder')} dir="auto"
      className="w-full resize-y rounded-xl border border-border bg-surface p-3 font-serif text-xl leading-loose" />
    <div className="flex gap-2"><Button type="submit" size="sm" icon={<Check className="size-4" />}>{t('save')}</Button><Button type="button" size="sm" variant="ghost" onClick={() => { setDraft(question); setEditing(false); }}>{t('cancel')}</Button></div>
  </form>;
  if (!question) return <button type="button" onClick={() => setEditing(true)} data-pathway-question-add className="min-h-11 self-start rounded-xl border border-dashed border-border-hover px-4 text-sm hover:bg-surface-hover">{t('pwAddQuestion')}</button>;
  return <blockquote className="m-0 border-s-[3px] border-primary ps-4" data-pathway-question>
    <span className="block text-xs font-bold text-text-muted">{t('pwResearchQuestion')}</span>
    <p dir="auto" className="font-serif text-[22px] leading-loose">{question}</p>
    <button type="button" onClick={() => setEditing(true)} className="min-h-9 text-sm text-focus hover:underline">{t('pwEditQuestion')}</button>
  </blockquote>;
}

/** PTH-10: three ways to begin on an empty pathway page, keeping name, sources and exam date intact. */
function EmptyPathwayStarter({
  pathway,
  templates,
  actions,
  onStepAdded,
  onTemplateRemoved,
}: {
  pathway: PathwayDetail;
  templates: readonly PathwayTemplate[];
  actions: PathwayActions;
  onStepAdded?: (step: PathwayItem) => void;
  onTemplateRemoved?: (id: string) => void;
}) {
  const { t, lang } = useThemeLanguage();
  const { showToast } = useToast();
  const [choice, setChoice] = useState<'none' | 'step' | 'template' | 'outline'>('none');
  const [chosenTemplate, setChosenTemplate] = useState('staged');
  const [outline, setOutline] = useState('');
  const [inOrder, setInOrder] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const planChoices = useMemo(() => buildTemplateChoices(templates, t), [templates, t]);
  const selectedTemplate = planChoices.find(row => row.id === chosenTemplate) ?? planChoices[0] ?? null;
  const activeOutline = choice === 'template' ? (selectedTemplate?.outline ?? '') : choice === 'outline' ? outline : '';
  const parsedSteps = useMemo(() => parseOutline(activeOutline), [activeOutline]);
  const summary = useMemo(() => summarizeOutline(activeOutline), [activeOutline]);
  const stageCount = summary.sections.length;
  const planSummary = summary.steps > 0 ? formatPlanSummary(stageCount, summary.steps, lang === 'ar' ? 'ar' : 'en', t) : '';

  const removeTemplate = (id: string) => {
    void window.electronAPI.pathways.removeTemplate(id).then(() => {
      onTemplateRemoved?.(id);
      if (chosenTemplate === id) setChosenTemplate('staged');
    }).catch(() => setFailed(true));
  };

  const applyPlan = async () => {
    if (!parsedSteps.length || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await applyOutlineToExistingPathway({
        pathwayId: pathway.id,
        kind: pathway.kind,
        outline: activeOutline,
        inOrder,
      });
      actions.refresh();
      showToast({
        message: choice === 'template' && selectedTemplate
          ? t('pwPlanAppliedFromTemplate', { name: selectedTemplate.name })
          : t('pwPlanApplied'),
      });
    } catch {
      // What was added before the failure is shown, so that a second try does not add it twice.
      actions.refresh();
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const cards = [
    { id: 'step' as const, icon: Plus, title: t('pwBeginStepTitle'), desc: t('pwBeginStepDesc') },
    { id: 'template' as const, icon: LayoutGrid, title: t('pwBeginTemplateTitle'), desc: t('pwBeginTemplateDesc') },
    { id: 'outline' as const, icon: List, title: t('pwBeginOutlineTitle'), desc: t('pwBeginOutlineDesc') },
  ];

  return (
    <section aria-labelledby="pw-begin-heading" data-pathway-empty-starter className="flex flex-col gap-4">
      <h2 id="pw-begin-heading" className="text-base font-bold text-text">{t('pwBeginHeading')}</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {cards.map(card => {
          const Icon = card.icon;
          const active = choice === card.id;
          return (
            <button
              key={card.id}
              type="button"
              data-pathway-begin={card.id}
              aria-pressed={active}
              onClick={() => { setFailed(false); setChoice(current => (current === card.id ? 'none' : card.id)); }}
              className={`flex cursor-pointer flex-col items-start gap-2 rounded-2xl border p-4 text-start transition-colors focus-visible:outline-2 focus-visible:outline-focus ${
                active
                  ? 'border-primary bg-primary-subtle'
                  : 'border-border bg-surface-raised hover:border-border-hover hover:bg-surface-hover'
              }`}
            >
              <Icon className={`size-5 ${active ? 'text-primary-text' : 'text-text'}`} aria-hidden="true" />
              <span className="text-sm font-bold leading-snug text-text">{card.title}</span>
              <span className="text-xs leading-relaxed text-text-muted">{card.desc}</span>
            </button>
          );
        })}
      </div>

      {choice === 'step' && (
        <div data-pathway-begin-panel="step" className="rounded-2xl border border-border bg-surface-raised p-4">
          <AddStep pathwayId={pathway.id} section="" sections={[]} actions={actions} initialOpen onCancel={() => setChoice('none')} onAdded={onStepAdded} />
        </div>
      )}

      {choice === 'template' && (
        <div data-pathway-begin-panel="template" className="flex flex-col gap-4 rounded-2xl border border-border bg-surface-raised p-5">
          <TemplateChoiceList
            choices={planChoices}
            chosen={chosenTemplate}
            onSelect={setChosenTemplate}
            onRemove={onTemplateRemoved ? removeTemplate : undefined}
          />
          {pathway.kind === 'curriculum' && stageCount >= 2 && <StagesInOrderToggle checked={inOrder} onChange={setInOrder} />}
          {failed && <p role="alert" className="text-sm text-danger">{t('pathwayError')}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
            <span className="text-xs text-text-muted" data-pathway-begin-summary>{planSummary}</span>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setChoice('none')}>{t('cancel')}</Button>
              <Button type="button" size="sm" variant="primary" disabled={busy || !parsedSteps.length} data-pathway-begin-apply onClick={() => void applyPlan()}>{t('pwBeginApply')}</Button>
            </div>
          </div>
        </div>
      )}

      {choice === 'outline' && (
        <div data-pathway-begin-panel="outline" className="flex flex-col gap-4 rounded-2xl border border-border bg-surface-raised p-5">
          <OutlinePlanInput value={outline} onChange={setOutline} autoFocus />
          {pathway.kind === 'curriculum' && stageCount >= 2 && <StagesInOrderToggle checked={inOrder} onChange={setInOrder} />}
          {failed && <p role="alert" className="text-sm text-danger">{t('pathwayError')}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
            <span className="text-xs text-text-muted" data-pathway-begin-summary>{parsedSteps.length ? planSummary : t('pwOutlineNeeded')}</span>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setChoice('none')}>{t('cancel')}</Button>
              <Button type="button" size="sm" variant="primary" disabled={busy || !parsedSteps.length} data-pathway-begin-apply onClick={() => void applyPlan()}>{t('pwBeginApply')}</Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export function PathwayPage({ pathway, entry, config, prereqs, actions, sources, templates = [], onBack, onRemoved, onTemplateSaved, onTemplateRemoved }: {
  /** The sources beside the plan: what they are, how wide the margin is, and the ways to add one. */ sources: { model: PathwaySourcesModel; margin: number; open: OpenSource; choices: Choice[]; setStep: (step: PathwayItem) => void };
  pathway: PathwayDetail; entry: PathwayFocusEntry; config: CurriculumExamConfig | null; prereqs: PrerequisitesMap;
  templates?: readonly PathwayTemplate[];
  actions: PathwayActions; onBack: () => void; onRemoved: () => void; onTemplateSaved: (template: PathwayTemplate) => void; onTemplateRemoved?: (id: string) => void;
}) {
  const { t, lang } = useThemeLanguage();
  const { showToast } = useToast();
  const dates = useDates();
  const deadlineText = useDeadlineText();
  const [deadlineOpen, setDeadlineOpen] = useState(false);
  const [renamingPathway, setRenamingPathway] = useState(false);
  const [showAllStages, setShowAllStages] = useState(false);
  const api = window.electronAPI.pathways;
  const examApi = window.electronAPI.pathwayExam;
  const ordered = useMemo(() => [...pathway.items].sort((a, b) => a.sortOrder - b.sortOrder), [pathway.items]);
  const words = usePartWords();
  const { present } = sources.model;
  const sections = entry.stages.map(stage => stage.name);
  const outline = ordered.filter(item => item.kind === 'step' && !item.done).map(item => ({ section: item.section }));
  const description = pathway.description && pathway.description !== t('aiGeneratedMarker') ? pathway.description : '';
  const info = entry.deadline, { kind } = pathway, research = kind === 'research';
  const pastExam = Boolean(info && info.daysLeft < 0 && !entry.complete);
  const move = (item: PathwayItem, delta: number) => {
    const peers = ordered.filter(row => row.section === item.section);
    const swap = peers[peers.indexOf(item) + delta];
    if (!swap) return;
    const ids = ordered.map(row => (row.id === item.id ? swap.id : row.id === swap.id ? item.id : row.id));
    void api.reorder(pathway.id, ids).then(actions.refresh).catch(actions.fail);
  };
  const moveStage = (stageName: string, delta: -1 | 1) => {
    const ids = reorderStageIds(ordered, stageName, delta);
    if (!ids) return;
    void api.reorder(pathway.id, ids).then(actions.refresh).catch(actions.fail);
  };
  const clearPastDate = () => {
    const previous = { pathwayId: pathway.id, examDate: config?.examDate ?? null, milestones: config?.milestones ?? [], finished: Boolean(config?.finished) };
    void examApi?.saveConfig?.({ pathwayId: pathway.id, examDate: null, milestones: [], finished: false }).then(() => {
      actions.refresh();
      showToast({
        message: t('pwDateCleared'),
        duration: 10_000,
        action: {
          label: t('undo'),
          onClick: async () => {
            try { await examApi?.saveConfig?.(previous); actions.refresh(); showToast({ message: t('pwDateRestored') }); }
            catch { actions.fail(); }
          },
        },
      });
    }).catch(actions.fail);
  };
  const markPathwayFinished = () => {
    void examApi?.saveConfig?.({ pathwayId: pathway.id, finished: true }).then(() => {
      actions.refresh();
      showToast({
        message: t('pwMarkedFinished'),
        duration: 10_000,
        action: {
          label: t('undo'),
          onClick: async () => {
            try { await examApi?.saveConfig?.({ pathwayId: pathway.id, finished: false }); actions.refresh(); showToast({ message: t('pwReopened') }); }
            catch { actions.fail(); }
          },
        },
      });
    }).catch(actions.fail);
  };
  const reopenPathway = () => {
    void examApi?.saveConfig?.({ pathwayId: pathway.id, finished: false }).then(() => {
      actions.refresh();
      showToast({ message: t('pwReopened') });
    }).catch(actions.fail);
  };
  const paceLine = (() => {
    if (!info || info.daysLeft < 0 || info.remaining === 0) return null;
    const rest = Object.entries(config?.availableMinutesPerDay ?? {}).filter(([, minutes]) => minutes === 0).map(([day]) => Number(day));
    const restNames = rest.map(day => new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en-GB', { weekday: 'long' }).format(new Date(2026, 11, 20 + day))).join(lang === 'ar' ? '، ' : ', ');
    const every = info.studyDaysLeft >= info.remaining ? Math.floor(info.studyDaysLeft / info.remaining) : 0;
    const main = info.pace === 'behind' ? t('pwPaceBehind', { n: dates.number(Math.ceil(info.perDay)) })
      : every > 1 ? t('pwPaceEvery', { n: dates.number(every) }) : t('pwPacePerDay', { n: dates.number(Math.max(1, Math.ceil(info.perDay))) });
    return `${main}${restNames ? ` ${t('pwRestDays', { days: restNames })}` : ''}`;
  })();
  const review = entry.finalReview && !showAllStages;
  const totalSteps = Math.max(1, entry.total);

  return <div className="flex w-full min-w-0 flex-col gap-7" data-pathway-page={kind} data-pathway-title-id={pathway.id}>
    <PathwayPageTop pathway={pathway} onBack={onBack} onRename={() => setRenamingPathway(true)} onRemoved={onRemoved} onTemplateSaved={onTemplateSaved}>
      <button type="button" className={topButton} data-pathway-exam-btn onClick={() => setDeadlineOpen(true)}><CalendarDays className="size-4" aria-hidden="true" />{t(research ? 'pwDeadline' : 'pwExamSchedule')}</button>
    </PathwayPageTop>

    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2"><KindTag kind={kind} /><CoursePictureButton kind="pathway" id={pathway.id} title={pathway.name} /></div>
      {renamingPathway
        ? <RenamePathwayForm pathway={pathway} large onSaved={() => { setRenamingPathway(false); actions.refresh(); }} onCancel={() => setRenamingPathway(false)} onFail={actions.fail} />
        : <div className="flex flex-wrap items-center gap-2">
            <h1 dir="auto" data-pathway-title className="font-serif text-4xl font-bold leading-snug">{pathway.name}</h1>
            <button type="button" data-pathway-rename aria-label={t('pwRename')} title={t('pwRename')} onClick={() => setRenamingPathway(true)}
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-text-muted hover:bg-surface-hover hover:text-text focus-visible:outline-2 focus-visible:outline-focus">
              <Pencil className="size-4" aria-hidden="true" />
            </button>
          </div>}
      {research ? <Question pathway={pathway} question={description} actions={actions} /> : description && <p dir="auto" className="text-base leading-relaxed text-text-muted">{description}</p>}
    </header>

    {pastExam && info && <section aria-labelledby="pw-past-heading" data-pathway-past-exam className="flex flex-col gap-4 rounded-2xl border border-border bg-surface-raised px-6 py-5">
      <div className="flex items-start gap-3">
        <CalendarDays className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1">
          <h2 id="pw-past-heading" className="text-base font-bold leading-snug text-text">
            {info.label
              ? t('pwPastNamedTitle', { name: info.label, date: dates.fullDay(info.date) })
              : t(research ? 'pwPastDeadlineTitle' : 'pwPastExamTitle', { date: dates.fullDay(info.date) })}
          </h2>
          <p className="text-sm leading-relaxed text-text-muted">
            {entry.total > 0
              ? t(PAST_PROGRESS_KEY[selectPluralCategory(entry.done, lang)], { done: dates.number(entry.done), total: dates.number(entry.total) })
              : t('pwPastEmptyAsk')}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2.5">
        <button type="button" data-pathway-past-new-date onClick={() => setDeadlineOpen(true)}
          className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-contrast hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
          <CalendarDays className="size-4" aria-hidden="true" />{t('pwPastNewDate')}
        </button>
        <button type="button" data-pathway-past-no-date onClick={clearPastDate}
          className="inline-flex h-10 cursor-pointer items-center rounded-xl border border-border bg-surface px-4 text-sm font-medium text-text hover:border-border-hover hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus">
          {t('pwPastNoDate')}
        </button>
        <button type="button" data-pathway-past-finish onClick={markPathwayFinished}
          className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface px-4 text-sm font-medium text-text hover:border-border-hover hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus">
          <Check className="size-4" aria-hidden="true" />{t('pwPastFinish')}
        </button>
      </div>
    </section>}

    {!pastExam && entry.total > 0 && <section aria-label={t('pwStepsDone', { done: entry.done, total: entry.total })} data-pathway-progress className="flex flex-col gap-3.5 rounded-2xl border border-border bg-surface-raised px-6 py-5">
      <div className="flex flex-wrap justify-between gap-2 text-[15px]">
        <span>{t('pwStepsDone', { done: dates.number(entry.done), total: dates.number(entry.total) })}</span>
        {info && <span data-pathway-exam-badge className="font-bold text-accent">{(info.label ? t('pwNamedOn', { name: info.label, date: dates.short(info.date) }) : t(research ? 'pwDeadlineOn' : 'pwExamOn', { date: dates.short(info.date) }))} · {deadlineText(kind, info, false)}</span>}
      </div>
      <div className="flex gap-1.5" aria-hidden="true">
        {entry.stages.map(stage => <div key={stage.name} className="h-2.5 overflow-hidden rounded-full bg-border/60" style={{ flex: `${stage.total / totalSteps} 1 0` }}>
          <div className="h-full rounded-full bg-primary" style={{ width: `${stage.total ? (stage.done / stage.total) * 100 : 0}%` }} />
        </div>)}
      </div>
      {entry.stages.length > 1 && <div className="flex gap-1.5 text-xs text-text-muted">
        {entry.stages.map(stage => <span key={stage.name} dir="auto" className="flex min-w-0 items-center gap-1" style={{ flex: `${stage.total / totalSteps} 1 0` }}>
          {stage.complete && <Check className="size-3.5 shrink-0 text-success" role="img" aria-label={t('pwStageComplete')} />}
          <span className="truncate">{stage.complete ? stage.name : `${stage.name} · ${dates.number(stage.done)}/${dates.number(stage.total)}`}</span>
        </span>)}
      </div>}
      {paceLine && <p className="text-sm text-text-muted" data-pathway-pace={info?.pace}>{paceLine}</p>}
    </section>}

    {entry.next && !entry.complete && <section aria-labelledby="pw-next" data-pathway-next className="flex flex-wrap items-center justify-between gap-5 rounded-2xl bg-primary p-6 text-primary-contrast">
      <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-2">
        <p id="pw-next" className="text-start text-xs font-bold uppercase tracking-[.08em] text-white/80">{entry.finalReview ? t('pwTodayReview') : `${t('pwNextStep')}${entry.stage?.name ? ` · ${entry.stage.name}` : ''}`}</p>
        <p className="text-start text-xl font-bold leading-snug"><bdi>{entry.next.title}</bdi></p>
        {present && <p data-pathway-next-source-title className="truncate text-start text-[15px] text-white/85"><bdi>{present.view.title}</bdi></p>}
        {!present && <p className="text-start text-sm text-white/80">{t('pathwayNextNoSource')}</p>}
      </div>
      <div className="flex flex-wrap gap-2.5">
        {!present && <button type="button" onClick={() => sources.setStep(entry.next!)} data-pathway-next-source className="h-12 cursor-pointer rounded-xl bg-white px-5 text-base font-bold text-primary hover:opacity-95">{t('pathwayAddSourceForStep')}</button>}
        {present && <button type="button" data-pathway-continue-main onClick={() => sources.open(present.view, present.part, entry.next!.id)} className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-xl bg-white px-5 text-base font-bold text-primary hover:opacity-95"><VerbIcon kind={present.view.kind} className="size-[18px]" />{words.open(present.part, present.view.kind)}</button>}
        <button type="button" data-pathway-next-done onClick={() => void api.setDone(entry.next!.id, true).then(actions.refresh).catch(actions.fail)} className="h-12 rounded-xl border border-white/40 px-4 text-[15px] hover:bg-white/10">{t('pathwayMenuMarkDone')}</button>
      </div>
    </section>}
    {entry.complete && (entry.finishedByUser && (entry.total === 0 || entry.done < entry.total)
      ? <div data-pathway-finished-banner className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface-raised px-6 py-4">
          <span className="text-base font-bold text-success">{t('pwMarkedFinished')}</span>
          <button type="button" data-pathway-reopen onClick={reopenPathway}
            className="inline-flex h-9 cursor-pointer items-center rounded-xl border border-border bg-surface px-3.5 text-sm font-medium text-text hover:border-border-hover hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus">
            {t('pwReopen')}
          </button>
        </div>
      : <p className="rounded-2xl border border-border bg-surface-raised p-5 text-base font-bold text-success">{t('pathwayAllDone')}</p>)}

    {entry.finalReview && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent/12 px-5 py-3.5 text-sm" data-pathway-final-review>
      <span className="min-w-0 flex-1 leading-relaxed">{t('pwReviewOnlyBanner')}</span>
      <button type="button" aria-pressed={showAllStages} onClick={() => setShowAllStages(value => !value)} className="min-h-11 rounded-lg px-3 font-bold text-focus hover:bg-surface-hover">{t('pwShowAllStages')}</button>
    </div>}

    <div className="flex flex-col gap-4" data-pathway-steps>
      {entry.stages.length === 0 ? (
        <EmptyPathwayStarter
          pathway={pathway}
          templates={templates}
          actions={actions}
          onStepAdded={sources.setStep}
          onTemplateRemoved={onTemplateRemoved}
        />
      ) : (
        <>
          {entry.stages.map(stage => (review && stage.index < entry.stages.length - 1 ? null
            : <StageCard key={stage.name} sources={sources} stage={stage} current={entry.stage?.name === stage.name} pathway={pathway} sections={sections} prereqs={prereqs}
                ordered={ordered} nextId={entry.next?.id ?? null} actions={{ ...actions, move, moveStage }} />))}
          <AddStep pathwayId={pathway.id} section="" sections={sections} actions={actions} onAdded={sources.setStep} />
        </>
      )}
    </div>

    <DeadlineDialog open={deadlineOpen} onClose={() => setDeadlineOpen(false)} kind={kind} pathwayId={pathway.id} name={pathway.name} config={config} outline={outline} stageCount={entry.stages.length} onSaved={actions.refresh} />
  </div>;
}

function StageCard({ sources, stage, current, pathway, sections, prereqs, ordered, nextId, actions }: {
  sources: { model: PathwaySourcesModel; margin: number; open: OpenSource; setStep: (step: PathwayItem) => void }; stage: PathwayStage; current: boolean; pathway: PathwayDetail; sections: string[]; prereqs: PrerequisitesMap;
  ordered: PathwayItem[]; nextId: string | null; actions: PathwayActions & { move: (item: PathwayItem, delta: number) => void; moveStage: (stageName: string, delta: -1 | 1) => void };
}) {
  const { t, lang } = useThemeLanguage();
  const dates = useDates();
  const removed = useRemoved();
  const [open, setOpen] = useState(current);
  const [showDone, setShowDone] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(stage.name);
  const [editingPrereqs, setEditingPrereqs] = useState(false);
  const [cycle, setCycle] = useState<string | null>(null);
  const peers = ordered.filter(item => item.kind === 'step' && item.section === stage.name);
  const done = stage.steps.filter(step => step.done);
  const shown = showDone ? stage.steps : stage.steps.filter(step => !step.done);
  const prereqApi = window.electronAPI.pathwayPrerequisites;
  const deps = prereqs[stage.name] ?? [];
  const rename = async () => {
    const next = name.trim();
    setRenaming(false);
    if (!next || next === stage.name) return;
    await prereqApi?.renameSection?.(pathway.id, stage.name, next);
    actions.refresh();
  };
  const removeStage = async () => {
    if (!prereqApi?.deleteSection) return;
    try { removed(stage.name, await prereqApi.deleteSection(pathway.id, stage.name), actions.refresh); } catch { actions.fail(); }
  };
  const toggleDep = async (dep: string) => {
    const updated = deps.includes(dep) ? deps.filter(row => row !== dep) : [...deps, dep];
    const result = await prereqApi?.save?.(pathway.id, { ...prereqs, [stage.name]: updated });
    if (result && !result.success && result.cycle) setCycle(result.cycle.join(lang === 'ar' ? ' ← ' : ' → '));
    else { setCycle(null); actions.refresh(); }
  };
  const marker = stage.complete
    ? <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary"><Check className="size-4 text-primary-contrast" strokeWidth={3} aria-hidden="true" /></span>
    : stage.locked
      ? <span className="grid size-8 shrink-0 place-items-center rounded-full bg-border/70"><Lock className="size-4 text-text-muted" aria-hidden="true" /></span>
      : <span className={`grid size-8 shrink-0 place-items-center rounded-full border-2 font-bold ${current ? 'border-primary text-primary-text' : 'border-border-hover text-text-muted'}`}>{dates.number(stage.index + 1)}</span>;
  const sub = stage.complete ? `${t('pathwayProgress', { done: dates.number(stage.done), total: dates.number(stage.total) })}`
    : stage.locked ? t('pwStageLocked', { stages: stage.waitingFor.join(lang === 'ar' ? '، ' : ', ') })
    : `${t('pathwayProgress', { done: dates.number(stage.done), total: dates.number(stage.total) })}${current ? ` · ${t('pwYouAreHere')}` : ''}`;
  const frame = stage.complete ? 'border border-border bg-surface' : stage.locked ? 'border border-dashed border-border-hover bg-surface' : current ? 'border-2 border-primary bg-surface-raised' : 'border border-border bg-surface-raised';
  const showSteps = stage.complete ? open : true;
  const stageLabel = stage.name || t('pathwayStepsHeading');
  const stageMenu: MenuItemProps[] = [
    { id: 'rename', label: t('pathwayRenameSection'), icon: <Pencil className="size-4" />, disabled: !stage.name, onClick: () => { setName(stage.name); setRenaming(true); } },
    { id: 'up', label: t('pathwayMoveUp'), icon: <ArrowUp className="size-4" />, disabled: stage.index <= 0, onClick: () => actions.moveStage(stage.name, -1) },
    { id: 'down', label: t('pathwayMoveDown'), icon: <ArrowDown className="size-4" />, disabled: stage.index >= sections.length - 1, onClick: () => actions.moveStage(stage.name, 1) },
    { id: 'prereqs', label: t('pathwayPrereqsEdit'), icon: <Lock className="size-4" />, disabled: !stage.name || sections.length < 2, onClick: () => setEditingPrereqs(value => !value) },
    { id: 'delete', label: t('pathwayDeleteSection'), icon: <Trash2 className="size-4" />, danger: true, separator: true, disabled: !stage.name, onClick: () => void removeStage() },
  ];
  const headerContent = <>
    {marker}
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span dir="auto" className="text-lg font-bold leading-snug">{stageLabel}</span>
      <span dir="auto" className="text-sm text-text-muted">{sub}{deps.length > 0 && !stage.locked ? ` · ${t('pathwayPrereqsDependsOn', { deps: deps.join(lang === 'ar' ? '، ' : ', ') })}` : ''}</span>
    </span>
  </>;

  return <div className="relative"><section aria-label={stageLabel} data-pathway-stage={stage.name} data-pathway-stage-state={stage.complete ? 'done' : stage.locked ? 'locked' : current ? 'current' : 'open'} className={`flex flex-col rounded-2xl ${frame}`}>
    <ContextMenu as="div" className="outline-none" items={stageMenu}>
      {renaming
        ? <form className="flex items-center gap-2 px-5 py-4" onSubmit={event => { event.preventDefault(); void rename(); }}>
            <input autoFocus className={field} value={name} onChange={event => setName(event.target.value)} aria-label={t('pathwaySectionNewName')} dir="auto" />
            <Button type="submit" size="sm" variant="secondary" aria-label={t('pathwayRenameSection')}><Check className="size-4" /></Button>
            <Button type="button" size="sm" variant="ghost" aria-label={t('cancel')} onClick={() => setRenaming(false)}><X className="size-4" /></Button>
          </form>
        : <div className={`group/stage flex items-center gap-2 px-5 py-4 ${!stage.complete || !open ? '' : 'border-b border-border/70'}`}>
            {stage.complete
              ? <button type="button" aria-expanded={showSteps} onClick={() => setOpen(value => !value)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 rounded-lg text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus">
                  {headerContent}
                </button>
              : <div className="flex min-w-0 flex-1 items-center gap-3.5 text-start">
                  {headerContent}
                </div>}
            {(stage.name || sections.length > 1) && <Menu portal align="end" items={stageMenu} trigger={props => <button type="button" {...props} data-pathway-stage-menu={stage.name} aria-label={t('pwStageMore', { name: stageLabel })} title={t('pwMore')}
              className={`${dotsButton} group-hover/stage:opacity-100 group-focus-within/stage:opacity-100`}><MoreHorizontal className="size-4" aria-hidden="true" /></button>} />}
            {stage.complete && <span aria-hidden="true" onClick={() => setOpen(value => !value)}
              className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-text-muted hover:text-text">
              <ChevronDown className={`size-5 transition-transform ${open ? 'rotate-180' : ''}`} />
            </span>}
          </div>}
    </ContextMenu>
    {editingPrereqs && <div className="mx-5 mb-3 space-y-2 rounded-xl border border-border bg-surface p-3 text-sm" data-pathway-prereq-selector={stage.name}>
      <p className="font-bold text-text-muted">{t('pathwayPrereqsSelect')}</p>
      {cycle && <p role="alert" className="flex items-center gap-1.5 text-danger" data-pathway-cycle-error><AlertCircle className="size-4" />{t('pathwayPrereqsCycleError', { cycle })}</p>}
      <div className="flex flex-wrap gap-2">{sections.filter(row => row && row !== stage.name).map(row => <label key={row} className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 ${deps.includes(row) ? 'border-primary bg-primary/10 font-bold' : 'border-border'}`}>
        <input type="checkbox" checked={deps.includes(row)} data-pathway-dep-toggle={row} onChange={() => void toggleDep(row)} className="size-4" /><span dir="auto">{row}</span>
      </label>)}</div>
      <Button size="sm" variant="ghost" onClick={() => setEditingPrereqs(false)}>{t('close')}</Button>
    </div>}
    {showSteps && <>
      <ol className={`flex flex-col py-1 ${stage.locked ? 'opacity-70' : ''}`}>
        {shown.map(step => <StepRow key={step.id} item={step} peers={peers} actions={actions} highlight={step.id === nextId}
          source={step.id === nextId ? sources.model.present : step.parts?.length ? sourceOfStep(step, ordered, sources.model.views) : null} open={sources.open} onSet={sources.setStep} />)}
      </ol>
      {!stage.complete && done.length > 0 && <button type="button" onClick={() => setShowDone(value => !value)} className="mx-5 mb-1 min-h-10 self-start text-sm text-text-muted hover:text-text">
        {showDone ? t('pwHideDone') : t('pwMoreDone', { count: dates.number(done.length) })}
      </button>}
      {!stage.locked && <div className="px-3 pb-3"><AddStep pathwayId={pathway.id} section={stage.name} actions={actions} onAdded={sources.setStep} /></div>}
    </>}
  </section>
    {sources.margin > 0 && <StageMargin width={sources.margin} section={stage.name} state={stage.complete ? 'done' : current ? 'now' : 'later'} steps={showSteps ? shown.length : 0} model={sources.model} open={sources.open} />}
  </div>;
}
