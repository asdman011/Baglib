'use client';
/** KEY-823: beside the video, what is said under the names of its sections, with one's notes at their moments; or the notes alone. */
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, ExternalLink, Info, ListPlus, MoreHorizontal, NotebookPen, Pencil, Play, Trash2 } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { ContextMenu } from '../ui/ContextMenu';
import { Button } from '../ui/Button';
import { NoteWords } from '../notes/NoteBox';
import { NotePictureView } from '../notes/NotePictureView';
import { LectureShot, StudyNoteContent } from '../notes/StudyNoteContent';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { useUndoFeedback } from '../../hooks/useUndoFeedback';
import { WordsKeeper } from '../../libs/words-keeper';
import { registerCloseGuard } from '../../utils/close-guard';
import { clockTime, type LectureSection } from '../../../shared/lectures';
import { isRtlCue, type SubtitleCue } from '../../../shared/subtitles';
import { lectureNoteParts } from '../../../shared/lecture-note';
import { studyNoteHeading, type StudyNote } from '../../../shared/study-notes';
import { lectureRows, type LectureNote } from './lecture-notes';

export type LectureTab = 'said' | 'notes';

const Cue = memo(function Cue({ cue, index, active, onSeek }: { cue: SubtitleCue; index: number; active: boolean; onSeek: (seconds: number) => void }) {
  return <button type="button" data-transcript-cue={index} aria-current={active || undefined} dir={isRtlCue(cue.text) ? 'rtl' : 'ltr'} onClick={() => onSeek(cue.start)}
    className="block w-full cursor-pointer whitespace-pre-wrap rounded-lg px-2.5 py-[5px] text-start text-[17px] leading-[1.65] [contain-intrinsic-size:auto_38px] [content-visibility:auto] hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus aria-[current=true]:bg-[#e4ecdf] dark:aria-[current=true]:bg-[#22383a]">{cue.text}</button>;
});

/** One sentence of the text, corrected where it stands. It can be heard again meanwhile. */
function CueEditing({ cue, onHear, onSave, onDone }: { cue: SubtitleCue; onHear: () => void; onSave: (text: string) => Promise<void>; onDone: () => void }) {
  const { t } = useThemeLanguage();
  const [text, setText] = useState(cue.text), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  const save = async () => {
    if (busy || !text.trim()) return;
    if (text.trim() === cue.text) { onDone(); return; }
    setBusy(true); setFailed(false);
    try { await onSave(text); onDone(); } catch { setFailed(true); setBusy(false); }
  };
  return <form data-cue-editing onSubmit={event => { event.preventDefault(); void save(); }} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onDone(); }
    else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.target === box.current) { event.preventDefault(); void save(); }
  }} className="my-1.5 rounded-xl border border-focus bg-surface p-2.5">
    <textarea ref={box} data-cue-text rows={2} maxLength={2000} dir={isRtlCue(text) ? 'rtl' : 'ltr'} aria-label={t('lectureCorrect')} value={text} onChange={event => setText(event.target.value)}
      className="block w-full resize-none bg-transparent px-1 text-start text-[17px] leading-[1.65] [field-sizing:content] outline-none" />
    <div className="mt-2 flex items-center gap-2">
      <button type="button" data-cue-hear onClick={onHear} aria-label={t('lectureHearSentence')} title={t('lectureHearSentence')} className="grid size-8 place-items-center rounded-lg border border-border hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus"><Play className="size-4" aria-hidden="true" /></button>
      <span className="flex-1" />
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>{t('cancel')}</Button>
      <Button type="submit" size="sm" data-cue-save disabled={busy || !text.trim()}>{t('save')}</Button>
    </div>
    {failed && <p role="alert" className="mt-1.5 text-sm text-danger">{t('noteBoxNotSaved')}</p>}
  </form>;
}

