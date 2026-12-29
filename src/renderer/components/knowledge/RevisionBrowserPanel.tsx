'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowLeft, ArrowUp, BookOpen, Bookmark, CalendarDays, Ellipsis, Filter, FolderInput, PauseCircle, Pencil, PlayCircle, Tag, Trash2, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { TranslationKey } from '../../translations';
import { KNOWLEDGE_CARD_SAVED } from '../../libs/knowledge-card-context';
import {
  REVISION_SAVED_SEARCHES_SETTING, REVISION_SORT_FIELDS, REVISION_SOURCE_FILTERS, buildFilteredDeckSearch, parseSavedSearches,
  type RevisionBrowseQuery, type RevisionBrowseResult, type RevisionCardRow, type RevisionSortBy, type RevisionSourceFilter, type RevisionStateFilter, type SavedRevisionSearch,
} from '../../../shared/revision-browser';
import type { DeckTreeNode } from '../../../shared/srs';
import type { CardSourceKind, KnowledgeCard } from '../../../shared/types/knowledge-cards';
import { cardTextForSingleLine, hasArabicText } from '../../../shared/revision/card-text';
import { deckDisplayName } from '../../../shared/deck-display-name';
import { STARRED_LIST_ID } from '../../../shared/personal-lists';
import { Button } from '../ui/Button';
import { FilterMenu, FilterWord, type FilterChoice } from '../ui/FilterMenu';
import { Menu } from '../ui/Menu';
import { Modal } from '../ui/Modal';
import { BAR_ICON } from '../ui/ScreenBar';
import { NoteEditorModal } from './NoteEditorModal';
import { QuestionCardEditor } from './QuestionCardEditor';
import { ReviewDayDialog, daysFromToday } from './ReviewWindows';
import { SafeCardRenderer } from './SafeCardRenderer';
import { useCardContent } from './card-content';

const SOURCE_LABELS: Record<RevisionSourceFilter, TranslationKey> = {
  all: 'revisionSourceAll', sunnah: 'revisionSourceSunnah', narrators: 'revisionSourceNarrators', poetry: 'revisionSourcePoetry', book: 'revisionSourceBook', note: 'revisionSourceNote',
  lexicon: 'revisionSourceLexicon', person: 'revisionSourcePerson', tafsir: 'revisionSourceTafsir', quran: 'revisionSourceQuran',
};
const SORT_LABELS: Record<RevisionSortBy, TranslationKey> = {
  due: 'revisionSortDue', retrievability: 'revisionSortRetrievability', difficulty: 'revisionSortDifficulty', lapses: 'revisionSortLapses', created: 'revisionSortCreated', source: 'revisionSortSource',
};
const STATE_LABELS: Record<RevisionStateFilter, TranslationKey> = {
  all: 'revisionStateAll', new: 'revisionStateNew', learning: 'revisionStateLearning', review: 'revisionStateReview', relearning: 'revisionStateRelearning', suspended: 'revisionStateSuspended',
};
/** What a card is, in one word, at the beginning of its second line. */
const KIND_WORDS: Record<CardSourceKind, TranslationKey> = {
  hadith: 'cardKindHadith', poetry: 'cardKindPoem', book: 'cardKindBook', note: 'cardKindQuestion', term: 'cardKindWord', person: 'cardKindPerson', quran: 'cardKindAyah',
};
const PAGE = 100;
const FIELD = 'h-9 rounded-lg border border-border bg-surface-raised px-2.5 text-sm text-text focus-visible:outline-2 focus-visible:outline-focus';

function normalDecks(nodes: DeckTreeNode[]): DeckTreeNode[] {
  return nodes.flatMap(node => (node.kind === 'normal' ? [node, ...normalDecks(node.children)] : []));
}

