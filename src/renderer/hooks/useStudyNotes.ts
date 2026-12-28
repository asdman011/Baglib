'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudyNote } from '../../shared/study-notes';
import { studyNoteHeading } from '../../shared/study-notes';
import type { KnowledgeItemDTO, KnowledgeType } from '../../shared/types/knowledge';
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

/** A change that came while the notes were being read, put on what was read; not when the reading is newer. */
export function changeSavedNotes(read: StudyNote[], change: StudyNotesChangePayload): StudyNote[] {
  if (change.action === 'remove') return read.filter((item) => item.id !== change.id);
  const older = (read.find((item) => item.id === change.note.id)?.revision ?? 0) <= (change.note.revision ?? 0);
  return older ? upsertSavedStudyNote(read, change.note) : read;
}

export function changeKnowledgeRows(read: KnowledgeItemDTO[], change: StudyNotesChangePayload): KnowledgeItemDTO[] {
  if (change.action === 'remove') return read.filter((item) => item.id !== change.id);
  const older = (read.find((item) => item.id === change.note.id)?.revision ?? 0) <= (change.note.revision ?? 0);
  return older ? syncKnowledgeRowForNote(read, change.note) : read;
}

/**
 * The notes, from the two places they are read from. Only what was read is a note here (KEY-913): stand-ins made from the
 * notes of the books, with a guessed title, no tags and no revision, were opened and saved over the real ones.
 */
export function mergeStudyNotes(saved: readonly StudyNote[], knowledge: readonly KnowledgeItemDTO[]): StudyNote[] {
  const all = new Map<string, StudyNote>();
  for (const item of knowledge) {
    if (!STUDY_NOTE_KNOWLEDGE_TYPES.includes(item.knowledgeType) || typeof item.noteContent !== 'string') continue;
    const sourceRef = shownPlace(item.location);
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
      kind: item.knowledgeType,
      sourceRef,
      ...(sourceRef !== item.location ? { commentRef: item.location } : {}),
    });
  }
  for (const note of saved) {
    const row = all.get(note.id);
    if (!row) { all.set(note.id, note); continue; }
    const place = { kind: row.kind, sourceRef: row.sourceRef, commentRef: row.commentRef, knowledgeId: row.knowledgeId };
    const ahead = (row.revision ?? 0) - (note.revision ?? 0);
    // When only one of the two could be read again, the words, the tags and the revision still come from the same one.
    all.set(note.id, ahead < 0 ? { ...note, ...place }
      : { ...note, ...place, content: row.content, tags: row.tags, updatedAt: row.updatedAt, ...(ahead > 0 && note.revision !== undefined ? { title: row.title, revision: row.revision } : {}) });
  }
  return [...all.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** `enabled: false` waits to read the notes until a caller needs them (KEY-740: Today's notepad reads them when used). */
export function useStudyNotes({ enabled = true }: { enabled?: boolean } = {}) {
  const [saved, setSaved] = useState<StudyNote[]>([]);
  const [knowledge, setKnowledge] = useState<KnowledgeItemDTO[]>([]);
  const [failedSources, setFailedSources] = useState<('notes' | 'knowledge')[]>([]);
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const invalidate = useCallback(() => { generation.current++; }, []);
  /** The notes were read once: until then a note that is missing here may well exist (KEY-913). */
  const [ready, setReady] = useState(false);
  /** What was saved or removed while the notes are being read: that reading may be older than it. */
  const meanwhile = useRef<StudyNotesChangePayload[] | null>(null);
  const [places, setPlaces] = useState(0);

  const upsertNote = useCallback((note: StudyNote) => {
    meanwhile.current?.push({ action: 'save', note });
    setSaved((prev) => upsertSavedStudyNote(prev, note));
    setKnowledge((prev) => syncKnowledgeRowForNote(prev, note));
  }, []);

  const removeNote = useCallback((id: string) => {
    meanwhile.current?.push({ action: 'remove', id });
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
    meanwhile.current = [];
    setLoading(true);
    const [personal, existing] = await Promise.allSettled([
      Promise.resolve().then(() => window.electronAPI?.studyNotes?.list() ?? []),
      Promise.resolve().then(() => window.electronAPI?.knowledge?.getAll?.(STUDY_NOTE_KNOWLEDGE_TYPES) ?? []),
    ]);
    if (current !== generation.current) return;
    const failures: ('notes' | 'knowledge')[] = [];
    const changes = meanwhile.current ?? [];
    meanwhile.current = null;
    if (personal.status === 'fulfilled') setSaved(changes.reduce(changeSavedNotes, personal.value));
    else failures.push('notes');
    if (existing.status === 'fulfilled') setKnowledge(changes.reduce(changeKnowledgeRows, Array.isArray(existing.value) ? existing.value : []));
    else failures.push('knowledge');
    setFailedSources(failures);
    setLoading(false);
    setReady(true);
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

  const notes = useMemo(() => mergeStudyNotes(saved, knowledge),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `places` says that more places are known
    [saved, knowledge, places]);

  return { notes, refresh, upsertNote, removeNote, error: failedSources.length > 0, failedSources, loading, ready };
}