/** The words of a note, changed where they stand; they are kept while they are written. */
function NoteEditing({ note, lectureId, onDone }: { note: StudyNote; lectureId: string; onDone: () => void }) {
  const { t } = useThemeLanguage();
  const [parts] = useState(() => lectureNoteParts(note.content, lectureId)!);
  const [text, setText] = useState(parts.words);
  const [failed, setFailed] = useState(false);
  const revision = useRef(note.revision);
  const save = async (words: string) => {
    // On the version shown here: a change made elsewhere meanwhile is refused, not written over.
    const saved = await window.electronAPI.studyNotes.save({
      id: note.id, title: note.title && note.title !== studyNoteHeading(parts.words) ? note.title : studyNoteHeading(words) || note.title,
      content: /\n\s*$/u.test(parts.moment) ? parts.moment + words.trim() : `${parts.moment.trimEnd()}\n\n${words.trim()}`,
      aliases: note.aliases ?? [], tags: note.tags ?? [], workId: note.workId, expectedRevision: revision.current,
    });
    revision.current = saved.revision;
    window.dispatchEvent(new CustomEvent('baglib:notes-changed', { detail: { action: 'save', note: saved } }));
  };
  const [keeper] = useState(() => new WordsKeeper(async () => {}, state => setFailed(state === 'failed')));
  useEffect(() => { keeper.use(save); });
  useEffect(() => {
    const guard = registerCloseGuard(async () => { await keeper.flush(); return true; });
    return () => { guard(); void keeper.flush(); };
  }, [keeper]);
  const done = async () => { if (await keeper.flush()) onDone(); };
  return <div data-lecture-note-editing onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); void done(); } }}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node) && !(event.relatedTarget as Element).closest('.cm-tooltip, [role="menu"], .cm-dialog-backdrop')) void done(); }}>
    <NoteWords value={text} onChange={value => { setText(value); keeper.change(value); }} onEnter={() => void done()} autoFocus label={t('lectureEditNote')} placeholder={t('lectureNoteHint')} card={{ kind: 'note', ref: `note:${note.id}`, label: note.title }} min={34} max={260} className="[&_.cm-content]:!px-0" />
    {failed && <p role="alert" className="text-sm text-danger">{t('noteBoxNotSaved')}</p>}
  </div>;
}

function NoteCard({ entry, lectureId, notes, onSeek }: { entry: LectureNote; lectureId: string; notes: StudyNote[]; onSeek: (seconds: number) => void }) {
  const { t } = useThemeLanguage();
  const { linkHandlers, linkMenuItems, openLink: open } = useOpenStudyLink();
  const removeWithUndo = useUndoFeedback();
  const [editing, setEditing] = useState(false);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const { note, seconds, shot, picture, words, simple } = entry, target = `note:${note.id}`;
  const refresh = () => { window.dispatchEvent(new CustomEvent('baglib:notes-changed')); };
  const items: MenuItemProps[] = [
    ...(simple ? [{ id: 'note-edit', label: t('lectureEditNote'), icon: <Pencil className="size-4" />, onClick: () => setEditing(true), marks: { 'data-lecture-note-edit': true } }] : []),
    ...linkMenuItems(target),
    { id: 'note-delete', label: t('lectureDeleteNote'), icon: <Trash2 className="size-4" />, danger: true, separator: true, marks: { 'data-lecture-note-delete': true },
      onClick: async () => { try { await removeWithUndo(note.id, () => window.electronAPI.studyNotes.remove(note.id), refresh); } catch { setFailed(true); } } },
  ];
  return <ContextMenu as="article" tabIndex={-1} data-lecture-note-item={note.id} items={items} className="group/note relative mb-2 mt-1.5 rounded-[10px] bg-surface-raised px-3 pb-2.5 pt-2 shadow-[0_0_0_1px_var(--color-border)]">
    <div className="flex items-center gap-1">
      <button type="button" data-lecture-note-jump onClick={() => onSeek(seconds)} className="rounded text-[14.5px] text-citation hover:underline focus-visible:outline-2 focus-visible:outline-focus"><bdi>— {clockTime(seconds)}</bdi></button>
      <span className="flex-1" />
      {!simple && <button type="button" data-lecture-note-open {...linkHandlers(target)} aria-label={t('ctxOpen')} title={t('ctxOpen')} className="grid size-7 place-items-center rounded-md text-text-muted opacity-0 hover:bg-text/7 focus-visible:opacity-100 group-hover/note:opacity-100"><ExternalLink className="size-4 rtl:-scale-x-100" aria-hidden="true" /></button>}
      <button type="button" data-lecture-note-more aria-haspopup="menu" aria-expanded={!!menuAt} aria-label={t('commentMore')} title={t('commentMore')} onClick={event => { const area = event.currentTarget.getBoundingClientRect(); setMenuAt({ x: area.left, y: area.bottom + 4 }); }}
        className="-my-1 grid size-7 place-items-center rounded-md text-text-muted opacity-0 hover:bg-text/7 focus-visible:opacity-100 aria-expanded:opacity-100 group-hover/note:opacity-100"><MoreHorizontal className="size-4" aria-hidden="true" /></button>
    </div>
    {(shot || picture) && <button type="button" onClick={() => onSeek(seconds)} className="block w-full [&_img]:!my-1.5 [&_img]:!max-h-52" aria-label={t('lectureShotOf', { time: clockTime(seconds) })}>{picture ? <NotePictureView picture={{ ...picture, caption: '' }} /> : <LectureShot shot={shot!} />}</button>}
    {editing && simple ? <NoteEditing note={note} lectureId={lectureId} onDone={() => setEditing(false)} />
      : <div data-lecture-note-words onClick={event => { if (simple && !(event.target as Element).closest('a, button, img, audio') && window.getSelection()?.isCollapsed !== false) setEditing(true); }} className={`text-[17px] ${simple ? 'cursor-text' : 'line-clamp-6'}`}><StudyNoteContent short content={words} notes={notes} onOpen={open} t={t} /></div>}
    {failed && <p role="alert" className="text-sm text-danger">{t('studyActionFailed')}</p>}
    <Menu portal anchor={menuAt} onClose={() => setMenuAt(null)} items={items} />
  </ContextMenu>;
}

