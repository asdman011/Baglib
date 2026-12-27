'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudyNote } from '../../shared/study-notes';
import { studyNoteHeading } from '../../shared/study-notes';
import type { KnowledgeItemDTO, KnowledgeType } from '../../shared/types/knowledge';
import { useBookNotes } from '../components/context/WorkspaceContext';
import { readHadithPlaces, shownPlace } from '../libs/hadith-places';

export const STUDY_NOTE_KNOWLEDGE_TYPES: readonly KnowledgeType[] = [
  'note',
  'study_note',
  'reading_reflection',
] as const;

export type StudyNotesChangePayload =
  | { action: 'save'; note: StudyNote }
  | { action: 'remove'; id: string };

export function isStudyNotePayload(value: unknown): value is StudyNote {
  return Boolean(
    value &&
    typeof value === 'object' &&
    typeof (value as StudyNote).id === 'string' &&
    typeof (value as StudyNote).content === 'string' &&
    typeof (value as StudyNote).updatedAt === 'string'
  );
}

/** Pure helper: upserts a saved StudyNote into the `saved` list in place. */
export function upsertSavedStudyNote(prev: readonly StudyNote[], note: StudyNote): StudyNote[] {
  const idx = prev.findIndex((item) => item.id === note.id);
  if (idx < 0) return [note, ...prev];
  const next = [...prev];
  next[idx] = { ...prev[idx], ...note };
  return next;
}

/** Pure helper: updates matching canonical knowledge row in place when a note is saved, preserving `kind`/`location`. */
export function syncKnowledgeRowForNote(prev: readonly KnowledgeItemDTO[], note: StudyNote): KnowledgeItemDTO[] {
  const idx = prev.findIndex((item) => item.id === note.id);
  if (idx < 0) return prev as KnowledgeItemDTO[];
  const existing = prev[idx];
  const nextTags = Array.isArray(note.tags)
    ? note.tags.map((name) => {
        const matched = existing.tags?.find((tag) => tag.name === name);
        return matched ?? { id: name, name };
      })
    : existing.tags;
  const next = [...prev];
  next[idx] = {
    ...existing,
    title: note.title,
    noteContent: note.content,
    workId: note.workId ?? existing.workId,
    revision: note.revision ?? existing.revision,
    updatedAt: note.updatedAt,
    tags: nextTags,
  };
  return next;
}

/** `enabled: false` waits to read the notes until a caller needs them (KEY-740: Today's notepad reads them when used). */
export function useStudyNotes({ enabled = true }: { enabled?: boolean } = {}) {
  const bookNotes = useBookNotes();
  const [saved, setSaved] = useState<StudyNote[]>([]);
  const [knowledge, setKnowledge] = useState<KnowledgeItemDTO[]>([]);
  const [failedSources, setFailedSources] = useState<('notes' | 'knowledge')[]>([]);
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const invalidate = useCallback(() => { generation.current++; }, []);
  const [loadedKnowledge, setLoadedKnowledge] = useState(false);
  const [places, setPlaces] = useState(0);

  const upsertNote = useCallback((note: StudyNote) => {
    setSaved((prev) => upsertSavedStudyNote(prev, note));
    setKnowledge((prev) => syncKnowledgeRowForNote(prev, note));
  }, []);

  const removeNote = useCallback((id: string) => {
    setSaved((prev) => {
      const next = prev.filter((item) => item.id !== id);
      return next.length === prev.length ? prev : next;
    });
    setKnowledge((prev) => {
      const next = prev.filter((item) => item.id !== id);
      return next.length === prev.length ? prev : next;
    });
  }, []);

  const refresh = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true);
    const [personal, existing] = await Promise.allSettled([
      Promise.resolve().then(() => window.electronAPI?.studyNotes?.list() ?? []),
      Promise.resolve().then(() => window.electronAPI?.knowledge?.getAll?.(STUDY_NOTE_KNOWLEDGE_TYPES) ?? []),
    ]);
    if (current !== generation.current) return;
    const failures: ('notes' | 'knowledge')[] = [];
    if (personal.status === 'fulfilled') setSaved(personal.value);
    else failures.push('notes');
    if (existing.status === 'fulfilled') {
      setKnowledge(Array.isArray(existing.value) ? existing.value : []);
      setLoadedKnowledge(Boolean(window.electronAPI?.knowledge?.getAll));
    } else failures.push('knowledge');
    setFailedSources(failures);
    setLoading(false);
  }, []);

  // Which hadiths the comments are on is read after the list is shown, and once for each.
  useEffect(() => {
    let alive = true;
    void readHadithPlaces(knowledge.map(item => item.location)).then(more => { if (alive && more) setPlaces(value => value + 1); });
    return () => { alive = false; };
  }, [knowledge]);

  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => void refresh(), 0);
    const handlePayload = (payload?: unknown) => {
      if (payload && typeof payload === 'object') {
        const change = payload as Partial<StudyNotesChangePayload>;
        if (change.action === 'save' && isStudyNotePayload(change.note)) {
          upsertNote(change.note);
          return;
        }
        if (change.action === 'remove' && typeof change.id === 'string') {
          removeNote(change.id);
          return;
        }
      }
      void refresh();
    };
    const unsubscribe = window.electronAPI?.studyNotes?.onChanged((payload) => handlePayload(payload));
    const update = (event: Event) => handlePayload((event as CustomEvent)?.detail);
    window.addEventListener('baglib:notes-changed', update);
    return () => {
      invalidate();
      clearTimeout(timer);
      unsubscribe?.();
      window.removeEventListener('baglib:notes-changed', update);
    };
  }, [refresh, invalidate, enabled, upsertNote, removeNote]);

  const notes = useMemo(() => {
    const all = new Map<string, StudyNote>();
    if (!loadedKnowledge) {
      for (const note of bookNotes) {
        all.set(note.id, {
          id: note.id,
          title: studyNoteHeading(note.content),
          content: note.content,
          aliases: [],
          tags: [],
          workId: note.bookId,
          createdAt: note.createdAt,
          updatedAt: note.createdAt,
        });
      }
    }
    for (const item of knowledge) {
      if (['note', 'study_note', 'reading_reflection'].includes(item.knowledgeType) && typeof item.noteContent === 'string') {
        all.set(item.id, {
          id: item.id,
          knowledgeId: item.id,
          revision: item.revision,
          title: item.title || studyNoteHeading(item.noteContent),
          content: item.noteContent,
          aliases: [],
          tags: item.tags?.map((tag) => tag.name) || [],
          workId: item.workId || undefined,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
        });
      }
    }
    for (const item of knowledge) {
      const note = all.get(item.id);
      if (note) {
        note.kind = item.knowledgeType;
        note.sourceRef = shownPlace(item.location);
        if (note.sourceRef !== item.location) note.commentRef = item.location;
      }
    }
    for (const note of saved) {
      const canonical = all.get(note.id);
      all.set(
        note.id,
        canonical
          ? {
              ...note,
              kind: canonical.kind,
              sourceRef: canonical.sourceRef,
              commentRef: canonical.commentRef,
              knowledgeId: canonical.knowledgeId,
              content: canonical.content,
              tags: canonical.tags,
              updatedAt: canonical.updatedAt,
            }
          : note
      );
    }
    return [...all.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `places` says that more places are known
  }, [bookNotes, saved, knowledge, loadedKnowledge, places]);

  return { notes, refresh, upsertNote, removeNote, error: failedSources.length > 0, failedSources, loading };
}
