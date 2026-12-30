'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkPlus, BookOpen, ChevronDown, ListPlus, MessageSquare, Pencil, Plus, Search, StickyNote, Trash2, X } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import { PASSAGE_HIGHLIGHT_COLORS, parseQuranHighlight, type PassageHighlightColor } from '../../../shared/passage-highlights';
import type { PersonalListItem } from '../../../shared/personal-lists';
import { MOST_PLACE_NAME } from '../../../shared/quran-place-marks';
import { parseQuranTarget } from '../../../shared/study-notes';
import { normalizeArabicText } from '../../../shared/utils/text-normalizer';
import type { PassageHighlight } from '../../hooks/usePassageHighlights';
import { personalLists, usePersonalLists } from '../../libs/personal-lists';
import { createListWith, listName } from '../lists/PersonalListControls';
import { colorKeys } from '../reader/ReaderMarkupBar';
import type { Point } from './quran-ayah-menu';
import { MARKS_TABS, type MarksTab } from './QuranMarksBar';
import { PlaceSwatches, Ribbon } from './QuranChoosers';
import { Nothing, QuranSubjects, type SubjectScope } from './QuranSubjects';
import type { QuranScope } from './quran-view-prefs';
import { useAyahLines } from './useAyahLines';
import type { QuranNoteMark } from './useQuranNotes';
import type { QuranPlaceMark, useQuranPlaces } from './useQuranPlaces';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type Reference = { surah: number; ayah: number };
const DOT: Record<PassageHighlightColor, string> = { amber: '#eab308', emerald: '#22c55e', rose: '#ef4444', sky: '#3b82f6', violet: '#a855f7' };
const plain = (text: string) => normalizeArabicText(text).toLowerCase();
/** One line of a list: where it is, and how it begins. */
interface Row { key: string; surah: number; ayah: number; to: number; word?: number; start: string; lead: React.ReactNode; onGo?: () => void; tools?: React.ReactNode }

export interface MarksPanelProps {
  tab: MarksTab; onClose: () => void; scope: QuranScope; onScope: (scope: QuranScope) => void;
  /** The ayahs of the page being read, by surah, and the surah the reader is in. */
  page: SubjectScope[]; surah: number; script: string; profile: 'hafs' | 'warsh'; topicsPack?: string;
  places: ReturnType<typeof useQuranPlaces>; pagePlaces: readonly QuranPlaceMark[]; notes: readonly QuranNoteMark[]; highlights: readonly PassageHighlight[];
  onGo: (reference: Reference & { page?: number }) => void; /** Always in the Mushaf. */ onMushaf: (reference: Reference) => void; onAddToList: (reference: Reference, at: Point) => void; onOpenNote: (note: QuranNoteMark, at: Point) => void; onMore: (reference: Reference) => void; onPlaceHere: (at: Point) => void;
  nameOf: (surah: number) => string; lang: 'ar' | 'en'; dir: 'rtl' | 'ltr'; t: Translate;
}
const under = (event: React.MouseEvent<HTMLElement>, dir: 'rtl' | 'ltr'): Point => { const box = event.currentTarget.getBoundingClientRect(); return { x: dir === 'rtl' ? box.right : box.left, y: box.bottom + 4 }; };
const small = 'inline-flex cursor-pointer items-center justify-center rounded-md p-1 text-muted hover:bg-surface hover:text-main focus-visible:outline-2 focus-visible:outline-focus';

