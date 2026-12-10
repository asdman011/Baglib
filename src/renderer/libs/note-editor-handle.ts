export interface StudyNoteEditorHandle {
  insert: (prefix: string, suffix?: string, options?: { spaced?: boolean }) => void;
  focus: () => void;
}
