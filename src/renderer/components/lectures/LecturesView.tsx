'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Camera, Check, Columns2, EyeOff, FolderInput, Link2, ListPlus, NotebookPen, Pencil, Plus, Trash2, X } from 'lucide-react';
import { addPlaceToList } from '../lists/PersonalListControls';
import { lectureListRef } from '../../../shared/personal-lists';
import { useOptionalTab, useWorkspace } from '../context/WorkspaceContext';
import { ScreenSettingsMenu } from '../layout/ScreenSettingsMenu';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { isTabEventTarget } from '../../utils/study-navigation';
import { picturesAsWords } from '../../../shared/note-pictures';
import { lectureNoteParts } from '../../../shared/lecture-note';
import { registerCloseGuard } from '../../utils/close-guard';
import { ContextMenu } from '../ui/ContextMenu';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { consumeLecture, LECTURE_OPEN_EVENT, lectureTarget } from '../../utils/lecture-navigation';
import { studyLinks, studyLinkText, studyNoteHeading, type StudyNote } from '../../../shared/study-notes';
import { passageNote } from '../actions/passage-actions';
import { clockTime, type Lecture } from '../../../shared/lectures';
import { readSnapshot } from '../../../shared/workspace-tabs';
import { splitLectureDrop } from '../../utils/book-drop';
import { resolveDroppedFilePath } from '../../utils/file-path-helper';
import { localAssetUrl } from '../../utils/file-path-helper';
import { useCompanionContext } from '../../utils/companion-context';

import { activeCueIndex, isRtlCue, type SubtitleCue } from '../../../shared/subtitles';
import { LectureSeriesList } from './LectureSeriesList';
import { LectureContinueNext } from './LectureContinueNext';
import { nextSeriesLecture, type LectureSeries } from '../../../shared/lecture-series';
import { LectureTranscript } from './LectureTranscript';
import { LectureMediaControls } from './LectureMediaControls';
import { setLectureBlur, useLectureBlur, VideoModestyOverlay, warmVideoModesty } from '../modesty/VideoModestyOverlay';
import { AutoTranscribeDialog } from './AutoTranscribeDialog';

const button = 'inline-flex items-center gap-1.5 rounded-lg border border-subtle px-3 py-2 text-sm disabled:opacity-50';
const control = 'rounded-lg border border-subtle bg-surface p-2 text-sm text-main min-w-0';
const SAVE_EVERY_MS = 1000;
const LECTURE_DRAFT_PREFIX = 'lecture.note.draft.v1:';
const LECTURE_LINKS_KEY = 'media.lecture-links.v1';

function extractNoteBody(content: string, lectureId: string): string {
  return content.replace(new RegExp(`!?\\[\\[(?:[^:\\]|]+::)?media:${lectureId}:[^\\]]+\\]\\]\\s*`, 'gu'), '').trim();
}

