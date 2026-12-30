'use client';
// Shared plan-building parts used by NewPathwayDialog and the empty-pathway starter on PathwayPage (PTH-10).

import React from 'react';
import { Trash2 } from 'lucide-react';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { ContextMenu } from '../../ui/ContextMenu';
import { BUILT_IN_TEMPLATES } from '../PathwayTemplateGallery';
import { summarizeOutline } from '../../../../shared/pathway-model';
import { formatCountText } from '../../../../shared/count-format';
import { parseOutline, type PathwayKind, type PathwayTemplate } from '../../../../shared/pathways';
import type { TranslationKey } from '../../../translations';

export type PlanChoice = {
  id: string;
  name: string;
  kind: PathwayKind;
  outline: string;
  builtIn: boolean;
  aiGenerated?: boolean;
};

export function formatPlanSummary(
  stages: number,
  steps: number,
  lang: 'ar' | 'en',
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
): string {
  const stepText = formatCountText(
    steps,
    lang,
    {
      ar: {
        zero: t('pwStepCount_zero'),
        one: t('pwStepCount_one'),
        two: t('pwStepCount_two'),
        few: t('pwStepCount_few'),
        many: t('pwStepCount_many'),
        other: t('pwStepCount_other'),
      },
      en: {
        zero: t('pwStepCount_zero'),
        one: t('pwStepCount_one'),
        other: t('pwStepCount_other'),
      },
    },
    { localizeDigits: true },
  );
  if (stages <= 0) return stepText;
  const stageText = formatCountText(
    stages,
    lang,
    {
      ar: {
        zero: t('pwStageCount_zero'),
        one: t('pwStageCount_one'),
        two: t('pwStageCount_two'),
        few: t('pwStageCount_few'),
        many: t('pwStageCount_many'),
        other: t('pwStageCount_other'),
      },
      en: {
        zero: t('pwStageCount_zero'),
        one: t('pwStageCount_one'),
        other: t('pwStageCount_other'),
      },
    },
    { localizeDigits: true },
  );
  return t('pwPlanSummaryJoin', { first: stageText, last: stepText });
}

export function buildTemplateChoices(
  templates: readonly PathwayTemplate[],
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
): PlanChoice[] {
  return [
    ...BUILT_IN_TEMPLATES.map(row => ({
      id: row.id,
      name: t(row.name),
      kind: row.kind,
      outline: t(row.outline),
      builtIn: true,
    })),
    ...templates.map(row => ({
      id: row.id,
      name: row.name,
      kind: row.kind,
      outline: row.outline,
      builtIn: false,
      aiGenerated: row.aiGenerated,
    })),
  ];
}

export function TemplateChoiceList({
  choices,
  chosen,
  onSelect,
  onRemove,
}: {
  choices: readonly PlanChoice[];
  chosen: string;
  onSelect: (id: string) => void;
  onRemove?: (id: string) => void;
}) {
  const { t, lang } = useThemeLanguage();
  return (
    <ul role="radiogroup" aria-label={t('pwModeTemplate')} className="flex flex-col divide-y divide-border/70 overflow-hidden rounded-2xl border border-border">
      {choices.map(row => {
        const meta = summarizeOutline(row.outline), on = row.id === chosen;
        const line = (
          <button
            type="button"
            role="radio"
            aria-checked={on}
            data-template-use={row.id}
            onClick={() => onSelect(row.id)}
            className={`flex w-full cursor-pointer items-start gap-3.5 px-4 py-3 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${on ? 'bg-primary-subtle' : 'bg-surface-raised hover:bg-text/4'}`}
          >
            <span aria-hidden="true" className={`mt-1 grid size-5 shrink-0 place-items-center rounded-full border-2 ${on ? 'border-primary-text' : 'border-border-hover'}`}>
              {on && <span className="size-2.5 rounded-full bg-primary-text" />}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex flex-wrap items-baseline justify-between gap-x-4">
                <b dir="auto" className="text-base leading-snug">{row.name}</b>
                <span className="text-[13px] text-text-muted">
                  {[t(row.kind === 'research' ? 'pathwayKindResearch' : 'pathwayKindCurriculum')]
                    .filter(kind => kind !== row.name)
                    .map(kind => `${kind} · `)}
                  {t('pwTemplateMeta', { stages: meta.sections.length.toLocaleString(lang), steps: meta.steps.toLocaleString(lang) })}
                </span>
              </span>
              {on && <span dir="auto" className="text-sm leading-normal text-text-muted" data-template-stages>{meta.sections.join(lang === 'ar' ? ' ← ' : ' → ')}</span>}
              {row.aiGenerated && <span className="text-[13px] text-text-muted">{t('aiGeneratedMarker')}</span>}
            </span>
          </button>
        );
        return row.builtIn || !onRemove
          ? <li key={row.id} data-template-card={row.id}>{line}</li>
          : <ContextMenu key={row.id} as="li" data-template-card={row.id} items={[{ id: 'remove', label: t('pathwayRemoveTemplate'), icon: <Trash2 className="size-4" />, danger: true, onClick: () => onRemove(row.id) }]}>{line}</ContextMenu>;
      })}
    </ul>
  );
}

export function OutlinePlanInput({
  value,
  onChange,
  autoFocus = false,
}: {
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  const { t } = useThemeLanguage();
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      {t('pathwayOutline')}
      <textarea
        autoFocus={autoFocus}
        className="min-h-40 w-full rounded-xl border border-border bg-surface-raised p-3 text-sm leading-loose text-text outline-none focus-visible:outline-2 focus-visible:outline-focus"
        rows={8}
        value={value}
        onChange={event => onChange(event.target.value)}
        maxLength={20000}
        placeholder={t('pathwayOutlineHint')}
        dir="auto"
        data-pathway-outline
      />
    </label>
  );
}

export function StagesInOrderToggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { t } = useThemeLanguage();
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-[15px]">
      <input
        type="checkbox"
        checked={checked}
        onChange={event => onChange(event.target.checked)}
        className="size-5 accent-[var(--color-primary)]"
        data-pathway-in-order
      />
      {t('pwStagesInOrder')}
    </label>
  );
}

/**
 * PTH-10: adds stages and steps from a ready plan or outline into an EXISTING empty pathway
 * without touching its name, description, existing sources, or exam date.
 */
export async function applyOutlineToExistingPathway(input: {
  pathwayId: string;
  kind: PathwayKind;
  outline: string;
  inOrder: boolean;
}): Promise<number> {
  const steps = parseOutline(input.outline);
  if (steps.length === 0) return 0;
  for (const step of steps) {
    await window.electronAPI.pathways.addStep(input.pathwayId, step.section, step.title);
  }
  const summary = summarizeOutline(input.outline);
  if (input.kind === 'curriculum' && input.inOrder && summary.sections.length >= 2) {
    const map = Object.fromEntries(summary.sections.slice(1).map((section, index) => [section, [summary.sections[index]]]));
    await window.electronAPI.pathwayPrerequisites?.save?.(input.pathwayId, map);
  }
  return steps.length;
}
