'use client';
// KEY-754: small pieces shared by the redesigned Pathways screens.

import React, { useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, Check, CheckCircle2, Circle, ExternalLink, FileText, Hash, Link2, Pin, PinOff, Plus, ScrollText, Trash2 } from 'lucide-react';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { ContextMenu } from '../../ui/ContextMenu';
import { Button } from '../../ui';
import type { MenuItemProps } from '../../ui';
import { useToast } from '../../ui/Toast';
import { StudyLinkPicker } from '../../notes/StudyLinkPicker';
import { useStudyNotes } from '../../../hooks/useStudyNotes';
import { studyLinks } from '../../../../shared/study-notes';
import { percentOf } from '../../../../shared/pathway-model';
import { sourceType, type PathwayDeadlineInfo, type SourceType } from '../../../../shared/pathway-focus';
import { parseCivilDate } from '../../../../shared/study-planner';
import { formatHijriCivilDate } from '../../../../shared/curriculum-exam';
import type { PathwayItem, PathwayKind } from '../../../../shared/pathways';
import type { TranslationKey } from '../../../translations';

export const field = 'h-11 w-full min-w-0 rounded-xl border border-border bg-surface-raised px-3 text-sm text-text';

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
  const long = (date: string) => `${new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }).format(parseCivilDate(date))} · ${formatHijriCivilDate(date, lang)}`;
  const weekday = (date: string) => new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(parseCivilDate(date));
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);
  const ago = (ms: number) => {
    if (!ms) return '';
    const days = Math.round((Date.now() - ms) / 86_400_000);
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-Math.max(0, days), 'day');
  };
  return { short, long, weekday, number, ago };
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

export const SOURCE_TYPE_LABEL: Record<SourceType, TranslationKey> = { book: 'pwTypeBook', note: 'pwTypeNote', ayah: 'pwTypeAyah', hadith: 'pwTypeHadith', link: 'pwTypeLink', other: 'pwTypeOther' };
export const SOURCE_ONE_LABEL: Record<SourceType, TranslationKey> = { book: 'pwOneBook', note: 'pwOneNote', ayah: 'pwOneAyah', hadith: 'pwOneHadith', link: 'pwOneLink', other: 'pwOneOther' };

export function SourceIcon({ item, className = 'size-5' }: { item: Pick<PathwayItem, 'kind' | 'reference' | 'url'>; className?: string }) {
  const type = sourceType(item);
  const Icon = type === 'book' ? BookOpen : type === 'note' ? FileText : type === 'ayah' ? ScrollText : type === 'hadith' ? Hash : Link2;
  return <Icon className={`${className} shrink-0 text-text-muted ${type === 'link' ? 'rtl:-scale-x-100' : ''}`} aria-hidden="true" />;
}

export type PathwayActions = {
  refresh: () => void;
  fail: () => void;
  open: (item: PathwayItem) => void;
};

/** One step: a tick, its title and, when the step has one, the source it opens. Right-click for more. */
export function StepRow({ item, peers, actions, highlight, dateLabel, sourceLabel }: {
  item: PathwayItem;
  peers: PathwayItem[];
  actions: PathwayActions & { move: (item: PathwayItem, delta: number) => void };
  highlight?: boolean;
  dateLabel?: string | null;
  sourceLabel?: string | null;
}) {
  const { t } = useThemeLanguage();
  const { showToast } = useToast();
  const api = window.electronAPI.pathways;
  const index = peers.indexOf(item);
  const act = (work: Promise<unknown>) => { void work.then(actions.refresh).catch(actions.fail); };
  const menu: MenuItemProps[] = [
    { id: 'toggle', label: t(item.done ? 'pathwayMenuMarkOpen' : 'pathwayMenuMarkDone'), icon: <CheckCircle2 className="size-4" />, onClick: () => act(api.setDone(item.id, !item.done)) },
    { id: 'up', label: t('pathwayMoveUp'), icon: <ArrowUp className="size-4" />, disabled: index <= 0, onClick: () => actions.move(item, -1) },
    { id: 'down', label: t('pathwayMoveDown'), icon: <ArrowDown className="size-4" />, disabled: index < 0 || index >= peers.length - 1, onClick: () => actions.move(item, 1) },
    { id: 'remove', label: t('pathwayRemoveItem'), icon: <Trash2 className="size-4" />, danger: true, onClick: () => act(api.removeItem(item.id).then(() => showToast({ message: t('feedbackRemoved') }))) },
  ];
  return <ContextMenu as="li" items={menu} data-pathway-item={item.id} data-pathway-item-kind="step"
    className={`flex items-center gap-3.5 px-5 py-3 outline-none focus-visible:outline-2 focus-visible:outline-focus ${highlight ? 'bg-primary/8' : ''}`}>
    <label className="flex size-6 shrink-0 cursor-pointer items-center justify-center">
      <input type="checkbox" className="peer sr-only" checked={item.done} onChange={event => act(api.setDone(item.id, event.target.checked))} aria-label={item.title} />
      {item.done
        ? <CheckCircle2 className="size-6 text-success" aria-hidden="true" />
        : <Circle className={`size-6 ${highlight ? 'text-primary-text' : 'text-border-hover'} peer-focus-visible:text-focus`} aria-hidden="true" />}
    </label>
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span dir="auto" className={`break-words text-[15px] leading-relaxed ${item.done ? 'text-text-muted line-through' : highlight ? 'font-bold' : ''}`}>{item.title}</span>
      {sourceLabel && !item.done && <span dir="auto" className="truncate text-xs text-text-muted">{sourceLabel}</span>}
    </span>
    {dateLabel && !item.done && <span className={`shrink-0 text-xs ${highlight ? 'font-bold text-primary-text' : 'text-text-muted'}`}>{dateLabel}</span>}
  </ContextMenu>;
}

