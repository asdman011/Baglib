'use client';
/**
 * KEY-823: the one line under the video in which a note is written. The moment is the one at which the writing began, Enter
 * keeps the note, and the lecture plays on. What was not sent yet is kept too: over a restart, and as a note when one leaves.
 */
import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { NoteWords } from '../notes/NoteBox';
import { NotePictureView } from '../notes/NotePictureView';
import { notePictures } from '../../../shared/note-pictures';
import { LectureShot } from '../notes/StudyNoteContent';
import type { StudyNoteEditorHandle } from '../../libs/note-editor-handle';
import { registerCloseGuard } from '../../utils/close-guard';
import { lectureTarget } from '../../utils/lecture-navigation';
import { clockTime, type Lecture } from '../../../shared/lectures';
import type { LecturePlayer } from './lecture-player';
import { noteHashtags, studyLinkText, studyNoteHeading } from '../../../shared/study-notes';

const DRAFT_PREFIX = 'lecture.note.draft.v1:';
interface Draft { text: string; at: number | null; /** The picture, as the note names it; its file's name in a draft from before KEY-831. */ shot?: string }
const EMPTY: Draft = { text: '', at: null };

/** The time of the note: it goes with the lecture until the first word is written. */
function Stamp({ media, at }: { media: React.RefObject<LecturePlayer | null>; at: number | null }) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const element = media.current;
    if (!element) return;
    const tick = () => setNow(Math.floor(element.currentTime || 0));
    tick();
    for (const name of ['timeupdate', 'seeked', 'loadedmetadata'] as const) element.addEventListener(name, tick);
    return () => { for (const name of ['timeupdate', 'seeked', 'loadedmetadata'] as const) element.removeEventListener(name, tick); };
  }, [media]);
  return <bdi data-lecture-note-time={at === null ? 'now' : 'taken'} className="shrink-0 whitespace-nowrap pt-[7px] tabular-nums text-citation">{clockTime(at ?? now)}</bdi>;
}

export interface LectureNoteLineHandle { /** Goes to the line; with a moment, the note is of that moment. */ write: (at?: number) => void }

