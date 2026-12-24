const SIDE_NOTE_DRAFT = 'companion.draft.v1';
/** The side note is gone; what was written in it and never saved becomes a note, once. */
export async function keepSideNoteDraft(): Promise<void> {
  try {
    const draft = await window.electronAPI?.settings?.get(SIDE_NOTE_DRAFT) as { title?: string; content?: string; workId?: string } | null | undefined;
    const content = draft?.content?.trim();
    if (!content) return;
    await window.electronAPI.studyNotes.save({ title: draft?.title?.trim() || content.split('\n')[0].slice(0, 80), content, aliases: [], tags: [], workId: draft?.workId || undefined });
    await window.electronAPI.settings.set(SIDE_NOTE_DRAFT, null);
    window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
  } catch { /* tried again at the next start */ }
}
