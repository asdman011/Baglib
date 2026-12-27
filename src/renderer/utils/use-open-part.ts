'use client';
// KEY-857: opens the material of a pathway step at the place the step asks for, and remembers which step it was opened from.

import { useCallback } from 'react';
import { useWorkspace } from '../components/context/WorkspaceContext';
import { requestRevisionIntent } from '../libs/revision-intent';
import { openLecture } from './lecture-navigation';
import { navigateStudyReference, openStudyNote } from './study-navigation';
import { isLectureFormat } from '../../shared/lectures';
import { isOnlineLecture } from '../../shared/online-lectures';
import { parseBookTarget } from '../../shared/study-notes';
import { courseOfReference, deckOfReference, partFinished, sourceOfReference, type StepPart } from '../../shared/step-parts';
import type { CoursesAPI } from '../../shared/courses';

/** The step a source was opened from, for a source that is in two steps. */
const openedFrom = new Map<string, string>();
export const STEP_OPENED_EVENT = 'baglib:step-opened';
/** A step moved on or was ticked: pages that show steps read them again. */
export const STEPS_CHANGED_EVENT = 'baglib:steps-changed';
export const stepOpenedFrom = (reference: string): string | undefined => openedFrom.get(sourceOfReference(reference));
export function rememberStep(reference: string, stepId: string): void {
  openedFrom.set(sourceOfReference(reference), stepId);
  window.dispatchEvent(new CustomEvent(STEP_OPENED_EVENT));
}

export function useOpenPart(): (part: Pick<StepPart, 'reference' | 'unit' | 'start' | 'end' | 'reached' | 'done'>, stepId?: string) => Promise<void> {
  const { books, openBookForReading, setViewMode } = useWorkspace();
  return useCallback(async (part, stepId) => {
    if (stepId) rememberStep(part.reference, stepId);
    const deck = deckOfReference(part.reference);
    if (deck) { setViewMode('cards'); requestRevisionIntent({ kind: 'review', deckId: deck }); return; }
    const course = courseOfReference(part.reference);
    if (course) {
      const courses = window.electronAPI?.courses as CoursesAPI | undefined, found = (await courses?.snapshot())?.courses.find(row => row.id === course);
      setViewMode('coursera');
      const url = found?.next?.url ?? found?.url;
      if (url) await courses?.viewOpen(url).catch(() => undefined);
      return;
    }
    // Begun already: go on from the furthest place. Finished, or not begun: from the start of the part.
    const place = part.reached !== null && !partFinished(part) ? part.reached : part.start;
    const id = part.reference.startsWith('book:') ? parseBookTarget(part.reference)?.id : undefined, book = id ? books.find(row => row.id === id) : undefined;
    if (book && (part.unit === 'seconds' || isOnlineLecture(book) || book.workType === 'lecture' && book.filePath && isLectureFormat(book.digitalFormat))) {
      openLecture({ id: book.id, seconds: part.unit === 'seconds' ? place ?? 0 : null });
      setViewMode('lectures');
      return;
    }
    const target = part.unit === 'pages' && id && place ? `book:${id}#p=${place}` : part.reference;
    await navigateStudyReference(target, books, openBookForReading, (note, anchor) => openStudyNote({ id: note, anchor }));
  }, [books, openBookForReading, setViewMode]);
}
