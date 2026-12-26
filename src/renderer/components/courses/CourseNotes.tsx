'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { FolderOpen, GraduationCap, NotebookPen, PlayCircle, RefreshCw } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';
import { NotePictureView } from '../notes/NotePictureView';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { openNotesFolder } from '../../utils/study-navigation';
import { courseFolder } from '../../../shared/notes-filing';
import { notePictures, replacePictures } from '../../../shared/note-pictures';
import { matchesStudyQuery, studyNoteExcerpt } from '../../../shared/study-notes';
import { courseNoteMoment, courseSlugOf, splitCourseNote, type CourseNotesState, type CourseNotesSyncResult } from '../../../shared/course-notes';
import type { CoursesAPI } from '../../../shared/courses';
import type { TranslationKey } from '../../translations';

const button = 'inline-flex items-center gap-1.5 rounded-lg border border-subtle px-3 py-2 text-sm disabled:opacity-50 hover:bg-canvas';

/** Shown as an error; signing in is what the first one asks for. */
export function courseErrorKey(cause: unknown): TranslationKey {
  const text = String(cause instanceof Error ? cause.message : cause);
  return /sign-in-required/u.test(text) ? 'coursesSignInRequired' : /rate-limited/u.test(text) ? 'coursesRateLimited' : /no-courses/u.test(text) ? 'courseNotesNoCourses' : 'coursesUnavailable';
}

