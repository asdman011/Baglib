import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, HelpCircle, Info, MoreHorizontal } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { TranslationKey } from '../../translations';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { AnchoredPopup } from '../ui/Layer';
import { readBalance, type DayShare } from '../../../shared/srs-balance';
import type { DeckTreeNode, SrsPreset } from '../../../shared/srs';
import { deckDisplayName } from '../../../shared/deck-display-name';
import {
  DEFAULT_ANKI_PRESET_EXTRA,
  DEFAULT_COLLECTION_OPTIONS,
  formatAnkiSteps,
  getDisabledNewSortOrders,
  parseAnkiSteps,
  srsDayKey,
  type AnkiPresetExtra,
  type AnswerAction,
  type NewCardGatherPriority,
  type NewCardInsertOrder,
  type NewCardSortOrder,
  type QuestionAction,
  type ReviewCardOrder,
  type ReviewMix,
  type SrsCollectionOptions,
} from '../../../shared/srs-options';

export interface DeckOptionsModalProps {
  open: boolean;
  deck: DeckTreeNode | null;
  onClose: () => void;
  onSaved: () => void;
}

type LimitScopeTab = 'preset' | 'deck' | 'today';
type RetentionTab = 'preset' | 'deck';

const ANKI_DAY_KEYS: ReadonlyArray<{
  ankiIndex: number;
  jsDay: number;
  labelKey: TranslationKey;
}> = [
  { ankiIndex: 0, jsDay: 1, labelKey: 'todayDayMon' },
  { ankiIndex: 1, jsDay: 2, labelKey: 'todayDayTue' },
  { ankiIndex: 2, jsDay: 3, labelKey: 'todayDayWed' },
  { ankiIndex: 3, jsDay: 4, labelKey: 'todayDayThu' },
  { ankiIndex: 4, jsDay: 5, labelKey: 'todayDayFri' },
  { ankiIndex: 5, jsDay: 6, labelKey: 'todayDaySat' },
  { ankiIndex: 6, jsDay: 0, labelKey: 'todayDaySun' },
];

const DEFAULT_FSRS_WEIGHTS_TEXT =
  '0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542';

function HelpIcon({ title }: { title: string }) {
  return (
    <span
      title={title}
      aria-label={title}
      className="inline-flex items-center text-text-muted/75 hover:text-text cursor-help shrink-0"
    >
      <HelpCircle className="size-3.5" aria-hidden="true" />
    </span>
  );
}

function SectionShell({
  id,
  title,
  expanded,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section
      data-options-section={id}
      className="grid grid-cols-1 md:grid-cols-[155px_1fr] gap-3 md:gap-5 py-4 border-b border-border/60 last:border-b-0"
    >
      <div>
        <button
          type="button"
          onClick={onToggle}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-text hover:text-primary-text cursor-pointer select-none"
        >
          {expanded ? (
            <ChevronDown className="size-4 text-text-muted shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-4 text-text-muted shrink-0 rtl:rotate-180" aria-hidden="true" />
          )}
          <span>{title}</span>
        </button>
      </div>
      {expanded && <div className="space-y-3 min-w-0">{children}</div>}
    </section>
  );
}

function OptionRow({
  label,
  help,
  children,
}: {
  label: string;
  help?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-h-[34px]">
      <div className="inline-flex items-center gap-1.5 text-sm text-text">
        <span>{label}</span>
        {help && <HelpIcon title={help} />}
      </div>
      <div className="flex items-center justify-end gap-2 shrink-0">{children}</div>
    </div>
  );
}

/** REV-05: one of the few questions that matter, with a sentence that says what it does. */
function Question({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border/70 py-3.5">
      <div className="min-w-0 flex-1 basis-56"><p className="text-sm font-semibold leading-relaxed">{title}</p><p className="text-[13px] leading-relaxed text-text-muted">{hint}</p></div>
      {children}
    </div>
  );
}

/** How much of what is reviewed should be remembered: three answers instead of a number. */
const CERTAINTY: ReadonlyArray<readonly [number, TranslationKey]> = [[0.8, 'reviewOptLess'], [0.9, 'reviewOptNormal'], [0.95, 'reviewOptSure']];

