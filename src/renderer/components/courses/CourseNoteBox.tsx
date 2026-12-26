'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { NoteBox, type NoteBoxHandle } from '../notes/NoteBox';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { useUndoFeedback } from '../../hooks/useUndoFeedback';
import { openStudyNote } from '../../utils/study-navigation';
import { courseNoteLead, courseNoteOfPage, courseNoteOwnWords, coursePageName, splitCourseNote } from '../../../shared/course-notes';
import { noteHashtags, studyNoteExcerpt, studyNoteHeading, type StudyNote } from '../../../shared/study-notes';
import type { Area } from '../../../shared/beside';

/** What a note beside a course is about: the page, and the words that were selected on it. */
export interface CourseNoteRequest { id: string; text: string; url: string; title: string; /** A picture of the lecture to put in, once for each time it is asked for. */ picture?: { id: string; words: string } }

/**
 * KEY-824: the note box beside a course. The course's page is a live view that covers BagLib's own windows, so the page
 * becomes narrower and the box stands in the room that is left. The page plays on while one writes.
 */
export function CourseNoteBox({ request, column, page, onClose }: { request: CourseNoteRequest; column: HTMLElement; page: () => HTMLElement | null; onClose: () => void }) {
  const { notes } = useStudyNotes();
  const [chosen, setChosen] = useState<string | null>(null);
  const here = notes.filter(note => courseNoteOfPage(note.content, request.url));
  const id = chosen ?? request.id;
  return <Box key={id} id={id} note={here.find(note => note.id === id)} others={here.filter(note => note.id !== id)} request={request} column={column} page={page} onChoose={setChosen} onClose={onClose} />;
}

function Box({ id, note, others, request, column, page, onChoose, onClose }: {
  id: string; note?: StudyNote; others: StudyNote[]; request: CourseNoteRequest; column: HTMLElement; page: () => HTMLElement | null; onChoose: (id: string) => void; onClose: () => void;
}) {
  const { t, lang } = useThemeLanguage();
  const removeWithUndo = useUndoFeedback();
  const [opened] = useState(note);
  const box = useRef<NoteBoxHandle>(null);
  const placed = useRef<string | null>(null);
  useEffect(() => {
    const picture = request.picture;
    if (!picture || placed.current === picture.id) return;
    // The editor is drawn just after the box.
    const timer = setTimeout(() => { placed.current = picture.id; box.current?.insert(picture.words); box.current?.focus(); void box.current?.flush(); }, 60);
    return () => clearTimeout(timer);
  }, [request.picture]);
  const cite = coursePageName(request.title) || t('courseraTitle');
  const lead = opened ? splitCourseNote(opened.content)!.lead : courseNoteLead(request.text, cite, request.url);
  const revision = useRef<number>(opened?.revision ?? 0);
  // Changed in the Notes screen meanwhile: what is written here next follows that.
  useEffect(() => { if (note?.revision && note.revision > revision.current) revision.current = note.revision; }, [note]);
  const live = note ?? opened;
  const whole = (words: string) => `${lead}\n\n${words}`;
  const save = async (words: string) => {
    // A title the user gave in Notes stays; one that was the note's first words goes on being that.
    const before = live ? studyNoteHeading(courseNoteOwnWords(splitCourseNote(live.content)?.words ?? '')) : '';
    const own = live && live.title !== before && live.title !== cite ? live.title : '';
    const saved = await window.electronAPI.studyNotes.save({ id, title: own || studyNoteHeading(courseNoteOwnWords(words)) || cite, content: whole(words), aliases: live?.aliases ?? [], tags: [...new Set([...(live?.tags ?? []), ...noteHashtags(words)])], workId: live?.workId, expectedRevision: revision.current });
    revision.current = saved.revision ?? 0;
    window.dispatchEvent(new CustomEvent('baglib:notes-changed', { detail: { action: 'save', note: saved } }));
  };
  const remove = async () => {
    if (revision.current) await removeWithUndo(id, () => window.electronAPI.studyNotes.remove(id), () => { window.dispatchEvent(new CustomEvent('baglib:notes-changed')); });
    onClose();
  };
  const place = (): { words: Area; page: Area | null } => {
    const room = column.getBoundingClientRect(), beside = page()?.getBoundingClientRect() ?? null;
    // Under the page in a narrow window; else in the column beside it.
    if (beside && room.top >= beside.bottom - 1) return { words: { left: room.left + 8, right: room.right - 8, top: -10_000, bottom: room.top - 4 }, page: null };
    return { words: { left: room.left, right: room.right, top: room.top + 16, bottom: room.top + 16 }, page: beside };
  };
  const date = (value: string) => { try { return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium' }).format(new Date(value)); } catch { return ''; } };

  return <NoteBox ref={box} docked label={t('notePanelTitle')} cite={cite} help={request.text && !opened ? { text: request.text.replace(/\s+/gu, ' ') } : null} place={place} host={column} level={40}
    words={live ? splitCourseNote(live.content)?.words ?? '' : ''} marks={{ 'data-course-note-box': id }}
    save={save} onEmptied={() => void remove()} onClose={onClose}
    onOpenNotes={words => openStudyNote(revision.current ? { id } : { content: whole(words) })}
    card={{ kind: 'note', ref: `note:${id}`, label: cite }} passage={request.text} voiceOwner={`note:${id}`}
    more={[{ id: 'note-delete', label: t('delete'), icon: <Trash2 className="size-4" />, danger: true, onClick: remove }]}>
    {others.length > 0 && <section aria-label={t('notePanelExisting')} className="border-t border-border/70 px-1.5 pb-1.5 pt-1.5">
      <h3 className="px-2 font-sans text-[13px] font-normal text-text-muted">{t('notePanelExisting')}</h3>
      <ul>{others.map(other => <li key={other.id}><button type="button" data-course-note-earlier={other.id} onClick={() => onChoose(other.id)} className="block w-full rounded-lg px-2 py-1 text-start hover:bg-text/7 focus-visible:outline-2 focus-visible:outline-focus">
        <span dir="auto" className="line-clamp-2 leading-relaxed">{studyNoteExcerpt(splitCourseNote(other.content)?.words ?? '', 220) || other.title}</span>
        <span className="block text-[13px] text-text-muted">{date(other.updatedAt)}</span>
      </button></li>)}</ul>
    </section>}
  </NoteBox>;
}