/** A note's words, without its moment and its pictures, which are shown beside them. */
const ownWords = (content: string): string => {
  const body = replacePictures((splitCourseNote(content)?.words ?? content).replace(/^\[▶[^\n]*\n*/u, ''), () => '').replace(/^> ?/gmu, '').replace(/\n{3,}/gu, '\n\n').trim();
  return body.length > 600 ? studyNoteExcerpt(body, 600) : body;
};

/** Opens a Coursera address in BagLib's Coursera tab. */
export function useOpenCoursera(): (url: string) => void {
  const { setViewMode } = useWorkspace();
  return url => {
    setViewMode('coursera');
    void (window.electronAPI.courses as CoursesAPI).viewOpen(url).catch(() => {});
  };
}

/** KEY-507: every note of one course or of all courses: brought from Coursera, or written in BagLib beside the course. */
export function CourseNotes({ open, onClose, initialCourse = '' }: { open: boolean; onClose: () => void; initialCourse?: string }) {
  const { t, lang, setViewMode } = useWorkspace();
  const { notes, refresh } = useStudyNotes();
  const { linkHandlers } = useOpenStudyLink();
  const openCoursera = useOpenCoursera();
  const api = window.electronAPI.courses as CoursesAPI;
  const [state, setState] = useState<CourseNotesState | null>(null);
  const [course, setCourse] = useState(initialCourse);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<CourseNotesSyncResult | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);

  useEffect(() => { if (open) void api.notes().then(setState, () => setError('coursesUnavailable')); }, [open, api]);
  useEffect(() => api.onNotesProgress(setProgress), [api]);

  const number = (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-GB').format(value);
  const sync = async () => {
    setBusy(true); setError(null); setResult(null); setProgress(null);
    try {
      setResult(await api.syncNotes(course || null, lang === 'ar' ? 'ar' : 'en'));
    } catch (cause) { setError(courseErrorKey(cause)); }
    finally {
      setBusy(false); setProgress(null);
      setState(await api.notes().catch(() => state));
      await refresh();
    }
  };

  const items = useMemo(() => {
    const bySlug = new Map(Object.entries(state?.courses ?? {}).map(([id, value]) => [value.slug, id]));
    return notes.flatMap(note => {
      const record = state?.notes[note.id];
      const slug = record ? null : courseSlugOf(note.content);
      if (!record && !slug) return [];
      const courseId = record?.courseId ?? bySlug.get(slug!) ?? `slug:${slug}`;
      return [{ note, record, courseId, name: state?.courses[courseId]?.name ?? slug ?? '', pictures: notePictures(note.content) }];
    }).sort((first, second) => first.name.localeCompare(second.name) || (first.record?.itemName ?? '').localeCompare(second.record?.itemName ?? '', undefined, { numeric: true }) || (first.record?.start ?? 0) - (second.record?.start ?? 0) || first.note.createdAt.localeCompare(second.note.createdAt));
  }, [notes, state]);
  const courses = useMemo(() => {
    const found = new Map(Object.entries(state?.courses ?? {}).map(([id, value]) => [id, { name: value.name, count: 0 }]));
    for (const item of items) { const entry = found.get(item.courseId) ?? { name: item.name, count: 0 }; entry.count++; found.set(item.courseId, entry); }
    return [...found].sort((first, second) => first[1].name.localeCompare(second[1].name));
  }, [items, state]);
  const shown = items.filter(item => (!course || item.courseId === course) && (!query.trim() || matchesStudyQuery(`${item.note.title} ${item.note.content} ${item.record?.itemName ?? ''} ${item.name}`, query)));

  return <Modal open={open} onClose={onClose} title={t('courseNotesTitle')} size="xl" className="max-w-3xl">
    <div className="space-y-3" data-course-notes>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={t('courseNotesCourse')} data-course-notes-course value={course} onChange={event => setCourse(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-subtle bg-surface p-2 text-sm">
          <option value="">{t('courseNotesAll')} · {number(items.length)}</option>
          {courses.map(([id, value]) => <option key={id} value={id}>{value.name} · {number(value.count)}</option>)}
        </select>
        <input type="search" dir="auto" data-course-notes-search value={query} onChange={event => setQuery(event.target.value)} placeholder={t('courseNotesSearch')} aria-label={t('courseNotesSearch')} className="min-w-0 flex-1 rounded-lg border border-subtle bg-surface p-2 text-sm" />
        <button type="button" className={button} disabled={busy || course.startsWith('slug:')} data-course-notes-sync onClick={() => void sync()}><RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} />{t(course ? 'courseNotesSyncOne' : 'courseNotesSync')}</button>
        <button type="button" className={button} disabled={!items.length} data-course-notes-log onClick={() => { onClose(); setViewMode('notes'); openNotesFolder(course ? courseFolder(state, course.replace(/^slug:/u, 'slug-')) : 'courses'); }}><FolderOpen className="size-4" />{t('courseNotesShowInLog')}</button>
      </div>
      <p className="text-xs leading-relaxed text-muted">{t('courseNotesNotice')}</p>
      {progress && <p role="status" className="text-xs text-muted">{t('courseNotesProgress', { done: number(progress.done), total: number(progress.total) })}</p>}
      {result && <p role="status" data-course-notes-result className="text-xs leading-relaxed">{t('courseNotesResult', { added: number(result.added), updated: number(result.updated), merged: number(result.merged), snapshots: number(result.snapshots) })}{result.snapshotsMissing > 0 && <> {t('courseNotesSnapshotsMissing', { count: number(result.snapshotsMissing) })}</>}{result.failedCourses > 0 && <> {t('courseNotesFailedCourses', { count: number(result.failedCourses) })}</>}</p>}
      {error && <div role="alert" data-course-notes-error className="flex flex-wrap items-center gap-2 text-xs leading-relaxed"><span className="min-w-0 flex-1">{t(error)}</span>{error === 'coursesSignInRequired' && <button type="button" className={button} onClick={() => { onClose(); openCoursera('https://www.coursera.org/?authMode=login'); }}><GraduationCap className="size-4" />{t('coursesOpenInBaglib')}</button>}</div>}
      {shown.length === 0 ? <p className="py-6 text-center text-sm text-muted" data-course-notes-empty>{t(items.length ? 'courseNotesNoMatch' : 'courseNotesEmpty')}</p>
        : <ul className="space-y-2">{shown.map(({ note, record, courseId, name, pictures }, index) => {
          const moment = record ? courseNoteMoment(record.start, record.end) : '';
          const heading = index === 0 || shown[index - 1].courseId !== courseId;
          return <React.Fragment key={note.id}>
            {heading && <li className="pt-2"><h3 dir="auto" className="text-sm font-bold break-words">{name}</h3></li>}
            <li data-course-note={note.id} className="space-y-2 rounded-xl border border-subtle bg-surface p-3">
              {record && <p className="text-xs text-muted"><span dir="auto">{record.itemName}</span>{moment && <> · <bdi dir="ltr">{moment}</bdi></>}</p>}
              {pictures.length > 0 && <div className="[&_img]:max-h-56 [&_img]:w-auto"><NotePictureView picture={{ ...pictures[0], caption: '' }} /></div>}
              <p dir="auto" className="whitespace-pre-line break-words text-sm leading-loose">{ownWords(note.content) || note.title}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} data-course-note-open {...linkHandlers(`note:${note.id}`, { onBeforeOpen: onClose })}><NotebookPen className="size-4" />{t('courseNotesOpen')}</button>
                {record && <button type="button" className={button} data-course-note-moment onClick={() => { onClose(); openCoursera(record.url); }}><PlayCircle className="size-4" />{t('courseNotesGoToMoment')}</button>}
              </div>
            </li>
          </React.Fragment>;
        })}</ul>}
    </div>
  </Modal>;
}