/** KEY-817, KEY-970: the small window beside the bar, as high as its list. It follows the page being read unless the surah or the whole Quran is asked for. */
export function QuranMarksPanel(props: MarksPanelProps) {
  const { tab, onClose, scope, onScope, page, surah, script, places, pagePlaces, notes, highlights, onGo, onAddToList, onOpenNote, onPlaceHere, nameOf, lang, dir, t } = props;
  const [query, setQuery] = useState('');
  const [color, setColor] = useState<string>('');
  const [editing, setEditing] = useState<string | null>(null);
  const [was, setWas] = useState(tab);
  if (was !== tab) { setWas(tab); setQuery(''); setColor(''); setEditing(null); }
  const digits = new Intl.NumberFormat(lang, { useGrouping: false }), number = (value: number) => digits.format(value);
  const inScope = useMemo(() => (from: Reference, to: number = from.ayah) => scope === 'quran' || (scope === 'surah' ? from.surah === surah : page.some(part => part.surah === from.surah && from.ayah <= part.to && to >= part.from)), [scope, surah, page]);
  const lists = usePersonalLists().lists;

  const rows = useMemo<Row[]>(() => {
    if (tab === 'places') return places.places.filter(place => scope === 'page' ? pagePlaces.includes(place) : inScope(place)).filter(place => !color || place.color === color).map(place => ({ key: place.id, surah: place.surah, ayah: place.ayah, to: place.ayah, start: place.name || t('quranPlaceUnnamed'), lead: <Ribbon color={place.color} />, onGo: () => onGo({ surah: place.surah, ayah: place.ayah, page: place.page }) }));
    if (tab === 'notes') return notes.filter(note => inScope({ surah: note.surah, ayah: note.from }, note.to)).filter(note => !color || note.kind === color).map(note => ({ key: note.key, surah: note.surah, ayah: note.from, to: note.to, word: note.word, start: note.start, lead: note.kind === 'comment' ? <MessageSquare className="size-3.5 shrink-0 text-sky-700 dark:text-sky-300" aria-label={t('quranMenuComment')} /> : <StickyNote className="size-3.5 shrink-0 text-amber-700 dark:text-amber-300" aria-label={t('quranNote')} /> }));
    if (tab === 'highlights') return highlights.flatMap(item => { const range = parseQuranHighlight(item.location); return range && range.profile === props.profile && inScope({ surah: range.start.surah, ayah: range.start.ayah }, range.end.surah === range.start.surah ? range.end.ayah : 300) && (!color || item.color === color) ? [{ key: item.id, surah: range.start.surah, ayah: range.start.ayah, to: range.end.surah === range.start.surah ? range.end.ayah : range.start.ayah, start: item.quotedText, lead: <span role="img" aria-label={t(colorKeys[item.color])} className="size-3 shrink-0 rounded-full" style={{ background: DOT[item.color] }} /> }] : []; }).sort((a, b) => a.surah - b.surah || a.ayah - b.ayah);
    return [];
  }, [tab, places.places, pagePlaces, notes, highlights, scope, inScope, color, t, onGo, props.profile]);
  // A highlight kept without its words, and an ayah found by the words it has, need the ayah's text.
  const lines = useAyahLines(script, tab === 'highlights' ? rows.filter(row => !row.start).map(row => `${row.surah}:${row.ayah}`) : tab === 'notes' ? rows.filter(row => row.word).map(row => `${row.surah}:${row.ayah}`) : []);
  const wanted = plain(query.trim());
  const shown = rows.map(row => row.start ? row : { ...row, start: lines(`${row.surah}:${row.ayah}`) }).filter(row => !wanted || plain(`${row.start} ${nameOf(row.surah)} ${row.surah}:${row.ayah}`).includes(wanted));

  const colors: { id: string; label: string; fill: string }[] = tab === 'places' ? [...new Set(places.places.map(place => place.color))].map(id => ({ id, label: t(`quranPlaceColor_${id}` as TranslationKey), fill: '' })) : tab === 'highlights' ? PASSAGE_HIGHLIGHT_COLORS.filter(id => highlights.some(item => item.color === id)).map(id => ({ id, label: t(colorKeys[id]), fill: DOT[id] })) : tab === 'notes' && notes.some(note => note.kind === 'comment') && notes.some(note => note.kind === 'note') ? [{ id: 'note', label: t('quranNote'), fill: '' }, { id: 'comment', label: t('quranMenuComment'), fill: '' }] : [];
  const emptyAll: TranslationKey = tab === 'places' ? 'quranEmptyPlaces' : tab === 'notes' ? 'quranEmptyNotes' : 'quranEmptyHighlights';
  const any = tab === 'places' ? places.places.length : tab === 'notes' ? notes.length : highlights.length;
  const box = useRef<HTMLElement>(null);
  const title = t(MARKS_TABS.find(([id]) => id === tab)![1]);
  return <aside ref={box} data-quran-marks-panel={tab} aria-label={title} dir={dir} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }} className="flex min-h-0 w-full min-w-0 flex-1 flex-col bg-surface text-main">
    <header className="flex items-center gap-1 px-3 pt-2.5"><h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h2>
      {tab === 'places' && <button type="button" data-place-here title={t('quranPlaceNewHere')} aria-label={t('quranPlaceNewHere')} onClick={event => onPlaceHere(under(event, dir))} className={small}><BookmarkPlus className="size-4" /></button>}
      {tab === 'lists' && <button type="button" data-new-list title={t('listsNew')} aria-label={t('listsNew')} onClick={() => createListWith(null)} className={small}><Plus className="size-4" /></button>}
      <button type="button" data-quran-marks-close onClick={onClose} title={t('close')} aria-label={t('close')} className={small}><X className="size-4" /></button></header>
    <div role="radiogroup" aria-label={t('quranScope')} data-quran-scope={scope} className="mx-3 mt-1 flex gap-3 whitespace-nowrap border-b border-subtle/70 text-[11px] leading-6 text-muted">{([['page', 'quranScopePage'], ['surah', 'quranScopeSurah'], ['quran', 'quranScopeQuran']] as const).map(([id, label], index, all) => <button key={id} type="button" role="radio" aria-checked={scope === id} tabIndex={scope === id ? 0 : -1} data-quran-scope-choice={id} onClick={() => onScope(id)}
      onKeyDown={event => { if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return; event.preventDefault(); event.stopPropagation(); const next = (index + ((event.key === 'ArrowRight') === (dir === 'rtl') ? -1 : 1) + 3) % 3; onScope(all[next][0]); (event.currentTarget.parentElement?.children[next] as HTMLElement).focus(); }}
      className="-mb-px cursor-pointer border-b border-transparent focus-visible:outline-2 focus-visible:outline-focus aria-checked:border-primary aria-checked:font-semibold aria-checked:text-main">{t(label)}</button>)}</div>
    {(scope === 'quran' || tab === 'lists') && <label className="mx-3 mt-2 flex items-center gap-1.5 rounded-lg bg-canvas px-2 py-1"><Search className="size-3.5 shrink-0 text-muted" aria-hidden="true" /><input data-quran-marks-search value={query} dir="auto" onChange={event => setQuery(event.target.value)} placeholder={t('quranMarksSearch')} aria-label={t('quranMarksSearch')} className="min-w-0 flex-1 bg-transparent text-xs leading-5 outline-none" /></label>}
    {colors.length > 1 && tab !== 'lists' && <div role="group" aria-label={t('quranMarksFilter')} className="mx-3 mt-2 flex flex-wrap items-center gap-1 text-[11px]">{colors.map(item => <button key={item.id} type="button" data-quran-color-filter={item.id} aria-pressed={color === item.id} title={item.label} aria-label={item.label} onClick={() => setColor(before => before === item.id ? '' : item.id)} className="inline-flex cursor-pointer items-center gap-1 rounded-full p-1 focus-visible:outline-2 focus-visible:outline-focus aria-pressed:ring-1 aria-pressed:ring-current">{tab === 'places' ? <Ribbon color={item.id as never} className="h-3.5 w-2" /> : tab === 'notes' ? <span className="px-1 leading-4">{item.label}</span> : <span className="size-3 rounded-full" style={{ background: item.fill }} />}</button>)}</div>}
    <div className="mt-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3 text-[13px]" data-quran-marks-body>
      {tab === 'lists' ? <><OwnLists {...props} lists={lists} query={query} inScope={inScope} number={number} />
        <QuranSubjects key={`${script}:${props.topicsPack}`} scope={scope} page={page} surah={surah} query={query} pack={props.topicsPack} script={script} profile={props.profile} onGo={props.onMushaf} onMore={props.onMore} onAddToList={onAddToList} onScope={onScope} nameOf={nameOf} number={number} lang={lang} dir={dir} t={t} /></>
        : shown.length ? shown.slice(0, 600).map((row, index) => { const place = tab === 'places' ? places.places.find(item => item.id === row.key) : undefined, note = tab === 'notes' ? notes.find(item => item.key === row.key) : undefined;
          return <React.Fragment key={row.key}>
            {scope === 'quran' && (index === 0 || shown[index - 1].surah !== row.surah) && <h3 className="px-1.5 pb-0.5 pt-2.5 text-[11px] font-semibold text-muted"><bdi>{nameOf(row.surah)}</bdi></h3>}
            <div className="group/row relative flex items-center rounded-lg hover:bg-canvas focus-within:bg-canvas">
              <button type="button" data-quran-mark-row={`${row.surah}:${row.ayah}`} title={row.start} onClick={() => row.onGo ? row.onGo() : onGo({ surah: row.surah, ayah: row.ayah })} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-start leading-6 focus-visible:outline-2 focus-visible:outline-focus">{row.lead}<span dir="auto" style={{ textAlign: dir === 'rtl' ? 'right' : 'left' }} className="min-w-0 flex-1 truncate">{row.start}</span>
                <span className="shrink-0 text-[11px] tabular-nums text-muted">{scope !== 'quran' && <><bdi>{nameOf(row.surah)}</bdi> </>}<bdi>{number(row.ayah)}{row.to > row.ayah && `–${number(row.to)}`}</bdi>{row.word && lines(`${row.surah}:${row.ayah}`) && <> · <bdi dir="rtl" lang="ar" className="font-reading text-[13px] text-main">{lines(`${row.surah}:${row.ayah}`).split(' ')[row.word - 1]}</bdi></>}</span></button>
              <span className="absolute inset-y-0 end-0 flex items-center rounded-e-lg bg-canvas ps-1 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 [@media(hover:none)]:relative [@media(hover:none)]:opacity-100">
                {note && <button type="button" data-row-open-note onClick={event => onOpenNote(note, under(event, dir))} title={t('quranNoteOpen')} aria-label={t('quranNoteOpen')} className={small}><Pencil className="size-3.5" /></button>}
                {place && <button type="button" data-row-edit-place aria-expanded={editing === place.id} onClick={() => setEditing(before => before === place.id ? null : place.id)} title={t('quranPlaceEdit')} aria-label={t('quranPlaceEdit')} className={small}><Pencil className="size-3.5" /></button>}
                <button type="button" data-row-add onClick={event => onAddToList({ surah: row.surah, ayah: row.ayah }, under(event, dir))} title={t('quranMenuSave')} aria-label={t('quranMenuSave')} className={small}><ListPlus className="size-3.5" /></button></span>
            </div>
            {place && editing === place.id && <PlaceEditor place={place} places={places} onDone={() => setEditing(null)} t={t} />}
          </React.Fragment>; })
          : <Nothing scope={scope} text={t(any ? scope === 'page' ? 'quranNothingOnPage' : scope === 'surah' ? 'quranNothingInSurah' : 'quranNothingFound' : emptyAll)} onScope={any ? onScope : undefined} t={t} />}
      {places.failed && tab === 'places' && <p role="alert" className="p-2 text-xs text-danger">{t('quranStorageError')}</p>}
    </div>
  </aside>;
}

