'use client';

import { useEffect, useState } from 'react';
import { commentaryTarget, noteTargets } from '../../../shared/note-targets';
import { wordInRange, type WordRef } from '../../../shared/passage-highlights';
import { parseQuranTarget, savedAyahNote, studyNoteExcerpt } from '../../../shared/study-notes';

/** A note or a comment as it stands on an ayah, some ayahs or one word. */
export interface QuranNoteMark { key: string; id: string; kind: 'note' | 'comment'; surah: number; from: number; to: number; /** From this word … */ word?: number; /** … to this one, of the ayah `to`; without it, one word. */ lastWord?: number; start: string; updatedAt: string }
interface Kept { id: string; title?: string; content: string; sourceRef?: string; tags: string[]; updatedAt: string }

/** The first words of what was written, without the link the note begins with. */
export const noteStart = (note: Pick<Kept, 'title' | 'content'>, most = 160) => studyNoteExcerpt(note.content.replace(/^(?:\s*!?\[\[[^\]]*\]\])+/u, ''), most) || note.title || '';

/** Is this word one of those a note is about? A note on a whole ayah marks none. */
export const wordNoted = (note: Pick<QuranNoteMark, 'surah' | 'from' | 'to' | 'word' | 'lastWord'>, word: WordRef): boolean =>
  !!note.word && note.surah === word.surah && wordInRange(word, { start: { surah: note.surah, ayah: note.from, word: note.word }, end: { surah: note.surah, ayah: note.to, word: note.lastWord ?? note.word } });

export function quranNoteMarks(notes: readonly Kept[]): QuranNoteMark[] {
  return notes.flatMap(note => {
    if (savedAyahNote(note.content) && note.tags.length === 1 && note.tags[0] === 'bookmark') return [];
    const kind = commentaryTarget(note.sourceRef) ? 'comment' as const : 'note' as const;
    return noteTargets(note).flatMap(target => {
      const place = parseQuranTarget(target);
      return place ? [{ key: `${note.id}|${target}`, id: note.id, kind, surah: place.surah, from: place.from, to: place.to, word: place.word, lastWord: place.lastWord, start: noteStart(note), updatedAt: note.updatedAt }] : [];
    });
  }).sort((a, b) => a.surah - b.surah || a.from - b.from || (a.word ?? 0) - (b.word ?? 0) || a.updatedAt.localeCompare(b.updatedAt));
}

/** Every note and comment on the Quran, kept in step with the notes log. */
export function useQuranNotes(): QuranNoteMark[] {
  const [marks, setMarks] = useState<QuranNoteMark[]>([]);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const api = window.electronAPI;
      if (!api?.studyNotes) return;
      const [notes, knowledge] = await Promise.all([api.studyNotes.list().catch(() => []), Promise.resolve(api.knowledge?.getAll?.(['note', 'study_note', 'reading_reflection']) ?? []).catch(() => [])]);
      if (!alive) return;
      const places = new Map((Array.isArray(knowledge) ? knowledge : []).map(item => [item.id, item]));
      const known = new Set(notes.map(note => note.id));
      setMarks(quranNoteMarks([
        ...notes.map(note => ({ ...note, sourceRef: note.sourceRef ?? places.get(note.id)?.location })),
        ...[...places.values()].filter(item => !known.has(item.id) && typeof item.noteContent === 'string').map(item => ({ id: item.id, title: item.title, content: item.noteContent as string, sourceRef: item.location, tags: item.tags?.map((tag: { name: string }) => tag.name) ?? [], updatedAt: item.updatedAt })),
      ]));
    };
    const update = () => void load();
    update();
    window.addEventListener('baglib:notes-changed', update);
    const unsubscribe = window.electronAPI?.studyNotes?.onChanged?.(update);
    return () => { alive = false; window.removeEventListener('baglib:notes-changed', update); unsubscribe?.(); };
  }, []);
  return marks;
}
