'use client';
// KEY-754: one research project: its question, the writing stages and next step, then Sources, Notes and
// Writing steps in tabs. Sources have quick chips (All, Unread, Pinned), a Sort menu and a Filter menu by type,
// as reference managers do (Zotero, Readwise Reader; see the plan for the research).

import React, { useMemo, useState } from 'react';
import { ArrowDownUp, CalendarDays, Check, CheckCircle2, ExternalLink, Filter, Pin, PinOff, Plus, Trash2, X } from 'lucide-react';
import { useWorkspace, useThemeLanguage } from '../../context/WorkspaceContext';
import { ContextMenu } from '../../ui/ContextMenu';
import { Button, Menu } from '../../ui';
import type { MenuItemProps } from '../../ui';
import { useToast } from '../../ui/Toast';
import { CoursePictureButton } from '../../courses/CoursePictureButton';
import { parseBookTarget } from '../../../../shared/study-notes';
import { VerbIcon, type OpenSource, type PathwaySourcesModel } from './PathwaySources';
import { sourceOfStep } from './pathway-sources';
import { usePartWords } from './part-words';
import { ChoiceMenu, type Choice } from './ChoiceMenu';
import { AddButton } from '../../add-material/add-ui';
import { PlannerLinkSearch } from '../PlannerLinkSearch';
import { useStudyNotes } from '../../../hooks/useStudyNotes';
import {
  DEFAULT_SOURCE_QUERY, SOURCE_SORTS, SOURCE_TYPES, querySources, sourceCounts, sourceType,
  type PathwayFocusEntry, type SourceFilter, type SourceQuery, type SourceSort, type SourceType,
} from '../../../../shared/pathway-focus';
import type { CurriculumExamConfig } from '../../../../shared/curriculum-exam';
import type { PathwayDetail, PathwayItem, PathwayTemplate } from '../../../../shared/pathways';
import type { BookItem } from '../../../../shared/types/work';
import type { TranslationKey } from '../../../translations';
import { AddStep, KindTag, SOURCE_ONE_LABEL, SOURCE_TYPE_LABEL, SourceIcon, StepRow, useDates, useDeadlineText, type PathwayActions } from './pathway-ui';
import { PathwayPageTop, topButton } from './PathwayPageTop';
import { DeadlineDialog } from './DeadlineFields';

const SORT_LABEL: Record<SourceSort, TranslationKey> = { added: 'pwSortAdded', title: 'pwSortTitle', author: 'pwSortAuthor', type: 'pwSortType', manual: 'pwSortManual' };
type Tab = 'sources' | 'notes' | 'steps';

