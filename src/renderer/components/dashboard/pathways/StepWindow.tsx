'use client';
// KEY-857: what a step asks for: which pages of a book, which minutes of a lecture, how many cards.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookMarked, ChevronDown, Clock, GraduationCap, Library, Pencil, Plus, Sparkles, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { AddButton, AddIconButton, AddWindow, Hint } from '../../add-material/add-ui';
import { openAddMaterial } from '../../add-material/open';
import { AnchoredPopup } from '../../ui/Layer';
import { Modal } from '../../ui/Modal';
import { useStudyNotes } from '../../../hooks/useStudyNotes';
import { useCourseSnapshot } from '../../courses/CoursesLeft';
import { useAddonEnabled } from '../../features/useAddons';
import { PlannerLinkSearch } from '../PlannerLinkSearch';
import type { Lecture } from '../../../../shared/lectures';
import type { BookItem } from '../../../../shared/types/work';
import type { CardDeck } from '../../../../shared/types/knowledge-cards';
import type { PathwayItem } from '../../../../shared/pathways';
import { clock, courseOfReference, courseReference, deckOfReference, deckReference, isWholeLecture, mendLectures, readClock, sourceOfReference, type StepPartInput } from '../../../../shared/step-parts';
import { ChoiceMenu, type Choice } from './ChoiceMenu';
import { LibraryPicker, type Picked } from './LibraryPicker';
import { SourceCover, SourceName } from './SourceCover';
import { authorOf, kindOfBook, type SourceKind } from './pathway-sources';
import { lectureMaterial, useBookMaterial, type Chapter } from './step-material';
import { usePartWords } from './part-words';

type Draft = StepPartInput & { key: string };
let made = 0;
const draft = (part: StepPartInput): Draft => ({ ...part, key: part.id ?? `new-${++made}` });
const digits = (text: string) => text.replace(/[٠-٩]/gu, digit => String(digit.charCodeAt(0) - 0x660)).replace(/\D/gu, '').slice(0, 6);
const FIELD = 'h-12 rounded-xl border border-border-hover bg-surface text-center text-lg font-bold text-text outline-none focus:border-primary focus-visible:outline-2 focus-visible:outline-focus';
const CHAPTERS = 18;

function Chapters({ chapters, start, end, onPick }: { chapters: Chapter[]; start: number | null; end: number | null; onPick: (chapter: Chapter) => void }) {
  const { t } = useWorkspace();
  const [all, setAll] = useState(false);
  if (!chapters.length) return null;
  const chosen = chapters.findIndex(row => row.start === start && row.end === end);
  const shown = all ? chapters : chapters.filter((_, index) => index < CHAPTERS || index === chosen);
  return <div className="flex max-h-60 flex-wrap gap-2 overflow-y-auto" data-step-chapters>
    {shown.map((row, index) => <button key={`${row.start}-${index}`} type="button" dir="auto" aria-pressed={row === chapters[chosen]} onClick={() => onPick(row)}
      className={`min-h-11 max-w-full cursor-pointer truncate rounded-xl border px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-focus ${/[\u0600-\u06ff]/u.test(row.title) ? 'font-serif text-[17px]' : 'text-[15px]'} ${row === chapters[chosen] ? 'border-primary bg-primary text-primary-contrast' : 'border-border bg-canvas text-text hover:border-border-hover'}`}>{row.title}</button>)}
    {!all && chapters.length > shown.length && <AddButton kind="ghost" onClick={() => setAll(true)}>{t('pathwayPickMore')}</AddButton>}
  </div>;
}

function BookRange({ part, book, onChange }: { part: Draft; book: BookItem | undefined; onChange: (change: Partial<Draft>) => void }) {
  const { t } = useWorkspace();
  const { chapters, size, loading } = useBookMaterial(book);
  const set = (which: 'start' | 'end', text: string) => { const value = digits(text); onChange({ [which]: value ? Math.max(1, size ? Math.min(size, Number(value)) : Number(value)) : null }); };
  return <>
    {loading ? <Hint>{t('stepReadingContents')}</Hint> : <Chapters chapters={chapters} start={part.start} end={part.end} onPick={row => onChange({ start: row.start, end: row.end })} />}
    <div className="flex flex-wrap items-center gap-3 text-[15px]">
      <label className="flex items-center gap-3">{t('stepFieldFromPage')}<input data-step-from dir="ltr" inputMode="numeric" value={part.start ?? ''} placeholder="1" onChange={event => set('start', event.target.value)} className={`${FIELD} w-[92px]`} /></label>
      <label className="flex items-center gap-3">{t('stepFieldTo')}<input data-step-to dir="ltr" inputMode="numeric" value={part.end ?? ''} placeholder={size ? String(size) : ''} onChange={event => set('end', event.target.value)} className={`${FIELD} w-[92px]`} /></label>
    </div>
  </>;
}