/** The day a card comes back, in words: today, tomorrow, a weekday, or the date. */
function useWhen() {
  const { t, lang } = useThemeLanguage();
  return (row: Pick<RevisionCardRow, 'state' | 'dueAt'>): { text: string; now: boolean } => {
    if (row.state === 'suspended') return { text: t('cardWhenPaused'), now: false };
    const due = row.dueAt ? new Date(row.dueAt) : null;
    if (!row.state || row.state === 'new' || !due || Number.isNaN(due.getTime())) return { text: t('cardWhenNew'), now: false };
    const days = daysFromToday(due), locale = lang === 'ar' ? 'ar-EG' : 'en-GB';
    if (days <= 0) return { text: t('cardWhenToday'), now: true };
    if (days === 1) return { text: t('cardWhenTomorrow'), now: false };
    if (days < 7) return { text: new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(due), now: false };
    return { text: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', ...(due.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }).format(due), now: false };
  };
}

/** REV-03: a card beside the list: read it, correct it, open where it comes from. */
function CardBeside({ row, onClose, onChanged, onOpenSource }: { row: RevisionCardRow; onClose: () => void; onChanged: () => void; onOpenSource?: (target: string) => void }) {
  const { t, dir, lang } = useThemeLanguage();
  const when = useWhen();
  const [card, setCard] = useState<KnowledgeCard | null>(null);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState<'edit' | 'day' | 'delete' | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    let alive = true;
    void Promise.resolve(window.electronAPI?.knowledgeCards?.getCard?.(row.id)).then(value => { if (alive) setCard(value ?? null); }, () => { if (alive) setCard(null); });
    return () => { alive = false; };
  }, [row.id, version]);
  const { note, content, useTemplate } = useCardContent(card, '', version);
  const act = async (work: () => Promise<unknown>) => {
    setFailed(false);
    try { await work(); setOpen(null); onChanged(); } catch { setFailed(true); }
  };
  const cards = window.electronAPI.knowledgeCards;
  const paused = row.state === 'suspended';
  const saved = () => { setOpen(null); setVersion(value => value + 1); onChanged(); };
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB');
  const facts: [TranslationKey, React.ReactNode][] = [
    ['cardFactDeck', row.deckIds.map((id, index) => deckDisplayName({ id, name: row.deckNames[index] }, t('highlightCardDefaultDeck'))).join(lang === 'ar' ? '، ' : ', ') || t('cardFactNone')],
    ['cardFactNext', when(row).text],
    ['cardFactTags', row.tags.join(lang === 'ar' ? '، ' : ', ') || t('cardFactNone')],
    ...(row.lapses > 0 ? [['cardFactForgotten', t(`reviewTimes_${new Intl.PluralRules(lang).select(row.lapses)}` as TranslationKey, { count: number(row.lapses) })] as [TranslationKey, React.ReactNode]] : []),
  ];
  return (
    <aside ref={box} dir={dir} data-card-beside={row.id} aria-label={t('cardBeside')} onKeyDown={event => { if (event.key === 'Escape' && !open && box.current?.contains(event.target as Node)) { event.stopPropagation(); onClose(); } }}
      className="flex min-h-0 min-w-0 flex-col border-border bg-surface @max-4xl:absolute @max-4xl:inset-0 @max-4xl:z-20 @4xl:w-[40%] @4xl:max-w-[620px] @4xl:border-s">
      <div className="flex h-12 shrink-0 items-center gap-2 px-3">
        <button type="button" data-card-beside-close onClick={onClose} aria-label={t('close')} title={t('close')} className={BAR_ICON}><ArrowLeft className="size-[18px] rtl:rotate-180 @4xl:hidden" aria-hidden="true" /><X className="size-[18px] @max-4xl:hidden" aria-hidden="true" /></button>
        <span className="min-w-0 flex-1 truncate text-[13px] text-text-muted"><bdi>{row.sourceLabel || t(KIND_WORDS[row.sourceKind] ?? 'cardKindQuestion')}</bdi></span>
        <Menu portal align="end" items={[
          { id: 'day', label: t('ankiMoreSetDueDate'), icon: <CalendarDays size={15} />, marks: { 'data-card-day': true }, onClick: () => setOpen('day') },
          { id: 'pause', label: t(paused ? 'revisionBulkUnsuspend' : 'revisionBulkSuspend'), icon: paused ? <PlayCircle size={15} /> : <PauseCircle size={15} />, marks: { 'data-card-pause': true }, onClick: () => void act(() => cards.bulkAction({ action: paused ? 'unsuspend' : 'suspend', cardIds: [row.id] })) },
          { id: 'delete', label: t('cardDelete'), icon: <Trash2 size={15} />, danger: true, separator: true, marks: { 'data-card-delete': true }, onClick: () => setOpen('delete') },
        ]} trigger={({ onClick, ref, ...props }) => <button type="button" ref={ref} onClick={onClick} {...props} data-card-more aria-label={t('todayMoreActions')} title={t('todayMoreActions')} className={BAR_ICON}><Ellipsis className="size-[18px]" aria-hidden="true" /></button>} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 text-center sm:px-8">
        {!card ? null : useTemplate ? <SafeCardRenderer html={content.back} css={content.css} side="back" rtl={dir === 'rtl'} ioStrings={{ toggleMasks: t('ioToggleMasks'), noImage: t('ioNoImage') }} /> : (
          <div className="space-y-5 py-4">
            <p dir="auto" data-card-front className="whitespace-pre-wrap break-words text-xl font-medium leading-[2]">{content.front}</p>
            {card.back && <p dir="auto" data-card-back className="whitespace-pre-wrap break-words border-t border-border pt-5 text-lg leading-[2]">{content.back}</p>}
          </div>
        )}
        <dl className="mt-4 divide-y divide-border border-t border-border text-sm">
          {facts.map(([label, value]) => <div key={label} className="flex items-baseline justify-between gap-4 py-3"><dt className="shrink-0 text-text-muted">{t(label)}</dt><dd className="min-w-0 break-words text-end font-semibold"><bdi>{value}</bdi></dd></div>)}
        </dl>
        {failed && <p role="alert" className="pt-3 text-sm text-danger">{t('knowledgeCardFailed')}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-5 py-3 pe-20 sm:px-8 sm:pe-20">
        <Button data-card-edit disabled={!card} icon={<Pencil className="size-4" />} onClick={() => setOpen('edit')}>{t('cardCorrect')}</Button>
        {row.sourceRef && onOpenSource && <Button variant="secondary" data-card-source icon={<BookOpen className="size-4" />} onClick={() => onOpenSource(row.sourceRef!)}>{t('cardOpenSource')}</Button>}
      </div>
      {note ? <NoteEditorModal isOpen={open === 'edit'} note={note} onClose={() => setOpen(null)} onSaved={saved} />
        : open === 'edit' && card && <Modal open onClose={() => setOpen(null)} title={t('ankiReviewerEdit')} size="md"><QuestionCardEditor card={card} onSaved={saved} onCancel={() => setOpen(null)} /></Modal>}
      {open === 'day' && <ReviewDayDialog onClose={() => setOpen(null)} onChoose={async days => { await cards.bulkAction({ action: 'reschedule', cardIds: [row.id], days }); setOpen(null); onChanged(); }} />}
      {open === 'delete' && <Modal open onClose={() => setOpen(null)} title={t('cardDeleteTitle')} size="sm"><div dir={dir} className="space-y-4">
        <p className="text-sm leading-relaxed text-text-muted">{t('cardDeleteHint')}</p>
        {failed && <p role="alert" className="text-sm text-danger">{t('knowledgeCardFailed')}</p>}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setOpen(null)}>{t('cancel')}</Button><Button variant="danger" data-card-delete-confirm onClick={() => void act(async () => { await cards.bulkAction({ action: 'delete', cardIds: [row.id], confirmed: true }); onClose(); })}>{t('cardDelete')}</Button></div>
      </div></Modal>}
    </aside>
  );
}