export function ResearchPage({ sources, pathway, entry, config, actions, readMarks, onToggleRead, onBack, onRemoved, onTemplateSaved }: {
  sources: { model: PathwaySourcesModel; open: OpenSource; choices: Choice[]; setStep: (step: PathwayItem) => void };
  pathway: PathwayDetail; entry: PathwayFocusEntry; config: CurriculumExamConfig | null; actions: PathwayActions;
  readMarks: Set<string>; onToggleRead: (id: string, read: boolean) => void;
  onBack: () => void; onRemoved: () => void; onTemplateSaved: (template: PathwayTemplate) => void;
}) {
  const { t, books } = useWorkspace();
  const dates = useDates();
  const deadlineText = useDeadlineText();
  const { showToast } = useToast();
  const api = window.electronAPI.pathways;
  const [tab, setTab] = useState<Tab>('sources');
  const [deadlineOpen, setDeadlineOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const question = pathway.description && pathway.description !== t('aiGeneratedMarker') ? pathway.description : '';
  const [draft, setDraft] = useState(question);
  const ordered = useMemo(() => [...pathway.items].sort((a, b) => a.sortOrder - b.sortOrder), [pathway.items]);
  const notes = ordered.filter(item => item.kind !== 'step' && sourceType(item) === 'note');
  const sourceItems = ordered.filter(item => item.kind !== 'step' && sourceType(item) !== 'note');
  const steps = ordered.filter(item => item.kind === 'step');
  const words = usePartWords();
  const { present } = sources.model;
  const bookOf = (item: PathwayItem): BookItem | undefined => {
    const ref = item.reference?.startsWith('book:') ? parseBookTarget(item.reference) : null;
    return ref ? books.find(book => book.id === ref.id) : undefined;
  };
  const isRead = (item: PathwayItem) => readMarks.has(item.id) || bookOf(item)?.readingStatus === 'completed';
  const move = (item: PathwayItem, delta: number) => {
    const peers = ordered.filter(row => row.kind === item.kind && row.section === item.section);
    const swap = peers[peers.indexOf(item) + delta];
    if (!swap) return;
    const ids = ordered.map(row => (row.id === item.id ? swap.id : row.id === swap.id ? item.id : row.id));
    void api.reorder(pathway.id, ids).then(actions.refresh).catch(actions.fail);
  };
  const saveQuestion = () => {
    void api.save({ id: pathway.id, name: pathway.name, description: draft.trim(), kind: 'research' }).then(() => { setEditing(false); actions.refresh(); }).catch(actions.fail);
  };
  const exportAs = (format: 'markdown' | 'bibtex') => { void api.exportReferences(pathway.id, format).then(saved => { if (saved) showToast({ message: t('pathwayExported') }); }).catch(actions.fail); };

  return <div className="mx-auto flex w-full max-w-3xl flex-col gap-6" data-pathway-page="research" data-pathway-title-id={pathway.id}>
    <PathwayPageTop pathway={pathway} onBack={onBack} onRemoved={onRemoved} onTemplateSaved={onTemplateSaved}>
      <button type="button" className={topButton} data-pathway-deadline-btn onClick={() => setDeadlineOpen(true)}><CalendarDays className="size-4" aria-hidden="true" />{t('pwDeadline')}</button>
      <button type="button" className={topButton} data-pathway-export-md onClick={() => exportAs('markdown')}>{t('pathwayExportMd')}</button>
    </PathwayPageTop>

    <header className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-2"><KindTag kind="research" /><CoursePictureButton kind="pathway" id={pathway.id} title={pathway.name} />
        {entry.deadline && <span className="text-sm font-bold text-accent" data-pathway-exam-badge>{(entry.deadline.label ? t('pwNamedOn', { name: entry.deadline.label, date: dates.short(entry.deadline.date) }) : t('pwDeadlineOn', { date: dates.short(entry.deadline.date) }))} · {deadlineText('research', entry.deadline, false)}</span>}
      </div>
      <h1 dir="auto" data-pathway-title className="font-serif text-4xl font-bold leading-[1.5]">{pathway.name}</h1>
      {editing
        ? <form className="flex flex-col gap-2 rounded-2xl border border-border bg-surface-raised p-4" onSubmit={event => { event.preventDefault(); saveQuestion(); }}>
            <label className="text-xs font-bold text-text-muted" htmlFor="pw-question">{t('pwResearchQuestion')}</label>
            <textarea id="pw-question" autoFocus rows={3} maxLength={2000} value={draft} onChange={event => setDraft(event.target.value)} placeholder={t('pwQuestionPlaceholder')} dir="auto"
              className="w-full resize-y rounded-xl border border-border bg-surface p-3 font-serif text-xl leading-loose" />
            <div className="flex gap-2"><Button type="submit" size="sm" icon={<Check className="size-4" />}>{t('save')}</Button><Button type="button" size="sm" variant="ghost" onClick={() => { setDraft(question); setEditing(false); }}>{t('cancel')}</Button></div>
          </form>
        : question
          ? <blockquote className="group relative m-0 rounded-2xl border border-border bg-surface-raised px-6 py-5" data-pathway-question>
              <span className="mb-1 block text-xs font-bold text-text-muted">{t('pwResearchQuestion')}</span>
              <p dir="auto" className="font-serif text-[22px] leading-loose">{question}</p>
              <button type="button" onClick={() => setEditing(true)} className="mt-1 min-h-9 text-sm text-focus hover:underline">{t('pwEditQuestion')}</button>
            </blockquote>
          : <button type="button" onClick={() => setEditing(true)} data-pathway-question-add className="min-h-12 self-start rounded-2xl border border-dashed border-border-hover px-5 text-sm hover:bg-surface-hover">{t('pwAddQuestion')}</button>}
    </header>

    {entry.stages.length > 0 && <section aria-label={t('pwWritingStages')} className="flex flex-col gap-3">
      <ol className="grid gap-2" style={{ gridTemplateColumns: `repeat(${entry.stages.length}, minmax(0, 1fr))` }} data-pathway-writing-stages>
        {entry.stages.map(stage => {
          const current = entry.stage?.name === stage.name && !stage.complete;
          return <li key={stage.name} className="flex min-w-0 flex-col gap-2">
            <span className="h-2 overflow-hidden rounded-full bg-border/60"><span className="block h-full rounded-full bg-primary" style={{ width: `${stage.total ? (stage.done / stage.total) * 100 : 0}%` }} /></span>
            <span dir="auto" className={`flex items-center gap-1 truncate text-sm ${current ? 'font-bold' : 'text-text-muted'}`}>{stage.complete && <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" />}{stage.name || t('pathwayStepsHeading')}</span>
          </li>;
        })}
      </ol>
      {entry.next && <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-primary px-6 py-5 text-primary-contrast" data-pathway-next>
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-xs font-bold text-white/80">{t('pwNextStep')}</span>
          <span dir="auto" className="text-xl font-bold leading-relaxed">{entry.next.title}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {present && <button type="button" data-pathway-continue-main onClick={() => sources.open(present.view, present.part, entry.next!.id)} className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-xl bg-white px-5 text-base font-bold text-primary hover:opacity-95"><VerbIcon kind={present.view.kind} className="size-[18px]" />{words.open(present.part, present.view.kind)}</button>}
          <button type="button" data-pathway-next-done onClick={() => void api.setDone(entry.next!.id, true).then(actions.refresh).catch(actions.fail)} className="h-12 rounded-xl border border-white/40 px-4 text-[15px] hover:bg-white/10">{t('pathwayMenuMarkDone')}</button>
        </div>
      </div>}
      {entry.complete && <p className="rounded-2xl border border-border bg-surface-raised p-4 font-bold text-success">{t('pathwayAllDone')}</p>}
    </section>}

    <div role="tablist" aria-label={t('pwProjectSections')} className="flex gap-1 border-b border-border">
      {([['sources', t('pwTabSources', { count: dates.number(sourceItems.length) })], ['notes', t('pwTabNotes', { count: dates.number(notes.length) })], ['steps', t('pwTabSteps', { count: dates.number(steps.length) })]] as [Tab, string][])
        .map(([id, label]) => <button key={id} type="button" role="tab" id={`pw-tab-${id}`} aria-selected={tab === id} aria-controls={`pw-panel-${id}`} data-pathway-tab={id} onClick={() => setTab(id)}
          className={`-mb-px h-12 border-b-[3px] px-4 text-base ${tab === id ? 'border-primary font-bold text-text' : 'border-transparent text-text-muted hover:text-text'}`}>{label}</button>)}
    </div>

    <div role="tabpanel" id={`pw-panel-${tab}`} aria-labelledby={`pw-tab-${tab}`}>
      {tab === 'sources' && <SourcesPanel choices={sources.choices} items={sourceItems} actions={actions} isRead={isRead} bookOf={bookOf} onToggleRead={onToggleRead} move={move} />}
      {tab === 'notes' && <div className="flex flex-col gap-3">
        {notes.length === 0 ? <p className="text-sm text-text-muted">{t('pwNoNotes')}</p>
          : <ul className="divide-y divide-border/70 rounded-2xl border border-border bg-surface-raised">{notes.map(item => <SourceRow key={item.id} item={item} actions={actions} read={false} book={undefined} move={move} peers={notes} />)}</ul>}
        <AddLink pathwayId={pathway.id} actions={actions} />
      </div>}
      {tab === 'steps' && <div className="flex flex-col gap-4">
        {entry.stages.map(stage => <section key={stage.name} aria-label={stage.name || t('pathwayStepsHeading')} className="rounded-2xl border border-border bg-surface-raised">
          <h3 dir="auto" className="border-b border-border/70 px-5 py-3.5 text-base font-bold">{stage.name || t('pathwayStepsHeading')} <span className="text-sm font-normal text-text-muted">· {t('pathwayProgress', { done: dates.number(stage.done), total: dates.number(stage.total) })}</span></h3>
          <ol className="flex flex-col py-1">{stage.steps.map(step => <StepRow key={step.id} item={step} peers={stage.steps} actions={{ ...actions, move }} highlight={step.id === entry.next?.id}
            source={step.id === entry.next?.id ? present : step.parts?.length ? sourceOfStep(step, ordered, sources.model.views) : null} open={sources.open} onSet={sources.setStep} />)}</ol>
          <div className="px-3 pb-3"><AddStep pathwayId={pathway.id} section={stage.name} actions={actions} onAdded={sources.setStep} /></div>
        </section>)}
        <AddStep pathwayId={pathway.id} section="" sections={entry.stages.map(stage => stage.name)} actions={actions} onAdded={sources.setStep} />
      </div>}
    </div>

    <DeadlineDialog open={deadlineOpen} onClose={() => setDeadlineOpen(false)} kind="research" pathwayId={pathway.id} config={config}
      outline={steps.filter(step => !step.done).map(step => ({ section: step.section }))} stageCount={entry.stages.length} onSaved={actions.refresh} />
  </div>;
}

function SourcesPanel({ choices, items, actions, isRead, bookOf, onToggleRead, move }: {
  choices: Choice[]; items: PathwayItem[]; actions: PathwayActions; isRead: (item: PathwayItem) => boolean;
  bookOf: (item: PathwayItem) => BookItem | undefined; onToggleRead: (id: string, read: boolean) => void; move: (item: PathwayItem, delta: number) => void;
}) {
  const { t, lang } = useThemeLanguage();
  const dates = useDates();
  const [query, setQuery] = useState<SourceQuery>(DEFAULT_SOURCE_QUERY);
  const counts = sourceCounts(items, isRead);
  const facts = { isRead, author: (item: PathwayItem) => bookOf(item)?.author ?? '' };
  const rows = querySources(items, query, facts, lang === 'ar' ? 'ar' : 'en');
  const typeCounts = SOURCE_TYPES.filter(type => type !== 'note').map(type => [type, items.filter(item => sourceType(item) === type).length] as [SourceType, number]).filter(([, n]) => n > 0);
  const chips: [SourceFilter, string][] = [['all', t('pwSourcesAll')], ['unread', t('pwSourcesUnread', { count: dates.number(counts.unread) })], ['pinned', t('pwSourcesPinned', { count: dates.number(counts.pinned) })]];
  const sortItems: MenuItemProps[] = SOURCE_SORTS.map(sort => ({ id: `sort-${sort}`, label: t(SORT_LABEL[sort]), icon: query.sort === sort ? <Check className="size-4" /> : <span className="size-4" />, onClick: () => setQuery(current => ({ ...current, sort })) }));
  const toggleType = (type: SourceType) => setQuery(current => ({ ...current, types: current.types.includes(type) ? current.types.filter(row => row !== type) : [...current.types, type] }));
  const filterItems: MenuItemProps[] = [
    ...typeCounts.map(([type, n]) => ({ id: `type-${type}`, label: `${t(SOURCE_TYPE_LABEL[type])} · ${dates.number(n)}`, icon: query.types.includes(type) ? <Check className="size-4" /> : <span className="size-4" />, onClick: () => toggleType(type) })),
    { id: 'clear', label: t('pwFilterClear'), icon: <X className="size-4" />, separator: true, disabled: query.types.length === 0, onClick: () => setQuery(current => ({ ...current, types: [] })) },
  ];
  const filtered = query.filter !== 'all' || query.types.length > 0;
  return <section aria-label={t('pwTabSources', { count: items.length })} className="flex flex-col gap-3" data-pathway-sources>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('pwFilter')}>
        {chips.map(([id, label]) => <button key={id} type="button" aria-pressed={query.filter === id} data-source-chip={id} onClick={() => setQuery(current => ({ ...current, filter: id }))}
          className={`h-9 rounded-full px-3.5 text-sm ${query.filter === id ? 'bg-text text-canvas' : 'border border-border bg-surface-raised'}`}>{label}</button>)}
      </div>
      <div className="flex gap-2">
        <Menu align="end" items={sortItems} trigger={props => <button type="button" {...props} data-source-sort className={`inline-flex h-9 items-center gap-1.5 rounded-xl border bg-surface-raised px-3 text-sm ${query.sort !== 'added' ? 'border-text' : 'border-border'}`}>
          <ArrowDownUp className="size-4" aria-hidden="true" />{t('pwSortLabel', { order: t(SORT_LABEL[query.sort]) })}</button>} />
        <Menu align="end" items={filterItems} trigger={props => <button type="button" {...props} data-source-filter className={`inline-flex h-9 items-center gap-1.5 rounded-xl border bg-surface-raised px-3 text-sm ${query.types.length ? 'border-text font-bold' : 'border-border'}`}>
          <Filter className="size-4" aria-hidden="true" />{query.types.length ? t('pwFilterOn', { count: dates.number(query.types.length) }) : t('pwFilter')}</button>} />
      </div>
    </div>
    {query.types.length > 0 && <div className="flex flex-wrap items-center gap-2 text-sm" data-source-active-filters>
      {query.types.map(type => <button key={type} type="button" onClick={() => toggleType(type)} className="inline-flex h-8 items-center gap-1 rounded-full bg-primary/10 px-3 text-primary-text" aria-label={`${t(SOURCE_TYPE_LABEL[type])} · ${t('pwFilterClear')}`}>
        {t(SOURCE_TYPE_LABEL[type])}<X className="size-3.5" aria-hidden="true" /></button>)}
      <button type="button" onClick={() => setQuery(current => ({ ...current, types: [] }))} className="min-h-8 text-focus hover:underline">{t('pwFilterClear')}</button>
    </div>}
    {rows.length > 0
      ? <ul className="divide-y divide-border/70 rounded-2xl border border-border bg-surface-raised" data-source-list>
          {rows.map(item => <SourceRow key={item.id} item={item} actions={actions} read={isRead(item)} book={bookOf(item)} onToggleRead={onToggleRead} move={move} peers={items} />)}
        </ul>
      : <p className="rounded-2xl border border-dashed border-border-hover p-5 text-sm text-text-muted">{filtered ? t('pwNoSourcesMatch') : t('pwNoSources')}</p>}
    <ChoiceMenu label={t('pathwaySourceAddLabel')} choices={choices} trigger={props => <AddButton {...props} kind="plain" data-pathway-add-source className="self-start" icon={<Plus className="size-5" aria-hidden="true" />}>{t('pathwaySourceAdd')}</AddButton>} />
  </section>;
}

/** One line to link a note, an ayah or a hadith to the project. */
function AddLink({ pathwayId, actions }: { pathwayId: string; actions: PathwayActions }) {
  const { t } = useThemeLanguage();
  const { notes } = useStudyNotes();
  const [open, setOpen] = useState(false);
  if (!open) return <AddButton kind="plain" className="self-start" data-pathway-add-link icon={<Plus className="size-5" aria-hidden="true" />} onClick={() => setOpen(true)}>{t('pathwayLinkAdd')}</AddButton>;
  return <div className="flex items-center gap-2"><div className="min-w-0 flex-1"><PlannerLinkSearch deep autoFocus notes={notes} onSelect={({ target, label }) => {
    setOpen(false);
    void window.electronAPI.pathways.addItem({ pathwayId, section: '', kind: 'resource', reference: target, title: label.slice(0, 500) }).then(actions.refresh).catch(actions.fail);
  }} /></div><button type="button" onClick={() => setOpen(false)} aria-label={t('cancel')} title={t('cancel')} className="grid size-11 shrink-0 place-items-center rounded-xl text-text-muted hover:bg-surface-hover"><X className="size-5" aria-hidden="true" /></button></div>;
}

function SourceRow({ item, actions, read, book, onToggleRead, move, peers }: {
  item: PathwayItem; actions: PathwayActions; read: boolean; book: BookItem | undefined;
  onToggleRead?: (id: string, read: boolean) => void; move: (item: PathwayItem, delta: number) => void; peers: PathwayItem[];
}) {
  const { t } = useThemeLanguage();
  const dates = useDates();
  const api = window.electronAPI.pathways;
  const type = sourceType(item);
  const act = (work: Promise<unknown>) => { void work.then(actions.refresh).catch(actions.fail); };
  const index = peers.indexOf(item);
  const bookRead = book?.readingStatus === 'completed';
  const meta = [t(SOURCE_ONE_LABEL[type]), book?.author, book && !bookRead && book.readingProgress ? t('pwReadPercent', { percent: dates.number(Math.round(book.readingProgress)) }) : null].filter(Boolean).join(' · ');
  const menu: MenuItemProps[] = [
    { id: 'open', label: t('pathwayMenuOpen'), icon: <ExternalLink className="size-4 rtl:-scale-x-100" />, onClick: () => actions.open(item) },
    { id: 'pin', label: t(item.pinned ? 'pathwayUnpin' : 'pathwayPin'), icon: item.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />, onClick: () => act(api.setPinned(item.id, !item.pinned)) },
    ...(onToggleRead && !bookRead ? [{ id: 'read', label: t(read ? 'pwMarkUnread' : 'pwMarkRead'), icon: <CheckCircle2 className="size-4" />, onClick: () => onToggleRead(item.id, !read) }] : []),
    { id: 'up', label: t('pathwayMoveUp'), icon: <span className="size-4" />, disabled: index <= 0, onClick: () => move(item, -1) },
    { id: 'down', label: t('pathwayMoveDown'), icon: <span className="size-4" />, disabled: index < 0 || index >= peers.length - 1, onClick: () => move(item, 1) },
    { id: 'remove', label: t('pathwayRemoveItem'), icon: <Trash2 className="size-4" />, danger: true, separator: true, onClick: () => act(api.removeItem(item.id)) },
  ];
  return <ContextMenu as="li" items={menu} data-pathway-item={item.id} data-pathway-item-kind={item.kind} data-source-type={type} className="flex items-center gap-3.5 px-5 py-4 outline-none focus-visible:outline-2 focus-visible:outline-focus">
    {item.pinned ? <Pin className="size-5 shrink-0 fill-accent text-accent" role="img" aria-label={t('pathwayPinned')} /> : <SourceIcon item={item} />}
    <button type="button" onClick={() => actions.open(item)} className="flex min-w-0 flex-1 flex-col gap-0.5 text-start">
      <span dir="auto" className={`break-words leading-relaxed ${type === 'ayah' ? 'font-serif text-lg' : 'text-[16px]'} ${item.pinned ? 'font-bold' : ''}`}>{item.title}</span>
      <span dir="auto" className="text-sm text-text-muted">{meta}</span>
    </button>
    {onToggleRead && <button type="button" aria-pressed={read} disabled={bookRead} data-source-read={item.id} onClick={() => onToggleRead(item.id, !read)}
      title={t(read ? 'pwMarkUnread' : 'pwMarkRead')}
      className={`inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-xs ${read ? 'font-bold text-success' : 'text-text-muted hover:bg-surface-hover'}`}>
      {read ? <><Check className="size-3.5" aria-hidden="true" />{t('pwRead')}</> : t('pwMarkRead')}
    </button>}
    {!onToggleRead && type === 'link' && <span className="shrink-0 text-xs text-text-muted">{t('pwOnline')}</span>}
  </ContextMenu>;
}