function TimeField({ label, value, placeholder, mark, onChange }: { label: string; value: number | null; placeholder: string; mark: string; onChange: (value: number | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  return <label className="flex items-center gap-3">{label}<input data-step-time={mark} dir="ltr" value={text ?? (value === null ? '' : clock(value))} placeholder={placeholder} maxLength={9}
    onChange={event => { setText(event.target.value); const next = readClock(event.target.value); if (event.target.value.includes(':') && next !== null) onChange(next); }}
    onBlur={() => { if (text !== null) { const next = readClock(text); if (next !== null || !text.trim()) onChange(next); setText(null); } }} className={`${FIELD} w-[104px]`} /></label>;
}

const THUMB = 'pointer-events-none absolute inset-0 h-6 w-full appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:size-6 [&::-webkit-slider-thumb]:cursor-grab [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-[3px] [&::-webkit-slider-thumb]:border-primary [&::-webkit-slider-thumb]:bg-white focus-visible:outline-none focus-visible:[&::-webkit-slider-thumb]:outline-2 focus-visible:[&::-webkit-slider-thumb]:outline-focus dark:[&::-webkit-slider-thumb]:border-primary-text';
/** A lecture is heard whole. Only who asks for less of it sees a time to set, in a small menu under its button. */
function LectureTime({ part, lecture, onChange }: { part: Draft; lecture: Lecture | undefined; onChange: (change: Partial<Draft>) => void }) {
  const { t, dir } = useWorkspace();
  const words = usePartWords();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const size = lectureMaterial(lecture).size, whole = isWholeLecture(part);
  const length = whole ? part.end ?? size : null;
  return <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 text-[15px]">
    <span data-step-whole={whole || undefined}>{whole ? [t('stepWholeLecture'), length ? words.count('Minutes', Math.max(1, Math.round(length / 60))) : ''].filter(Boolean).join(' · ') : <span dir="ltr" className="font-bold">{clock(part.start ?? 0)} – {part.end === null ? '' : clock(part.end)}</span>}</span>
    <button ref={button} type="button" data-step-frame aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(value => !value)}
      className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm text-primary-text hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-focus"><Clock className="size-4" aria-hidden="true" />{t(whole ? 'stepSetTime' : 'stepChangeTime')}<ChevronDown className={`size-4 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} aria-hidden="true" /></button>
    {open && <AnchoredPopup anchor={button} align="start" onClose={() => setOpen(false)} dir={dir} data-baglib-menu className="w-[min(400px,calc(100vw-16px))] rounded-2xl border border-border-hover bg-surface-raised font-sans text-text shadow-xl">
      <Modal asChild open onClose={() => setOpen(false)} label={t('stepSetTime')} focusRef={panel}><div ref={panel} data-step-frame-panel className="flex flex-col gap-3.5 p-4 outline-none">
        <LectureRange part={part} lecture={lecture} onChange={onChange} />
        <div className="flex items-center justify-between gap-2">
          <AddButton kind="ghost" data-step-frame-whole disabled={whole} onClick={() => { onChange({ start: null, end: size }); setOpen(false); }}>{t('stepWholeLecture')}</AddButton>
          <AddButton data-step-frame-done onClick={() => setOpen(false)}>{t('stepDoneButton')}</AddButton>
        </div>
      </div></Modal>
    </AnchoredPopup>}
  </div>;
}

function LectureRange({ part, lecture, onChange: change }: { part: Draft; lecture: Lecture | undefined; onChange: (change: Partial<Draft>) => void }) {
  const { t } = useWorkspace();
  const { chapters, size } = lectureMaterial(lecture), start = part.start ?? 0, end = part.end ?? size;
  // From the first to the last second is the whole lecture again.
  const onChange = (next: Partial<Draft>) => { const row = { start: part.start ?? 0, end: part.end, ...next }, from = row.start ?? 0; change(from === 0 && (row.end === null || size !== null && row.end >= size) ? { start: null, end: size } : { start: from, end: row.end }); };
  return <>
    <Chapters chapters={chapters} start={part.start} end={part.end} onPick={row => onChange({ start: row.start, end: row.end })} />
    {size !== null && end !== null && <div dir="ltr" className="relative h-6" data-step-slider>
      <span className="absolute inset-x-3 top-[9px] h-1.5 rounded-full bg-border" />
      <span className="absolute inset-x-3 top-[9px] h-1.5"><span className="absolute inset-y-0 bg-primary dark:bg-primary-text" style={{ left: `${start / size * 100}%`, right: `${100 - Math.min(size, end) / size * 100}%` }} /></span>
      <input type="range" min={0} max={size} step={5} value={start} aria-label={t('stepFieldFrom')} aria-valuetext={clock(start)} onChange={event => onChange({ start: Math.min(Number(event.target.value), Math.max(0, end - 5)) })} className={THUMB} />
      <input type="range" min={0} max={size} step={5} value={Math.min(size, end)} aria-label={t('stepFieldTo')} aria-valuetext={clock(end)} onChange={event => { const value = Number(event.target.value); onChange({ end: Math.max(value >= size - 5 ? size : value, start + 5) }); }} className={THUMB} />
    </div>}
    <div className="flex flex-wrap items-center gap-3 text-[15px]">
      <TimeField label={t('stepFieldFrom')} mark="from" value={part.start} placeholder="0:00" onChange={value => onChange({ start: value === null ? 0 : size === null ? value : Math.min(value, size) })} />
      <TimeField label={t('stepFieldTo')} mark="to" value={isWholeLecture(part) ? null : part.end} placeholder={size === null ? '' : clock(size)} onChange={value => onChange({ end: value === null ? null : size === null ? value : Math.min(value, size) })} />
    </div>
  </>;
}

type View = { kind: SourceKind; title: string; by: string; cover?: string };
function PartCard({ part, view, book, lecture, onChange, onRemove }: { part: Draft; view: View; book?: BookItem; lecture?: Lecture; onChange: (change: Partial<Draft>) => void; onRemove: () => void }) {
  const { t } = useWorkspace();
  const wrong = part.start !== null && part.end !== null && part.end < part.start;
  return <li data-step-part={part.reference} className="flex items-start gap-[22px] rounded-2xl border border-border bg-surface-raised p-[18px]">
    <SourceCover view={view} width={72} />
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <SourceName large>{view.title}</SourceName>
      {part.unit === 'pages' && <BookRange part={part} book={book} onChange={onChange} />}
      {part.unit === 'seconds' && <LectureTime part={part} lecture={lecture} onChange={onChange} />}
      {part.unit === 'cards' && <label className="flex items-center gap-3 text-[15px]">{t('stepFieldCards')}<input data-step-cards dir="ltr" inputMode="numeric" value={part.end ?? ''} onChange={event => { const value = digits(event.target.value); onChange({ end: value ? Math.max(1, Math.min(9999, Number(value))) : null }); }} className={`${FIELD} w-[92px]`} /></label>}
      {part.unit === 'parts' && <Hint>{t('stepCourseHint')}</Hint>}
      {wrong && <p role="alert" className="text-sm font-bold text-danger">{t('stepRangeWrong')}</p>}
    </div>
    <AddIconButton label={t('pathwayMaterialRemove', { title: view.title })} data-step-part-remove onClick={onRemove}><X className="size-5" aria-hidden="true" /></AddIconButton>
  </li>;
}

export function StepWindow({ step, pathwayName, first, onClose, onSaved, fail }: {
  step: PathwayItem; pathwayName: string; /** The pathway's own sources: offered before the rest of the library. */ first: ReadonlySet<string>;
  onClose: () => void; onSaved: () => void; fail: () => void;
}) {
  const { t, books } = useWorkspace();
  const { notes } = useStudyNotes();
  const cardsOn = useAddonEnabled('anki'), courses = useCourseSnapshot()?.courses ?? [];
  const [parts, setParts] = useState<Draft[]>(() => (step.parts ?? []).map(({ id, reference, title, unit, start, end }) => draft({ ...(id ? { id } : {}), reference, title, unit, start, end })));
  const [title, setTitle] = useState(step.title), [naming, setNaming] = useState(false), [picking, setPicking] = useState(false), [busy, setBusy] = useState(false);
  const [list, setList] = useState<'deck' | 'course' | 'link' | null>(null);
  const [lectures, setLectures] = useState<Lecture[]>([]), [decks, setDecks] = useState<CardDeck[]>([]);
  useEffect(() => { void window.electronAPI.lectures?.list?.().then(setLectures, () => {}); }, [books]);
  useEffect(() => { void window.electronAPI.knowledgeCards?.decks?.().then(setDecks, () => {}); }, []);
  const byId = useMemo(() => new Map(books.map(book => [book.id, book])), [books]);
  const lectureOf = (id: string) => lectures.find(row => row.id === id);
  // What was just added is not in the list of books yet, and older steps gave videos pages: a video has none.
  useEffect(() => setParts(current => {
    const mended = mendLectures(current.map(part => ({ ...part, id: part.id ?? '', reached: null, done: false })), id => { const book = byId.get(id); return book && kindOfBook(book) === 'lecture' ? lectures.find(row => row.id === id)?.duration ?? null : undefined; });
    return mended ? current.map((part, index) => ({ ...part, unit: mended[index].unit, start: mended[index].start, end: mended[index].end })) : current;
  }), [byId, lectures]);
  const add = (rows: StepPartInput[]) => { setList(null); setParts(current => [...current, ...rows.map(draft)]); };
  const work = (id: string): StepPartInput[] => {
    const book = byId.get(id);
    if (book && kindOfBook(book) === 'lecture') return [{ reference: `book:${id}`, title: book.title, unit: 'seconds', start: null, end: lectureOf(id)?.duration ? Math.floor(lectureOf(id)!.duration!) : null }];
    return [{ reference: `book:${id}`, title: book?.title ?? lectureOf(id)?.title ?? id, unit: 'pages', start: null, end: null }];
  };
  const pick = ({ workIds }: Picked) => { setPicking(false); add(workIds.flatMap(work)); };
  const viewOf = (part: Draft): View => {
    const source = sourceOfReference(part.reference), book = source.startsWith('book:') ? byId.get(source.slice(5)) : undefined;
    if (book) return { kind: kindOfBook(book), title: book.title, by: authorOf(book), cover: book.coverImage };
    return { kind: deckOfReference(part.reference) ? 'deck' : courseOfReference(part.reference) ? 'course' : source.startsWith('note:') ? 'note' : /^(?:quran|sunnah):/u.test(source) ? 'verse' : part.unit === 'seconds' ? 'lecture' : 'book', title: part.title, by: '' };
  };
  const wrong = parts.some(part => part.start !== null && part.end !== null && part.end < part.start);
  const save = async () => {
    if (wrong) return;
    setBusy(true);
    try {
      // KEY-862: a step without an id is made only now, so that closing the window leaves nothing behind.
      const name = title.trim() || step.title, id = step.id || (await window.electronAPI.pathways.addStep(step.pathwayId, step.section, name)).id;
      if (step.id && name !== step.title) await window.electronAPI.pathways.renameStep(id, name);
      await window.electronAPI.pathways.setParts(id, parts.map(({ key: _key, ...part }) => part));
      onSaved(); onClose();
    } catch { fail(); setBusy(false); }
  };
  const choices: Choice[] = [
    { id: 'library', label: t('pathwayFromLibrary'), hint: t('pathwayFromLibraryHint'), icon: <Library aria-hidden="true" />, onPick: () => setPicking(true) },
    { id: 'new', label: t('pathwayAddNew'), hint: t('pathwayAddNewHint'), icon: <Plus aria-hidden="true" />, onPick: () => openAddMaterial({ context: { pathwayId: step.pathwayId, pathwayName, section: step.section }, onAdded: added => { if (added.workIds.length) add(added.workIds.slice(0, 5).map(id => work(id)[0])); } }) },
    ...(cardsOn && decks.length ? [{ id: 'deck', label: t('stepAddDeck'), hint: t('stepAddDeckHint'), icon: <Sparkles aria-hidden="true" />, onPick: () => setList('deck') }] : []),
    ...(courses.length ? [{ id: 'course', label: t('stepAddCourse'), hint: t('stepAddCourseHint'), icon: <GraduationCap aria-hidden="true" />, onPick: () => setList('course') }] : []),
    { id: 'link', label: t('stepAddLink'), hint: t('stepAddLinkHint'), icon: <BookMarked aria-hidden="true" />, onPick: () => setList('link') },
  ];
  const have = new Set(parts.map(part => part.reference));
  const options = list === 'deck' ? decks.map(row => ({ id: row.id, name: row.name, part: { reference: deckReference(row.id), title: row.name, unit: 'cards' as const, start: null, end: Math.max(1, Math.min(row.cards || 20, 20)) } }))
    : list === 'course' ? courses.map(row => ({ id: row.id, name: row.name, part: { reference: courseReference(row.id), title: row.name, unit: 'parts' as const, start: null, end: row.left?.known ? row.left.total : null } })) : [];
  return <><AddWindow title={title || step.title} width={760} onClose={onClose} data-step-window={step.id}
    head={<AddIconButton label={t('stepRename')} aria-pressed={naming} data-step-rename onClick={() => setNaming(value => !value)}><Pencil className="size-5" aria-hidden="true" /></AddIconButton>}
    foot={<div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-4 sm:px-7">
      <ChoiceMenu label={t('stepAnotherSource')} choices={choices} trigger={props => <AddButton {...props} kind="plain" data-step-add icon={<Plus className="size-5" aria-hidden="true" />}>{t(parts.length ? 'stepAnotherSource' : 'pathwaySourceAddLabel')}</AddButton>} />
      <AddButton big data-step-save disabled={busy || wrong} onClick={() => void save()}>{t('stepDoneButton')}</AddButton>
    </div>}>
    {naming && <label className="flex flex-col gap-1.5 text-sm text-text-muted">{t('pathwayStepTitle')}<input autoFocus dir="auto" maxLength={300} value={title} onChange={event => setTitle(event.target.value)} className="h-12 rounded-xl border border-border-hover bg-surface-raised px-4 text-base text-text outline-none focus-visible:outline-2 focus-visible:outline-focus" /></label>}
    {!parts.length && !list && <Hint className="rounded-2xl border border-dashed border-border-hover p-6 text-center text-[15px]">{t('stepNothingYet')}</Hint>}
    {parts.length > 0 && <ul className="flex flex-col gap-4">{parts.map(part => {
      const id = sourceOfReference(part.reference).slice(5);
      return <PartCard key={part.key} part={part} view={viewOf(part)} book={byId.get(id)} lecture={lectureOf(id)} onRemove={() => setParts(current => current.filter(row => row.key !== part.key))}
        onChange={change => setParts(current => current.map(row => row.key === part.key ? { ...row, ...change } : row))} />;
    })}</ul>}
    {list === 'link' && <div className="flex flex-col gap-2">
      <label htmlFor="step-link-search" className="text-sm font-bold text-text">{t('pathwayLinkAdd')}</label>
      <PlannerLinkSearch id="step-link-search" deep autoFocus notes={notes} onSelect={({ target, label }) => add(target.startsWith('book:') ? work(target.slice(5)) : [{ reference: target, title: label.slice(0, 500), unit: 'whole', start: null, end: null }])} />
    </div>}
    {options.length > 0 && <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto rounded-2xl border border-border bg-surface-raised p-2" data-step-options={list}>
      {options.map(row => <li key={row.id}><button type="button" dir="auto" disabled={have.has(row.part.reference)} onClick={() => add([row.part])} className="min-h-11 w-full cursor-pointer rounded-xl px-3.5 py-2 text-start text-base hover:bg-primary-subtle focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50">{row.name}</button></li>)}
    </ul>}
  </AddWindow>
  {picking && <LibraryPicker lessons first={first} here={new Set(parts.map(part => sourceOfReference(part.reference)))} onPick={pick} onBack={() => setPicking(false)} onClose={() => setPicking(false)} />}</>;
}