export function LectureColumn({ lectureId, cues, written, onHear, onCorrect, sections, notes, allNotes, active, query, tab, onTab, onSeek, onNote, onList, empty }: {
  lectureId: string; cues: SubtitleCue[]; /** A computer wrote the text from the sound. */ written: boolean; onHear: (cue: SubtitleCue) => void; onCorrect: (cue: SubtitleCue, text: string) => Promise<void>; sections: LectureSection[]; notes: LectureNote[]; allNotes: StudyNote[]; /** The sentence being said. */ active: number; query: string;
  tab: LectureTab; onTab: (tab: LectureTab) => void; onSeek: (seconds: number) => void; onNote: (seconds: number) => void; onList: (seconds: number) => void; /** Shown while there is no transcript. */ empty: React.ReactNode;
}) {
  const { t, dir, lang } = useThemeLanguage();
  const list = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; index: number } | null>(null);
  const [correcting, setCorrecting] = useState<string | null>(null);
  const cueId = (at: SubtitleCue) => `${lectureId} ${at.start} ${at.end}`;
  const rows = useMemo(() => lectureRows(tab, cues, sections, notes, query), [tab, cues, sections, notes, query]);
  const seekRef = useRef(onSeek);
  useEffect(() => { seekRef.current = onSeek; });
  const seek = useCallback((seconds: number) => seekRef.current(seconds), []);
  // The list goes with the lecture, but not while the reader is looking elsewhere in it.
  const touched = useRef(0);
  useEffect(() => {
    const box = list.current, row = box?.querySelector<HTMLElement>('[data-transcript-cue][aria-current="true"]');
    if (!box || !row || Date.now() - touched.current < 6000 || box.contains(document.activeElement) && document.activeElement?.closest('[data-lecture-note-editing], [data-cue-editing]')) return;
    const area = box.getBoundingClientRect(), at = row.getBoundingClientRect();
    if (at.top >= area.top + 40 && at.bottom <= area.bottom - 40) return;
    box.scrollTo({ top: box.scrollTop + at.top - area.top - area.height / 3, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [active, tab]);
  const looked = () => { touched.current = Date.now(); };
  const count = notes.length.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en');
  const tabs: [LectureTab, string][] = [['said', t('lectureTabSaid')], ['notes', `${t('lectureTabNotes')} · ${count}`]];
  const cue = menu ? cues[menu.index] : undefined;
  return <aside data-lecture-study-tools className="lecture-side flex min-h-0 flex-col bg-surface">
    <div role="tablist" aria-label={t('lectureTabs')} className="flex shrink-0 gap-1 px-3 pb-2 pt-2.5" onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault(); onTab(tab === 'said' ? 'notes' : 'said');
      (event.currentTarget.children[tab === 'said' ? 1 : 0] as HTMLElement).focus();
    }}>
      {tabs.map(([id, name]) => <button key={id} type="button" role="tab" data-lecture-tab={id} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => onTab(id)} className="h-[34px] cursor-pointer rounded-lg px-3 hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus aria-selected:bg-text/6 aria-selected:font-bold">{name}</button>)}
    </div>
    <div ref={list} role="tabpanel" data-lecture-transcript dir={dir} onWheel={looked} onTouchMove={looked} onPointerDown={looked} onContextMenu={event => {
      const row = (event.target as Element).closest<HTMLElement>('[data-transcript-cue]');
      if (!row) return;
      event.preventDefault(); event.stopPropagation();
      const area = row.getBoundingClientRect();
      setMenu({ x: event.clientX || area.left + 24, y: event.clientY || area.bottom, index: Number(row.dataset.transcriptCue) });
    }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-6">
      {tab === 'said' && cues.length === 0 && empty}
      {tab === 'said' && written && cues.length > 0 && <p data-lecture-written className="mb-2 flex gap-2.5 rounded-xl bg-warning/10 px-3 py-2.5 text-[14.5px] leading-relaxed"><Info className="mt-1 size-4 shrink-0 text-warning" aria-hidden="true" /><span>{t('lectureWritten')}</span></p>}
      {rows.map(row => row.kind === 'cue' ? correcting === cueId(row.cue) ? <CueEditing key={row.key} cue={row.cue} onHear={() => onHear(row.cue)} onSave={text => onCorrect(row.cue, text)} onDone={() => setCorrecting(null)} /> : <Cue key={row.key} cue={row.cue} index={row.index} active={row.index === active} onSeek={seek} />
        : row.kind === 'section' ? <button key={row.key} type="button" data-lecture-section-jump={row.index} onClick={() => onSeek(row.section.start)} className="flex w-full cursor-pointer items-baseline gap-2.5 rounded-lg px-2.5 pb-1.5 pt-3.5 text-start hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus">
          <span dir="auto" className="min-w-0 flex-1 font-display text-lg font-semibold leading-relaxed">{row.section.title}</span><bdi className="text-[13.5px] text-text-muted">{clockTime(row.section.start)}</bdi></button>
        : <NoteCard key={row.key} entry={row.entry} lectureId={lectureId} notes={allNotes} onSeek={onSeek} />)}
      {rows.length === 0 && (query.trim() ? <p data-lecture-nothing className="mx-2.5 my-4 text-text-muted">{t('lectureNothingFound')}</p> : tab === 'notes' ? <p className="mx-2.5 my-4 leading-relaxed text-text-muted">{t('lectureNoNotes')}</p> : null)}
    </div>
    <Menu portal anchor={menu} onClose={() => setMenu(null)} items={cue ? [
      { id: 'cue-note', label: t('lectureNoteHere'), icon: <NotebookPen className="size-4" />, marks: { 'data-transcript-note': true }, onClick: () => { setTimeout(() => onNote(cue.start)); } },
      { id: 'cue-correct', label: t('lectureCorrect'), icon: <Pencil className="size-4" />, marks: { 'data-transcript-correct': true }, onClick: () => setCorrecting(cueId(cue)) },
      { id: 'cue-list', label: t('listsAddMoment'), icon: <ListPlus className="size-4" />, onClick: () => onList(cue.start) },
      { id: 'cue-copy', label: t('sunnahCopy'), icon: <Copy className="size-4" />, onClick: () => navigator.clipboard.writeText(cue.text) },
    ] : []} />
  </aside>;
}
