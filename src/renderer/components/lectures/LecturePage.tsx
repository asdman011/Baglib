'use client';
/**
 * KEY-823: one lecture. Under the video there is only the sentence that is being said and one line to write in; beside it, what
 * is said and one's notes. Everything else is in ⋯.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, BookOpen, Check, CheckCircle2, ExternalLink, EyeOff, FileText, FileX, FolderOpen, Link2, ListOrdered, ListPlus, MoreHorizontal, PenLine, PictureInPicture2, Play, RotateCcw, RotateCw, Search, Settings, SkipForward, Trash2, WandSparkles, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useEdition } from '../../hooks/useEdition';
import { localizeDigits } from '../dashboard/planner-helpers';
import { StepCircleOf } from '../steps/StepCircle';
import { useStepProgress } from '../../hooks/useStepProgress';
import { isWholeLecture } from '../../../shared/step-parts';
import { useAddToPathway } from '../steps/AddToPathway';
import { BAR_ICON, BarAction, BarName, BarSearch, ScreenBar } from '../ui/ScreenBar';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { useToastOptional } from '../ui/Toast';
import { addPlaceToList } from '../lists/PersonalListControls';
import { setLectureBlur, VideoModestyOverlay } from '../modesty/VideoModestyOverlay';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { registerCloseGuard } from '../../utils/close-guard';
import { openScreenSettings } from '../../utils/settings-navigation';
import { localAssetUrl } from '../../utils/file-path-helper';
import { lectureListRef } from '../../../shared/personal-lists';
import { clockTime, nearestRate, type Lecture, type LectureSection } from '../../../shared/lectures';
import { videoAddress } from '../../../shared/online-lectures';
import { YouTubePlayer } from '../../libs/youtube-player';
import type { LecturePlayer } from './lecture-player';
import { resolveLectureOpenPosition } from './lecture-media-state';
import { nextSeriesLecture, type LectureSeries } from '../../../shared/lecture-series';
import { isRtlCue, type SubtitleCue } from '../../../shared/subtitles';
import { askTranscription, LECTURE_TRANSCRIBED_EVENT, lectureTranscribing } from '../../libs/lecture-transcribing';
import { LectureColumn, type LectureTab } from './LectureColumn';
import { LectureContinueNext } from './LectureContinueNext';
import { LectureBookDialog, LectureSectionsDialog, restoreLectureSection } from './LectureDialogs';
import { LectureMediaControls } from './LectureMediaControls';
import { keepPicture } from '../../libs/note-pictures';
import { LectureNoteLine, type LectureNoteLineHandle } from './LectureNoteLine';
import { OnlineLectureFilm } from './OnlineLectureFilm';
import { droppedFileName } from './lecture-drop';
import { notesOfLecture, saidAt } from './lecture-notes';

const SAVE_EVERY_MS = 1000;
const LECTURE_LINKS_KEY = 'media.lecture-links.v1';
const quiet = 'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus';

export function LecturePage({ lecture, seek, autoplay, series, next, nextDuration, blur, onBack, onChanged, onNext, onProgress, onRemove }: {
  lecture: Lecture; seek: number | null; autoplay: boolean; series: LectureSeries | undefined; next: ReturnType<typeof nextSeriesLecture>; nextDuration?: number;
  blur: { available: boolean; on: boolean }; onBack: () => void; onChanged: (lecture: Lecture) => void; onNext: () => void; onProgress: () => Promise<void>; onRemove: () => void;
}) {
  const { t, dir, lang, books, openBookForReading } = useWorkspace();
  const transcriptionSoon = useEdition().featuresSoon.includes('transcription');
  const toast = useToastOptional();
  const { notes } = useStudyNotes();
  // A lecture that plays from YouTube is asked the same things as a file, through its own player (KEY-835).
  const [online] = useState(() => lecture.online ? new YouTubePlayer(lecture.online.videoId) : null);
  const pageRef = useRef<HTMLDivElement>(null);
  const media = useRef<LecturePlayer | null>(online);
  const file = media as React.RefObject<HTMLVideoElement | null>;
  const line = useRef<LectureNoteLineHandle>(null);
  const restoredRef = useRef(false);
  const completedRef = useRef(Boolean(lecture.completed));
  const durationRef = useRef(lecture.duration);
  const autoplayRef = useRef(autoplay);
  const sectionsRef = useRef<LectureSection[]>(lecture.sections);
  useEffect(() => { if (lecture.completed) completedRef.current = true; }, [lecture.completed]);
  useEffect(() => { durationRef.current = lecture.duration; }, [lecture.duration]);
  useEffect(() => { autoplayRef.current = autoplay; }, [autoplay]);
  useEffect(() => { sectionsRef.current = lecture.sections; }, [lecture.sections]);
  const api = window.electronAPI.lectures;
  const [ended, setEnded] = useState<number | null>(null);
  const [heardPrompt, setHeardPrompt] = useState(false);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  // The words are under the video already; over it they come in full screen, or when they are asked for.
  const [captions, setCaptions] = useState<boolean | null>(null);
  const [full, setFull] = useState(false);
  const [dialog, setDialog] = useState<'sections' | 'book' | null>(null);
  const [fault, setFault] = useState<'subtitles' | 'series' | 'player' | null>(null);
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [written, setWritten] = useState(false);
  const [now, setNow] = useState(0);
  const [tab, setTab] = useState<LectureTab>('said');
  const [query, setQuery] = useState('');
  const [narrow, setNarrow] = useState(false);
  const [narrowSearch, setNarrowSearch] = useState(false);
  const [linkedWorkId, setLinkedWorkId] = useState('');

  useEffect(() => {
    const element = pageRef.current;
    if (!element) return;
    const measure = (width?: number) => {
      const current = width ?? element.clientWidth;
      if (current > 0) {
        const isNarrow = current <= 820;
        setNarrow(isNarrow);
        if (!isNarrow) setNarrowSearch(false);
      }
    };
    measure();
    const watch = new ResizeObserver(entries => measure(entries[0]?.contentRect?.width));
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (narrowSearch) pageRef.current?.querySelector<HTMLInputElement>('[data-transcript-search]')?.focus();
  }, [narrowSearch]);

  const subtitleRequest = useRef(0);
  useEffect(() => {
    let alive = true;
    const request = ++subtitleRequest.current;
    void api.subtitles(lecture.id).then(loaded => {
      if (alive && request === subtitleRequest.current) { setCues(loaded?.cues ?? []); setWritten(!!loaded?.written); }
    }).catch(() => { if (alive && request === subtitleRequest.current) setFault('subtitles'); });
    return () => { alive = false; };
  }, [api, lecture.id, lecture.path]);
  // KEY-839: it may be written down in the background, asked for when it was added.
  const beingWritten = useSyncExternalStore(lectureTranscribing.subscribe, lectureTranscribing.state, lectureTranscribing.state).queue.find(item => item.id === lecture.id && (item.state === 'waiting' || item.state === 'working'));
  useEffect(() => {
    const written = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== lecture.id) return;
      const request = ++subtitleRequest.current;
      void api.subtitles(lecture.id).then(loaded => { if (request === subtitleRequest.current) { setCues(loaded?.cues ?? []); setWritten(!!loaded?.written); setFault(null); } }, () => {});
    };
    window.addEventListener(LECTURE_TRANSCRIBED_EVENT, written);
    return () => window.removeEventListener(LECTURE_TRANSCRIBED_EVENT, written);
  }, [api, lecture.id]);
  const loadSubtitles = async () => {
    const request = ++subtitleRequest.current;
    try {
      const loaded = await api.subtitles(lecture.id, true);
      if (loaded && request === subtitleRequest.current) { setCues(loaded.cues); setWritten(!!loaded.written); setTab('said'); setFault(null); }
    } catch { if (request === subtitleRequest.current) setFault('subtitles'); }
  };
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.settings?.get(LECTURE_LINKS_KEY).then(saved => {
      if (alive && saved && typeof saved === 'object') setLinkedWorkId((saved as Record<string, { workId?: string }>)[lecture.id]?.workId ?? '');
    }).catch(() => {});
    return () => { alive = false; };
  }, [lecture.id]);
  const linkBook = async (workId: string) => {
    setLinkedWorkId(workId); setDialog(null);
    try {
      const existing = (await window.electronAPI?.settings?.get(LECTURE_LINKS_KEY) ?? {}) as Record<string, { workId?: string }>;
      await window.electronAPI?.settings?.set(LECTURE_LINKS_KEY, { ...existing, [lecture.id]: { workId } });
    } catch { /* The book stays linked until the lecture is closed. */ }
  };
  useEffect(() => {
    const change = () => setFull(!!document.fullscreenElement?.querySelector('[data-lecture-player]'));
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);

  // Where one is in the lecture: kept every second while it plays, and on leaving; read before anything is written.
  const save = useCallback((finished?: boolean) => {
    const element = media.current;
    if (!restoredRef.current || !element) return;
    const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : 0;
    const position = Number.isFinite(element.currentTime) && element.currentTime >= 0 ? element.currentTime : 0;
    if (!duration && position === 0 && !finished) return;
    const completed = Boolean(finished || lecture.completed || completedRef.current || element.ended || duration > 0 && position / duration >= 0.95);
    if (completed) completedRef.current = true;
    if (completed && !lecture.completed) onChanged({ ...lecture, completed: true, position });
    return api.saveProgress(lecture.id, { position, rate: nearestRate(element.playbackRate), completed });
  }, [api, lecture, onChanged]);
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; });
  useEffect(() => {
    let alive = true;
    restoredRef.current = false;
    setHeardPrompt(false);
    void Promise.resolve(api.progress(lecture.id)).then(saved => {
      const element = media.current;
      if (!alive || !element) return;
      if (saved?.completed) completedRef.current = true;
      const rate = saved?.rate ?? 1;
      const isCompleted = Boolean(saved?.completed || completedRef.current);
      // YouTube's player keeps what it is asked until it is there; without the internet the moment is the one at which one stopped.
      if (online) {
        const resolved = resolveLectureOpenPosition({
          seek,
          savedPosition: saved?.position,
          duration: durationRef.current || online.duration,
          completed: isCompleted,
        });
        if (!restoredRef.current) { online.currentTime = resolved.start; online.playbackRate = rate; }
        restoredRef.current = true;
        setNow(online.currentTime);
        return;
      }
      const apply = () => {
        if (!alive) return;
        const knownDuration = (Number.isFinite(element.duration) && element.duration > 0 ? element.duration : 0) || durationRef.current || 0;
        const resolved = resolveLectureOpenPosition({
          seek,
          savedPosition: saved?.position,
          duration: knownDuration,
          completed: isCompleted,
        });
        try {
          // Moving to where it already stands would count as a jump and close the offer to hear it again.
          if (element.currentTime !== resolved.start) element.currentTime = resolved.start;
          element.playbackRate = rate;
        } catch { /* A media element without its data cannot be moved yet. */ }
        restoredRef.current = true;
        setNow(resolved.start);
        setHeardPrompt(resolved.heardToEnd && !autoplayRef.current);
      };
      if (element.readyState >= 1) apply();
      else {
        element.addEventListener('loadedmetadata', apply, { once: true });
        element.addEventListener('error', () => { restoredRef.current = true; }, { once: true });
      }
    }).catch(() => { restoredRef.current = true; });
    const timer = setInterval(() => { if (media.current && !media.current.paused) void saveRef.current(); }, SAVE_EVERY_MS);
    const guard = registerCloseGuard(async () => { await Promise.resolve(saveRef.current()); return true; });
    return () => { alive = false; clearInterval(timer); guard(); void saveRef.current(); };
  }, [api, lecture.id, lecture.path, online, seek]);

  // What a file says of itself through the element below, YouTube's player says here.
  const [length, setLength] = useState(lecture.duration ?? 0);
  const heard = useRef<Record<string, (event: Event) => void>>({});
  useEffect(() => { heard.current = {
    timeupdate: () => setNow(online!.currentTime), pause: () => void save(), seeked: () => { setNow(online!.currentTime); void save(); }, ratechange: () => void save(), play: () => setEnded(null),
    ended: event => { setEnded(event.timeStamp); void Promise.resolve(save(true)).then(onProgress); },
    durationchange: () => { setLength(online!.duration); void api.saveDuration?.(lecture.id, online!.duration)?.catch(() => {}); },
  }; });
  useEffect(() => {
    if (!online) return;
    const hear = (event: Event) => heard.current[event.type]?.(event), names = Object.keys(heard.current);
    for (const name of names) online.addEventListener(name, hear);
    if (autoplay) void online.play();
    return () => { for (const name of names) online.removeEventListener(name, hear); };
  }, [online, autoplay]);

  const go = (seconds: number) => {
    const element = media.current;
    if (!element) return;
    until.current = Infinity;
    restoredRef.current = true;
    setHeardPrompt(false);
    element.currentTime = seconds;
    setNow(seconds);
    void save();
    void element.play().catch(() => {});
  };
  // Hears one sentence, for the one who corrects it: it stops where the sentence ends.
  const until = useRef(Infinity);
  useEffect(() => { if (now >= until.current) { until.current = Infinity; media.current?.pause(); } }, [now]);
  const hearCue = (cue: SubtitleCue) => { go(cue.start); until.current = cue.end; };
  const correctCue = async (cue: SubtitleCue, text: string) => {
    const request = ++subtitleRequest.current, loaded = await api.correct(lecture.id, cue, text);
    if (loaded && request === subtitleRequest.current) { setCues(loaded.cues); setWritten(!!loaded.written); }
  };
  const step = (seconds: number) => { const element = media.current; if (element && Number.isFinite(element.duration)) element.currentTime = Math.max(0, Math.min(element.duration, element.currentTime + seconds)); };
  const smallWindow = async () => {
    try { if (document.pictureInPictureElement === file.current) await document.exitPictureInPicture(); else await file.current?.requestPictureInPicture(); }
    catch { setFault('player'); }
  };
  const shot = async () => {
    const element = file.current;
    if (online || !element?.videoWidth) return null;
    const canvas = document.createElement('canvas');
    canvas.width = element.videoWidth; canvas.height = element.videoHeight;
    canvas.getContext('2d')!.drawImage(element, 0, 0);
    const at = element.currentTime;
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('no-picture');
    // Kept as every picture of a note is, so that the Notes screen, the exports and the backup have it too (KEY-831).
    return { words: await keepPicture(new File([png], 'lecture.png', { type: 'image/png' }), clockTime(at)), at };
  };
  const relink = async () => {
    try {
      const updated = await api.relink(lecture.id);
      if (updated) { setFailed(false); setRetryCount(count => count + 1); onChanged(updated); await onProgress(); }
    } catch { setFailed(true); }
  };
  const retry = async () => {
    try {
      const fresh = (await api.list()).find((item: Lecture) => item.id === lecture.id);
      if (fresh) onChanged(fresh);
    } catch { /* still reload the player */ }
    setFailed(false);
    setRetryCount(count => count + 1);
  };
  const playNext = async (enabled: boolean) => {
    if (!series) return;
    try { await api.series.update(series.id, { autoplayNext: enabled }); await onProgress(); setFault(null); } catch { setFault('series'); }
  };
  const toList = (at: number) => addPlaceToList({ kind: 'lecture', itemRef: lectureListRef(lecture.id, at), label: `${lecture.title} · ${clockTime(at)}` });

  const removeSection = async (removed: LectureSection, nextSections: LectureSection[]) => {
    const updated = await api.update(lecture.id, { sections: nextSections });
    sectionsRef.current = updated.sections;
    onChanged(updated);
    toast?.showToast({
      message: t('lectureSectionRemoved', { title: removed.title }),
      duration: 10_000,
      action: {
        label: t('undo'),
        onClick: async () => {
          try {
            const restored = restoreLectureSection(sectionsRef.current, removed);
            const saved = await api.update(lecture.id, { sections: restored });
            sectionsRef.current = saved.sections;
            onChanged(saved);
            toast.showToast({ message: t('lectureSectionRestored', { title: removed.title }) });
          } catch {
            setFault('player');
          }
        },
      },
    });
  };
  const heardOverlay = heardPrompt ? (
    <div
      dir={dir}
      data-lecture-heard-prompt
      className="absolute inset-0 bottom-16 grid place-items-center bg-[rgb(12_20_24/.62)] p-6 text-center text-white"
    >
      <div className="flex max-w-md flex-col items-center gap-4">
        <CheckCircle2 className="size-8 text-white/90" aria-hidden="true" />
        <p className="text-lg font-bold leading-snug">{t('lectureHeardPromptTitle')}</p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            data-lecture-from-beginning
            onClick={() => go(0)}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-medium text-primary-contrast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Play className="size-4" aria-hidden="true" />
            <span>{t('lectureFromBeginning')}</span>
          </button>
          {next && (
            <button
              type="button"
              data-lecture-on-to-next
              onClick={onNext}
              className="inline-flex h-10 cursor-pointer items-center justify-center rounded-[10px] border border-white/25 bg-[rgb(12_20_24/.75)] px-4 text-sm font-medium text-white hover:bg-[rgb(12_20_24/.9)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {t('lectureOnToNext')}
            </button>
          )}
        </div>
      </div>
    </div>
  ) : undefined;

  const unavailable = !online && (Boolean(lecture.missing) || failed);
  const linked = useMemo(() => notesOfLecture(notes, lecture.id), [notes, lecture.id]);
  const pins = useMemo(() => linked.map(entry => ({ id: `${entry.note.id}-${entry.seconds}`, seconds: entry.seconds, text: entry.words.replace(/!?\[\[[^\]|]*\|?([^\]]*)\]\]/gu, '$1').slice(0, 160) || t('lectureNote') })), [linked, t]);
  const active = saidAt(cues, now), said = cues[active]?.text;
  const attachable = useMemo(() => books.filter(book => book.id !== lecture.id && book.workType !== 'lecture'), [books, lecture.id]);
  const linkedBook = attachable.find(book => book.id === linkedWorkId);
  const over = captions ?? full;

  const mark = 'size-4';
  const progress = useStepProgress({ reference: `book:${lecture.id}`, place: Math.floor(now) });
  const stepSpan = progress?.part.unit === 'seconds' && !isWholeLecture(progress.part) ? progress.part : undefined;
  const pathwayItem = useAddToPathway({ reference: `book:${lecture.id}`, title: lecture.title, by: 'seconds', size: lecture.duration });
  const more = (): MenuItemProps[] => [
    { id: 'load-transcript', label: t('lectureLoadSubtitles'), icon: <FileText className={mark} />, marks: { 'data-load-subtitles': true }, onClick: () => { void loadSubtitles(); } },
    ...(online || beingWritten || unavailable ? [] : [{ id: 'transcribe', label: t(cues.length ? 'lectureRetranscribe' : 'lectureTranscribe'), disabled: transcriptionSoon, disabledReason: transcriptionSoon ? t('comingSoon') : undefined, icon: <WandSparkles className={mark} />, marks: { 'data-lecture-transcribe': true }, onClick: () => askTranscription(lecture) }]),
    { id: 'sections', label: `${t('lectureSections')}…`, icon: <ListOrdered className={mark} />, marks: { 'data-lecture-sections-open': true }, onClick: () => setDialog('sections') },
    ...(pathwayItem ? [{ ...pathwayItem, separator: true }] : []),
    { id: 'linked-book', label: linkedBook ? `${t('lectureLinkedBook')}: ${linkedBook.title}` : `${t('lectureLinkedBook')}…`, icon: <Link2 className={mark} />, marks: { 'data-lecture-book-open': true }, onClick: () => setDialog('book') },
    ...(linkedBook ? [{ id: 'open-book', label: t('lectureOpenLinkedBook'), icon: <BookOpen className={mark} />, marks: { 'data-lecture-open-linked-book': true }, onClick: () => openBookForReading(linkedBook) }] : []),
    ...(unavailable ? [] : [
      { id: 'to-list', label: t('listsAddMoment'), icon: <ListPlus className={mark} />, marks: { 'data-lecture-add-to-list': true }, onClick: () => toList(media.current?.currentTime ?? 0) },
      { id: 'back-ten', label: t('lectureBackTen'), icon: <RotateCcw className={mark} />, shortcut: 'J', separator: true, marks: { 'data-lecture-back': true }, onClick: () => step(-10) },
      { id: 'forward-ten', label: t('lectureForwardTen'), icon: <RotateCw className={mark} />, shortcut: 'L', marks: { 'data-lecture-forward': true }, onClick: () => step(10) },
    ]),
    ...(lecture.kind === 'video' && !online && !unavailable && document.pictureInPictureEnabled ? [{ id: 'small-window', label: t('lecturePictureInPicture'), icon: <PictureInPicture2 className={mark} />, marks: { 'data-lecture-pip': true }, onClick: () => { void smallWindow(); } }] : []),
    ...(lecture.online ? [{ id: 'on-youtube', label: t('lectureOnlineBrowser'), icon: <ExternalLink className={mark} />, marks: { 'data-lecture-on-youtube': true }, onClick: () => { void window.electronAPI.openExternal(videoAddress(lecture.online!.videoId, media.current?.currentTime ?? 0)); } }] : []),
    ...(series ? [{ id: 'play-next', label: t('lectureSeriesAutoplay'), icon: series.autoplayNext ? <Check className={mark} /> : <SkipForward className={mark} />, marks: { 'data-lecture-autoplay': series.autoplayNext ? 'on' : 'off' }, onClick: () => { void playNext(!series.autoplayNext); } }] : []),
    ...(blur.available && !online ? [{ id: 'lecture-face-blur', label: t('lectureFaceBlur'), icon: blur.on ? <Check className={mark} /> : <EyeOff className={mark} />, marks: { 'data-lecture-face-blur': blur.on ? 'on' : 'off' }, onClick: () => setLectureBlur(!blur.on) }] : []),
    { id: 'settings', label: t('settingsForThisScreen'), icon: <Settings className={mark} />, separator: true, marks: { 'data-screen-settings-entry': 'courses' }, onClick: () => openScreenSettings('lectures') },
    { id: 'remove', label: t('lectureRemove'), icon: <Trash2 className={mark} />, danger: true, marks: { 'data-lecture-remove': true }, onClick: onRemove },
  ];

  return <div ref={pageRef} data-lecture-page={lecture.id} className="lecture-page flex min-h-0 flex-1 flex-col text-text">
    <ScreenBar className="!z-20 !ps-3" name={<><button type="button" data-lecture-back-to-list onClick={onBack} aria-label={t('lectureFolderAll')} title={t('lectureFolderAll')} className={BAR_ICON}><ArrowLeft className="size-[18px] rtl:-scale-x-100" aria-hidden="true" /></button>
      <BarName dir="auto" title={lecture.title} className={`${narrowSearch ? 'lecture-wide ' : ''}!max-w-[45%] shrink !text-[21px]`}>{lecture.title}</BarName></>}
      action={<><StepCircleOf progress={progress} />{!unavailable && <BarAction data-lecture-write icon={<PenLine className="size-4" aria-hidden="true" />} onClick={() => line.current?.write()}>{t('lectureNote')}</BarAction>}</>}
      menu={<Menu portal align="end" items={[]} onOpenMenu={more} trigger={props => <button {...props} type="button" data-lecture-more aria-label={t('todayMoreActions')} title={t('todayMoreActions')} className={BAR_ICON}><MoreHorizontal className="size-[18px]" aria-hidden="true" /></button>} />}>
      <div className={`${narrowSearch ? 'lecture-search-narrow flex' : 'lecture-wide flex'} min-w-0 flex-1`}>
        <BarSearch value={query} onChange={setQuery} placeholder={t('lectureFind')} inputProps={{
          'data-transcript-search': true,
          onKeyDown: event => {
            if (event.key === 'Escape' && narrowSearch) {
              event.preventDefault();
              setQuery('');
              setNarrowSearch(false);
            }
          },
        }} />
      </div>
      {!narrowSearch && <span className="lecture-narrow flex-1" />}
      <span className="lecture-narrow">
        {narrowSearch ? (
          <button type="button" data-lecture-search-close aria-label={t('close')} title={t('close')} onClick={() => { setQuery(''); setNarrowSearch(false); }} className={BAR_ICON}>
            <X className="size-[18px]" aria-hidden="true" />
          </button>
        ) : (
          <button type="button" data-lecture-search-toggle aria-label={t('lectureFind')} title={t('lectureFind')} aria-expanded={false} aria-pressed={Boolean(query) || undefined} onClick={() => setNarrowSearch(true)} className={`${BAR_ICON} ${query ? 'bg-text/6 text-primary-text' : ''}`}>
            <Search className="size-[18px]" aria-hidden="true" />
          </button>
        )}
      </span>
    </ScreenBar>
    {fault && <p role="alert" className="shrink-0 border-b border-border px-5 py-2.5 text-danger">{t(fault === 'subtitles' ? 'lectureSubtitleError' : fault === 'series' ? 'lectureSeriesError' : 'lectureControlError')}</p>}
    <div className="lecture-two">
      <div className="lecture-left bg-canvas" data-lecture-audio={!unavailable && lecture.kind === 'audio' || undefined} data-lecture-from-youtube={!!online || undefined}>
        <div className="lecture-stage">
          {unavailable ? (
            <div
              role="alert"
              data-lecture-missing={lecture.missing || undefined}
              data-lecture-unplayable={!lecture.missing && failed || undefined}
              className="lecture-film relative grid place-items-center overflow-y-auto bg-[#18262c] p-6 text-center text-white"
            >
              <div className="max-w-md space-y-4">
                <FileX className="mx-auto size-9 text-white/60" aria-hidden="true" />
                <div className="space-y-2">
                  <h2 className="text-balance text-xl font-bold leading-snug text-white">
                    {t(lecture.missing ? 'lectureMissingTitle' : 'lectureUnplayableTitle')}
                  </h2>
                  <p className="text-sm leading-relaxed text-white/75">
                    {t(lecture.missing ? 'lectureMissingBody' : 'lectureUnplayableBody')}
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2.5">
                  <button
                    data-lecture-relink
                    type="button"
                    onClick={() => void relink()}
                    className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-medium text-primary-contrast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <FolderOpen className="size-4" aria-hidden="true" />
                    <span>{t('lectureFindFile')}</span>
                  </button>
                  <button
                    data-lecture-retry
                    type="button"
                    onClick={() => void retry()}
                    className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-white/25 bg-white/10 px-4 text-sm font-medium text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <RotateCw className="size-4" aria-hidden="true" />
                    <span>{t('lectureTryAgain')}</span>
                  </button>
                </div>
                {lecture.path && (
                  <p data-lecture-missing-filename className="text-xs text-white/55">
                    <bdi dir="ltr">{droppedFileName(lecture.path)}</bdi>
                  </p>
                )}
              </div>
            </div>
          ) : online ? <OnlineLectureFilm lecture={lecture} player={online} duration={length} now={now} pins={pins} step={stepSpan} onPin={go} onSeek={seconds => { online.currentTime = seconds; setNow(online.currentTime); void save(); }} />
          : <LectureMediaControls audio={lecture.kind === 'audio'} sections={lecture.sections} pins={pins} step={stepSpan} onPin={go} onSave={() => void save()} centerOverlay={heardOverlay} subtitleControls={{ available: cues.length > 0, enabled: over, toggle: () => setCaptions(!over) }}>
            <video key={`${lecture.id}:${lecture.path}:${retryCount}`} ref={file} src={localAssetUrl(lecture.path)} crossOrigin="anonymous" autoPlay={autoplay} preload="metadata" dir="ltr" data-lecture-player
              className={lecture.kind === 'audio' ? 'hidden' : 'absolute inset-0 size-full object-contain'}
              onTimeUpdate={event => setNow(event.currentTarget.currentTime)} onPause={() => void save()} onSeeked={event => { setHeardPrompt(false); setNow(event.currentTarget.currentTime); void save(); }} onRateChange={() => void save()}
              onPlay={() => { setEnded(null); setHeardPrompt(false); }} onEnded={event => { setEnded(event.timeStamp); setHeardPrompt(false); void Promise.resolve(save(true)).then(onProgress); }}
              onError={() => setFailed(true)} onLoadedMetadata={event => { setFailed(false); const { duration } = event.currentTarget; if (Number.isFinite(duration) && duration > 0) void api.saveDuration?.(lecture.id, duration)?.catch(() => {}); }} />
            <VideoModestyOverlay video={file} audio={lecture.kind === 'audio'} />
            {over && said && lecture.kind === 'video' && <p data-lecture-subtitle dir={isRtlCue(said) ? 'rtl' : 'ltr'} className={`pointer-events-none absolute inset-x-[8%] bottom-[74px] z-[2] m-0 whitespace-pre-wrap text-center leading-relaxed [text-shadow:0_1px_4px_#000,0_0_2px_#000] ${full ? 'text-3xl' : 'text-[21px]'}`}>{said}</p>}
          </LectureMediaControls>}
        </div>
        {!unavailable && (ended !== null && next ? (
          <div className={narrow ? 'px-4 py-3' : 'mt-3 flex-1'}>
            <LectureContinueNext key={ended} title={next.next.title} seriesName={next.series.name} duration={nextDuration} autoplay={next.series.autoplayNext} onNext={onNext} />
          </div>
        ) : (
          <div
            className={narrow && said ? 'lecture-said border-b border-border bg-canvas px-4 py-3' : 'lecture-said'}
            style={narrow && said ? { display: 'flex', flex: 'none', minHeight: 0 } : undefined}
          >
            <p
              data-lecture-said
              dir={said && isRtlCue(said) ? 'rtl' : 'ltr'}
              className={`m-0 whitespace-pre-line text-balance text-center ${narrow ? 'text-[17px] leading-relaxed' : `px-6 py-2 leading-normal ${said && said.length > 170 ? 'text-xl' : 'text-[26px]'}`}`}
            >
              {said}
            </p>
          </div>
        ))}
        {!unavailable && <LectureNoteLine ref={line} lecture={lecture} media={media} workId={linkedWorkId} onShot={shot} />}
      </div>
      <LectureColumn lectureId={lecture.id} cues={cues} written={written} onHear={hearCue} onCorrect={correctCue} sections={lecture.sections} notes={linked} allNotes={notes} active={active} query={query} tab={tab} onTab={setTab} onSeek={go} onNote={at => line.current?.write(at)} onList={toList}
        empty={<div data-lecture-no-transcript className="mx-2.5 my-3 space-y-3"><p className="leading-relaxed text-text-muted">{beingWritten ? beingWritten.state === 'working' ? t('transcribeRunning', { percent: localizeDigits(String(beingWritten.percent), lang) }) : t('lectureTranscribeWaits') : t(online || unavailable || transcriptionSoon ? 'lectureOnlineNoTranscript' : 'lectureNoTranscript')}</p>
          <div className="flex flex-wrap gap-2">{!online && !unavailable && !beingWritten && <button type="button" className={`${quiet} disabled:cursor-not-allowed disabled:opacity-50`} disabled={transcriptionSoon} onClick={() => askTranscription(lecture)}>{t('lectureTranscribe')}{transcriptionSoon && ` · ${t('comingSoon')}`}</button>}<button type="button" className={quiet} onClick={() => void loadSubtitles()}>{t('lectureLoadSubtitles')}</button></div></div>} />
    </div>
    {dialog === 'sections' && <LectureSectionsDialog lecture={lecture} at={now} onClose={() => setDialog(null)} onSave={sections => api.update(lecture.id, { sections }).then(onChanged)} onRemoveSection={removeSection} />}
    {dialog === 'book' && <LectureBookDialog books={attachable} value={linkedWorkId} onPick={id => void linkBook(id)} onClose={() => setDialog(null)} />}
  </div>;
}
