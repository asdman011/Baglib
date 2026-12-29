import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NOTE_FOLDERS_SETTING, NO_NOTE_FOLDERS, addNoteFolder, fileNote, notesFiling, placeFolder, readNoteFolders, removeNoteFolder, renameNoteFolder, restoreNoteFolder, type NoteFoldersState } from '../../shared/notes-filing';
import type { CourseNotesState } from '../../shared/course-notes';
import type { CoursesAPI } from '../../shared/courses';

const CHANGED = 'baglib:note-folders-changed';

/** The user's own note folders and the folders of courses (KEY-511). */
export function useNoteFolders(notes: { id: string; content: string }[]) {
  const [mine, setMine] = useState<NoteFoldersState>(NO_NOTE_FOLDERS);
  const [courses, setCourses] = useState<CourseNotesState | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const own = useRef<symbol>(Symbol('folders'));

  const read = useCallback(async () => {
    const saved = await window.electronAPI?.settings?.get?.(NOTE_FOLDERS_SETTING);
    return readNoteFolders(saved);
  }, []);
  useEffect(() => {
    let alive = true;
    const load = () => void read().then(state => { if (alive) { setMine(state); setReady(true); } }).catch(() => {});
    const changed = (event: Event) => { if ((event as CustomEvent).detail !== own.current) load(); };
    load();
    window.addEventListener(CHANGED, changed);
    return () => { alive = false; window.removeEventListener(CHANGED, changed); };
  }, [read]);
  useEffect(() => {
    let alive = true;
    const api = window.electronAPI?.courses as CoursesAPI | undefined;
    void api?.notes?.()?.then(state => { if (alive) setCourses(state); }).catch(() => {});
    return () => { alive = false; };
  }, [notes]);

  // What is saved is read again before each change, so another tab's change is not lost.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const change = useCallback((apply: (state: NoteFoldersState) => NoteFoldersState) => {
    const run = queue.current.then(async () => {
      const next = apply(await read());
      if (!await window.electronAPI.settings.set(NOTE_FOLDERS_SETTING, next)) throw new Error('not-saved');
      setMine(next); setFailed(false);
      window.dispatchEvent(new CustomEvent(CHANGED, { detail: own.current }));
      return true;
    }).catch(() => { setFailed(true); return false; });
    queue.current = run;
    return run;
  }, [read]);

  const filing = useMemo(() => notesFiling(notes, mine, courses), [notes, mine, courses]);
  return {
    mine, filing, ready, failed, courses,
    create: (name: string, parent: string | null) => { const id = crypto.randomUUID(); void change(state => addNoteFolder(state, id, name, parent)); return id; },
    rename: (id: string, name: string) => change(state => renameNoteFolder(state, id, name)),
    /** Gives back what puts the folder in its place again, or null when it could not be removed. */
    remove: async (id: string): Promise<(() => Promise<unknown>) | null> => {
      let before: NoteFoldersState | null = null;
      const removed = await change(state => { before = state; return removeNoteFolder(state, id); });
      return removed && before ? () => change(state => restoreNoteFolder(state, before!, id)) : null;
    },
    /** KEY-819: a folder gets another place among those beside it. */
    place: (parent: string, shown: readonly string[], path: string, next: string | null) => change(state => placeFolder(state, parent, shown, path, next)),
    file: (note: string, folder: string, filed: boolean) => change(state => fileNote(state, note, folder, filed)),
  };
}
