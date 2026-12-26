'use client';
/** KEY-370 (RE-9): "Send to manuscript" from the readers, with a manuscript and chapter picker (default: last used). */
import React, { useEffect, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';
import { SendToNote } from '../notes/SendToNote';
import type { Manuscript, ManuscriptDocument } from '../../../shared/manuscripts';
import {
  LAST_CHAPTER_STORAGE_KEY, LAST_MANUSCRIPT_STORAGE_KEY, MANUSCRIPT_DOCUMENT_CHANGED_EVENT, SEND_TO_MANUSCRIPT_EVENT,
  isManuscriptDocumentOpen, openDocumentInserterFor, pickDefaultId, sendPayloadToDocument, type SendToManuscriptPayload,
} from '../../../shared/manuscript-transfer';

function readStored(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeStored(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* per-viewer convenience only */ }
}

export function SendToManuscriptDialog({ initialPayload }: { initialPayload?: SendToManuscriptPayload | null } = {}) {
  const { t } = useThemeLanguage();
  const [payload, setPayload] = useState<SendToManuscriptPayload | null>(initialPayload ?? null);
  const [manuscripts, setManuscripts] = useState<Manuscript[]>([]);
  const [chapters, setChapters] = useState<ManuscriptDocument[]>([]);
  const [manuscriptId, setManuscriptId] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'manuscriptSendDone' | 'manuscriptSendFailed' | 'manuscriptSendOpen' | null>(null);
  // KEY-836: a passage goes into a note; the Editor's documents are the second place while there is an Editor.
  const [place, setPlace] = useState<'notes' | 'editor'>('notes');
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { if (note === null) return; const timer = setTimeout(() => setNote(null), 4000); return () => clearTimeout(timer); }, [note]);

  useEffect(() => {
    const loadManuscripts = () => {
      setStatus(null);
      void window.electronAPI.manuscripts.list().then(list => {
        setManuscripts(list);
        setManuscriptId(pickDefaultId(list, readStored(LAST_MANUSCRIPT_STORAGE_KEY)));
      }).catch(() => setStatus('manuscriptSendFailed'));
    };
    if (initialPayload) loadManuscripts();
    const open = (event: Event) => {
      setPayload((event as CustomEvent<SendToManuscriptPayload>).detail);
      loadManuscripts();
    };
    window.addEventListener(SEND_TO_MANUSCRIPT_EVENT, open);
    return () => window.removeEventListener(SEND_TO_MANUSCRIPT_EVENT, open);
  }, [initialPayload]);

  useEffect(() => {
    if (!manuscriptId) return;
    let live = true;
    void window.electronAPI.manuscripts.documents(manuscriptId).then(list => {
      if (!live) return;
      setChapters(list);
      setChapterId(pickDefaultId(list, readStored(LAST_CHAPTER_STORAGE_KEY)));
    }).catch(() => setStatus('manuscriptSendFailed'));
    return () => { live = false; };
  }, [manuscriptId]);

  useEffect(() => {
    if (status !== 'manuscriptSendDone') return;
    const timer = setTimeout(() => setStatus(null), 4000);
    return () => clearTimeout(timer);
  }, [status]);

  const send = async () => {
    if (!payload || !chapterId) return;
    setBusy(true);
    try {
      const live = openDocumentInserterFor(chapterId);
      if (live) await live(payload.kind, payload.props as unknown as Record<string, unknown>);
      else if (isManuscriptDocumentOpen(chapterId)) { setStatus('manuscriptSendOpen'); return; }
      else await sendPayloadToDocument(window.electronAPI.manuscripts, chapterId, payload);
      writeStored(LAST_MANUSCRIPT_STORAGE_KEY, manuscriptId);
      writeStored(LAST_CHAPTER_STORAGE_KEY, chapterId);
      window.dispatchEvent(new CustomEvent(MANUSCRIPT_DOCUMENT_CHANGED_EVENT, { detail: { id: chapterId } }));
      setPayload(null);
      setStatus('manuscriptSendDone');
    } catch {
      setStatus('manuscriptSendFailed');
    } finally {
      setBusy(false);
    }
  };

  return <>
    <Modal open={!!payload} onClose={() => setPayload(null)} title={t('noteSendTitle')}>
      {payload && <div className="space-y-3 text-sm">
        <p className="rounded-lg border border-border p-3 leading-loose" dir="auto">{payload.props.label}</p>
        {manuscripts.length > 0 && <div role="tablist" className="flex gap-1">
          {(['notes', 'editor'] as const).map(id => <button key={id} type="button" role="tab" aria-selected={place === id} data-send-place={id} onClick={() => setPlace(id)} className={`rounded-lg px-3 py-1.5 text-sm ${place === id ? 'bg-text/8 font-bold' : 'hover:bg-text/6'}`}>{t(id === 'notes' ? 'navNotes' : 'manuscriptSendManuscript')}</button>)}
        </div>}
        {place === 'notes' || !manuscripts.length ? <SendToNote payload={payload} onDone={title => { setStatus(null); setPayload(null); setNote(title); }} onFailed={() => setStatus('manuscriptSendFailed')} /> : <>
          <label className="block"><span>{t('manuscriptSendManuscript')}</span>
            <select className="mt-1 block w-full rounded-lg border border-border bg-canvas p-2" value={manuscriptId} onChange={event => setManuscriptId(event.target.value)}>
              {manuscripts.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          <label className="block"><span>{t('manuscriptSendChapter')}</span>
            <select className="mt-1 block w-full rounded-lg border border-border bg-canvas p-2" value={chapterId} onChange={event => setChapterId(event.target.value)}>
              {chapters.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" className="rounded-lg border border-border px-3 py-2" onClick={() => setPayload(null)}>{t('cancel')}</button>
            <button type="button" className="rounded-lg bg-primary px-3 py-2 text-primary-contrast" disabled={busy || !chapterId} aria-busy={busy} onClick={() => void send()}>{t('manuscriptSendConfirm')}</button>
          </div>
        </>}
        {(status === 'manuscriptSendFailed' || status === 'manuscriptSendOpen') && <p role="alert">{t(place === 'notes' && status === 'manuscriptSendFailed' ? 'studySaveFailed' : status)}</p>}
      </div>}
    </Modal>
    {note !== null && <p role="status" data-note-sent className="fixed bottom-4 inset-x-4 z-[210] mx-auto w-fit max-w-[90vw] truncate rounded-xl border border-border bg-surface p-3 text-sm text-text shadow-lg">{t('noteSendDone')} <bdi>{note}</bdi></p>}
    {status === 'manuscriptSendDone' && <p role="status" className="fixed bottom-4 inset-x-4 z-[210] mx-auto w-fit rounded-xl border border-border bg-surface p-3 text-sm text-text shadow-lg">{t('manuscriptSendDone')}</p>}
  </>;
}
