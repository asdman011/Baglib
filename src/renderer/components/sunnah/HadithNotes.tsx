'use client';

import React, { useEffect, useState } from 'react';
import { NotebookPen } from 'lucide-react';
import type { SunnahTranslate } from './SunnahChapterView';
import type { TranslationKey } from '../../translations';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { moveHadithReflections, oldReflection } from '../../libs/hadith-reflections';
import { passageOf } from '../../libs/source-facts';
import { commentaryKindOf, type CommentaryKind } from '../../../shared/personal-commentary';
import { noteSource } from '../../../shared/note-source';
import { notesForTarget } from '../../../shared/note-targets';
import { studyNoteExcerpt } from '../../../shared/study-notes';
import { openPassageComment, openPassageNote, passageNote } from '../actions/passage-actions';

const KIND_LABELS: Record<CommentaryKind, TranslationKey> = { reflection: 'commentaryReflection', question: 'commentaryQuestion', research: 'commentaryResearch', 'cross-reference': 'commentaryCrossReference', insight: 'commentaryInsight', academic: 'commentaryAcademic' };
/** The kinds that are offered at once; the box has the others. */
const OFFERED: readonly CommentaryKind[] = ['reflection', 'question', 'academic'];

/**
 * SUN-02: the one place for the user's own words on a hadith. Everything written on it stands here, whatever way it was
 * written: notes, comments, reflections. Pressing one goes on writing in it, in the note box.
 */
export function HadithNotes({ target, hadithId, label, t }: { target: string; hadithId: string; label: string; t: SunnahTranslate }) {
  const { notes, ready } = useStudyNotes();
  const mine = notesForTarget(notes.filter(note => !note.tags.includes('bookmark')), target);
  // Words of an earlier BagLib that could not be brought into the library are still shown.
  const [waiting, setWaiting] = useState('');
  useEffect(() => {
    let alive = true;
    void moveHadithReflections().then(() => { if (alive) setWaiting(oldReflection(hadithId).trim()); });
    return () => { alive = false; };
  }, [hadithId]);
  const date = (value: string) => { try { return new Intl.DateTimeFormat(document.documentElement.lang === 'en' ? 'en-GB' : 'ar-EG', { dateStyle: 'medium' }).format(new Date(value)); } catch { return ''; } };
  const words = (content: string) => studyNoteExcerpt(noteSource(content, passageOf(target))?.body ?? content.replace(/^(?:\s*!?\[\[[^\]]*\]\])+/u, ''), 400);

  return <section data-hadith-notes aria-label={t('sunnahMyNotes')} className="font-sans text-sm">
    <h3 className="text-base font-semibold text-main">{t('sunnahMyNotes')}</h3>
    <button type="button" data-hadith-note-new onClick={() => passageNote(target, label)} className="mt-2 inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 font-semibold text-primary-contrast"><NotebookPen size={16} aria-hidden="true" />{t('quranTakeNote')}</button>
    <div role="group" aria-label={t('sunnahNoteKind')} className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
      <span aria-hidden="true">{t('sunnahNoteKind')}</span>
      {OFFERED.map(kind => <button key={kind} type="button" data-hadith-note-kind={kind} onClick={() => openPassageComment(target, target, label, false, '', kind)} className="cursor-pointer rounded-full border border-subtle px-2.5 py-1 leading-relaxed hover:bg-canvas hover:text-main">{t(KIND_LABELS[kind])}</button>)}
    </div>
    {waiting && <p dir="auto" data-hadith-note-waiting className="mt-3 whitespace-pre-wrap rounded-lg border border-subtle p-3 leading-loose">{waiting}</p>}
    {ready && !mine.length && !waiting && <p data-hadith-notes-none className="mt-4 leading-relaxed text-muted">{t('sunnahMyNotesNone')}</p>}
    {mine.length > 0 && <ul className="mt-3 divide-y divide-subtle border-y border-subtle">{mine.map(note => {
      const kind = commentaryKindOf(note.sourceRef);
      return <li key={note.id}><button type="button" data-hadith-note={note.id} onClick={() => openPassageNote(target, label, note.id)} className="block w-full cursor-pointer rounded-lg px-2 py-2.5 text-start hover:bg-canvas">
        <span dir="auto" className="line-clamp-4 whitespace-pre-wrap leading-loose text-main">{words(note.content) || note.title}</span>
        <span className="mt-0.5 block text-xs text-muted">{kind && <>{t(KIND_LABELS[kind])} · </>}{date(note.updatedAt)}</span>
      </button></li>;
    })}</ul>}
  </section>;
}