function PlaceEditor({ place, places, onDone, t }: { place: QuranPlaceMark; places: ReturnType<typeof useQuranPlaces>; onDone: () => void; t: Translate }) {
  const [name, setName] = useState(place.name);
  return <form data-place-editor className="mb-1 space-y-2 rounded-lg bg-canvas p-2" onSubmit={event => { event.preventDefault(); if (place.kind === 'own') places.edit(place, { name }); onDone(); }}>
    {place.kind === 'own' ? <input autoFocus dir="auto" value={name} maxLength={MOST_PLACE_NAME} onChange={event => setName(event.target.value)} placeholder={t('quranPlaceName')} aria-label={t('quranPlaceName')} className="w-full rounded-lg border border-subtle bg-surface px-2 py-1 text-xs" /> : <p className="text-[11px] leading-relaxed text-muted">{t('quranPlaceKhatmah')}</p>}
    <div className="flex items-center justify-between gap-1"><PlaceSwatches value={place.color} onChange={color => places.edit(place, { color })} t={t} />
      <span className="flex items-center gap-1">{place.kind === 'own' && <button type="button" data-place-delete onClick={() => { places.remove(place.id); onDone(); }} title={t('quranPlaceDelete')} aria-label={t('quranPlaceDelete')} className={small}><Trash2 className="size-3.5" /></button>}<button type="submit" className="cursor-pointer rounded-md bg-primary px-2 py-1 text-[11px] font-semibold text-primary-contrast">{t('save')}</button></span></div>
  </form>;
}

