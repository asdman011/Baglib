'use client';

import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { studyNoteExcerpt, studyNoteHeading, type StudyNote } from '../../../shared/study-notes';
import { normalizeArabicText } from '../../../shared/utils/text-normalizer';
import { SEND_TO_MANUSCRIPT_EVENT, payloadNoteText, type SendToManuscriptPayload } from '../../../shared/manuscript-transfer';
import { Modal } from '../ui/Modal';

const LAST_NOTE_KEY = 'baglib:last-note-id';
const lastNote = () => { try { return localStorage.getItem(LAST_NOTE_KEY); } catch { return null; } };
const plain = (text: string) => normalizeArabicText(text).toLowerCase();

/** KEY-836: an ayah, a hadith, verses or a quotation put at the end of a note, with a link back to where it is from. */
function SendToNote({ payload, onDone, onFailed }: { payload: SendToManuscriptPayload; onDone: (title: string) => void; onFailed: () => void }) {
  const { t } = useThemeLanguage();
  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void window.electronAPI.studyNotes.list().then(list => {
      if (!live) return;
      const last = lastNote();
      setNotes([...list].sort((a, b) => Number(b.id === last) - Number(a.id === last) || b.updatedAt.localeCompare(a.updatedAt)));
    }).catch(onFailed);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const name = (note: StudyNote) => note.title.trim() || studyNoteHeading(note.content) || studyNoteExcerpt(note.content, 60);
  const add = async (note: StudyNote | null) => {
    if (busy) return;
    setBusy(true);
    try {
      const text = payloadNoteText(payload), label = payload.props.label ?? '';
      // Read again: the note may have been changed since the list was read.
      const now = note && (await window.electronAPI.studyNotes.list()).find(item => item.id === note.id);
      const saved = await window.electronAPI.studyNotes.save(now
        ? { id: now.id, title: now.title, content: `${now.content.trimEnd()}\n\n${text}\n`, aliases: now.aliases, tags: now.tags, workId: now.workId, expectedRevision: now.revision }
        : { title: label.slice(0, 300), content: text, aliases: [], tags: [] });
      try { localStorage.setItem(LAST_NOTE_KEY, saved.id); } catch { /* only a convenience */ }
      window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
      onDone(name(saved));
    } catch { onFailed(); } finally { setBusy(false); }
  };
  const wanted = plain(query.trim());
  const shown = notes.filter(note => !wanted || plain(`${note.title} ${note.content}`).includes(wanted)).slice(0, 40);
  return (
    <div data-send-to-note className="space-y-2">
      <input type="search" dir="auto" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('studySearchNotes')} aria-label={t('studySearchNotes')} className="h-10 w-full rounded-lg border border-subtle bg-canvas px-3 text-sm outline-none focus:border-primary/50" />
      <ul className="max-h-[38vh] overflow-y-auto">
        <li><button type="button" data-send-to-new-note disabled={busy} onClick={() => void add(null)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-semibold hover:bg-text/6"><Plus size={15} aria-hidden="true" />{t('studyNewNote')}</button></li>
        {shown.map(note => <li key={note.id}><button type="button" data-send-to-note-id={note.id} disabled={busy} onClick={() => void add(note)} className="w-full rounded-lg px-3 py-2 text-start hover:bg-text/6">
          <span dir="auto" className="block truncate text-sm">{name(note)}</span>
          <span dir="auto" className="block truncate text-xs text-muted">{studyNoteExcerpt(note.content, 90)}</span>
        </button></li>)}
      </ul>
    </div>
  );
}

/** "Add to a note…" from the Quran, the Sunnah, poetry and books: a new note, or the end of one that is there. */
export function SendToNoteDialog({ initialPayload }: { initialPayload?: SendToManuscriptPayload | null }) {
  const { t } = useThemeLanguage();
  const [payload, setPayload] = useState<SendToManuscriptPayload | null>(initialPayload ?? null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    const open = (event: Event) => { setFailed(false); setPayload((event as CustomEvent<SendToManuscriptPayload>).detail); };
    window.addEventListener(SEND_TO_MANUSCRIPT_EVENT, open);
    return () => window.removeEventListener(SEND_TO_MANUSCRIPT_EVENT, open);
  }, []);
  useEffect(() => { if (note === null) return; const timer = setTimeout(() => setNote(null), 4000); return () => clearTimeout(timer); }, [note]);
  return <>
    <Modal open={!!payload} onClose={() => setPayload(null)} title={t('noteSendTitle')}>
      {payload && <div className="space-y-3 text-sm">
        <p className="rounded-lg border border-border p-3 leading-loose" dir="auto">{payload.props.label}</p>
        <SendToNote payload={payload} onDone={title => { setFailed(false); setPayload(null); setNote(title); }} onFailed={() => setFailed(true)} />
        {failed && <p role="alert">{t('studySaveFailed')}</p>}
      </div>}
    </Modal>
    {note !== null && <p role="status" data-note-sent className="fixed bottom-4 inset-x-4 z-[210] mx-auto w-fit max-w-[90vw] truncate rounded-xl border border-border bg-surface p-3 text-sm text-text shadow-lg">{t('noteSendDone')} <bdi>{note}</bdi></p>}
  </>;
}