export function LectureNoteLine({ ref, lecture, media, workId, onShot }: {
  ref?: React.Ref<LectureNoteLineHandle>; lecture: Lecture; media: React.RefObject<LecturePlayer | null>; /** The book the lecture goes with. */ workId: string;
  /** Takes the picture that is on the screen, and says how a note names it. */ onShot: () => Promise<{ words: string; at: number } | null>;
}) {
  const { t } = useThemeLanguage();
  const editor = useRef<StudyNoteEditorHandle>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const draftRef = useRef<Draft>(EMPTY);
  const [state, setState] = useState<'saved' | 'failed' | 'shot-failed' | null>(null);
  const put = useCallback((next: Draft) => {
    draftRef.current = next; setDraft(next);
    void window.electronAPI?.settings?.set?.(DRAFT_PREFIX + lecture.id, next.text.trim() || next.shot ? { ...next, updatedAt: Date.now() } : null)?.catch(() => {});
  }, [lecture.id]);

  useEffect(() => {
    let alive = true;
    void Promise.resolve(window.electronAPI?.settings?.get(DRAFT_PREFIX + lecture.id)).then(saved => {
      if (!alive || !saved || typeof saved !== 'object' || draftRef.current.text) return;
      const value = saved as Partial<Draft>;
      if (typeof value.text !== 'string' || !value.text.trim() && !value.shot) return;
      const next = { text: value.text, at: typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : null, shot: typeof value.shot === 'string' ? value.shot : undefined };
      draftRef.current = next; setDraft(next);
    }).catch(() => {});
    return () => { alive = false; };
  }, [lecture.id]);

  /** Keeps what is written as a note. The line is free again at once; if it could not be kept, the words come back. */
  const send = useCallback(async (): Promise<boolean> => {
    const current = draftRef.current, text = current.text.trim();
    if (!text && !current.shot) return true;
    const at = current.at ?? media.current?.currentTime ?? 0;
    draftRef.current = EMPTY; setDraft(EMPTY); setState(null);
    try {
      const label = `${lecture.title} · ${clockTime(at)}`;
      const picture = current.shot && notePictures(current.shot).length ? current.shot : '';
      const saved = await window.electronAPI.studyNotes.save({
        title: studyNoteHeading(text) || label, content: `${picture ? `${studyLinkText(lectureTarget(lecture.id, at), label)}\n\n${picture}` : studyLinkText(lectureTarget(lecture.id, at, current.shot), label, !!current.shot)}\n\n${text}`,
        aliases: [], tags: noteHashtags(text), ...(workId ? { workId } : {}),
      });
      if (!draftRef.current.text && !draftRef.current.shot) await window.electronAPI?.settings?.set?.(DRAFT_PREFIX + lecture.id, null)?.catch(() => {});
      window.dispatchEvent(new CustomEvent('baglib:notes-changed', { detail: { action: 'save', note: saved } }));
      setState('saved');
      return true;
    } catch {
      if (!draftRef.current.text && !draftRef.current.shot) { const back = { ...current, at }; draftRef.current = back; setDraft(back); }
      setState('failed');
      return false;
    }
  }, [lecture.id, lecture.title, media, workId]);
  const sendRef = useRef(send);
  useEffect(() => { sendRef.current = send; });
  // Leaving in any way keeps the words: another lecture, another screen, closing BagLib.
  useEffect(() => {
    const guard = registerCloseGuard(async () => { await sendRef.current(); return true; });
    return () => { guard(); void sendRef.current(); };
  }, []);
  // LEC-04: keep toasts (such as Undo after deleting a note) above the note line.
  useEffect(() => {
    document.documentElement.style?.setProperty('--toast-lift', '3.75rem');
    return () => { document.documentElement.style?.removeProperty('--toast-lift'); };
  }, []);

  const write = useCallback((text: string) => {
    const current = draftRef.current;
    if (text === current.text) return;
    setState(null);
    put({ ...current, text, at: text.trim() || current.shot ? current.at ?? media.current?.currentTime ?? 0 : null });
  }, [media, put]);
  const picture = async () => {
    // One picture stands with one note: with the next one, the note before it is done.
    if (draftRef.current.shot && !await send()) return;
    try {
      const taken = await onShot();
      if (!taken) return;
      put({ ...draftRef.current, shot: taken.words, at: taken.at });
      editor.current?.focus();
    } catch { setState('shot-failed'); }
  };
  useImperativeHandle(ref, () => ({ write: at => {
    if (at !== undefined) { draftRef.current = { ...draftRef.current, at }; setDraft(draftRef.current); }
    editor.current?.focus();
  } }), []);
  const enter = useCallback(() => { void send(); }, [send]);
  const card = useMemo(() => ({ kind: 'note' as const, ref: `media:${lecture.id}`, label: lecture.title }), [lecture.id, lecture.title]);
  // The words are drawn again only when they change, not with every tick of the lecture.
  const words = useMemo(() => <NoteWords ref={editor} value={draft.text} onChange={write} onEnter={enter} label={t('lectureNote')} placeholder={t('lectureNoteHint')} card={card} min={38} max={150} className="min-w-0 flex-1 [&_.cm-content]:!px-0" />, [draft.text, write, enter, t, card]);

  const hasDraft = Boolean(draft.text.trim() || draft.shot);
  const stampAt = draft.at ?? media.current?.currentTime ?? 0;

  return <div data-lecture-note-line className="lecture-line shrink-0 rounded-xl bg-surface-raised shadow-[0_0_0_1px_var(--color-border)] focus-within:shadow-[0_0_0_2px_var(--color-focus)]"
    onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) (document.activeElement as HTMLElement | null)?.blur(); }}>
    <div className="flex items-start gap-3 py-2 pe-2.5 ps-4">
      <Stamp key={lecture.path} media={media} at={draft.at} />
      {draft.shot && <span data-lecture-line-shot className="relative w-20 shrink-0 pt-1 [&_img]:!my-0">{notePictures(draft.shot)[0] ? <NotePictureView picture={{ ...notePictures(draft.shot)[0], caption: '' }} /> : <LectureShot shot={draft.shot} />}
        <button type="button" onClick={() => put({ ...draftRef.current, shot: undefined, at: draftRef.current.text.trim() ? draftRef.current.at : null })} aria-label={t('lectureShotRemove')} title={t('lectureShotRemove')} className="absolute -end-1.5 -top-0.5 grid size-5 place-items-center rounded-full bg-text text-surface"><X className="size-3" aria-hidden="true" /></button></span>}
      <div data-lecture-note-editor className="flex min-w-0 flex-1">{words}</div>
      {hasDraft && (
        <div className="flex shrink-0 items-center gap-2.5 self-end">
          <span data-lecture-note-save-hint className="shrink-0 whitespace-nowrap text-xs tabular-nums text-text-muted max-sm:hidden">
            {t('lectureNoteEnterKeep', { time: clockTime(stampAt) })}
          </span>
          <button
            type="button"
            data-lecture-note-save
            onClick={() => void send()}
            className="h-9 shrink-0 cursor-pointer rounded-lg bg-primary px-3.5 text-sm font-medium text-primary-contrast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {t('lectureNoteKeep')}
          </button>
        </div>
      )}
      <button type="button" data-lecture-take-shot hidden={lecture.kind === 'audio' || !!lecture.online || hasDraft} onClick={() => void picture()} aria-label={t('lectureTakeShot')} title={t('lectureTakeShot')} className="flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-[15px] text-text-muted [&[hidden]]:hidden hover:bg-text/6 hover:text-text focus-visible:outline-2 focus-visible:outline-focus"><Camera className="size-[18px]" aria-hidden="true" /><span className="max-sm:hidden">{t('lectureShotNote')}</span></button>
    </div>
    {(state === 'failed' || state === 'shot-failed') && <p role="alert" className="px-4 pb-2 text-sm text-danger">{t(state === 'failed' ? 'noteBoxNotSaved' : 'lectureShotFailed')}</p>}
    <p role="status" className="sr-only">{state === 'saved' ? t('noteBoxSaved') : ''}</p>
  </div>;
}