/** The reader's own lists, each with its ayahs on this page, in this surah or in all of the Quran. */
function OwnLists({ lists, query, inScope, scope, onScope, script, onGo, onMore, nameOf, number, t }: MarksPanelProps & { lists: ReturnType<typeof usePersonalLists>['lists']; query: string; inScope: (from: Reference, to?: number) => boolean; number: (value: number) => string }) {
  const [items, setItems] = useState<Record<string, PersonalListItem[]>>({});
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    // `lists` is new after every change, so its ayahs are read again with it.
    void Promise.all(lists.filter(list => list.counts.ayah).map(async list => [list.id, await personalLists.items(list.id, 'ayah')] as const)).then(all => { if (alive) setItems(Object.fromEntries(all)); }).catch(() => {});
    return () => { alive = false; };
  }, [lists]);
  const wanted = plain(query.trim());
  const held = lists.map(list => ({ list, ayahs: (items[list.id] ?? []).flatMap(item => { const place = parseQuranTarget(item.itemRef); return place && inScope({ surah: place.surah, ayah: place.from }, place.to) ? [{ item, surah: place.surah, from: place.from, to: place.to }] : []; }).sort((a, b) => a.surah - b.surah || a.from - b.from) }));
  const shown = held.filter(({ list, ayahs }) => !wanted || plain(listName(list, t)).includes(wanted) || ayahs.some(ayah => plain(ayah.item.label).includes(wanted)));
  const any = lists.some(list => list.counts.ayah), here = shown.some(({ ayahs }) => ayahs.length);
  const opened = open ?? (scope === 'page' ? shown.find(({ ayahs }) => ayahs.length)?.list.id ?? null : null);
  const lines = useAyahLines(script, shown.filter(({ list }) => list.id === opened).flatMap(({ ayahs }) => ayahs.slice(0, 200).map(ayah => `${ayah.surah}:${ayah.from}`)));
  return <section data-quran-own-lists aria-label={t('quranOwnLists')}>
    <h3 className="px-1.5 pb-0.5 pt-1.5 text-[11px] font-semibold text-muted">{t('quranOwnLists')}</h3>
    {!any ? <Nothing scope={scope} text={t('quranEmptyLists')} t={t} /> : !here && !wanted ? <Nothing scope={scope} text={t(scope === 'page' ? 'quranNothingOnPage' : 'quranNothingInSurah')} onScope={onScope} t={t} /> : null}
    {(here || wanted || scope === 'quran') && shown.filter(({ list, ayahs }) => ayahs.length || scope === 'quran' && list.kind === 'custom').map(({ list, ayahs }) => <div key={list.id}>
      <button type="button" data-quran-own-list={list.id} aria-expanded={opened === list.id} onClick={() => setOpen(opened === list.id ? '' : list.id)} className="flex w-full cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-start leading-6 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus"><ChevronDown className={`size-3.5 shrink-0 text-muted transition-transform ${opened === list.id ? '' : '-rotate-90 rtl:rotate-90'}`} aria-hidden="true" /><span dir="auto" className="min-w-0 flex-1 truncate font-medium">{listName(list, t)}</span><span className="text-[11px] tabular-nums text-muted">{number(ayahs.length)}</span></button>
      {opened === list.id && ayahs.slice(0, 200).map(ayah => <div key={ayah.item.id} className="group/row relative ms-4 flex items-center rounded-lg hover:bg-canvas focus-within:bg-canvas"><button type="button" data-quran-mark-row={`${ayah.surah}:${ayah.from}`} onClick={() => onGo({ surah: ayah.surah, ayah: ayah.from })} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-1.5 py-0.5 text-start leading-6 focus-visible:outline-2 focus-visible:outline-focus"><span className="shrink-0 text-[11px] tabular-nums text-muted"><bdi>{nameOf(ayah.surah)}</bdi> <bdi>{number(ayah.from)}{ayah.to > ayah.from && `–${number(ayah.to)}`}</bdi></span><span dir="auto" className="min-w-0 flex-1 truncate font-reading">{lines(`${ayah.surah}:${ayah.from}`)}</span></button>
        <span className="absolute inset-y-0 end-0 flex items-center rounded-e-lg bg-canvas ps-1 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 [@media(hover:none)]:relative [@media(hover:none)]:opacity-100"><button type="button" onClick={() => onMore({ surah: ayah.surah, ayah: ayah.from })} title={t('quranVerseMore')} aria-label={t('quranVerseMore')} className={small}><BookOpen className="size-3.5" /></button><button type="button" data-row-take-out onClick={() => void personalLists.removeItem(list.id, 'ayah', ayah.item.itemRef).catch(() => {})} title={t('quranListTakeOut')} aria-label={t('quranListTakeOut')} className={small}><X className="size-3.5" /></button></span></div>)}
      {opened === list.id && !ayahs.length && <p className="ms-4 px-1.5 py-0.5 text-xs text-muted">{t('quranListEmpty')}</p>}
    </div>)}
  </section>;
}
