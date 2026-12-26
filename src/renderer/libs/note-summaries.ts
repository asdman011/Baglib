import type { ResearchEditorBridge } from '../../shared/research-editor';
import { readableNote } from '../../shared/note-source';
import { studyNoteLines } from '../../shared/study-notes';

/** What the block editor shows of other notes: their words as they are read, never the signs they are kept with (KEY-836). */
export function noteSummaries(cite: (target: string, label: string) => string, open: (id: string) => unknown): NonNullable<ResearchEditorBridge['notes']> {
  const read = (content: string) => studyNoteLines(readableNote(content, cite)).join('\n');
  return {
    list: async () => (await window.electronAPI.studyNotes.list()).map(note => ({ id: note.id, title: note.title, content: read(note.content) })),
    get: async id => {
      const note = (await window.electronAPI.studyNotes.list()).find(item => item.id === id);
      return note ? { id: note.id, title: note.title, content: read(note.content) } : null;
    },
    open: async id => { await open(id); },
    subscribe: listener => {
      window.addEventListener('baglib:notes-changed', listener);
      return () => window.removeEventListener('baglib:notes-changed', listener);
    },
  };
}
