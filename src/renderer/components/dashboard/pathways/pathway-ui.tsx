'use client';
// KEY-754: small pieces shared by the redesigned Pathways screens.

import React, { useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, Check, CheckCircle2, Circle, GraduationCap, Headphones, MoreHorizontal, Plus, SlidersHorizontal, Sparkles, Trash2, X } from 'lucide-react';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { ContextMenu } from '../../ui/ContextMenu';
import { Button, Menu } from '../../ui';
import type { MenuItemProps } from '../../ui';
import { useToast } from '../../ui/Toast';
import { percentOf } from '../../../../shared/pathway-model';
import { type PathwayDeadlineInfo, type SourceType } from '../../../../shared/pathway-focus';
import { parseCivilDate } from '../../../../shared/study-planner';
import { formatHijriCivilDate } from '../../../../shared/curriculum-exam';
import type { Pathway, PathwayItem, PathwayKind } from '../../../../shared/pathways';
import type { StepPart } from '../../../../shared/step-parts';
import type { SourceView, StepSource } from './pathway-sources';
import { announcePlannerChange } from '../PlannerTaskDetails';
import { usePartWords } from './part-words';
import type { TranslationKey } from '../../../translations';

export const field = 'h-11 w-full min-w-0 rounded-xl border border-border bg-surface-raised px-3 text-sm text-text';

/** KEY-965 (PTH-05): three-dots button at the end of a stage or step; faint with a mouse until near, always visible without hover, keyboard reachable. */
export const dotsButton = 'grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-text-muted opacity-100 transition-opacity hover:bg-surface-hover hover:text-text hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus aria-[expanded=true]:bg-surface-hover aria-[expanded=true]:text-text aria-[expanded=true]:opacity-100 [@media(hover:hover)]:opacity-40';

/** KEY-965 (PTH-01): one way to save a pathway's new name from the pencil, page menu or card menu; refuses empty names. */
export async function savePathwayName(
  pathway: Pick<Pathway, 'id' | 'name' | 'description' | 'kind'>,
  nextName: string,
): Promise<'saved' | 'unchanged' | 'empty'> {
  const trimmed = nextName.trim();
  if (!trimmed) return 'empty';
  if (trimmed === pathway.name) return 'unchanged';
  await window.electronAPI.pathways.save({
    id: pathway.id,
    name: trimmed,
    description: pathway.description,
    kind: pathway.kind,
  });
  return 'saved';
}

/** Shared inline rename form for a pathway on its page or on its card (KEY-965, PTH-01). */
export function RenamePathwayForm({ pathway, large = false, onSaved, onCancel, onFail }: {
  pathway: Pick<Pathway, 'id' | 'name' | 'description' | 'kind'>;
  large?: boolean;
  onSaved: () => void;
  onCancel: () => void;
  onFail: () => void;
}) {
  const { t } = useThemeLanguage();
  const { showToast } = useToast();
  const [draft, setDraft] = useState(pathway.name);
  const [emptyError, setEmptyError] = useState(false);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const outcome = await savePathwayName(pathway, draft);
      if (outcome === 'empty') { setEmptyError(true); setSaving(false); return; }
      if (outcome === 'unchanged') { onCancel(); return; }
      showToast({ message: t('pwRenamed') });
      onSaved();
    } catch {
      setSaving(false);
      onFail();
    }
  };
  return <form className="flex flex-col gap-1.5" data-pathway-rename-form onSubmit={event => { event.preventDefault(); void submit(); }} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onCancel(); } }}>
    <div className="flex items-center gap-2">
      <input
        autoFocus
        data-pathway-rename-input
        dir="auto"
        maxLength={200}
        value={draft}
        aria-label={t('pathwayNameLabel')}
        aria-invalid={emptyError || undefined}
        onChange={event => { setDraft(event.target.value); if (emptyError && event.target.value.trim()) setEmptyError(false); }}
        className={`min-w-0 flex-1 rounded-xl border bg-surface-raised px-3 text-text outline-none focus-visible:outline-2 focus-visible:outline-focus ${emptyError ? 'border-danger' : 'border-border-hover'} ${large ? 'h-12 font-serif text-2xl font-bold' : 'h-10 font-serif text-lg font-bold'}`}
      />
      <Button type="submit" size="sm" variant="secondary" disabled={saving} aria-label={t('save')} data-pathway-rename-save><Check className="size-4" /></Button>
      <Button type="button" size="sm" variant="ghost" disabled={saving} aria-label={t('cancel')} data-pathway-rename-cancel onClick={onCancel}><X className="size-4" /></Button>
    </div>
    {emptyError && <p role="alert" data-pathway-rename-error className="text-xs font-medium text-danger">{t('pwNameRequired')}</p>}
  </form>;
}

