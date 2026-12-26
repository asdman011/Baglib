'use client';
import React, { useMemo, useRef, useState } from 'react';
import { BookOpen, Check, Plus, Trash2 } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';
import { clockTime, type Lecture, type LectureSection } from '../../../shared/lectures';
import type { BookItem } from '../../../shared/types/work';
import { matches } from './lecture-notes';

const field = 'h-10 w-full min-w-0 rounded-lg border border-border bg-surface px-3 text-base text-text placeholder:text-text-muted';
const icon = 'grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-text-muted hover:bg-text/6 hover:text-text focus-visible:outline-2 focus-visible:outline-focus';

/** The sections of a lecture: read from the file, or named here by the one who listens. */
export function LectureSectionsDialog({ lecture, at, onSave, onClose }: { lecture: Lecture; /** The moment the lecture is at. */ at: number; onSave: (sections: LectureSection[]) => Promise<unknown>; onClose: () => void }) {
  const { t } = useThemeLanguage();
  const [title, setTitle] = useState('');
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const keep = async (sections: LectureSection[]) => { try { await onSave(sections); setFailed(false); return true; } catch { setFailed(true); return false; } };
  const add = async () => { if (title.trim() && await keep([...lecture.sections, { title: title.trim(), start: Math.floor(at) }])) setTitle(''); };
  return <Modal open onClose={onClose} initialFocus={input} title={t('lectureSections')} description={t(lecture.sectionSource === 'file' ? 'lectureSectionsFromFile' : lecture.sectionSource === 'user' ? 'lectureSectionsFromUser' : 'lectureSectionsNone')}>
    <div data-lecture-sections className="space-y-3">
      <form className="flex items-center gap-2" onSubmit={event => { event.preventDefault(); void add(); }}>
        <input ref={input} data-lecture-section-input dir="auto" maxLength={300} value={title} onChange={event => setTitle(event.target.value)} placeholder={t('lectureSectionTitle')} aria-label={t('lectureSectionTitle')} className={field} />
        <button type="submit" data-lecture-section-add disabled={!title.trim()} className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 hover:bg-text/6 disabled:cursor-default disabled:opacity-50"><Plus className="size-4" aria-hidden="true" />{t('lectureSectionAt', { time: clockTime(at) })}</button>
      </form>
      {failed && <p role="alert" className="text-sm text-danger">{t('studyActionFailed')}</p>}
      {lecture.sections.length > 0 && <ol className="max-h-80 overflow-y-auto">{lecture.sections.map((item, index) => <li key={`${item.start}-${index}`} data-lecture-section-item={index} className="flex items-center gap-3 border-t border-border py-1 first:border-t-0">
        <bdi className="w-14 shrink-0 tabular-nums text-text-muted">{clockTime(item.start)}</bdi><span dir="auto" className="min-w-0 flex-1 break-words">{item.title}</span>
        <button type="button" data-lecture-section-remove aria-label={`${t('delete')}: ${item.title}`} title={t('delete')} onClick={() => void keep(lecture.sections.filter((_, place) => place !== index))} className={icon}><Trash2 className="size-4" aria-hidden="true" /></button>
      </li>)}</ol>}
    </div>
  </Modal>;
}

/** The book a lecture goes with: its notes are filed under that book. */
export function LectureBookDialog({ books, value, onPick, onClose }: { books: BookItem[]; value: string; onPick: (id: string) => void; onClose: () => void }) {
  const { t } = useThemeLanguage();
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const found = useMemo(() => { const fits = matches(query); return books.filter(book => fits(`${book.title} ${book.author ?? ''}`)).sort((first, second) => Number(second.id === value) - Number(first.id === value)).slice(0, 60); }, [books, query, value]);
  const row = 'flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-start hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus';
  return <Modal open onClose={onClose} initialFocus={input} title={t('lectureLinkedBook')} description={t('lectureLinkedBookAbout')}>
    <div data-lecture-linked-book className="space-y-2">
      <input ref={input} type="search" dir="auto" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('lectureLinkedBookFind')} aria-label={t('lectureLinkedBookFind')} className={field} />
      <ul className="max-h-80 overflow-y-auto">
        {value && !query && <li><button type="button" data-lecture-book-pick="" onClick={() => onPick('')} className={row}><span className="size-4" />{t('lectureNoLinkedBook')}</button></li>}
        {found.map(book => <li key={book.id}><button type="button" data-lecture-book-pick={book.id} aria-pressed={book.id === value} onClick={() => onPick(book.id)} className={row}>
          {book.id === value ? <Check className="size-4 shrink-0" aria-hidden="true" /> : <BookOpen className="size-4 shrink-0 text-text-muted" aria-hidden="true" />}
          <span className="min-w-0"><bdi className="block break-words">{book.title}</bdi>{book.author && <bdi className="block text-sm text-text-muted">{book.author}</bdi>}</span></button></li>)}
      </ul>
      {found.length === 0 && <p className="px-2.5 py-3 text-text-muted">{t('lectureNothingFound')}</p>}
    </div>
  </Modal>;
}
