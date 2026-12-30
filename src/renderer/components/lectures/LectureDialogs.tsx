'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';
import { useToastOptional } from '../ui/Toast';
import { clockTime, type Lecture, type LectureSection } from '../../../shared/lectures';
import type { BookItem } from '../../../shared/types/work';
import { matches } from './lecture-notes';

const field = 'h-9 w-full min-w-0 rounded-[10px] border border-border bg-surface-raised px-3 text-sm text-text placeholder:text-text-muted';
const icon = 'grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-text-muted hover:bg-text/6 hover:text-text focus-visible:outline-2 focus-visible:outline-focus';

/** LEC-06: restores a removed section at its exact timestamp in sorted order, without duplicating. */
export function restoreLectureSection(sections: readonly LectureSection[], section: LectureSection): LectureSection[] {
  const exists = sections.some(item => item.start === section.start && item.title === section.title);
  if (exists) return [...sections];
  return [...sections, { title: section.title, start: section.start }].sort((a, b) => a.start - b.start);
}

/** LEC-05: BagLib's own question window for destructive lecture/series actions, with Cancel focused by default. */
export function LectureConfirmModal({
  open,
  title,
  subject,
  message,
  confirmLabel,
  mark,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  subject?: string;
  message: string;
  confirmLabel: string;
  mark: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useThemeLanguage();
  const cancelRef = useRef<HTMLButtonElement>(null);
  if (!open) return null;
  return (
    <Modal open onClose={onCancel} size="sm" initialFocus={cancelRef} title={title}>
      <div data-lecture-confirm={mark} className="space-y-4 text-sm leading-relaxed">
        {subject && (
          <p className="rounded-xl border border-border bg-canvas px-3.5 py-2.5 font-semibold text-text">
            <bdi>{subject}</bdi>
          </p>
        )}
        <p className="text-text-muted">{message}</p>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            ref={cancelRef}
            type="button"
            data-lecture-confirm-cancel
            onClick={onCancel}
            className="inline-flex h-9 cursor-pointer items-center justify-center rounded-[10px] border border-border bg-surface px-4 text-sm font-medium text-text hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            data-lecture-confirm-accept
            onClick={onConfirm}
            className="inline-flex h-9 cursor-pointer items-center justify-center rounded-[10px] bg-danger-fill px-4 text-sm font-medium text-white hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** The sections of a lecture: read from the file, or named here by the one who listens. */
export function LectureSectionsDialog({ lecture, at, onSave, onRemoveSection, onClose }: {
  lecture: Lecture;
  /** The moment the lecture is at. */
  at: number;
  onSave: (sections: LectureSection[]) => Promise<unknown>;
  onRemoveSection?: (removed: LectureSection, next: LectureSection[]) => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useThemeLanguage();
  const toast = useToastOptional();
  const [title, setTitle] = useState('');
  const [adding, setAdding] = useState(lecture.sections.length === 0);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const editInput = useRef<HTMLInputElement>(null);
  const latestRef = useRef(lecture.sections);
  useEffect(() => { latestRef.current = lecture.sections; }, [lecture.sections]);
  useEffect(() => { if (adding) input.current?.focus(); }, [adding]);
  useEffect(() => { if (editingIndex !== null) editInput.current?.focus(); }, [editingIndex]);

  const keep = async (sections: LectureSection[]) => {
    try { await onSave(sections); setFailed(false); return true; }
    catch { setFailed(true); return false; }
  };
  const add = async () => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const next = [...lecture.sections, { title: trimmed, start: Math.floor(at) }].sort((a, b) => a.start - b.start);
    if (await keep(next)) { setTitle(''); setAdding(false); }
  };
  const commitEdit = async (index: number) => {
    const trimmed = editTitle.trim();
    if (!trimmed) return;
    const current = lecture.sections[index];
    if (!current || current.title === trimmed) { setEditingIndex(null); return; }
    const next = lecture.sections.map((item, place) => place === index ? { ...item, title: trimmed } : item);
    if (await keep(next)) setEditingIndex(null);
  };
  const removeAt = async (index: number) => {
    const removed = lecture.sections[index];
    if (!removed) return;
    const next = lecture.sections.filter((_, place) => place !== index);
    if (editingIndex === index) setEditingIndex(null);
    if (onRemoveSection) {
      try { await onRemoveSection(removed, next); setFailed(false); }
      catch { setFailed(true); }
      return;
    }
    if (await keep(next)) {
      toast?.showToast({
        message: t('lectureSectionRemoved', { title: removed.title }),
        duration: 10_000,
        action: {
          label: t('undo'),
          onClick: async () => {
            try {
              await onSave(restoreLectureSection(latestRef.current, removed));
              toast.showToast({ message: t('lectureSectionRestored', { title: removed.title }) });
            } catch {
              setFailed(true);
            }
          },
        },
      });
    }
  };

  return <Modal open onClose={onClose} initialFocus={adding ? input : undefined} title={t('lectureSections')} description={t(lecture.sectionSource === 'file' ? 'lectureSectionsFromFile' : lecture.sectionSource === 'user' ? 'lectureSectionsFromUser' : 'lectureSectionsNone')}>
    <div data-lecture-sections className="space-y-4">
      {failed && <p role="alert" className="text-sm text-danger">{t('studyActionFailed')}</p>}
      {lecture.sections.length > 0 && <ol className="max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-surface-raised">{lecture.sections.map((item, index) => <li key={`${item.start}-${index}`} data-lecture-section-item={index} className="flex items-center gap-3 px-3.5 py-2.5">
        <bdi className="w-12 shrink-0 tabular-nums text-sm font-medium text-citation">{clockTime(item.start)}</bdi>
        {editingIndex === index ? (
          <form
            className="flex min-w-0 flex-1 items-center gap-2"
            onSubmit={event => { event.preventDefault(); void commitEdit(index); }}
            onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setEditingIndex(null); } }}
          >
            <input
              ref={editInput}
              autoFocus
              data-lecture-section-edit-input
              dir="auto"
              maxLength={300}
              value={editTitle}
              onChange={event => setEditTitle(event.target.value)}
              aria-label={t('lectureSectionTitle')}
              className={field}
            />
            <button
              type="submit"
              data-lecture-section-edit-save
              disabled={!editTitle.trim()}
              className="h-9 shrink-0 cursor-pointer rounded-[10px] bg-primary px-3.5 text-sm font-medium text-primary-contrast hover:opacity-90 disabled:cursor-default disabled:opacity-50"
            >
              {t('save')}
            </button>
          </form>
        ) : (
          <>
            <span dir="auto" className="min-w-0 flex-1 break-words text-sm">{item.title}</span>
            <button
              type="button"
              data-lecture-section-edit={index}
              aria-label={t('lectureSectionRename', { title: item.title })}
              title={t('lectureSectionRename', { title: item.title })}
              onClick={() => { setEditingIndex(index); setEditTitle(item.title); }}
              className={icon}
            >
              <Pencil className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-lecture-section-remove
              aria-label={`${t('delete')}: ${item.title}`}
              title={t('delete')}
              onClick={() => void removeAt(index)}
              className={icon}
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          </>
        )}
      </li>)}</ol>}

      {adding ? (
        <form
          className="flex items-center gap-2 border-t border-border/70 pt-3"
          onSubmit={event => { event.preventDefault(); void add(); }}
          onKeyDown={event => { if (event.key === 'Escape' && lecture.sections.length > 0) { event.stopPropagation(); setAdding(false); } }}
        >
          <input ref={input} data-lecture-section-input dir="auto" maxLength={300} value={title} onChange={event => setTitle(event.target.value)} placeholder={t('lectureSectionTitle')} aria-label={t('lectureSectionTitle')} className={field} />
          <button type="submit" data-lecture-section-add disabled={!title.trim()} className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-sm font-medium text-primary-contrast hover:opacity-90 disabled:cursor-default disabled:opacity-50"><Plus className="size-4" aria-hidden="true" />{t('lectureSectionAt', { time: clockTime(at) })}</button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
          <span className="text-xs text-text-muted">{t('lectureSectionYouAreAt', { time: clockTime(at) })}</span>
          <button
            type="button"
            data-lecture-section-new-here
            onClick={() => setAdding(true)}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-sm font-medium text-primary-contrast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>{t('lectureSectionNewHere')}</span>
          </button>
        </div>
      )}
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