export const DeckOptionsModal: React.FC<DeckOptionsModalProps> = ({
  open,
  deck,
  onClose,
  onSaved,
}) => {
  const { t, dir, lang } = useThemeLanguage();
  const [presets, setPresets] = useState<SrsPreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  const [collectionOpts, setCollectionOpts] = useState<SrsCollectionOptions>({
    ...DEFAULT_COLLECTION_OPTIONS,
  });

  // Preset fields
  const [presetName, setPresetName] = useState('');
  const [newPerDay, setNewPerDay] = useState(20);
  const [reviewsPerDay, setReviewsPerDay] = useState(200);
  const [learnStepsText, setLearnStepsText] = useState('1m 10m');
  const [relearnStepsText, setRelearnStepsText] = useState('10m');
  const [desiredRetention, setDesiredRetention] = useState(0.9);
  const [maximumInterval, setMaximumInterval] = useState(36500);
  const [leechThreshold, setLeechThreshold] = useState(8);
  const [leechAction, setLeechAction] = useState<'tag' | 'suspend'>('tag');
  const [fsrsParamsText, setFsrsParamsText] = useState('');
  const [extra, setExtra] = useState<AnkiPresetExtra>({ ...DEFAULT_ANKI_PRESET_EXTRA });
  const [rolloverHour, setRolloverHour] = useState<number>(4);

  // Per-deck & Today-only limit overrides
  const [newTab, setNewTab] = useState<LimitScopeTab>('preset');
  const [revTab, setRevTab] = useState<LimitScopeTab>('preset');
  const [retentionTab, setRetentionTab] = useState<RetentionTab>('preset');
  const [deckNewLimit, setDeckNewLimit] = useState<string>('');
  const [deckRevLimit, setDeckRevLimit] = useState<string>('');
  const [todayNewLimit, setTodayNewLimit] = useState<string>('');
  const [todayRevLimit, setTodayRevLimit] = useState<string>('');
  const [deckDesiredRetention, setDeckDesiredRetention] = useState<string>('');
  const [rescheduleOnSave, setRescheduleOnSave] = useState(false);

  /** The form as it was read; null: read it now. Tells whether anything is not saved yet. */
  const [asSaved, setAsSaved] = useState<string | null>('');
  const [allOpen, setAllOpen] = useState(false);
  const [inside, setInside] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // UI state
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [renameMode, setRenameMode] = useState(false);
  const [newPresetModalOpen, setNewPresetModalOpen] = useState(false);
  const [newPresetNameInput, setNewPresetNameInput] = useState('');
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});

  const presetMenuBtnRef = useRef<HTMLButtonElement>(null);

  const hydrateFromPreset = (p: SrsPreset) => {
    setSelectedPresetId(p.id);
    setPresetName(p.name);
    setNewPerDay(p.newPerDay);
    setReviewsPerDay(p.reviewsPerDay);
    setLearnStepsText(formatAnkiSteps(p.learnSteps));
    setRelearnStepsText(formatAnkiSteps(p.relearnSteps));
    setDesiredRetention(p.desiredRetention);
    setMaximumInterval(p.maximumInterval);
    setLeechThreshold(p.leechThreshold);
    setLeechAction(p.leechAction);
    setFsrsParamsText(p.fsrsParams ? p.fsrsParams.join(', ') : '');
    const parsedExtra = p.extra ?? {
      ...DEFAULT_ANKI_PRESET_EXTRA,
      buryNew: p.buryNew,
      buryReviews: p.buryReviews,
      buryInterdayLearning: p.buryInterday,
      newInsertionOrder: p.newOrder === 'random' ? 1 : 0,
    };
    setExtra(parsedExtra);
  };

  useEffect(() => {
    if (!open) return;
    let alive = true;

    const api = window.electronAPI?.knowledgeCards;
    void (async () => {
      try {
        const [allPresets, savedRollover, savedOpts, savedBalance] = await Promise.all([
          api?.listPresets ? api.listPresets() : Promise.resolve([]),
          api?.getRolloverHour ? api.getRolloverHour() : Promise.resolve(4),
          api?.getCollectionOptions
            ? api.getCollectionOptions()
            : Promise.resolve({ ...DEFAULT_COLLECTION_OPTIONS }),
          api?.getBalance ? api.getBalance() : Promise.resolve(readBalance(null)),
        ]);
        if (!alive) return;
        setError(null);
        setRenameMode(false);
        setRescheduleOnSave(false);
        setPresets(allPresets);
        const rh = Number.isFinite(Number(savedRollover)) ? Number(savedRollover) : 4;
        setRolloverHour(rh);
        setCollectionOpts(savedOpts);

        const targetPresetId = deck?.effectivePresetId || allPresets[0]?.id || 'default';
        const chosen = allPresets.find((p) => p.id === targetPresetId) ?? allPresets[0];
        if (chosen) {
          hydrateFromPreset(chosen);
          // Seed Easy Days from existing KEY-519 balance if preset has all-normal 1s and savedBalance has custom days
          if (
            savedBalance &&
            chosen.extra?.easyDaysPercentages?.every((v) => v === 1) &&
            savedBalance.days.some((d) => d !== 'normal')
          ) {
            const shareToPct = (s: DayShare) => (s === 'minimum' ? 0 : s === 'reduced' ? 0.5 : 1);
            // balance.days: Sun(0), Mon(1), Tue(2), Wed(3), Thu(4), Fri(5), Sat(6) -> Mon..Sun
            const d = savedBalance.days;
            setExtra((prev) => ({
              ...prev,
              easyDaysPercentages: [
                shareToPct(d[1]),
                shareToPct(d[2]),
                shareToPct(d[3]),
                shareToPct(d[4]),
                shareToPct(d[5]),
                shareToPct(d[6]),
                shareToPct(d[0]),
              ],
            }));
          }
        }

        const meta = deck?.limitsOverride;
        const todayKey = srsDayKey(Date.now(), rh);
        setDeckNewLimit(meta?.newLimit !== null && meta?.newLimit !== undefined ? String(meta.newLimit) : '');
        setDeckRevLimit(meta?.reviewLimit !== null && meta?.reviewLimit !== undefined ? String(meta.reviewLimit) : '');
        setTodayNewLimit(
          meta?.newLimitToday?.dayKey === todayKey ? String(meta.newLimitToday.value) : '',
        );
        setTodayRevLimit(
          meta?.reviewLimitToday?.dayKey === todayKey ? String(meta.reviewLimitToday.value) : '',
        );
        setDeckDesiredRetention(
          meta?.desiredRetention !== null && meta?.desiredRetention !== undefined
            ? String(meta.desiredRetention)
            : '',
        );
        setNewTab('preset');
        setRevTab('preset');
        setRetentionTab('preset');
        setAllOpen(false);
        setInside(false);
        setLeaving(false);
        setAsSaved(null);
      } catch {
        if (alive) setError(t('srsFailed'));
      }
    })();

    return () => {
      alive = false;
    };
  }, [open, deck, t]);

  const activePreset = presets.find((p) => p.id === selectedPresetId);
  const disabledSortOrders = getDisabledNewSortOrders(extra.newGatherPriority);

  const form = JSON.stringify([selectedPresetId, presetName, newPerDay, reviewsPerDay, learnStepsText, relearnStepsText, desiredRetention, maximumInterval, leechThreshold, leechAction, fsrsParamsText, extra, rolloverHour, collectionOpts, deckNewLimit, deckRevLimit, todayNewLimit, todayRevLimit, deckDesiredRetention, rescheduleOnSave, inside]);
  if (asSaved === null) setAsSaved(form);
  const changed = Boolean(asSaved) && asSaved !== form;
  const leave = () => { if (changed && !saving) setLeaving(true); else onClose(); };

  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB');
  const plural = (key: string, count: number) => t(`${key}_${new Intl.PluralRules(lang).select(count)}` as TranslationKey, { count: number(count) });
  const presetWord = (preset: { id: string; name: string }) => (preset.id === 'default' && preset.name === 'Default' ? t('reviewOptUsual') : preset.name);
  // A deck may have a number of its own; then that is the one it goes by, and the one that is changed here.
  const certainty = Number(deckDesiredRetention || desiredRetention);
  const setCertainty = (value: number) => { if (deckDesiredRetention) setDeckDesiredRetention(String(value)); else setDesiredRetention(value); };
  const others = activePreset ? Math.max(0, (activePreset.deckCount ?? 0) - (deck?.effectivePresetId === activePreset.id ? 1 : 0)) : 0;
  const numberField = 'h-9 w-20 rounded-lg border border-border bg-surface-raised px-2 text-center text-sm font-semibold tabular-nums focus-visible:outline-2 focus-visible:outline-focus';
  const onlyHere = () => { if (!deck) return; setSelectedPresetId(''); setPresetName(deckDisplayName(deck, t('highlightCardDefaultDeck'))); };

  const toggleSection = (key: string) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSave = async (applyToChildren = false) => {
    setError(null);
    const parsedLearn = parseAnkiSteps(learnStepsText);
    if (parsedLearn.error) {
      setError(parsedLearn.error);
      return;
    }
    const parsedRelearn = parseAnkiSteps(relearnStepsText);
    if (parsedRelearn.error) {
      setError(parsedRelearn.error);
      return;
    }

    let parsedFsrsParams: number[] | null = null;
    if (fsrsParamsText.trim()) {
      const nums = fsrsParamsText
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number);
      if (nums.length !== 21 || nums.some((n) => !Number.isFinite(n))) {
        setError(t('ankiOptFsrsParamsInvalid'));
        return;
      }
      parsedFsrsParams = nums;
    }

    setSaving(true);
    try {
      const api = window.electronAPI?.knowledgeCards;
      if (!api) return;

      const savedPreset = await api.savePreset({
        ...(selectedPresetId ? { id: selectedPresetId } : {}),
        name: presetName.trim() || 'Default',
        learnSteps: parsedLearn.steps,
        relearnSteps: parsedRelearn.steps,
        newPerDay: Math.max(0, Math.min(9999, Math.floor(Number(newPerDay) || 0))),
        reviewsPerDay: Math.max(0, Math.min(9999, Math.floor(Number(reviewsPerDay) || 0))),
        desiredRetention: Math.min(0.99, Math.max(0.7, Number(desiredRetention) || 0.9)),
        maximumInterval: Math.max(1, Math.min(365000, Math.floor(Number(maximumInterval) || 36500))),
        buryNew: extra.buryNew,
        buryReviews: extra.buryReviews,
        buryInterday: extra.buryInterdayLearning,
        leechThreshold: Math.max(1, Math.min(999, Math.floor(Number(leechThreshold) || 8))),
        leechAction,
        newOrder: extra.newInsertionOrder === 1 ? 'random' : 'position',
        fsrsParams: parsedFsrsParams,
        extra,
      });

      if (deck) {
        if (applyToChildren && api.assignPresetToSubtree) {
          await api.assignPresetToSubtree(deck.id, savedPreset.id);
        } else {
          await api.assignPreset(deck.id, savedPreset.id);
        }

        if (api.updateDeckMeta) {
          const parseOptInt = (v: string): number | null => {
            if (!v.trim()) return null;
            const n = Number(v);
            return Number.isFinite(n) ? Math.min(9999, Math.max(0, Math.floor(n))) : null;
          };
          const parseOptRet = (v: string): number | null => {
            if (!v.trim()) return null;
            const n = Number(v);
            return Number.isFinite(n) ? Math.min(0.99, Math.max(0.7, n)) : null;
          };
          await api.updateDeckMeta({
            deckId: deck.id,
            newLimit: parseOptInt(deckNewLimit),
            reviewLimit: parseOptInt(deckRevLimit),
            newLimitToday: parseOptInt(todayNewLimit),
            reviewLimitToday: parseOptInt(todayRevLimit),
            desiredRetention: parseOptRet(deckDesiredRetention),
          });
        }
      }

      if (api.setCollectionOptions) {
        await api.setCollectionOptions(collectionOpts);
      }

      if (api.setRolloverHour) {
        await api.setRolloverHour(Math.min(23, Math.max(0, Math.floor(Number(rolloverHour) || 0))));
      }

      if (api.setBalance) {
        const pct = extra.easyDaysPercentages;
        const pctToShare = (v: number): DayShare =>
          v <= 0.25 ? 'minimum' : v <= 0.75 ? 'reduced' : 'normal';
        await api.setBalance({
          spread: collectionOpts.easyDaysSpreadingEnabled,
          // Sun(6), Mon(0), Tue(1), Wed(2), Thu(3), Fri(4), Sat(5)
          days: [
            pctToShare(pct[6]),
            pctToShare(pct[0]),
            pctToShare(pct[1]),
            pctToShare(pct[2]),
            pctToShare(pct[3]),
            pctToShare(pct[4]),
            pctToShare(pct[5]),
          ],
        });
      }

      if (rescheduleOnSave && api.reschedulePreset) {
        await api.reschedulePreset(savedPreset.id);
      }

      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('srsFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePreset = async (customName?: string) => {
    const api = window.electronAPI?.knowledgeCards;
    if (!api) return;
    const baseName = (customName ?? newPresetNameInput).trim() || `Preset ${presets.length + 1}`;
    const created = await api.savePreset({
      name: baseName,
      learnSteps: [1, 10],
      relearnSteps: [10],
      newPerDay: 20,
      reviewsPerDay: 200,
      desiredRetention: 0.9,
      maximumInterval: 36500,
      buryNew: false,
      buryReviews: false,
      buryInterday: false,
      leechThreshold: 8,
      leechAction: 'tag',
      newOrder: 'position',
      extra: DEFAULT_ANKI_PRESET_EXTRA,
    });
    const refreshed = await api.listPresets();
    setPresets(refreshed);
    const hit = refreshed.find((p) => p.id === created.id) ?? created;
    hydrateFromPreset(hit);
    setNewPresetNameInput('');
    setNewPresetModalOpen(false);
  };

  const handleClonePreset = async () => {
    const api = window.electronAPI?.knowledgeCards;
    if (!api || !selectedPresetId) return;
    const cloned = await api.copyPreset(selectedPresetId);
    const refreshed = await api.listPresets();
    setPresets(refreshed);
    const hit = refreshed.find((p) => p.id === cloned.id) ?? cloned;
    hydrateFromPreset(hit);
    setPresetMenuOpen(false);
  };

  const handleDeletePreset = async () => {
    const api = window.electronAPI?.knowledgeCards;
    if (!api || !selectedPresetId || selectedPresetId === 'default') return;
    await api.deletePreset(selectedPresetId);
    const refreshed = await api.listPresets();
    setPresets(refreshed);
    if (refreshed[0]) hydrateFromPreset(refreshed[0]);
    setPresetMenuOpen(false);
  };

  const tabBtnClass = (active: boolean) =>
    `px-2 py-0.5 text-[11px] rounded-md cursor-pointer transition-colors whitespace-nowrap ${
      active
        ? 'bg-primary text-primary-contrast font-medium shadow-2xs'
        : 'text-text-muted hover:text-text hover:bg-canvas'
    }`;

  const effectiveReviewsTooLow =
    Math.min(9999, (Number(newPerDay) || 0) * 10) > (Number(reviewsPerDay) || 0);

  return (
    <Modal open={open} onClose={leave} title={t('reviewOptTitle')} description={deck ? <bdi>{deckDisplayName(deck, t('highlightCardDefaultDeck'))}</bdi> : undefined} size="xl">
      <div dir={dir} data-deck-options-modal>
        <Question title={t('reviewOptNew')} hint={t('reviewOptNewHint')}>
          <input type="number" min={0} max={9999} data-review-opt="new" aria-label={t('reviewOptNew')} value={deckNewLimit || newPerDay} onChange={event => { if (deckNewLimit) setDeckNewLimit(event.target.value || '0'); else setNewPerDay(Number(event.target.value)); }} className={numberField} />
        </Question>
        <Question title={t('reviewOptAgain')} hint={t('reviewOptAgainHint')}>
          <input type="number" min={0} max={9999} data-review-opt="again" aria-label={t('reviewOptAgain')} value={deckRevLimit || reviewsPerDay} onChange={event => { if (deckRevLimit) setDeckRevLimit(event.target.value || '0'); else setReviewsPerDay(Number(event.target.value)); }} className={numberField} />
        </Question>
        {collectionOpts.fsrsEnabled && <Question title={t('reviewOptSureness')} hint={t('reviewOptSurenessHint', { count: number(Math.round(certainty * 100)), all: number(100) })}>
          <div role="radiogroup" aria-label={t('reviewOptSureness')} className="flex rounded-xl border border-border bg-surface-raised p-1">
            {CERTAINTY.map(([value, label]) => <button key={value} type="button" role="radio" data-review-opt-sure={value} aria-checked={certainty === value} onClick={() => setCertainty(value)} className={`h-8 cursor-pointer rounded-lg px-3 text-[13px] focus-visible:outline-2 focus-visible:outline-focus ${certainty === value ? 'bg-text/8 font-semibold' : 'hover:bg-text/4'}`}>{t(label)}</button>)}
          </div>
        </Question>}
        <Question title={t('reviewOptLight')} hint={t('reviewOptLightHint')}>
          <div role="group" aria-label={t('reviewOptLight')} className="flex gap-1.5">
            {ANKI_DAY_KEYS.map(row => {
              const light = (extra.easyDaysPercentages[row.ankiIndex] ?? 1) < 1;
              return <button key={row.ankiIndex} type="button" data-review-opt-day={row.jsDay} aria-pressed={light} aria-label={t(row.labelKey)} title={t(row.labelKey)}
                onClick={() => setExtra(value => { const days = [...value.easyDaysPercentages] as AnkiPresetExtra['easyDaysPercentages']; days[row.ankiIndex] = light ? 1 : 0.5; return { ...value, easyDaysPercentages: days }; })}
                className={`grid size-9 cursor-pointer place-items-center rounded-full border text-[13px] font-semibold focus-visible:outline-2 focus-visible:outline-focus ${light ? 'border-primary bg-primary text-primary-contrast' : 'border-border bg-surface-raised hover:bg-text/4'}`}>{new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'narrow' }).format(new Date(2026, 0, 4 + row.jsDay))}</button>;
            })}
          </div>
        </Question>

        <button type="button" data-review-opt-all aria-expanded={allOpen} onClick={() => setAllOpen(value => !value)} className="flex w-full cursor-pointer flex-wrap items-center gap-x-2 rounded-lg py-3.5 text-start text-sm focus-visible:outline-2 focus-visible:outline-focus">
          {allOpen ? <ChevronDown className="size-4 text-text-muted" aria-hidden="true" /> : <ChevronRight className="size-4 text-text-muted rtl:rotate-180" aria-hidden="true" />}
          <span className="font-semibold">{t('reviewOptAll')}</span><span className="text-[13px] text-text-muted">{t('reviewOptAllHint')}</span>
        </button>
        {allOpen && <div className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border/60 py-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {renameMode ? (
              <input
                type="text"
                data-preset-name-input
                value={presetName}
                dir="auto"
                onChange={(e) => setPresetName(e.target.value)}
                onBlur={() => setRenameMode(false)}
                autoFocus
                className="h-9 w-56 rounded-xl border border-primary bg-canvas px-3 text-sm font-medium text-text"
              />
            ) : (
              <select
                aria-label={t('deckPresetSelect')}
                value={selectedPresetId}
                onChange={(e) => {
                  const chosen = presets.find((p) => p.id === e.target.value);
                  if (chosen) hydrateFromPreset(chosen);
                }}
                className="h-9 max-w-[260px] rounded-xl border border-border bg-canvas px-3 text-sm font-medium text-text"
              >
                {!selectedPresetId && <option value="">{presetName}</option>}
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {`${presetWord(p)} · ${plural('reviewOptUsed', p.deckCount ?? 0)}`}
                  </option>
                ))}
              </select>
            )}

            {/* Quick inline Add/Rename helper + Anki "..." Preset actions menu */}
            <div className="relative">
              <button
                ref={presetMenuBtnRef}
                type="button"
                aria-label={t('ankiOptPresetMenu')}
                data-preset-menu-btn
                onClick={() => setPresetMenuOpen((v) => !v)}
                className="inline-flex items-center justify-center h-9 w-9 rounded-xl border border-border bg-surface hover:bg-canvas text-text cursor-pointer"
              >
                <MoreHorizontal className="size-4" aria-hidden="true" />
              </button>

              {presetMenuOpen && (
                <AnchoredPopup
                  anchor={presetMenuBtnRef}
                  align="start"
                  onClose={() => setPresetMenuOpen(false)}
                  className="w-52 rounded-xl border border-border bg-surface p-1.5 shadow-lg z-50"
                >
                  <div className="flex flex-col gap-0.5 text-sm">
                    <button
                      type="button"
                      data-preset-new-btn
                      onClick={() => {
                        setPresetMenuOpen(false);
                        setNewPresetModalOpen(true);
                      }}
                      className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                    >
                      {t('ankiOptAddPreset')}
                    </button>
                    <button
                      type="button"
                      data-preset-clone-btn
                      onClick={() => void handleClonePreset()}
                      className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                    >
                      {t('ankiOptClonePreset')}
                    </button>
                    <button
                      type="button"
                      data-preset-rename-btn
                      onClick={() => {
                        setPresetMenuOpen(false);
                        setRenameMode(true);
                      }}
                      className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                    >
                      {t('ankiOptRenamePreset')}
                    </button>
                    {selectedPresetId && selectedPresetId !== 'default' && (
                      <button
                        type="button"
                        data-preset-delete-btn
                        onClick={() => void handleDeletePreset()}
                        className="text-start px-3 py-2 rounded-lg hover:bg-danger/10 text-danger cursor-pointer"
                      >
                        {t('ankiOptRemovePreset')}
                      </button>
                    )}
                  </div>
                </AnchoredPopup>
              )}
            </div>
          </div>

        </div>

        {/* Inline Preset Create Mini-Bar if opened */}
        {newPresetModalOpen && (
          <div className="mt-3 rounded-xl border border-primary/40 bg-primary/5 p-3 flex flex-wrap items-center gap-2">
            <input
              type="text"
              data-preset-name-input
              value={newPresetNameInput}
              dir="auto"
              onChange={(e) => setNewPresetNameInput(e.target.value)}
              placeholder={t('deckPresetName')}
              className="h-8 flex-1 min-w-[180px] rounded-lg border border-border bg-surface px-3 text-sm"
            />
            <Button size="sm" variant="primary" data-preset-add-confirm onClick={() => void handleCreatePreset()}>
              {t('ankiOptSave')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setNewPresetModalOpen(false)}>
              {t('cancel')}
            </Button>
          </div>
        )}

        {/* Scrollable 11-Section Anki Body */}
        <div className="divide-y divide-border/50">
          {/* 1. Daily Limits */}
          <SectionShell
            id="daily"
            title={t('ankiOptSectionDailyLimits')}
            expanded={expandedSections.daily}
            onToggle={() => toggleSection('daily')}
          >
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-sm text-text min-w-0">{t('deckNewPerDay')}</span>
                <div className="flex flex-wrap sm:flex-nowrap items-center justify-end gap-2 shrink-0">
                  <div className="inline-flex rounded-lg border border-border bg-canvas/60 p-0.5 shrink-0">
                    <button type="button" onClick={() => setNewTab('preset')} className={tabBtnClass(newTab === 'preset')}>
                      {t('ankiOptTabPreset')}
                    </button>
                    {deck && (
                      <>
                        <button type="button" onClick={() => setNewTab('deck')} className={tabBtnClass(newTab === 'deck')}>
                          {t('ankiOptTabThisDeck')}
                        </button>
                        <button type="button" onClick={() => setNewTab('today')} className={tabBtnClass(newTab === 'today')}>
                          {t('ankiOptTabTodayOnly')}
                        </button>
                      </>
                    )}
                  </div>
                  {newTab === 'preset' ? (
                    <input
                      type="number"
                      min={0}
                      max={9999}
                      data-preset-new-per-day
                      value={newPerDay}
                      onChange={(e) => setNewPerDay(Number(e.target.value))}
                      className="w-20 rounded-lg border border-border bg-surface px-2.5 py-1 text-sm text-end tabular-nums shrink-0"
                    />
                  ) : newTab === 'deck' ? (
                    <input
                      type="number"
                      min={0}
                      max={9999}
                      data-deck-limit-new
                      placeholder={String(newPerDay)}
                      value={deckNewLimit}
                      onChange={(e) => setDeckNewLimit(e.target.value)}
                      className="w-20 rounded-lg border border-border bg-surface px-2.5 py-1 text-sm text-end tabular-nums shrink-0"
                    />
                  ) : (
                    <input
                      type="number"
                      min={0}
                      max={9999}
                      data-today-limit-new
                      placeholder={deckNewLimit || String(newPerDay)}
                      value={todayNewLimit}
                      onChange={(e) => setTodayNewLimit(e.target.value)}
                      className="w-20 rounded-lg border border-border bg-surface px-2.5 py-1 text-sm text-end tabular-nums shrink-0"
                    />
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-sm text-text min-w-0">{t('deckReviewsPerDay')}</span>
                <div className="flex flex-wrap sm:flex-nowrap items-center justify-end gap-2 shrink-0">
                  <div className="inline-flex rounded-lg border border-border bg-canvas/60 p-0.5 shrink-0">
                    <button type="button" onClick={() => setRevTab('preset')} className={tabBtnClass(revTab === 'preset')}>
                      {t('ankiOptTabPreset')}
                    </button>
                    {deck && (
                      <>
                        <button type="button" onClick={() => setRevTab('deck')} className={tabBtnClass(revTab === 'deck')}>
                          {t('ankiOptTabThisDeck')}
                        </button>
                        <button type="button" onClick={() => setRevTab('today')} className={tabBtnClass(revTab === 'today')}>
                          {t('ankiOptTabTodayOnly')}
                        </button>
                      </>
                    )}
                  </div>
                  {revTab === 'preset' ? (
                    <input
                      type="number"
                      min={0}
                      max={9999}
                      data-preset-reviews-per-day
                      value={reviewsPerDay}
                      onChange={(e) => setReviewsPerDay(Number(e.target.value))}
                      className="w-20 rounded-lg border border-border bg-surface px-2.5 py-1 text-sm text-end tabular-nums shrink-0"
                    />
                  ) : revTab === 'deck' ? (
                    <input
                      type="number"
                      min={0}
                      max={9999}
                      data-deck-limit-review
                      placeholder={String(reviewsPerDay)}
                      value={deckRevLimit}
                      onChange={(e) => setDeckRevLimit(e.target.value)}
                      className="w-20 rounded-lg border border-border bg-surface px-2.5 py-1 text-sm text-end tabular-nums shrink-0"
                    />
                  ) : (
                    <input
                      type="number"
                      min={0}
                      max={9999}
                      data-today-limit-review
                      placeholder={deckRevLimit || String(reviewsPerDay)}
                      value={todayRevLimit}
                      onChange={(e) => setTodayRevLimit(e.target.value)}
                      className="w-20 rounded-lg border border-border bg-surface px-2.5 py-1 text-sm text-end tabular-nums shrink-0"
                    />
                  )}
                </div>
              </div>

              {effectiveReviewsTooLow && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                  {t('ankiOptReviewsTooLowWarn', {
                    expected: String(Math.min(9999, (Number(newPerDay) || 0) * 10)),
                  })}
                </div>
              )}

              <OptionRow label={t('ankiOptNewIgnoreRevLimit')}>
                <input
                  type="checkbox"
                  checked={collectionOpts.newCardsIgnoreReviewLimit}
                  onChange={(e) =>
                    setCollectionOpts((p) => ({
                      ...p,
                      newCardsIgnoreReviewLimit: e.target.checked,
                    }))
                  }
                  className="size-4 accent-primary cursor-pointer"
                />
              </OptionRow>

              <OptionRow label={t('ankiOptLimitsFromTop')}>
                <input
                  type="checkbox"
                  checked={collectionOpts.limitsStartFromTop}
                  onChange={(e) =>
                    setCollectionOpts((p) => ({
                      ...p,
                      limitsStartFromTop: e.target.checked,
                    }))
                  }
                  className="size-4 accent-primary cursor-pointer"
                />
              </OptionRow>
            </div>
          </SectionShell>

          {/* 2. New Cards */}
          <SectionShell
            id="new"
            title={t('ankiOptSectionNewCards')}
            expanded={expandedSections.new}
            onToggle={() => toggleSection('new')}
          >
            <OptionRow label={t('ankiOptLearningSteps')}>
              <input
                type="text"
                dir="ltr"
                data-preset-learn-steps
                value={learnStepsText}
                onChange={(e) => setLearnStepsText(e.target.value)}
                placeholder="1m 10m"
                className="w-48 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-start"
              />
            </OptionRow>

            {!collectionOpts.fsrsEnabled && (
              <>
                <OptionRow label={t('ankiOptGraduatingInterval')}>
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    value={extra.graduatingIntervalGood}
                    onChange={(e) =>
                      setExtra((p) => ({ ...p, graduatingIntervalGood: Number(e.target.value) || 1 }))
                    }
                    className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
                  />
                </OptionRow>
                <OptionRow label={t('ankiOptEasyInterval')}>
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    value={extra.graduatingIntervalEasy}
                    onChange={(e) =>
                      setExtra((p) => ({ ...p, graduatingIntervalEasy: Number(e.target.value) || 4 }))
                    }
                    className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
                  />
                </OptionRow>
              </>
            )}

            <OptionRow label={t('ankiOptInsertionOrder')}>
              <select
                value={extra.newInsertionOrder}
                onChange={(e) =>
                  setExtra((p) => ({
                    ...p,
                    newInsertionOrder: Number(e.target.value) as NewCardInsertOrder,
                  }))
                }
                className="w-60 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
              >
                <option value={0}>{t('ankiOptInsertSequential')}</option>
                <option value={1}>{t('ankiOptInsertRandom')}</option>
              </select>
            </OptionRow>
          </SectionShell>

          {/* 3. Lapses */}
          <SectionShell
            id="lapses"
            title={t('ankiOptSectionLapses')}
            expanded={expandedSections.lapses}
            onToggle={() => toggleSection('lapses')}
          >
            <OptionRow label={t('ankiOptRelearningSteps')}>
              <input
                type="text"
                dir="ltr"
                value={relearnStepsText}
                onChange={(e) => setRelearnStepsText(e.target.value)}
                placeholder="10m"
                className="w-48 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
              />
            </OptionRow>

            {!collectionOpts.fsrsEnabled && (
              <OptionRow label={t('ankiOptMinInterval')}>
                <input
                  type="number"
                  min={1}
                  max={9999}
                  value={extra.minimumLapseInterval}
                  onChange={(e) =>
                    setExtra((p) => ({ ...p, minimumLapseInterval: Number(e.target.value) || 1 }))
                  }
                  className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
                />
              </OptionRow>
            )}

            <OptionRow label={t('ankiOptLeechThreshold')}>
              <input
                type="number"
                min={1}
                max={999}
                value={leechThreshold}
                onChange={(e) => setLeechThreshold(Number(e.target.value) || 8)}
                className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
              />
            </OptionRow>

            <OptionRow label={t('ankiOptLeechAction')}>
              <select
                value={leechAction}
                onChange={(e) => setLeechAction(e.target.value as 'tag' | 'suspend')}
                className="w-48 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
              >
                <option value="suspend">{t('deckLeechSuspend')}</option>
                <option value="tag">{t('deckLeechTagOnly')}</option>
              </select>
            </OptionRow>
          </SectionShell>

          {/* 4. Display Order */}
          <SectionShell
            id="display"
            title={t('ankiOptSectionDisplayOrder')}
            expanded={expandedSections.display}
            onToggle={() => toggleSection('display')}
          >
            <OptionRow label={t('ankiOptNewGatherPriority')}>
              <select
                value={extra.newGatherPriority}
                onChange={(e) => {
                  const gather = Number(e.target.value) as NewCardGatherPriority;
                  const dis = getDisabledNewSortOrders(gather);
                  setExtra((p) => ({
                    ...p,
                    newGatherPriority: gather,
                    newSortOrder: dis.includes(p.newSortOrder) ? 0 : p.newSortOrder,
                  }));
                }}
                className="w-64 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
              >
                <option value={0}>{t('ankiOptGatherDeck')}</option>
                <option value={5}>{t('ankiOptGatherDeckRandomNotes')}</option>
                <option value={1}>{t('ankiOptGatherLowestPos')}</option>
                <option value={2}>{t('ankiOptGatherHighestPos')}</option>
                <option value={3}>{t('ankiOptGatherRandomNotes')}</option>
                <option value={4}>{t('ankiOptGatherRandomCards')}</option>
              </select>
            </OptionRow>

            <OptionRow label={t('ankiOptNewSortOrder')}>
              <select
                value={extra.newSortOrder}
                onChange={(e) =>
                  setExtra((p) => ({
                    ...p,
                    newSortOrder: Number(e.target.value) as NewCardSortOrder,
                  }))
                }
                className="w-64 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
              >
                <option value={0} disabled={disabledSortOrders.includes(0)}>
                  {t('ankiOptSortTemplate')}
                </option>
                <option value={1} disabled={disabledSortOrders.includes(1)}>
                  {t('ankiOptSortGather')}
                </option>
                <option value={2} disabled={disabledSortOrders.includes(2)}>
                  {t('ankiOptSortTemplateRandom')}
                </option>
                <option value={3} disabled={disabledSortOrders.includes(3)}>
                  {t('ankiOptSortRandomNoteTemplate')}
                </option>
                <option value={4} disabled={disabledSortOrders.includes(4)}>
                  {t('ankiOptSortRandom')}
                </option>
              </select>
            </OptionRow>

            <OptionRow label={t('ankiOptNewMix')}>
              <select
                value={extra.newMix}
                onChange={(e) =>
                  setExtra((p) => ({ ...p, newMix: Number(e.target.value) as ReviewMix }))
                }
                className="w-64 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
              >
                <option value={0}>{t('ankiOptMixWithReviews')}</option>
                <option value={1}>{t('ankiOptAfterReviews')}</option>
                <option value={2}>{t('ankiOptBeforeReviews')}</option>
              </select>
            </OptionRow>

            <OptionRow label={t('ankiOptInterdayMix')}>
              <select
                value={extra.interdayLearningMix}
                onChange={(e) =>
                  setExtra((p) => ({
                    ...p,
                    interdayLearningMix: Number(e.target.value) as ReviewMix,
                  }))
                }
                className="w-64 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
              >
                <option value={0}>{t('ankiOptMixWithReviews')}</option>
                <option value={1}>{t('ankiOptAfterReviews')}</option>
                <option value={2}>{t('ankiOptBeforeReviews')}</option>
              </select>
            </OptionRow>

            <OptionRow label={t('ankiOptReviewSortOrder')}>
              <select
                value={extra.reviewOrder}
                onChange={(e) =>
                  setExtra((p) => ({
                    ...p,
                    reviewOrder: Number(e.target.value) as ReviewCardOrder,
                  }))
                }
                className="w-64 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
              >
                <option value={0}>{t('ankiOptRevDay')}</option>
                <option value={1}>{t('ankiOptRevDayDeck')}</option>
                <option value={2}>{t('ankiOptRevDeckDay')}</option>
                <option value={3}>{t('ankiOptRevIvlAsc')}</option>
                <option value={4}>{t('ankiOptRevIvlDesc')}</option>
                <option value={5}>
                  {collectionOpts.fsrsEnabled ? t('ankiOptRevDiffDesc') : t('ankiOptRevEaseAsc')}
                </option>
                <option value={6}>
                  {collectionOpts.fsrsEnabled ? t('ankiOptRevDiffAsc') : t('ankiOptRevEaseDesc')}
                </option>
                {collectionOpts.fsrsEnabled && (
                  <>
                    <option value={7}>{t('ankiOptRevRetAsc')}</option>
                    <option value={11}>{t('ankiOptRevRetDesc')}</option>
                  </>
                )}
                <option value={12}>{t('ankiOptRevOverdue')}</option>
                <option value={8}>{t('ankiOptSortRandom')}</option>
                <option value={9}>{t('ankiOptRevAdded')}</option>
                <option value={10}>{t('ankiOptRevReverseAdded')}</option>
              </select>
            </OptionRow>
          </SectionShell>

          {/* 5. FSRS */}
          <SectionShell
            id="fsrs"
            title={t('ankiOptSectionFsrs')}
            expanded={expandedSections.fsrs}
            onToggle={() => toggleSection('fsrs')}
          >
            <OptionRow label={t('ankiOptEnableFsrs')}>
              <input
                type="checkbox"
                data-fsrs-toggle
                checked={collectionOpts.fsrsEnabled}
                onChange={(e) =>
                  setCollectionOpts((p) => ({ ...p, fsrsEnabled: e.target.checked }))
                }
                className="size-4 accent-primary cursor-pointer"
              />
            </OptionRow>

            {!collectionOpts.fsrsEnabled ? (
              <p className="text-xs text-text-muted leading-relaxed">
                {t('ankiOptFsrsDisabledNote')}
              </p>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-sm text-text">{t('ankiOptDesiredRetention')}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="inline-flex rounded-lg border border-border bg-canvas/60 p-0.5 shrink-0">
                      <button type="button" onClick={() => setRetentionTab('preset')} className={tabBtnClass(retentionTab === 'preset')}>
                        {t('ankiOptTabPreset')}
                      </button>
                      {deck && (
                        <button type="button" onClick={() => setRetentionTab('deck')} className={tabBtnClass(retentionTab === 'deck')}>
                          {t('ankiOptTabThisDeck')}
                        </button>
                      )}
                    </div>
                    {retentionTab === 'preset' ? (
                      <input
                        type="number"
                        step={0.01}
                        min={0.7}
                        max={0.99}
                        value={desiredRetention}
                        onChange={(e) => setDesiredRetention(Number(e.target.value))}
                        className="w-20 rounded-lg border border-border bg-surface px-2.5 py-1 text-sm text-end tabular-nums shrink-0"
                      />
                    ) : (
                      <input
                        type="number"
                        step={0.01}
                        min={0.7}
                        max={0.99}
                        placeholder={String(desiredRetention)}
                        value={deckDesiredRetention}
                        onChange={(e) => setDeckDesiredRetention(e.target.value)}
                        className="w-20 rounded-lg border border-border bg-surface px-2.5 py-1 text-sm text-end tabular-nums shrink-0"
                      />
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm text-text">{t('ankiOptFsrsParams')}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setFsrsParamsText('')}
                    >
                      {t('ankiOptFsrsResetDefault')}
                    </Button>
                  </div>
                  <textarea
                    rows={2}
                    dir="ltr"
                    value={fsrsParamsText}
                    onChange={(e) => setFsrsParamsText(e.target.value)}
                    placeholder={DEFAULT_FSRS_WEIGHTS_TEXT}
                    className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-mono text-text"
                  />
                </div>

                <OptionRow label={t('ankiOptFsrsRescheduleOnSave')}>
                  <input
                    type="checkbox"
                    checked={rescheduleOnSave}
                    onChange={(e) => setRescheduleOnSave(e.target.checked)}
                    className="size-4 accent-primary cursor-pointer"
                  />
                </OptionRow>
              </>
            )}
          </SectionShell>

          {/* 6. Burying */}
          <SectionShell
            id="bury"
            title={t('ankiOptSectionBurying')}
            expanded={expandedSections.bury}
            onToggle={() => toggleSection('bury')}
          >
            <OptionRow label={t('ankiOptBuryNew')}>
              <input
                type="checkbox"
                checked={extra.buryNew}
                onChange={(e) => setExtra((p) => ({ ...p, buryNew: e.target.checked }))}
                className="size-4 accent-primary cursor-pointer"
              />
            </OptionRow>
            <OptionRow label={t('ankiOptBuryReviews')}>
              <input
                type="checkbox"
                checked={extra.buryReviews}
                onChange={(e) => setExtra((p) => ({ ...p, buryReviews: e.target.checked }))}
                className="size-4 accent-primary cursor-pointer"
              />
            </OptionRow>
            <OptionRow label={t('ankiOptBuryInterday')}>
              <input
                type="checkbox"
                checked={extra.buryInterdayLearning}
                onChange={(e) => setExtra((p) => ({ ...p, buryInterdayLearning: e.target.checked }))}
                className="size-4 accent-primary cursor-pointer"
              />
            </OptionRow>
          </SectionShell>

          {/* 7. Audio */}
          <SectionShell
            id="audio"
            title={t('ankiOptSectionAudio')}
            expanded={expandedSections.audio}
            onToggle={() => toggleSection('audio')}
          >
            <OptionRow label={t('ankiOptDontPlayAudio')}>
              <input
                type="checkbox"
                checked={extra.disableAutoplay}
                onChange={(e) => setExtra((p) => ({ ...p, disableAutoplay: e.target.checked }))}
                className="size-4 accent-primary cursor-pointer"
              />
            </OptionRow>
            <OptionRow label={t('ankiOptSkipQuestionReplay')}>
              <input
                type="checkbox"
                checked={extra.skipQuestionWhenReplayingAnswer}
                onChange={(e) =>
                  setExtra((p) => ({ ...p, skipQuestionWhenReplayingAnswer: e.target.checked }))
                }
                className="size-4 accent-primary cursor-pointer"
              />
            </OptionRow>
          </SectionShell>

          {/* 8. Timers */}
          <SectionShell
            id="timers"
            title={t('ankiOptSectionTimers')}
            expanded={expandedSections.timers}
            onToggle={() => toggleSection('timers')}
          >
            <OptionRow label={t('ankiOptMaxAnswerSeconds')}>
              <input
                type="number"
                min={30}
                max={3600}
                value={extra.maxTaken}
                onChange={(e) =>
                  setExtra((p) => ({ ...p, maxTaken: Number(e.target.value) || 60 }))
                }
                className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
              />
            </OptionRow>
            <OptionRow label={t('ankiOptShowTimer')}>
              <input
                type="checkbox"
                checked={extra.showTimer}
                onChange={(e) => setExtra((p) => ({ ...p, showTimer: e.target.checked }))}
                className="size-4 accent-primary cursor-pointer"
              />
            </OptionRow>
            <OptionRow label={t('ankiOptStopTimerOnAnswer')}>
              <input
                type="checkbox"
                checked={extra.stopTimerOnAnswer}
                onChange={(e) => setExtra((p) => ({ ...p, stopTimerOnAnswer: e.target.checked }))}
                className="size-4 accent-primary cursor-pointer"
              />
            </OptionRow>
          </SectionShell>

          {/* 9. Auto Advance */}
          <SectionShell
            id="autoAdvance"
            title={t('ankiOptSectionAutoAdvance')}
            expanded={expandedSections.autoAdvance}
            onToggle={() => toggleSection('autoAdvance')}
          >
            <OptionRow label={t('ankiOptSecondsToShowQuestion')}>
              <input
                type="number"
                min={0}
                max={3600}
                value={extra.secondsToShowQuestion}
                onChange={(e) =>
                  setExtra((p) => ({ ...p, secondsToShowQuestion: Math.max(0, Number(e.target.value) || 0) }))
                }
                className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
              />
            </OptionRow>
            <OptionRow label={t('ankiOptSecondsToShowAnswer')}>
              <input
                type="number"
                min={0}
                max={3600}
                value={extra.secondsToShowAnswer}
                onChange={(e) =>
                  setExtra((p) => ({ ...p, secondsToShowAnswer: Math.max(0, Number(e.target.value) || 0) }))
                }
                className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
              />
            </OptionRow>
            <OptionRow label={t('ankiOptQuestionAction')}>
              <select
                value={extra.questionAction}
                onChange={(e) =>
                  setExtra((p) => ({ ...p, questionAction: Number(e.target.value) as QuestionAction }))
                }
                className="w-48 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
              >
                <option value={0}>{t('ankiOptQuestionActionShowAnswer')}</option>
                <option value={1}>{t('ankiOptQuestionActionReminder')}</option>
              </select>
            </OptionRow>
            <OptionRow label={t('ankiOptAnswerAction')}>
              <select
                value={extra.answerAction}
                onChange={(e) =>
                  setExtra((p) => ({ ...p, answerAction: Number(e.target.value) as AnswerAction }))
                }
                className="w-48 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
              >
                <option value={0}>{t('ankiOptAnswerActionBury')}</option>
                <option value={1}>{t('ankiOptAnswerActionAgain')}</option>
                <option value={2}>{t('ankiOptAnswerActionGood')}</option>
                <option value={3}>{t('ankiOptAnswerActionHard')}</option>
                <option value={4}>{t('ankiOptAnswerActionReminder')}</option>
              </select>
            </OptionRow>
            <OptionRow label={t('ankiOptWaitForAudio')}>
              <input
                type="checkbox"
                checked={extra.waitForAudio}
                onChange={(e) => setExtra((p) => ({ ...p, waitForAudio: e.target.checked }))}
                className="size-4 accent-primary cursor-pointer"
              />
            </OptionRow>
          </SectionShell>

          {/* 10. Easy Days */}
          <SectionShell
            id="easyDays"
            title={t('ankiOptSectionEasyDays')}
            expanded={expandedSections.easyDays}
            onToggle={() => toggleSection('easyDays')}
          >
            <div data-srs-balance className="space-y-3">
              <OptionRow label={t('ankiOptEasyDaysSpread')}>
                <input
                  type="checkbox"
                  data-srs-spread
                  checked={collectionOpts.easyDaysSpreadingEnabled}
                  onChange={(e) =>
                    setCollectionOpts((p) => ({
                      ...p,
                      easyDaysSpreadingEnabled: e.target.checked,
                    }))
                  }
                  className="size-4 accent-primary cursor-pointer"
                />
              </OptionRow>

              <div className="rounded-xl border border-border/70 bg-canvas/40 p-3 space-y-2">
                <div className="grid grid-cols-[96px_1fr_1fr_1fr] items-center text-[11px] font-medium text-text-muted pb-1 border-b border-border/50">
                  <span />
                  <span className="text-start">{t('ankiOptEasyMinimum')}</span>
                  <span className="text-center">{t('ankiOptEasyReduced')}</span>
                  <span className="text-end">{t('ankiOptEasyNormal')}</span>
                </div>

                {ANKI_DAY_KEYS.map((row) => {
                  const val = extra.easyDaysPercentages[row.ankiIndex] ?? 1;
                  const level: DayShare = val <= 0.25 ? 'minimum' : val <= 0.75 ? 'reduced' : 'normal';
                  return (
                    <div
                      key={row.ankiIndex}
                      data-srs-day-level={level}
                      className="grid grid-cols-[96px_1fr] items-center gap-3 py-1"
                    >
                      <span className="text-xs font-medium text-text">
                        {t(row.labelKey)}
                      </span>
                      <input
                        type="range"
                        data-srs-day={row.jsDay}
                        min={0}
                        max={1}
                        step={0.5}
                        value={val}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setExtra((p) => {
                            const copy = [...p.easyDaysPercentages] as AnkiPresetExtra['easyDaysPercentages'];
                            copy[row.ankiIndex] = v <= 0.25 ? 0 : v <= 0.75 ? 0.5 : 1;
                            return { ...p, easyDaysPercentages: copy };
                          });
                        }}
                        aria-label={t(row.labelKey)}
                        className="w-full accent-primary cursor-pointer"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </SectionShell>

          {/* 11. Advanced */}
          <SectionShell
            id="advanced"
            title={t('ankiOptSectionAdvanced')}
            expanded={expandedSections.advanced}
            onToggle={() => toggleSection('advanced')}
          >
            <OptionRow label={t('ankiOptMaxInterval')}>
              <input
                type="number"
                min={1}
                max={365000}
                value={maximumInterval}
                onChange={(e) => setMaximumInterval(Number(e.target.value) || 36500)}
                className="w-28 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
              />
            </OptionRow>

            {collectionOpts.fsrsEnabled ? (
              <>
                <OptionRow label={t('ankiOptHistoricalRetention')}>
                  <input
                    type="number"
                    step={0.01}
                    min={0.7}
                    max={0.99}
                    value={extra.historicalRetention}
                    onChange={(e) =>
                      setExtra((p) => ({
                        ...p,
                        historicalRetention: Number(e.target.value) || 0.9,
                      }))
                    }
                    className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
                  />
                </OptionRow>
                <OptionRow label={t('ankiOptIgnoreBeforeDate')}>
                  <input
                    type="date"
                    dir="ltr"
                    value={extra.ignoreRevlogsBeforeDate}
                    onChange={(e) =>
                      setExtra((p) => ({ ...p, ignoreRevlogsBeforeDate: e.target.value }))
                    }
                    className="w-40 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
                  />
                </OptionRow>
              </>
            ) : (
              <>
                <OptionRow label={t('ankiOptStartingEase')}>
                  <input
                    type="number"
                    step={0.05}
                    min={1.3}
                    max={5}
                    value={extra.initialEase}
                    onChange={(e) =>
                      setExtra((p) => ({ ...p, initialEase: Number(e.target.value) || 2.5 }))
                    }
                    className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
                  />
                </OptionRow>
                <OptionRow label={t('ankiOptEasyBonus')}>
                  <input
                    type="number"
                    step={0.05}
                    min={1}
                    max={5}
                    value={extra.easyMultiplier}
                    onChange={(e) =>
                      setExtra((p) => ({ ...p, easyMultiplier: Number(e.target.value) || 1.3 }))
                    }
                    className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
                  />
                </OptionRow>
                <OptionRow label={t('ankiOptHardInterval')}>
                  <input
                    type="number"
                    step={0.05}
                    min={0.5}
                    max={5}
                    value={extra.hardMultiplier}
                    onChange={(e) =>
                      setExtra((p) => ({ ...p, hardMultiplier: Number(e.target.value) || 1.2 }))
                    }
                    className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
                  />
                </OptionRow>
                <OptionRow label={t('ankiOptIntervalModifier')}>
                  <input
                    type="number"
                    step={0.05}
                    min={0.1}
                    max={5}
                    value={extra.intervalMultiplier}
                    onChange={(e) =>
                      setExtra((p) => ({ ...p, intervalMultiplier: Number(e.target.value) || 1.0 }))
                    }
                    className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
                  />
                </OptionRow>
                <OptionRow label={t('ankiOptNewInterval')}>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    max={1}
                    value={extra.lapseMultiplier}
                    onChange={(e) =>
                      setExtra((p) => ({ ...p, lapseMultiplier: Number(e.target.value) || 0 }))
                    }
                    className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
                  />
                </OptionRow>
              </>
            )}

            <OptionRow label={t('ankiOptNextDayStartsAt')}>
              <input
                type="number"
                min={0}
                max={23}
                data-rollover-hour-input
                value={rolloverHour}
                onChange={(e) =>
                  setRolloverHour(Math.min(23, Math.max(0, Math.floor(Number(e.target.value) || 0))))
                }
                className="w-20 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
              />
            </OptionRow>

            <OptionRow label={t('ankiOptLearnAheadLimit')}>
              <input
                type="number"
                min={0}
                max={1440}
                data-learn-ahead-input
                value={collectionOpts.learnAheadMinutes}
                onChange={(e) =>
                  setCollectionOpts((p) => ({ ...p, learnAheadMinutes: Math.min(1440, Math.max(0, Math.floor(Number(e.target.value) || 0))) }))
                }
                title={t('ankiOptLearnAheadHint')}
                className="w-20 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
              />
            </OptionRow>

            <OptionRow label={t('ankiOptTrackSelfAssessment')}>
              <input
                type="checkbox"
                checked={collectionOpts.trackSelfAssessment}
                onChange={(e) =>
                  setCollectionOpts((p) => ({ ...p, trackSelfAssessment: e.target.checked }))
                }
                className="size-4 accent-primary cursor-pointer"
              />
            </OptionRow>
          </SectionShell>

        </div>
        </div>}

        {(others > 0 || (deck && !selectedPresetId)) && <div data-review-opt-shared className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-primary/8 px-4 py-2.5 text-[13px]">
          <Info className="size-4 shrink-0 text-primary-text" aria-hidden="true" />
          <span className="min-w-0 flex-1">{selectedPresetId ? plural('reviewOptOthers', others) : t('reviewOptOnlyHere')}</span>
          {selectedPresetId && deck && <button type="button" data-review-opt-only onClick={onlyHere} className="cursor-pointer rounded-lg px-2 py-1 font-semibold text-primary-text hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-focus">{t('reviewOptOnly')}</button>}
        </div>}
        {deck && deck.children.length > 0 && <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" data-preset-save-subdecks-btn checked={inside} onChange={event => setInside(event.target.checked)} className="size-[18px] accent-[var(--color-primary)]" />{t('reviewOptInside')}</label>}
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}

        <div className="sticky -bottom-4 -mx-4 -mb-4 mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-surface px-4 py-3 sm:-bottom-5 sm:-mx-5 sm:-mb-5 sm:px-5">
          {leaving && changed ? <>
            <p role="alert" data-review-opt-leaving className="min-w-0 flex-1 basis-56 text-sm font-semibold">{t('reviewOptLeave')}</p>
            <Button variant="ghost" data-review-opt-drop onClick={onClose}>{t('reviewOptDrop')}</Button>
          </> : <>
            <p role="status" className="min-w-0 flex-1 basis-56 text-[13px] text-text-muted">{changed ? t('reviewOptUnsaved') : ''}</p>
            <Button variant="ghost" onClick={leave}>{t('cancel')}</Button>
          </>}
          <Button data-preset-save-btn loading={saving} disabled={!asSaved} onClick={() => void handleSave(inside)}>{t('ankiOptSave')}</Button>
        </div>
      </div>
    </Modal>
  );
};