export interface RevisionBrowserPanelProps {
  /** What is typed in the bar of the screen. */
  search: string;
  onSearch: (value: string) => void;
  /** Where the order and the filters stand in the bar. */
  barSlot?: HTMLElement | null;
  onOpenSource?: (target: string) => void;
}

const START: RevisionBrowseQuery = { sourceType: 'all', science: null, listIds: [], listMatch: 'any', state: 'all', sortBy: 'due', sortDir: 'asc' };

export const RevisionBrowserPanel: React.FC<RevisionBrowserPanelProps> = ({ search, onSearch, barSlot, onOpenSource }) => {
  const { t, dir, lang } = useThemeLanguage();
  const when = useWhen();
  const [query, setQuery] = useState<RevisionBrowseQuery>(START);
  const [shown, setShown] = useState(PAGE);
  const [result, setResult] = useState<RevisionBrowseResult>({ items: [], total: 0, facets: { sciences: [], lists: [] } });
  const [decks, setDecks] = useState<DeckTreeNode[]>([]);
  const [savedSearches, setSavedSearches] = useState<SavedRevisionSearch[]>([]);
  const [saveName, setSaveName] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [moveDeckId, setMoveDeckId] = useState('');
  const [bulkTag, setBulkTag] = useState('');
  const [bulk, setBulk] = useState<'day' | 'move' | 'tag' | 'delete' | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'load' | 'act' | null>(null);
  const seq = useRef(0);
  const full = useMemo<RevisionBrowseQuery>(() => ({ ...query, search, limit: shown, offset: 0 }), [query, search, shown]);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const [found, tree] = await Promise.all([window.electronAPI.knowledgeCards.browse(full), window.electronAPI.knowledgeCards.deckTree().catch(() => [] as DeckTreeNode[])]);
      if (mine !== seq.current) return;
      setResult(found);
      setDecks(normalDecks(tree));
      setError(null);
    } catch {
      if (mine === seq.current) setError('load');
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [full]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useEffect(() => {
    const onChanged = () => void load();
    window.addEventListener(KNOWLEDGE_CARD_SAVED, onChanged);
    return () => window.removeEventListener(KNOWLEDGE_CARD_SAVED, onChanged);
  }, [load]);
  useEffect(() => {
    let alive = true;
    void Promise.resolve(window.electronAPI?.settings?.get?.(REVISION_SAVED_SEARCHES_SETTING)).then(raw => { if (alive) setSavedSearches(parseSavedSearches(raw)); }, () => {});
    return () => { alive = false; };
  }, []);

  const change = (next: Partial<RevisionBrowseQuery>) => { setQuery(value => ({ ...value, ...next })); setShown(PAGE); };
  const keepSearches = async (next: SavedRevisionSearch[]) => { setSavedSearches(next); await window.electronAPI?.settings?.set?.(REVISION_SAVED_SEARCHES_SETTING, next); };
  const saveSearch = async () => {
    const name = saveName.trim();
    if (!name) return;
    const entry: SavedRevisionSearch = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name, query: { ...full, limit: PAGE }, createdAt: new Date().toISOString() };
    await keepSearches([entry, ...savedSearches.filter(row => row.name !== name)].slice(0, 100));
    setSaveName('');
  };
  const deckFromSearch = async (saved: SavedRevisionSearch) => {
    try {
      await window.electronAPI.knowledgeCards.createFilteredDeck({
        name: saved.name, filterSearch: buildFilteredDeckSearch(saved.query), filterLimit: 100, filterReschedule: true,
        filterOrder: saved.query.sortBy === 'retrievability' ? 'retrievability_asc' : saved.query.sortBy === 'lapses' ? 'lapses_desc' : 'due',
      });
      window.dispatchEvent(new CustomEvent(KNOWLEDGE_CARD_SAVED));
    } catch { setError('act'); }
  };
  const ids = [...selected];
  const runBulk = async (action: Parameters<typeof window.electronAPI.knowledgeCards.bulkAction>[0]) => {
    try {
      await window.electronAPI.knowledgeCards.bulkAction(action);
      setSelected(new Set());
      setBulk(null);
      setBulkTag('');
      window.dispatchEvent(new CustomEvent(KNOWLEDGE_CARD_SAVED));
    } catch { setError('act'); }
  };

  const locale = lang === 'ar' ? 'ar-EG' : 'en-GB';
  const number = (value: number) => value.toLocaleString(locale);
  const cardsWord = (count: number) => (count === 0 ? t('cardsNone') : t(`reviewCards_${new Intl.PluralRules(lang).select(count)}` as TranslationKey, { count: number(count) }));
  const deckName = (deck: { id: string; name: string }) => deckDisplayName(deck, t('highlightCardDefaultDeck'));
  const listName = (list: { id: string; name: string }) => (list.id === STARRED_LIST_ID ? t('listsStarred') : list.name);
  const soonest = (query.sortBy ?? 'due') === 'due' && (query.sortDir ?? 'asc') === 'asc';
  const listIds = query.listIds ?? [];
  const lists = result.facets?.lists ?? [];
  const sciences = result.facets?.sciences ?? [];
  const all = result.items.length > 0 && result.items.every(row => selected.has(row.id));
  const openRow = result.items.find(row => row.id === openId) ?? null;
  const toggle = (id: string) => setSelected(value => { const next = new Set(value); if (!next.delete(id)) next.add(id); return next; });

  const choices: FilterChoice[] = [
    { id: 'sort', label: t('revisionSortBy'), value: query.sortBy ?? 'due', options: REVISION_SORT_FIELDS.map(field => ({ value: field, label: t(SORT_LABELS[field]) })), onChange: value => change({ sortBy: value as RevisionSortBy }),
      after: <button type="button" data-revision-sort-dir onClick={() => change({ sortDir: query.sortDir === 'desc' ? 'asc' : 'desc' })} aria-label={t(query.sortDir === 'desc' ? 'revisionSortDown' : 'revisionSortUp')} title={t(query.sortDir === 'desc' ? 'revisionSortDown' : 'revisionSortUp')} className={BAR_ICON}>{query.sortDir === 'desc' ? <ArrowDown className="size-4" /> : <ArrowUp className="size-4" />}</button> },
    { id: 'source', label: t('revisionFilterSource'), value: query.sourceType ?? 'all', none: 'all', options: REVISION_SOURCE_FILTERS.map(value => ({ value, label: t(SOURCE_LABELS[value]) })), onChange: value => change({ sourceType: value as RevisionSourceFilter }) },
    { id: 'state', label: t('revisionFilterState'), value: query.state ?? 'all', none: 'all', options: (Object.keys(STATE_LABELS) as RevisionStateFilter[]).map(value => ({ value, label: t(STATE_LABELS[value]) })), onChange: value => change({ state: value as RevisionStateFilter }) },
    ...(sciences.length ? [{ id: 'science', label: t('revisionFilterScience'), value: query.science ?? '', none: '', options: [{ value: '', label: t('revisionScienceAll') }, ...sciences.map(row => ({ value: row.id, label: row.label }))], onChange: (value: string) => change({ science: value || null }) }] : []),
  ];
  const clear = () => change({ ...START, sortBy: query.sortBy, sortDir: query.sortDir });
  const filters = (
    <FilterMenu mark="cards" choices={choices} count={listIds.length} onClear={clear}>
      {() => <>
        {lists.length > 0 && <div className="space-y-2 border-t border-border pt-2.5"><p className="text-text-muted">{t('revisionFilterLists')}</p><div className="flex flex-wrap gap-1.5">
          {lists.map(list => { const on = listIds.includes(list.id); return <button key={list.id} type="button" data-revision-list={list.id} aria-pressed={on} onClick={() => change({ listIds: on ? listIds.filter(id => id !== list.id) : [...listIds, list.id] })} className={`max-w-full truncate rounded-full border px-3 py-1 text-[13px] ${on ? 'border-primary bg-primary text-primary-contrast' : 'border-border hover:bg-text/6'}`}><bdi>{listName(list)}</bdi></button>; })}
          {listIds.length > 1 && <button type="button" data-revision-list-match onClick={() => change({ listMatch: query.listMatch === 'all' ? 'any' : 'all' })} className="rounded-lg px-2 py-1 text-[13px] font-semibold hover:bg-text/6">{t(query.listMatch === 'all' ? 'revisionListMatchAll' : 'revisionListMatchAny')}</button>}
        </div></div>}
        <div className="space-y-2 border-t border-border pt-2.5">
          {savedSearches.map(saved => <div key={saved.id} data-revision-saved-search={saved.id} className="flex items-center gap-1">
            <button type="button" onClick={() => { const { search: words, limit: _limit, offset: _offset, ...rest } = saved.query; onSearch(words ?? ''); change({ ...START, ...rest }); }} className="min-w-0 flex-1 truncate rounded-lg px-2 py-1.5 text-start hover:bg-text/6"><bdi>{saved.name}</bdi></button>
            <button type="button" data-revision-filtered-deck={saved.id} onClick={() => void deckFromSearch(saved)} title={t('revisionCreateFilteredDeck')} aria-label={t('revisionCreateFilteredDeck')} className={BAR_ICON}><Filter className="size-4" /></button>
            <button type="button" onClick={() => void keepSearches(savedSearches.filter(row => row.id !== saved.id))} title={t('revisionSavedForget')} aria-label={t('revisionSavedForget')} className={BAR_ICON}><X className="size-4" /></button>
          </div>)}
          <form className="flex items-center gap-2" onSubmit={event => { event.preventDefault(); void saveSearch(); }}>
            <input dir="auto" data-revision-save-search-name value={saveName} onChange={event => setSaveName(event.target.value)} placeholder={t('revisionSaveSearchPlaceholder')} aria-label={t('revisionSaveSearchPlaceholder')} className={`${FIELD} min-w-0 flex-1`} />
            <Button type="submit" size="sm" variant="secondary" data-revision-save-search disabled={!saveName.trim()} icon={<Bookmark className="size-3.5" />}>{t('revisionSaveSearch')}</Button>
          </form>
        </div>
      </>}
    </FilterMenu>
  );
  const words: [string, string, () => void][] = [
    ...(query.sourceType && query.sourceType !== 'all' ? [['source', t(SOURCE_LABELS[query.sourceType]), () => change({ sourceType: 'all' })] as [string, string, () => void]] : []),
    ...(query.state && query.state !== 'all' ? [['state', t(STATE_LABELS[query.state]), () => change({ state: 'all' })] as [string, string, () => void]] : []),
    ...(query.science ? [['science', sciences.find(row => row.id === query.science)?.label ?? query.science, () => change({ science: null })] as [string, string, () => void]] : []),
    ...listIds.map(id => [`list-${id}`, listName(lists.find(row => row.id === id) ?? { id, name: id }), () => change({ listIds: listIds.filter(value => value !== id) })] as [string, string, () => void]),
  ];
  const tool = 'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus';

  return (
    <div dir={dir} data-revision-browser className="@container relative flex min-h-0 flex-1">
      {barSlot && createPortal(filters, barSlot)}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {ids.length > 0 ? (
          <div data-revision-bulk-bar className="flex min-h-12 shrink-0 flex-wrap items-center gap-1 border-b border-border bg-primary/8 px-3 py-1.5 sm:px-5">
            <input type="checkbox" className="me-2 size-[18px] accent-[var(--color-primary)]" aria-label={t('revisionSelectAll')} checked={all} onChange={() => setSelected(all ? new Set() : new Set(result.items.map(row => row.id)))} />
            <span className="me-2 text-sm font-semibold">{t('revisionBulkSelected', { count: number(ids.length) })}</span>
            <button type="button" data-revision-bulk-reschedule className={tool} onClick={() => setBulk('day')}><CalendarDays className="size-4" aria-hidden="true" />{t('revisionBulkReschedule')}</button>
            <button type="button" data-revision-bulk-move className={tool} onClick={() => { setMoveDeckId(value => value || decks[0]?.id || ''); setBulk('move'); }}><FolderInput className="size-4" aria-hidden="true" />{t('revisionBulkMoveDeck')}</button>
            <button type="button" data-revision-bulk-tag className={tool} onClick={() => setBulk('tag')}><Tag className="size-4" aria-hidden="true" />{t('revisionBulkTag')}</button>
            <button type="button" data-revision-bulk-suspend className={tool} title={t('cardPauseHint')} onClick={() => void runBulk({ action: 'suspend', cardIds: ids })}><PauseCircle className="size-4" aria-hidden="true" />{t('revisionBulkSuspend')}</button>
            <button type="button" data-revision-bulk-unsuspend className={tool} onClick={() => void runBulk({ action: 'unsuspend', cardIds: ids })}><PlayCircle className="size-4" aria-hidden="true" />{t('revisionBulkUnsuspend')}</button>
            <button type="button" data-revision-bulk-delete className={`${tool} text-danger`} onClick={() => setBulk('delete')}><Trash2 className="size-4" aria-hidden="true" />{t('revisionBulkDelete')}</button>
            <button type="button" className={`${BAR_ICON} ms-auto`} onClick={() => setSelected(new Set())} aria-label={t('revisionSelectNone')} title={t('revisionSelectNone')}><X className="size-4" aria-hidden="true" /></button>
          </div>
        ) : !(error === 'load' && result.items.length === 0) && (
          <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-1.5 text-[13px] text-text-muted sm:px-5">
            <span data-revision-total aria-live="polite">{loading && result.items.length === 0 ? t('loading') : result.total === 0 ? '' : soonest ? t('cardsSoonest', { cards: cardsWord(result.total) }) : t('cardsSorted', { cards: cardsWord(result.total), order: t(SORT_LABELS[query.sortBy ?? 'due']) })}</span>
            {words.map(([id, label, remove]) => <FilterWord key={id} mark="cards" id={id} onRemove={remove}>{label}</FilterWord>)}
          </div>
        )}

        {error === 'act' && <p role="alert" className="shrink-0 bg-danger/8 px-5 py-2 text-sm text-danger">{t('knowledgeCardFailed')}</p>}
        {error === 'load' && (
          <div role="alert" data-revision-error className={`flex flex-col items-center gap-3 px-6 text-center ${result.items.length ? 'py-4' : 'my-auto py-12'}`}>
            <div className="space-y-1"><h2 className="font-semibold leading-relaxed">{t('cardsUnreadableTitle')}</h2><p className="text-sm leading-relaxed text-text-muted">{t('cardsUnreadableHint')}</p></div>
            <Button size="sm" data-revision-retry onClick={() => void load()}>{t('lookupRetry')}</Button>
          </div>
        )}
        {result.items.length === 0 && !loading && !error && (
          <div className="my-auto space-y-3 px-6 py-12 text-center">
            <p className="text-text-muted">{t('revisionBrowserEmpty')}</p>
            {(search.trim() || words.length > 0) && <Button size="sm" variant="secondary" data-revision-clear onClick={() => { onSearch(''); clear(); }}>{t('notesFiltersClear')}</Button>}
          </div>
        )}
        {result.items.length > 0 && (
          <ul className="min-h-0 flex-1 overflow-y-auto pb-20" data-revision-list-rows>
            {result.items.map(row => {
              const front = cardTextForSingleLine(row.front, 'front', t('noteHasPicture'));
              const arabic = hasArabicText(front);
              const day = when(row);
              const second = [t(KIND_WORDS[row.sourceKind] ?? 'cardKindQuestion'), ...row.deckIds.map((id, index) => deckName({ id, name: row.deckNames[index] })), ...(row.sourceLabel ? [row.sourceLabel] : [])];
              return (
                <li key={row.id} data-revision-row={row.id} className={`flex items-center border-b border-border/70 ${openId === row.id ? 'bg-primary/10' : 'hover:bg-text/3'}`}>
                  <label className="flex shrink-0 cursor-pointer items-center self-stretch py-3 pe-1 ps-3 sm:ps-5"><input type="checkbox" className="size-[18px] accent-[var(--color-primary)]" aria-label={t('revisionSelectCard', { card: front })} checked={selected.has(row.id)} onChange={() => toggle(row.id)} /></label>
                  <button type="button" data-revision-open={row.id} aria-pressed={openId === row.id} onClick={() => setOpenId(value => (value === row.id ? null : row.id))} className="flex min-w-0 flex-1 cursor-pointer items-center gap-4 py-2.5 pe-4 ps-2 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus sm:pe-5">
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate ${arabic ? 'font-reading text-lg leading-[1.9]' : 'text-[15px] leading-relaxed'}`}><bdi>{front}</bdi></span>
                      <span className="block truncate text-[13px] leading-relaxed text-text-muted">{second.map((word, index) => <React.Fragment key={index}>{index > 0 && ' · '}<bdi>{word}</bdi></React.Fragment>)}</span>
                    </span>
                    <span className={`shrink-0 text-[13px] ${day.now ? 'font-semibold text-primary-text' : 'text-text-muted'}`}>{day.text}</span>
                  </button>
                </li>
              );
            })}
            {result.items.length < result.total && <li className="flex justify-center py-4"><Button size="sm" variant="secondary" data-revision-more loading={loading} disabled={shown >= 500} onClick={() => setShown(value => Math.min(500, value + PAGE))}>{t(shown >= 500 ? 'cardsNarrow' : 'cardsMore')}</Button></li>}
          </ul>
        )}
      </div>
      {openRow && <CardBeside key={openRow.id} row={openRow} onClose={() => setOpenId(null)} onOpenSource={onOpenSource} onChanged={() => window.dispatchEvent(new CustomEvent(KNOWLEDGE_CARD_SAVED))} />}

      {bulk === 'day' && <ReviewDayDialog onClose={() => setBulk(null)} onChoose={days => runBulk({ action: 'reschedule', cardIds: ids, days })} />}
      {(bulk === 'move' || bulk === 'tag' || bulk === 'delete') && (
        <Modal open onClose={() => setBulk(null)} size="sm" title={bulk === 'move' ? t('revisionBulkMoveDeck') : bulk === 'tag' ? t('revisionBulkTag') : t('revisionBulkDeleteConfirm', { count: number(ids.length) })}>
          <form dir={dir} className="space-y-4" onSubmit={event => { event.preventDefault(); if (bulk === 'move' && moveDeckId) void runBulk({ action: 'moveDeck', cardIds: ids, deckId: moveDeckId }); else if (bulk === 'tag' && bulkTag.trim()) void runBulk({ action: 'tag', cardIds: ids, tag: bulkTag.trim() }); else if (bulk === 'delete') void runBulk({ action: 'delete', cardIds: ids, confirmed: true }); }}>
            {bulk === 'move' && <select data-revision-move-deck aria-label={t('revisionBulkMoveDeck')} value={moveDeckId} onChange={event => setMoveDeckId(event.target.value)} className={`${FIELD} w-full`}>{decks.map(deck => <option key={deck.id} value={deck.id}>{deck.parentId ? deck.fullName : deckName(deck)}</option>)}</select>}
            {bulk === 'tag' && <input autoFocus dir="auto" data-revision-tag aria-label={t('revisionBulkTag')} value={bulkTag} onChange={event => setBulkTag(event.target.value)} className={`${FIELD} w-full`} />}
            {bulk === 'delete' && <p className="text-sm leading-relaxed text-text-muted">{t('cardDeleteHint')}</p>}
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setBulk(null)}>{t('cancel')}</Button>
              <Button type="submit" variant={bulk === 'delete' ? 'danger' : 'primary'} data-revision-bulk-go data-revision-bulk-delete-confirm={bulk === 'delete' ? true : undefined}>{t(bulk === 'move' ? 'revisionBulkMoveGo' : bulk === 'tag' ? 'revisionBulkTagGo' : 'revisionBulkDelete')}</Button></div>
          </form>
        </Modal>
      )}
    </div>
  );
};