/** A pinned source or link, as a chip that opens it; right-click to unpin or remove. */
export function SourceChip({ item, actions }: { item: PathwayItem; actions: PathwayActions }) {
  const { t } = useThemeLanguage();
  const api = window.electronAPI.pathways;
  const act = (work: Promise<unknown>) => { void work.then(actions.refresh).catch(actions.fail); };
  return <ContextMenu as="div" data-pathway-item={item.id} data-pathway-item-kind={item.kind} items={[
    { id: 'open', label: t('pathwayMenuOpen'), icon: <ExternalLink className="size-4 rtl:-scale-x-100" />, onClick: () => actions.open(item) },
    { id: 'pin', label: t(item.pinned ? 'pathwayUnpin' : 'pathwayPin'), icon: item.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />, onClick: () => act(api.setPinned(item.id, !item.pinned)) },
    { id: 'remove', label: t('pathwayRemoveItem'), icon: <Trash2 className="size-4" />, danger: true, onClick: () => act(api.removeItem(item.id)) },
  ]}>
    <button type="button" onClick={() => actions.open(item)} className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-border bg-surface-raised px-3.5 text-sm hover:border-border-hover">
      {item.pinned ? <Pin className="size-4 shrink-0 text-accent" aria-hidden="true" /> : <SourceIcon item={item} className="size-4" />}
      <span dir="auto" className="truncate">{item.title}</span>
    </button>
  </ContextMenu>;
}

/** Adds a step to a stage, or to a new stage when one is typed. */
export function AddStep({ pathwayId, section, sections, actions, label }: { pathwayId: string; section: string; sections?: string[]; actions: PathwayActions; label?: string }) {
  const { t } = useThemeLanguage();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [stage, setStage] = useState(section);
  const add = () => {
    if (!title.trim()) return;
    void window.electronAPI.pathways.addStep(pathwayId, stage, title).then(() => { setTitle(''); actions.refresh(); }).catch(actions.fail);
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
    <Button type="submit" size="sm" variant="secondary" disabled={!title.trim()} icon={<Check className="size-4" />}>{t('pathwayAddStep')}</Button>
    <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>{t('cancel')}</Button>
  </form>;
}

/** Adds a book, note, ayah or hadith (through the study-link picker) or a web link. */
export function AddSource({ pathwayId, section = '', actions, label, startOpen = false, onClose }: { pathwayId: string; section?: string; actions: PathwayActions; label: string; startOpen?: boolean; onClose?: () => void }) {
  const { t } = useThemeLanguage();
  const { notes } = useStudyNotes();
  const [open, setOpen] = useState(startOpen);
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const api = window.electronAPI.pathways;
  const addStudy = (text: string) => {
    const link = studyLinks(text)[0];
    if (link) void api.addItem({ pathwayId, section, kind: 'resource', reference: link.target, title: link.label }).then(actions.refresh).catch(actions.fail);
  };
  const addLink = () => {
    void api.addItem({ pathwayId, section, kind: 'link', title: linkTitle, url: linkUrl }).then(() => { setLinkTitle(''); setLinkUrl(''); actions.refresh(); }).catch(actions.fail);
  };
  if (!open) return <button type="button" data-pathway-add-source-open onClick={() => setOpen(true)} className="inline-flex min-h-11 items-center gap-2 self-start rounded-xl border border-dashed border-border-hover px-4 text-sm hover:bg-surface-hover">
    <Plus className="size-4" aria-hidden="true" />{label}
  </button>;
  return <div className="space-y-3 rounded-2xl border border-border bg-surface-raised p-4" data-pathway-resource-picker>
    <StudyLinkPicker notes={notes} onInsert={addStudy} />
    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
      <input className={`${field} flex-1 basis-48`} data-pathway-link-input value={linkTitle} onChange={event => setLinkTitle(event.target.value)} maxLength={500} placeholder={t('pathwayLinkTitle')} aria-label={t('pathwayLinkTitle')} dir="auto" />
      <input className={`${field} flex-1 basis-48`} value={linkUrl} onChange={event => setLinkUrl(event.target.value)} maxLength={2000} placeholder="https://" aria-label={t('pathwayLinkUrl')} dir="ltr" />
      <Button size="sm" variant="secondary" disabled={!linkTitle.trim() || !linkUrl.trim()} icon={<Plus className="size-4" />} onClick={addLink}>{t('pathwayAddLink')}</Button>
    </div>
    <Button size="sm" variant="ghost" onClick={() => { setOpen(false); onClose?.(); }}>{t('close')}</Button>
  </div>;
}
