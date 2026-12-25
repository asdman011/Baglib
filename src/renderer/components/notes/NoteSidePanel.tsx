'use client';
/**
 * KEY-337: write a note beside the text. Opening a note from an ayah, a hadith, a verse or a lecture moment shows this small
 * window by the place pressed, as the PDF reader's comments do, so the reading position is never lost.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useThemeLanguage, useWorkspaceLibrary } from '../context/WorkspaceContext';
import { cite, useSourceFacts } from '../../libs/source-facts';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { studyLinkText, studyNoteExcerpt, studyNoteHeading } from '../../../shared/study-notes';
import { notesForTarget } from '../../../shared/note-targets';
import { openStudyNote } from '../../utils/study-navigation';
import { lineSide } from '../../../shared/line-side';
import { NOTE_PANEL_EVENT, type NotePanelRequest } from '../actions/passage-actions';

export function NoteSidePanel() {
  const [request, setRequest] = useState<(NotePanelRequest & { near: { x: number; y: number } | null }) | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const pressed = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const press = (event: PointerEvent) => { pressed.current = { x: event.clientX, y: event.clientY }; };
    window.addEventListener('pointerdown', press, true);
    return () => window.removeEventListener('pointerdown', press, true);
  }, []);
  useEffect(() => {
    const open = (event: Event) => {
      opener.current = document.activeElement as HTMLElement | null;
      setRequest({ ...(event as CustomEvent<NotePanelRequest>).detail, near: pressed.current });
    };
    window.addEventListener(NOTE_PANEL_EVENT, open);
    return () => window.removeEventListener(NOTE_PANEL_EVENT, open);
  }, []);
  if (!request) return null;
  const close = () => {
    setRequest(null);
    if (opener.current?.isConnected) opener.current.focus();
  };
  return <NotePanelBody key={`${request.target}|${request.text ?? ''}`} request={request} near={request.near} onClose={close} />;
}

function NotePanelBody({ request, near, onClose }: { request: NotePanelRequest; near: { x: number; y: number } | null; onClose: () => void }) {
  const { t, dir, lang } = useThemeLanguage();
  const { books } = useWorkspaceLibrary();
  useSourceFacts([request.target]);
  const from = cite(request.target, request.label, { lang, t, books });
  const { notes } = useStudyNotes();
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<'saved' | 'failed' | null>(null);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const box = useRef<HTMLElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const inside = (x: number, y: number) => { const size = box.current?.getBoundingClientRect(); return { x: Math.max(8, Math.min(x, window.innerWidth - (size?.width ?? 352) - 8)), y: Math.max(8, Math.min(y, window.innerHeight - (size?.height ?? 320) - 8)) }; };
  const count = notes.length;
  // By the place pressed, or in the middle; it stays inside the window as its notes arrive.
  useEffect(() => { const frame = requestAnimationFrame(() => setAt(before => before ? inside(before.x, before.y) : inside(near ? near.x + 14 : (window.innerWidth - 352) / 2, near ? near.y + 14 : window.innerHeight / 4))); return () => cancelAnimationFrame(frame); }, [near, count]);
  const placed = at !== null;
  const drag = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as Element).closest('button') || !at) return;
    event.preventDefault();
    const header = event.currentTarget, from = { x: event.clientX - at.x, y: event.clientY - at.y };
    header.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => setAt(inside(next.clientX - from.x, next.clientY - from.y));
    const up = () => { header.removeEventListener('pointermove', move); header.removeEventListener('pointerup', up); header.removeEventListener('pointercancel', up); };
    header.addEventListener('pointermove', move); header.addEventListener('pointerup', up); header.addEventListener('pointercancel', up);
  };
  const editor = useRef<HTMLTextAreaElement>(null);
  const existing = notesForTarget(notes.filter(note => !note.tags.includes('bookmark')), request.target);
  // Nothing hidden can be given the cursor, so it waits for the window's place.
  useEffect(() => { if (placed) (request.reading ? box.current : editor.current)?.focus({ preventScroll: true }); }, [placed, request.reading]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const content = () => [studyLinkText(request.target, request.label, request.embed), request.text?.trim(), draft.trim()].filter(Boolean).join('\n\n');
  const save = async () => {
    if (!draft.trim() || busy) return;
    setBusy(true);
    try {
      const text = content();
      await window.electronAPI.studyNotes.save({ title: studyNoteHeading(draft) || from, content: text, aliases: [], tags: [] });
      window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
      setDraft('');
      setStatus('saved');
      editor.current?.focus();
    } catch {
      setStatus('failed');
    } finally {
      setBusy(false);
    }
  };
  const date = (value: string) => { try { return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium' }).format(new Date(value)); } catch { return ''; } };
  const host = document.fullscreenElement ?? document.body;
  return createPortal(<aside ref={box} role="dialog" aria-modal="false" aria-labelledby={titleId} dir={dir} data-note-side-panel data-note-target={request.target} tabIndex={-1}
    style={{ left: at?.x ?? 0, top: at?.y ?? 0, visibility: at ? undefined : 'hidden' }}
    className="fixed z-[150] flex max-h-[min(34rem,calc(100dvh-1rem))] w-[min(22rem,calc(100vw-1rem))] flex-col rounded-2xl border border-border bg-surface-raised text-text shadow-2xl">
    <header onPointerDown={drag} className="flex cursor-move touch-none items-start gap-2 px-4 pt-3">
      <h2 id={titleId} className="min-w-0 flex-1 truncate py-0.5 text-[15px] leading-relaxed text-citation"><span className="sr-only">{t('notePanelTitle')} </span><bdi>— {from}</bdi></h2>
      <button type="button" onClick={onClose} aria-label={t('close')} title={t('close')} className="rounded-lg p-1.5 text-text-muted hover:bg-canvas hover:text-text focus-visible:outline-2 focus-visible:outline-focus"><X className="size-4" aria-hidden="true" /></button>
    </header>
    <div className={`space-y-2 p-4 pt-2 ${request.reading ? 'order-2 border-t border-border/70 pt-3' : ''}`}>
      {request.text?.trim() && <blockquote dir="auto" data-note-panel-quote className="max-h-28 overflow-y-auto font-reading text-lg leading-loose">{request.text.trim()}</blockquote>}
      <textarea ref={editor} data-note-panel-editor value={draft} dir={lineSide(draft) === 'auto' ? dir : lineSide(draft)} rows={5} maxLength={20000} placeholder={t('notePanelPlaceholder')} aria-label={t('notePanelTitle')}
        onChange={event => { setDraft(event.target.value); setStatus(null); }}
        onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void save(); } }}
        className="w-full resize-y rounded-lg bg-transparent py-1 text-base leading-relaxed outline-none placeholder:text-text-muted" />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" data-note-panel-save disabled={!draft.trim() || busy} onClick={() => void save()} className="rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-contrast disabled:opacity-50">{t('notePanelSave')}</button>
        <button type="button" data-note-panel-open-notes onClick={() => { openStudyNote({ content: content() + (draft.trim() ? '' : '\n\n') }); onClose(); }} className="rounded-lg px-3 py-1.5 text-sm text-text-muted hover:bg-canvas hover:text-text">{t('notePanelOpenInNotes')}</button>
        {status && <p role={status === 'failed' ? 'alert' : 'status'} className={`text-xs ${status === 'failed' ? 'text-danger' : 'text-text-muted'}`}>{t(status === 'failed' ? 'studyActionFailed' : 'notePanelSaved')}</p>}
      </div>
    </div>
    {existing.length > 0 && <section aria-label={t('notePanelExisting')} className={`min-h-0 flex-1 overflow-y-auto p-4 ${request.reading ? 'order-1 pt-2' : 'border-t border-border/70'}`}>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">{t('notePanelExisting')}</h3>
      <ul className="space-y-2" data-note-panel-list>
        {existing.map(note => <li key={note.id} className="rounded-xl border border-border/70 bg-canvas p-3">
          <p dir="auto" className="text-sm leading-relaxed">{studyNoteExcerpt(note.content.replace(/^(?:\s*!?\[\[[^\]]*\]\])+/u, ''), request.reading ? 1200 : 220) || note.title}</p>
          <div className="mt-1 flex items-center justify-between gap-2 text-xs text-text-muted">
            <span>{date(note.updatedAt)}</span>
            <button type="button" onClick={() => { openStudyNote({ id: note.id }); onClose(); }} className="rounded-md px-2 py-0.5 hover:bg-surface hover:text-text">{t('notePanelOpenNote')}</button>
          </div>
        </li>)}
      </ul>
    </section>}
  </aside>, host);
}