export function Bar({ done, total, label, tone = 'primary', className = '' }: { done: number; total: number; label: string; tone?: 'primary' | 'light' | 'focus'; className?: string }) {
  const fill = tone === 'light' ? 'bg-[#8fd0a8]' : tone === 'focus' ? 'bg-focus' : 'bg-primary';
  const track = tone === 'light' ? 'bg-white/20' : 'bg-border/60';
  return <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className={`h-2 overflow-hidden rounded-full ${track} ${className}`}>
    <div className={`h-full rounded-full ${fill} transition-[width]`} style={{ width: `${percentOf(done, total)}%` }} />
  </div>;
}

export function KindTag({ kind }: { kind: PathwayKind }) {
  const { t } = useThemeLanguage();
  const tone = kind === 'research' ? 'bg-focus/15 text-focus' : 'bg-primary/12 text-primary-text';
  return <span data-pathway-kind={kind} className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold ${tone}`}>{t(kind === 'research' ? 'pathwayKindResearch' : 'pathwayKindCurriculum')}</span>;
}

export function useDates() {
  const { lang } = useThemeLanguage();
  const locale = lang === 'ar' ? 'ar' : 'en-GB';
  const short = (date: string) => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(parseCivilDate(date));
  const fullDay = (date: string) => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(parseCivilDate(date));
  const long = (date: string) => `${new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }).format(parseCivilDate(date))} · ${formatHijriCivilDate(date, lang)}`;
  const weekday = (date: string) => new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(parseCivilDate(date));
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);
  const ago = (ms: number) => {
    if (!ms) return '';
    const days = Math.round((Date.now() - ms) / 86_400_000);
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-Math.max(0, days), 'day');
  };
  return { short, fullDay, long, weekday, number, ago };
}

/** "Exam in 12 days", "Due today" and the like, for a curriculum's exam or a research deadline. */
export function useDeadlineText() {
  const { t } = useThemeLanguage();
  const dates = useDates();
  // `named: false` where the date's name is already shown beside it (the page badge).
  return (kind: PathwayKind, info: PathwayDeadlineInfo, named = true) => {
    // KEY-756: an earlier exam is named ("Midterm 1 today"); the main date keeps the plain wording.
    const later = info.later && info.daysLeft >= 0 ? ` · ${t('pwLaterDates', { count: dates.number(info.later) })}` : '';
    if (info.daysLeft < 0) return t('pwPast');
    if (info.label && !named) return (info.daysLeft === 0 ? t('pwIsToday') : t('pwDaysLeft', { days: dates.number(info.daysLeft) })) + later;
    if (info.label) return (info.daysLeft === 0 ? t('pwNamedToday', { name: info.label }) : t('pwNamedIn', { name: info.label, days: dates.number(info.daysLeft) })) + later;
    if (info.daysLeft === 0) return t(kind === 'research' ? 'pwDeadlineToday' : 'pwExamToday') + later;
    return t(kind === 'research' ? 'pwDeadlineIn' : 'pwExamIn', { days: dates.number(info.daysLeft) }) + later;
  };
}

/** Says by name what was removed, and offers it back (KEY-956, PTH-04). `refresh` runs now and after "Undo". */
export function useRemoved() {
  const { t } = useThemeLanguage();
  const { showToast } = useToast();
  return (name: string, key: string, refresh: () => void) => {
    refresh();
    announcePlannerChange();
    showToast({ message: t('pathwayRemovedNamed', { name }), duration: 10_000, action: { label: t('undo'), onClick: async () => {
      try { await window.electronAPI.pathways.restore(key); } catch { showToast({ message: t('pathwayError') }); return; }
      refresh();
      announcePlannerChange();
      showToast({ message: t('pathwayRestoredNamed', { name }) });
    } } });
  };
}

export const SOURCE_TYPE_LABEL: Record<SourceType, TranslationKey> = { book: 'pwTypeBook', note: 'pwTypeNote', ayah: 'pwTypeAyah', hadith: 'pwTypeHadith', link: 'pwTypeLink', other: 'pwTypeOther' };

export type PathwayActions = {
  refresh: () => void;
  fail: () => void;
  open: (item: PathwayItem) => void;
  /** Opens what the step reads or hears, at its place. False when it names nothing. */
  openStep?: (step: PathwayItem) => boolean;
};

const PartIcon = ({ unit }: { unit: StepPart['unit'] }) => {
  const Icon = unit === 'seconds' ? Headphones : unit === 'cards' ? Sparkles : unit === 'parts' ? GraduationCap : BookOpen;
  return <Icon className="size-[15px] shrink-0" aria-hidden="true" />;
};
const StepBody = ({ onOpen, children }: { onOpen?: () => void; children: React.ReactNode }) => onOpen
  ? <button type="button" data-pathway-step-open onClick={onOpen} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 rounded-lg text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus">{children}</button>
  : <span className="flex min-w-0 flex-1 items-center gap-3.5">{children}</span>;

/** One step: a tick, its title and, when the step has one, the source it opens. Right-click for more. */
export function StepRow({ item, peers, actions, highlight, dateLabel, source, open, onSet }: {
  item: PathwayItem;
  peers: PathwayItem[];
  actions: PathwayActions & { move: (item: PathwayItem, delta: number) => void };
  highlight?: boolean;
  dateLabel?: string | null;
  /** What the step reads, hears or reviews. A click on the present step opens it; on another step it opens what the step asks for. */
  source?: StepSource | null;
  open?: (view: SourceView, part: StepPart | null, stepId?: string) => void;
  onSet?: (item: PathwayItem) => void;
}) {
  const { t } = useThemeLanguage();
  const removed = useRemoved();
  const words = usePartWords();
  const api = window.electronAPI.pathways;
  const index = peers.indexOf(item);
  const part = source?.part ?? null, where = part ? words.where(part) : '', others = (item.parts?.length ?? 0) - 1;
  const act = (work: Promise<unknown>) => { void work.then(actions.refresh).catch(actions.fail); };
  const menu: MenuItemProps[] = [
    { id: 'toggle', label: t(item.done ? 'pathwayMenuMarkOpen' : 'pathwayMenuMarkDone'), icon: <CheckCircle2 className="size-4" />, onClick: () => act(api.setDone(item.id, !item.done)) },
    ...(source && open ? [{ id: 'open', label: t('stepOpenSource'), icon: <BookOpen className="size-4" />, onClick: () => open(source.view, part, item.id) }] : []),
    ...(onSet ? [{ id: 'set', label: t('stepChoose'), icon: <SlidersHorizontal className="size-4" />, onClick: () => onSet(item) }] : []),
    { id: 'up', label: t('pathwayMoveUp'), icon: <ArrowUp className="size-4" />, disabled: index <= 0, onClick: () => actions.move(item, -1) },
    { id: 'down', label: t('pathwayMoveDown'), icon: <ArrowDown className="size-4" />, disabled: index < 0 || index >= peers.length - 1, onClick: () => actions.move(item, 1) },
    { id: 'remove', label: t('pathwayRemoveItem'), icon: <Trash2 className="size-4" />, danger: true, separator: true, onClick: () => { void api.removeItem(item.id).then(key => removed(item.title, key, actions.refresh)).catch(actions.fail); } },
  ];
  return <ContextMenu as="li" items={menu} data-pathway-item={item.id} data-pathway-item-kind="step"
    className={`group/step flex items-center gap-3.5 px-5 py-3 outline-none focus-visible:outline-2 focus-visible:outline-focus ${highlight ? 'bg-here' : ''}`}>
    <label className="flex size-6 shrink-0 cursor-pointer items-center justify-center">
      <input type="checkbox" className="peer sr-only" checked={item.done} onChange={event => act(api.setDone(item.id, event.target.checked))} aria-label={item.title} />
      {item.done
        ? <CheckCircle2 className="size-6 text-success" aria-hidden="true" />
        : <Circle className={`size-6 ${highlight ? 'text-primary-text' : 'text-border-hover'} peer-focus-visible:text-focus`} aria-hidden="true" />}
    </label>
    <StepBody onOpen={highlight && source && open ? () => open(source.view, part, item.id) : onSet ? () => onSet(item) : undefined}>
    <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-start">
      <span className={`break-words text-[15px] leading-relaxed ${item.done ? 'text-text-muted line-through' : highlight ? 'font-bold' : ''}`}><bdi>{item.title}</bdi></span>
      {source && source.view.kind !== 'deck' && !item.done && <span data-pathway-step-source-title className="truncate text-[13px] leading-snug text-text-muted"><bdi>{source.view.title}</bdi></span>}
    </span>
    {where && !item.done && <span data-pathway-step-part className={`inline-flex min-h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[9px] px-2.5 text-sm ${highlight ? 'bg-primary font-bold text-primary-contrast' : 'bg-canvas font-medium text-text'}`}><PartIcon unit={part!.unit} />{where}{others > 0 && <span className="opacity-75"> +{others}</span>}</span>}
    </StepBody>
    {dateLabel && !item.done && <span className={`shrink-0 text-xs ${highlight ? 'font-bold text-primary-text' : 'text-text-muted'}`}>{dateLabel}</span>}
    <Menu portal align="end" items={menu} trigger={props => <button type="button" {...props} data-pathway-step-menu={item.id} aria-label={t('pwStepMore', { title: item.title })} title={t('pwMore')}
      className={`${dotsButton} group-hover/step:opacity-100 group-focus-within/step:opacity-100`}><MoreHorizontal className="size-4" aria-hidden="true" /></button>} />
  </ContextMenu>;
}

/** Adds a step to a stage, or to a new stage when one is typed. */
export function AddStep({ pathwayId, section, sections, actions, label, onAdded, initialOpen = false, onCancel }: { pathwayId: string; section: string; sections?: string[]; actions: PathwayActions; label?: string; /** Then what the step reads or hears is chosen. */ onAdded?: (step: PathwayItem) => void; initialOpen?: boolean; onCancel?: () => void }) {
  const { t } = useThemeLanguage();
  const [open, setOpen] = useState(initialOpen);
  const [title, setTitle] = useState('');
  const [stage, setStage] = useState(section);
  const add = () => {
    if (!title.trim()) return;
    void window.electronAPI.pathways.addStep(pathwayId, stage, title).then(step => { setTitle(''); actions.refresh(); onAdded?.(step); }).catch(actions.fail);
  };
  if (!open) return <button type="button" data-pathway-add-step={section} onClick={() => setOpen(true)} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm text-focus hover:bg-surface-hover">
    <Plus className="size-4" aria-hidden="true" />{label ?? t('pathwayAddStep')}
  </button>;
  return <form className="flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); add(); }}>
    {sections && <>
      <input className={`${field} max-w-56`} list={`pathway-stages-${pathwayId}`} value={stage} onChange={event => setStage(event.target.value)} maxLength={200} placeholder={t('pathwaySection')} aria-label={t('pathwaySection')} dir="auto" />
      <datalist id={`pathway-stages-${pathwayId}`}>{sections.filter(Boolean).map(name => <option key={name} value={name} />)}</datalist>
    </>}
    <input autoFocus className={`${field} flex-1 basis-60`} data-pathway-step-input value={title} onChange={event => setTitle(event.target.value)} maxLength={300} placeholder={t('pathwayStepTitle')} aria-label={t('pathwayStepTitle')} dir="auto" />
    <Button type="submit" size="sm" variant="primary" disabled={!title.trim()} icon={<Check className="size-4" />}>{t('pathwayAddStep')}</Button>
    <Button type="button" size="sm" variant="ghost" onClick={() => { if (onCancel) onCancel(); else setOpen(false); }}>{t('cancel')}</Button>
  </form>;
}