function Player({ lecture, seek, onChanged, next, onNext, onProgress, autoplay, series, menu }: {
  lecture: Lecture; seek: number | null; onChanged: (lecture: Lecture) => void;
  series: LectureSeries | undefined; next: ReturnType<typeof nextSeriesLecture>; onNext: () => void; onProgress: () => Promise<void>; autoplay: boolean;
  menu: React.ReactNode;
}) {
  const { t, dir, books, openBookForReading } = useWorkspace();
  const { linkHandlers, linkMenuItems } = useOpenStudyLink();
  const { notes, refresh: refreshNotes } = useStudyNotes();
  const media = useRef<HTMLVideoElement>(null);
  const restoredRef = useRef(false);
  const [layout, setLayout] = useState<'overlay' | 'study'>(() => {
    try { return localStorage.getItem('baglib.lectures.layout') === 'study' ? 'study' : 'overlay'; } catch { return 'overlay'; }
  });
  const switchLayout = () => {
    const nextLayout = layout === 'study' ? 'overlay' : 'study';
    setLayout(nextLayout);
    try { localStorage.setItem('baglib.lectures.layout', nextLayout); } catch { /* Playback remains usable when storage is unavailable. */ }
  };
  const [ended, setEnded] = useState<number | null>(null);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [captions, setCaptions] = useState(true);
  const [transcript, setTranscript] = useState(false);
  const [transcribeOpen, setTranscribeOpen] = useState(false);
  const [subtitleError, setSubtitleError] = useState(false);
  const subtitleRequest = useRef(0);
  const [now, setNow] = useState(0);
  const [failed, setFailed] = useState(false);
  const [section, setSection] = useState('');
  const [draft, setDraft] = useState('');
  const [draftMoment, setDraftMoment] = useState<number | null>(null);
  const [noteStatus, setNoteStatus] = useState<'saved' | 'failed' | 'saving' | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');
  const [linkedWorkId, setLinkedWorkId] = useState('');
  const [seriesError, setSeriesError] = useState(false);
  const api = window.electronAPI.lectures;
  const draftRef = useRef({ text: '', at: 0 });
  useEffect(() => {
    draftRef.current = { text: draft, at: draftMoment ?? media.current?.currentTime ?? 0 };
  }, [draft, draftMoment]);

  useEffect(() => {
    let alive = true;
    const request = ++subtitleRequest.current;
    void api.subtitles(lecture.id).then(loaded => {
      if (alive && request === subtitleRequest.current) setCues(loaded?.cues ?? []);
    }).catch(() => { if (alive && request === subtitleRequest.current) setSubtitleError(true); });
    return () => { alive = false; };
  }, [api, lecture.id, lecture.path]);

  useEffect(() => {
    let alive = true;
    void window.electronAPI?.settings?.get(LECTURE_LINKS_KEY).then(saved => {
      if (!alive || !saved || typeof saved !== 'object') return;
      const map = saved as Record<string, { workId?: string }>;
      setLinkedWorkId(map[lecture.id]?.workId ?? '');
    }).catch(() => {});
    return () => { alive = false; };
  }, [lecture.id]);

  const updateLinkedWork = async (workId: string) => {
    setLinkedWorkId(workId);
    try {
      const existing = (await window.electronAPI?.settings?.get(LECTURE_LINKS_KEY) ?? {}) as Record<string, { workId?: string }>;
      await window.electronAPI?.settings?.set(LECTURE_LINKS_KEY, { ...existing, [lecture.id]: { workId } });
    } catch { /* Non-fatal if settings unavailable in unit test stub */ }
  };

  const loadSubtitles = async () => {
    const request = ++subtitleRequest.current;
    try {
      const loaded = await api.subtitles(lecture.id, true);
      if (loaded && request === subtitleRequest.current) { setCues(loaded.cues); setCaptions(true); setSubtitleError(false); }
    } catch { if (request === subtitleRequest.current) setSubtitleError(true); }
  };
  const active = activeCueIndex(cues, now);
  const linked = useMemo(() => notes.flatMap(noteItem => studyLinks(noteItem.content).filter(link => link.target.startsWith(`media:${lecture.id}:`)).map(link => ({ note: noteItem, link, seconds: Number(link.target.split(':')[2]) }))).sort((first, second) => first.seconds - second.seconds), [notes, lecture.id]);

  const save = useCallback((forceCompleted?: boolean) => {
    if (!restoredRef.current) return;
    const element = media.current;
    if (!element) return;
    const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : 0;
    const pos = Number.isFinite(element.currentTime) && element.currentTime >= 0 ? element.currentTime : 0;
    if (!duration && pos === 0 && !forceCompleted) return;
    const isCompleted = Boolean(forceCompleted || lecture.completed || element.ended || (duration > 0 && pos / duration >= 0.95));
    if (isCompleted && !lecture.completed) onChanged({ ...lecture, completed: true, position: pos });
    return api.saveProgress(lecture.id, { position: pos, rate: element.playbackRate, completed: isCompleted });
  }, [api, lecture, onChanged]);
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    let alive = true;
    restoredRef.current = false;
    void Promise.resolve(api.progress(lecture.id)).then(saved => {
      const element = media.current;
      if (!alive || !element) return;
      const start = seek ?? saved?.position ?? 0;
      const rate = saved?.rate ?? 1;
      const apply = () => {
        if (!alive) return;
        try {
          if (start > 0) element.currentTime = start;
          element.playbackRate = rate;
        } catch { /* Media element may not support seeking before metadata in stub environments */ }
        restoredRef.current = true;
        setNow(element.currentTime || start);
      };
      if (element.readyState >= 1) apply();
      else {
        element.addEventListener('loadedmetadata', apply, { once: true });
        element.addEventListener('error', () => { restoredRef.current = true; }, { once: true });
      }
    }).catch(() => { restoredRef.current = true; });
    const timer = setInterval(() => { if (media.current && !media.current.paused) void saveRef.current(); }, SAVE_EVERY_MS);
    return () => { alive = false; clearInterval(timer); void saveRef.current(); };
  }, [api, lecture.id, lecture.path, seek]);

  const go = (seconds: number) => {
    const element = media.current;
    if (!element) return;
    restoredRef.current = true;
    element.currentTime = seconds;
    setNow(seconds);
    void save();
    void element.play().catch(() => {});
  };
  const label = useCallback((seconds: number) => `${lecture.title} · ${clockTime(seconds)}`, [lecture.title]);

  // Inline note draft persistence & flush-on-close so typing and immediately closing loses nothing.
  useEffect(() => {
    let alive = true;
    void Promise.resolve(window.electronAPI?.settings?.get(LECTURE_DRAFT_PREFIX + lecture.id)).then(saved => {
      if (!alive || !saved || typeof saved !== 'object') return;
      const value = saved as { text?: string; at?: number };
      if (typeof value.text === 'string' && value.text.trim()) {
        setDraft(value.text);
        if (typeof value.at === 'number' && Number.isFinite(value.at)) setDraftMoment(value.at);
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, [lecture.id]);

  const flushDraftToNote = useCallback(async () => {
    const current = draftRef.current;
    const text = current.text.trim();
    if (!text) return true;
    draftRef.current = { text: '', at: 0 };
    const at = Number.isFinite(current.at) && current.at >= 0 ? current.at : (media.current?.currentTime ?? 0);
    try {
      await window.electronAPI?.studyNotes?.save?.({
        title: studyNoteHeading(text),
        content: studyLinkText(lectureTarget(lecture.id, at), label(at)) + '\n\n' + text,
        aliases: [],
        tags: [],
        ...(linkedWorkId ? { workId: linkedWorkId } : {}),
      });
      await window.electronAPI?.settings?.set?.(LECTURE_DRAFT_PREFIX + lecture.id, null);
      window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
    } catch { /* Keep draft in settings if save fails */ }
    return true;
  }, [lecture.id, label, linkedWorkId]);

  const flushDraftRef = useRef(flushDraftToNote);
  flushDraftRef.current = flushDraftToNote;

  useEffect(() => {
    const guard = registerCloseGuard(async () => {
      await Promise.resolve(saveRef.current());
      await flushDraftRef.current();
      return true;
    });
    return () => {
      guard();
      void flushDraftRef.current();
    };
  }, [lecture.id]);

  // The companion note pane reads the playback time when it needs it, so links and line stamps are exact.
  useCompanionContext('lectures', () => {
    const at = media.current?.currentTime ?? 0;
    return { kind: 'lecture', target: lectureTarget(lecture.id, at), label: label(at) };
  }, [lecture.id, lecture.title]);
  const note = () => { const at = media.current?.currentTime ?? 0; passageNote(lectureTarget(lecture.id, at), label(at)); };
  const saveNote = async () => {
    if (!draft.trim() || noteStatus === 'saving') return;
    const text = draft.trim();
    const at = draftMoment ?? media.current?.currentTime ?? 0;
    draftRef.current = { text: '', at: 0 };
    setNoteStatus('saving');
    try {
      await window.electronAPI.studyNotes.save({
        title: studyNoteHeading(text),
        content: studyLinkText(lectureTarget(lecture.id, at), label(at)) + '\n\n' + text,
        aliases: [],
        tags: [],
        ...(linkedWorkId ? { workId: linkedWorkId } : {}),
      });
      await window.electronAPI?.settings?.set?.(LECTURE_DRAFT_PREFIX + lecture.id, null).catch(() => {});
      window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
      setDraft(''); setDraftMoment(null); setNoteStatus('saved');
    } catch { setNoteStatus('failed'); }
  };
  const startEditNote = (item: StudyNote) => {
    const parts = lectureNoteParts(item.content, lecture.id);
    if (!parts) return;
    setNoteStatus(null);
    setEditingNoteId(item.id);
    setEditingNoteText(parts.words);
  };
  const saveEditedNote = async (item: StudyNote) => {
    const parts = lectureNoteParts(item.content, lecture.id);
    const text = editingNoteText.trim();
    if (!parts || !text) return;
    try {
      // On the version shown here: a change made elsewhere meanwhile is refused, not written over.
      await window.electronAPI.studyNotes.save({
        id: item.id,
        title: item.title && item.title !== studyNoteHeading(parts.words) ? item.title : studyNoteHeading(text) || item.title,
        content: /\n\s*$/u.test(parts.moment) ? parts.moment + text : `${parts.moment.trimEnd()}\n\n${text}`,
        aliases: item.aliases ?? [],
        tags: item.tags ?? [],
        workId: item.workId,
        expectedRevision: item.revision,
      });
      setEditingNoteId(null);
      setEditingNoteText('');
      window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
      await refreshNotes();
    } catch { setNoteStatus('failed'); }
  };
  const deleteLinkedNote = async (item: StudyNote) => {
    try {
      await window.electronAPI.studyNotes.remove(item.id);
      if (editingNoteId === item.id) { setEditingNoteId(null); setEditingNoteText(''); }
      window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
      await refreshNotes();
    } catch { setNoteStatus('failed'); }
  };
  const relinkFile = async () => {
    try {
      const updated = await api.relink(lecture.id);
      if (updated) {
        setFailed(false);
        onChanged(updated);
        await onProgress();
      }
    } catch { setFailed(true); }
  };
  const setAutoplay = async (enabled: boolean) => {
    if (!series) return;
    try { await api.series.update(series.id, { autoplayNext: enabled }); await onProgress(); setSeriesError(false); }
    catch { setSeriesError(true); }
  };
  const shot = async () => {
    const element = media.current;
    if (!element || !element.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = element.videoWidth; canvas.height = element.videoHeight;
    canvas.getContext('2d')!.drawImage(element, 0, 0);
    const at = element.currentTime;
    const id = await api.saveShot(lecture.id, canvas.toDataURL('image/png'));
    passageNote(lectureTarget(lecture.id, at, id), label(at), '', true);
  };
  const addSection = () => {
    const sections = [...lecture.sections, { title: section.trim(), start: Math.floor(media.current?.currentTime ?? 0) }];
    void api.update(lecture.id, { sections }).then(updated => { setSection(''); onChanged(updated); });
  };
  const removeSection = (index: number) => { void api.update(lecture.id, { sections: lecture.sections.filter((_, position) => position !== index) }).then(onChanged); };
  const current = [...lecture.sections].reverse().find(item => item.start <= now);
  const attachableBooks = useMemo(() => books.filter(b => b.id !== lecture.id && b.workType !== 'lecture'), [books, lecture.id]);
  const linkedBook = useMemo(() => attachableBooks.find(b => b.id === linkedWorkId), [attachableBooks, linkedWorkId]);

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <h2 dir="auto" className="font-display text-lg font-bold break-words">{lecture.title}</h2>
        {(lecture.completed || ended !== null) && <span data-lecture-completed className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">{t('lectureCompleted')}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button data-lecture-layout-switch type="button" className={button} aria-pressed={layout === 'study'} onClick={switchLayout}><Columns2 size={16} />{t(layout === 'study' ? 'lectureOverlayLayout' : 'lectureStudyLayout')}</button>
        {menu}
      </div>
    </div>
    {lecture.missing && (
      <div role="alert" data-lecture-missing className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm">
        <span dir="auto" className="min-w-0 flex-1 break-all">{t('lectureFileMissing', { path: lecture.path })}</span>
        <button data-lecture-relink type="button" className={button} onClick={() => void relinkFile()}><Link2 className="size-4" />{t('lectureRelinkFile')}</button>
      </div>
    )}
    <div className={layout === 'study' ? 'grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_var(--lecture-tools,18rem)]' : 'space-y-4'}>
    <div className="min-w-0 space-y-3">
    <LectureMediaControls audio={lecture.kind === 'audio'} study={layout === 'study'} sections={lecture.sections} onSave={() => void save()} subtitleControls={{ available: cues.length > 0, enabled: captions, toggle: () => setCaptions(value => !value) }}>
    {/* The player stays left-to-right so its timeline runs the way time is shown. */}
    <video key={`${lecture.id}:${lecture.path}`} ref={media} src={localAssetUrl(lecture.path)} crossOrigin="anonymous" autoPlay={autoplay} preload="metadata" dir="ltr" data-lecture-player
      className={lecture.kind === 'audio' ? 'hidden' : 'w-full max-h-[60vh] rounded-xl bg-black'}
      onTimeUpdate={event => setNow(event.currentTarget.currentTime)} onPause={() => void save()} onSeeked={event => { setNow(event.currentTarget.currentTime); void save(); }} onRateChange={() => void save()}
      onPlay={() => setEnded(null)} onEnded={event => { setEnded(event.timeStamp); void Promise.resolve(save(true)).then(onProgress); }}
      onError={() => setFailed(true)} onLoadedMetadata={() => setFailed(false)} />
    <VideoModestyOverlay video={media} audio={lecture.kind === 'audio'} />
    {captions && active >= 0 && <div data-lecture-subtitle dir={isRtlCue(cues[active].text) ? 'rtl' : 'ltr'} className={'pointer-events-none text-center whitespace-pre-wrap text-lg sm:text-xl leading-relaxed text-white ' + (lecture.kind === 'audio' ? 'relative px-3 py-4' : 'absolute inset-x-3 bottom-20')} style={{ textShadow: '0 1px 3px black, 1px 0 2px black, -1px 0 2px black' }}>{cues[active].text}</div>}
    </LectureMediaControls>
    {ended !== null && next && <LectureContinueNext key={ended} title={next.next.title} autoplay={next.series.autoplayNext} onNext={onNext} />}
    {failed && !lecture.missing && (
      <div role="alert" data-lecture-unplayable className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm leading-relaxed">
        <span>{t('lectureUnplayable')}</span>
        <button data-lecture-relink type="button" className={button} onClick={() => void relinkFile()}><Link2 className="size-4" />{t('lectureRelinkFile')}</button>
      </div>
    )}
    <div className="flex flex-wrap items-center gap-2" dir={dir}>
      <button data-load-subtitles type="button" className={button} onClick={() => void loadSubtitles()}>{t('lectureLoadSubtitles')}</button>
      <button data-lecture-transcribe type="button" className={button} onClick={() => setTranscribeOpen(true)}>{t(cues.length > 0 ? 'lectureRetranscribe' : 'lectureTranscribe')}</button>
      {cues.length > 0 && layout === 'overlay' && <button data-toggle-transcript type="button" className={button} aria-expanded={transcript} onClick={() => setTranscript(value => !value)}>{t('lectureTranscript')}</button>}
      {layout === 'overlay' && <button type="button" className={button} onClick={note}><NotebookPen className="size-4" />{t('lectureNoteHere')}</button>}
      <button type="button" className={button} disabled={lecture.kind === 'audio'} onClick={() => void shot()}><Camera className="size-4" />{t('lectureShot')}</button>
      <button type="button" data-lecture-add-to-list className={button} onClick={() => { const at = media.current?.currentTime ?? 0; addPlaceToList({ kind: 'lecture', itemRef: lectureListRef(lecture.id, at), label: label(at) }); }}><ListPlus className="size-4" />{t('listsAddMoment')}</button>
      <bdi className="text-xs text-muted">{clockTime(now)}{current && <> · <span dir="auto">{current.title}</span></>}</bdi>
    </div>
    <div className="flex flex-wrap items-center gap-2 text-xs" dir={dir}>
      <label className="inline-flex items-center gap-1.5 min-w-0">
        <BookOpen className="size-3.5 text-muted shrink-0" />
        <span className="text-muted shrink-0">{t('lectureLinkedBook')}:</span>
        <select data-lecture-linked-book aria-label={t('lectureLinkedBook')} value={linkedWorkId} onChange={event => void updateLinkedWork(event.target.value)} className="rounded border border-subtle bg-surface px-2 py-1 text-xs min-w-0 max-w-[16rem] truncate">
          <option value="">{t('lectureNoLinkedBook')}</option>
          {attachableBooks.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
        </select>
      </label>
      {linkedBook && (
        <button data-lecture-open-linked-book type="button" className="underline text-xs font-medium" onClick={() => openBookForReading(linkedBook)}>
          {t('lectureOpenLinkedBook')}
        </button>
      )}
    </div>
    {series && <label className="flex items-center gap-2 text-sm leading-relaxed"><input data-lecture-autoplay type="checkbox" checked={series.autoplayNext} onChange={event => void setAutoplay(event.target.checked)} />{t('lectureSeriesAutoplay')}</label>}
    {seriesError && <p role="alert" className="text-sm">{t('lectureSeriesError')}</p>}
    {subtitleError && <p role="alert" className="text-sm leading-relaxed">{t('lectureSubtitleError')}</p>}
    </div>
    <aside data-lecture-study-tools className="min-w-0 space-y-4">
    <section data-lecture-notes className="space-y-2">
      <h3 className="text-sm font-bold">{t('lectureNotes')}</h3>
      <form data-lecture-inline-notes className="space-y-2" onSubmit={event => { event.preventDefault(); void saveNote(); }}>
        <textarea data-lecture-note-editor dir="auto" rows={6} maxLength={20000} value={draft} disabled={noteStatus === 'saving'} aria-label={t('lectureNotes')} placeholder={t('notePanelPlaceholder')} className="w-full resize-y rounded-lg border border-subtle bg-canvas p-3 text-sm leading-loose" onChange={event => {
          const val = event.target.value;
          const at = draftMoment ?? media.current?.currentTime ?? 0;
          if (!draft.trim() && val.trim()) setDraftMoment(at);
          else if (!val.trim()) setDraftMoment(null);
          setDraft(val);
          setNoteStatus(null);
          void window.electronAPI?.settings?.set?.(LECTURE_DRAFT_PREFIX + lecture.id, val.trim() ? { text: val, at, updatedAt: Date.now() } : null).catch(() => {});
        }} onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void saveNote(); } }} />
        <button data-lecture-note-save type="submit" className={button} disabled={!draft.trim() || noteStatus === 'saving'}>{t('notePanelSave')}</button>
        {noteStatus && noteStatus !== 'saving' && <p role={noteStatus === 'failed' ? 'alert' : 'status'} className="text-xs leading-relaxed">{t(noteStatus === 'saved' ? 'notePanelSaved' : 'studyActionFailed')}</p>}
      </form>
      {linked.length === 0 && <p className="text-xs text-muted">{t('lectureNoNotes')}</p>}
      <ul className="space-y-1">{linked.map(({ note: item, link, seconds }) => {
        const target = `note:${item.id}`;
        const isEditing = editingNoteId === item.id;
        return <ContextMenu as="li" tabIndex={-1} key={`${item.id}-${link.start}`} data-lecture-note-item={item.id} className="space-y-1 rounded-lg border border-subtle p-1.5 text-sm" items={linkMenuItems(target)}>
          <div className="flex items-center gap-1.5 min-w-0">
            <button data-lecture-note-jump type="button" className="underline shrink-0" onClick={() => go(seconds)}><bdi>{clockTime(seconds)}</bdi></button>
            <button data-lecture-note-open type="button" dir="auto" className="min-w-0 flex-1 truncate text-start" {...linkHandlers(target)}>{picturesAsWords(extractNoteBody(item.content, lecture.id)) || item.title}</button>
            {lectureNoteParts(item.content, lecture.id) && <button data-lecture-note-edit type="button" className="p-1 rounded border border-subtle shrink-0" aria-label={t('lectureEditNote')} title={t('lectureEditNote')} onClick={() => startEditNote(item)}><Pencil className="size-3" /></button>}
            <button data-lecture-note-delete type="button" className="p-1 rounded border border-subtle shrink-0" aria-label={t('lectureDeleteNote')} title={t('lectureDeleteNote')} onClick={() => void deleteLinkedNote(item)}><Trash2 className="size-3" /></button>
          </div>
          {isEditing && (
            <div className="flex items-center gap-1 pt-1">
              <textarea data-lecture-note-edit-input dir="auto" rows={4} aria-label={t('lectureEditNote')} value={editingNoteText} onChange={event => setEditingNoteText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void saveEditedNote(item); } else if (event.key === 'Escape') { setEditingNoteId(null); } }} className={`${control} flex-1 resize-y py-1 text-xs leading-loose`} />
              <button data-lecture-note-edit-save type="button" className="p-1 rounded border border-subtle" aria-label={t('save')} title={t('save')} onClick={() => void saveEditedNote(item)}><Check className="size-3" /></button>
              <button data-lecture-note-edit-cancel type="button" className="p-1 rounded border border-subtle" aria-label={t('cancel')} title={t('cancel')} onClick={() => setEditingNoteId(null)}><X className="size-3" /></button>
            </div>
          )}
        </ContextMenu>;
      })}</ul>
    </section>
    <section data-lecture-sections className="space-y-2">
      <h3 className="text-sm font-bold">{t('lectureSections')}</h3>
      <p className="text-xs text-muted">{t(lecture.sectionSource === 'file' ? 'lectureSectionsFromFile' : lecture.sectionSource === 'user' ? 'lectureSectionsFromUser' : 'lectureSectionsNone')}</p>
      <ol className="space-y-1">{lecture.sections.map((item, index) => <li key={`${item.start}-${index}`} data-lecture-section-item={index} className="flex items-center gap-2">
        <button data-lecture-section-jump type="button" aria-current={current === item} className={`flex-1 min-w-0 rounded-lg border px-3 py-1.5 text-start text-sm ${current === item ? 'border-pale-sky-500' : 'border-subtle'}`} onClick={() => go(item.start)}><bdi className="text-xs text-muted">{clockTime(item.start)}</bdi> <span dir="auto">{item.title}</span></button>
        <button data-lecture-section-remove type="button" className="p-1.5 rounded-lg border border-subtle" aria-label={t('pathwayRemoveItem')} title={t('pathwayRemoveItem')} onClick={() => removeSection(index)}><Trash2 className="size-3" /></button>
      </li>)}</ol>
      <div className="flex flex-wrap gap-2"><input data-lecture-section-input className={`${control} min-w-0 flex-1 basis-40`} value={section} onChange={event => setSection(event.target.value)} maxLength={300} placeholder={t('lectureSectionTitle')} aria-label={t('lectureSectionTitle')} dir="auto" /><button data-lecture-section-add type="button" className={button} disabled={!section.trim()} onClick={addSection}><Plus className="size-4" />{t('lectureAddSection')}</button></div>
    </section>
    {cues.length > 0 && (layout === 'study' || transcript) && <LectureTranscript cues={cues} active={active} onSeek={go} onNote={at => passageNote(lectureTarget(lecture.id, at), label(at))} />}
    </aside>
    </div>
    {transcribeOpen && (
      <AutoTranscribeDialog
        lectureId={lecture.id}
        title={lecture.title}
        filePath={lecture.path}
        onClose={() => setTranscribeOpen(false)}
        onCompleted={newCues => {
          setCues(newCues);
          setCaptions(true);
          setSubtitleError(false);
        }}
        onOpenTranscript={newCues => {
          setCues(newCues);
          setCaptions(true);
          setTranscript(true);
          setSubtitleError(false);
          setTranscribeOpen(false);
        }}
      />
    )}
  </div>;
}

/** Local lectures and talks. Audiobooks stay in the reader, paired with their text. */
export function LecturesView() {
  const { t, dir, refreshBooks, refreshTags } = useWorkspace();
  const [dropError, setDropError] = useState(false);
  const dropping = useRef(false);
  const [series, setSeries] = useState<LectureSeries[]>([]);
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const [selected, setSelected] = useState<{ id: string; seek: number | null; autoplay?: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const api = window.electronAPI.lectures;
  const tab = useOptionalTab();
  const tabRef = useRef(tab);
  useEffect(() => { warmVideoModesty(); }, []);
  const lectureBlur = useLectureBlur();
  useEffect(() => { tabRef.current = tab; }, [tab]);
  const selectedRef = useRef(selected);
  useEffect(() => { selectedRef.current = selected; });
  const registerSnapshot = tab?.registerSnapshot;
  const tabId = tab?.id;
  useEffect(() => {
    if (!registerSnapshot) return;
    return registerSnapshot({
      saveState: () => {
        const media = tabId ? document.querySelector<HTMLMediaElement>(`[data-tab-panel="${CSS.escape(tabId)}"] [data-lecture-player]`) : null;
        return {
          version: 1,
          data: {
            lectureId: selectedRef.current?.id,
            seek: media && Number.isFinite(media.currentTime) ? media.currentTime : selectedRef.current?.seek ?? 0,
          },
        };
      },
      restoreState: snapshot => {
        const data = readSnapshot<{ lectureId?: string; seek?: number }>(snapshot, 1, {
          lectureId: v => typeof v === 'string',
          seek: v => typeof v === 'number' && Number.isFinite(v),
        });
        if (data.lectureId) setSelected({ id: data.lectureId, seek: data.seek ?? null, autoplay: false });
      },
    });
  }, [registerSnapshot, tabId]);
  useEffect(() => {
    const open = (event?: Event) => {
      if (event && !isTabEventTarget(tabRef.current, event)) return;
      const target = consumeLecture(tabRef.current);
      if (target) setSelected({ id: target.id, seek: target.seconds });
    };
    void Promise.all([api.list(), api.series.list()]).then(([rows, groups]) => { setLectures(rows); setSeries(groups); open(); }).catch(() => setFailed(true));
    window.addEventListener(LECTURE_OPEN_EVENT, open);
    return () => window.removeEventListener(LECTURE_OPEN_EVENT, open);
  }, [api]);
  const refreshSeries = useCallback(async () => { setSeries(await api.series.list()); }, [api]);
  const lecture = lectures.find(item => item.id === selected?.id);
  const acceptAdded = async (added: Lecture[]) => {
    setLectures(await api.list());
    if (added[0]) setSelected({ id: added[0].id, seek: null });
    await refreshBooks();
    await refreshTags();
    await refreshSeries();
  };
  const add = (folder = false) => { void api.add(folder).then(acceptAdded).catch(error => { if (String(error).includes('unsupported-media')) setDropError(true); else setFailed(true); }); };
  const drop = async (event: React.DragEvent) => {
    event.preventDefault(); event.stopPropagation();
    if (dropping.current) return;
    dropping.current = true;
    setDropError(false);
    try {
      const paths = await Promise.all(Array.from(event.dataTransfer.files).map(resolveDroppedFilePath));
      const split = splitLectureDrop(paths);
      if (split.unsupported.length) { setDropError(true); return; }
      await acceptAdded(await api.addPaths(paths));
    } catch { setDropError(true); }
    finally { dropping.current = false; }
  };
  const remove = (id: string) => { if (window.confirm(t('lectureRemoveConfirm'))) void api.remove(id).then(() => { setLectures(current => current.filter(item => item.id !== id)); setSelected(null); void refreshSeries(); void refreshBooks(); }).catch(() => setFailed(true)); };

  const screenMenu = (
    <ScreenSettingsMenu
      screen="lectures"
      items={[
        {
          id: 'import-lectures',
          label: t('lectureImport'),
          icon: <FolderInput className="size-3.5" />,
          onSelect: () => add(true),
        },
        // KEY-732: only when the picture filter is installed and on; otherwise there is nothing to switch.
        ...(lectureBlur.available ? [{
          id: 'lecture-face-blur',
          label: t('lectureFaceBlur'),
          icon: <EyeOff className="size-3.5" />,
          checked: lectureBlur.on,
          onSelect: () => setLectureBlur(!lectureBlur.on),
        }] : []),
      ]}
    />
  );

  return <div dir={dir} data-lecture-drop onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }} onDrop={event => void drop(event)} className="flex-1 min-h-0 flex flex-col bg-canvas overflow-hidden">
    {dropError && <p data-lecture-drop-error role="alert" className="shrink-0 mx-4 mt-2 text-sm leading-relaxed text-danger">{t('lectureUnsupportedDrop')}</p>}
    {failed && <p role="alert" className="shrink-0 mx-4 mt-2 text-sm text-danger">{t('pathwayError')}</p>}
    <div className="flex-1 min-h-0 flex overflow-hidden">
      <LectureSeriesList lectures={lectures} series={series} selected={selected?.id} onSelect={id => setSelected({ id, seek: null })} onRemove={remove} onChanged={refreshSeries} />
      <main className="flex-1 min-w-0 overflow-y-auto p-4">
        {lecture ? <Player key={`${lecture.id}:${selected?.seek}`} lecture={lecture} series={series.find(group => group.items.some(item => item.workId === lecture.id))} seek={selected?.seek ?? null} autoplay={!!selected?.autoplay} next={nextSeriesLecture(series, lecture.id)} onNext={() => { const next = nextSeriesLecture(series, lecture.id); if (next) setSelected({ id: next.next.workId, seek: 0, autoplay: true }); }} onProgress={refreshSeries} onChanged={updated => setLectures(current => current.map(item => item.id === updated.id ? updated : item))} menu={screenMenu} /> : <div className="flex items-start justify-between gap-3"><p className="pt-1.5 text-sm text-muted">{t('lecturePick')}</p>{screenMenu}</div>}
      </main>
    </div>
  </div>;
}
