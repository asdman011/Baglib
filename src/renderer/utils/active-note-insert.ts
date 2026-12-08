/**
 * BagLib — Open-note insertion registry (KEY-581)
 *
 * Tracks active note editors (Notes tab NoteEditorPane, CompanionNotePane,
 * QuickNoteScratchpad) so global search results can offer "Insert into open note"
 * from both the in-app modal and the standalone search window.
 */

export interface ActiveNoteInserter {
  id: string;
  title?: string;
  insert: (text: string) => void | Promise<void>;
}

const stack: ActiveNoteInserter[] = [];
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      /* ignore */
    }
  }
}

export function registerActiveNoteInserter(entry: ActiveNoteInserter): () => void {
  const idx = stack.findIndex(item => item.id === entry.id);
  if (idx !== -1) stack.splice(idx, 1);
  stack.push(entry);
  notify();

  return () => {
    const removeIdx = stack.findIndex(item => item.id === entry.id);
    if (removeIdx !== -1) {
      stack.splice(removeIdx, 1);
      notify();
    }
  };
}

export function getActiveNoteInfo(): { open: boolean; title?: string } {
  const top = stack.at(-1);
  return top ? { open: true, title: top.title } : { open: false };
}

export function hasActiveNoteInserter(): boolean {
  return stack.length > 0;
}

export async function insertIntoActiveNote(text: string): Promise<boolean> {
  const top = stack.at(-1);
  if (!top || !text) return false;
  await top.insert(text);
  return true;
}

export function onActiveNoteChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
