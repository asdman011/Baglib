'use client';

import { useEffect, useRef, useState } from 'react';
import type { StudyNote } from '../../shared/study-notes';
import { NOTE_DRAFT_PREFIX, NoteKeeper, usefulDraft, type NoteDraft, type NoteKeeperInput, type NoteKeeperState } from '../libs/note-keeper';
import { registerCloseGuard } from '../utils/close-guard';

interface Options {
  value: () => NoteKeeperInput;
  dirty: boolean;
  onSaved: (note: { id: string; revision?: number }) => void;
  onClean: () => void;
  /** Put this text in the editor: a draft, or what another window wrote. */
  onShow: (value: NoteKeeperInput) => void;
}

/**
 * Keeps the note that is open (KEY-505). A new note gets the id it will have (`freshId`, KEY-819), so that it is kept like any
 * other from its first pause on. The component is mounted once per note.
 */
export function useNoteKeeper(note: StudyNote | null, options: Options, freshId?: string) {
  const optionsRef = useRef(options);
  useEffect(() => { optionsRef.current = options; });
  const noteRef = useRef(note);
  const [state, setState] = useState<NoteKeeperState>('saved');
  const stateRef = useRef<NoteKeeperState>('saved');
  const [draft, setDraft] = useState<NoteDraft | null>(null);
  const id = note?.id;
  const own = id ?? freshId;
  const [keeper] = useState(() => own ? new NoteKeeper(own, note?.revision, {
    save: input => window.electronAPI.studyNotes.save({ ...input, workId: input.workId || undefined }),
    writeDraft: (key, value) => Promise.resolve(value ? window.electronAPI?.settings?.set(key, value) : window.electronAPI?.settings?.delete?.(key)),
    onState: next => { stateRef.current = next; setState(next); if (next === 'saved') optionsRef.current.onClean(); },
    onSaved: saved => optionsRef.current.onSaved(saved),
  }, id ? 8_000 : 1_200) : null);

  // What a crash or a refused save left behind.
  const [opened] = useState(id);
  useEffect(() => {
    if (!id || !opened) return;
    let alive = true;
    void window.electronAPI?.settings?.get(NOTE_DRAFT_PREFIX + id).then(value => {
      const current = noteRef.current;
      if (alive && current) setDraft(usefulDraft(value, current));
    }, () => undefined);
    return () => { alive = false; };
  }, [id, opened]);

  // Another window saved this note: an untouched editor shows the new text; a touched one finds out when it saves.
  const revision = note?.revision;
  useEffect(() => {
    noteRef.current = note;
    if (!keeper || !note || revision === undefined || keeper.revision === undefined || revision <= keeper.revision) return;
    if (keeper.dirty || optionsRef.current.dirty) return;
    keeper.follow(revision);
    optionsRef.current.onShow({ title: note.title, content: note.content, tags: note.tags, aliases: note.aliases, workId: note.workId ?? '' });
  }, [keeper, note, revision]);

  useEffect(() => {
    if (!keeper) return;
    const now = () => { void keeper.flush(); };
    const hidden = () => { if (document.visibilityState === 'hidden') now(); };
    window.addEventListener('blur', now);
    document.addEventListener('visibilitychange', hidden);
    // A draft is kept in any case, so closing never waits for an answer.
    const guard = registerCloseGuard(async () => { await keeper.flush(); return true; });
    return () => { window.removeEventListener('blur', now); document.removeEventListener('visibilitychange', hidden); guard(); };
  }, [keeper]);

  // Leaving: the block editor hands over its last words first (released), the plain editor has none to wait for.
  const leftRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finish = () => {
    if (!keeper) return;
    const current = optionsRef.current;
    if (leftRef.current) { clearTimeout(leftRef.current); leftRef.current = null; }
    if (keeper.dirty) keeper.change(current.value());
    void keeper.close();
  };
  const finishRef = useRef(finish);
  useEffect(() => { finishRef.current = finish; });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    if (leftRef.current) { clearTimeout(leftRef.current); leftRef.current = null; }
    return () => { mounted.current = false; leftRef.current = setTimeout(() => finishRef.current(), 1500); };
  }, [keeper]);

  return {
    state: () => keeper ? stateRef.current === state ? state : stateRef.current : 'saved' as NoteKeeperState,
    draft,
    change: (value: NoteKeeperInput) => keeper?.change(value),
    flush: async () => keeper ? keeper.flush() : true,
    /** The editor gave the note back; if the pane is gone too, that was the last of it. */
    released: () => { if (!mounted.current) finishRef.current(); },
    useDraft: () => {
      if (!draft || !keeper) return;
      optionsRef.current.onShow({ title: draft.title, content: draft.content, tags: draft.tags ?? [], aliases: draft.aliases ?? [], workId: draft.workId ?? '' });
      setDraft(null);
    },
    dropDraft: async () => { setDraft(null); if (id) await window.electronAPI?.settings?.delete?.(NOTE_DRAFT_PREFIX + id).catch(() => undefined); },
    keepMine: async () => keeper ? keeper.flush(true) : true,
    takeOther: async () => {
      if (!keeper) return;
      const other = (await window.electronAPI.studyNotes.list()).find((item: StudyNote) => item.id === keeper.id) as StudyNote | undefined;
      if (!other) return;
      await keeper.forget(other.revision);
      optionsRef.current.onShow({ title: other.title, content: other.content, tags: other.tags, aliases: other.aliases, workId: other.workId ?? '' });
      optionsRef.current.onClean();
    },
  };
}
