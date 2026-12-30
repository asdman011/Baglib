'use client';
/** KEY-823: all lectures. What was being heard stands first, in a large picture; under it each series in its order. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Captions, Check, CheckCircle2, ChevronDown, Circle, ExternalLink, FileAudio, FolderInput, FolderPlus, Folders, Globe, Image as ImageIcon, MoreHorizontal, Pencil, Play, Plus, RefreshCw, SkipForward, Sparkles, Trash2, Headphones } from 'lucide-react';
import { useThemeLanguage, useWorkspaceLibrary } from '../context/WorkspaceContext';
import { BAR_ICON, BarAction, BarName, BarSearch, ScreenBar } from '../ui/ScreenBar';
import { ContextMenu } from '../ui/ContextMenu';
import { EmptyState } from '../ui/EmptyState';
import { FilterMenu, FilterWord } from '../ui/FilterMenu';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { Modal } from '../ui/Modal';
import { COURSE_PICTURES_KEY, coursePictureId, readCoursePictures, withCoursePicture } from '../../../shared/course-pictures';
import { requestAssistant } from '../ai/AssistantContext';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { consumeSourceSearch, SOURCE_SEARCH_EVENT } from '../../utils/source-search-handoff';
import { formatCoverUrl, localAssetUrl } from '../../utils/file-path-helper';
import { clockTime, type Lecture } from '../../../shared/lectures';
import type { LectureSeries } from '../../../shared/lecture-series';
import { playlistAddress, type OnlineAdded } from '../../../shared/online-lectures';
import type { LibraryFtsResult } from '../../../shared/types/full-text-search';
import { firstRows, lectureGroups, LECTURES_FOLDED_KEY, readFolded, lectureLength, lectureToGoOn, nextInSeries, type LectureGroup, type LectureOrder, type LectureShown } from './lecture-list';
import { matches, notesOfLecture } from './lecture-notes';
import { AutoTranscribeDialog } from './AutoTranscribeDialog';
import { LectureConfirmModal } from './LectureDialogs';
import { OnlineLecturesDialog } from './OnlineLecturesDialog';

const LECTURE_DRAG_TYPE = 'application/x-baglib-lecture';
/** As `.lecture-cards` lays them out. */
const CARD = 260, GAP = 28;
const field = 'h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 text-base text-text';

/** The length of a file, read without playing it. */
function readLength(filePath: string): Promise<number | null> {
  return new Promise(resolve => {
    const media = document.createElement('video');
    const finish = (value: number | null) => { clearTimeout(timer); media.onloadedmetadata = null; media.onerror = null; media.removeAttribute('src'); media.load(); resolve(value); };
    const timer = setTimeout(() => finish(null), 10_000);
    media.preload = 'metadata'; media.muted = true;
    media.onloadedmetadata = () => finish(Number.isFinite(media.duration) && media.duration > 0 ? media.duration : null);
    media.onerror = () => finish(null);
    media.src = localAssetUrl(filePath);
  });
}

function Picture({ lecture, cover, large, children }: { lecture: Lecture; cover?: string; large?: boolean; children?: React.ReactNode }) {
  const [failed, setFailed] = useState<string>();
  const source = cover ? formatCoverUrl(cover, { thumb: false }) : undefined;
  const share = !lecture.completed && lecture.duration && lecture.position ? Math.min(100, lecture.position / lecture.duration * 100) : 0;
  return <div className={`relative grid aspect-video w-full place-items-center overflow-hidden bg-[#22363e] text-white ${large ? 'rounded-2xl' : 'rounded-xl'}`}>
    {source && source !== failed ? <img src={source} alt="" loading="lazy" decoding="async" onError={() => setFailed(source)} className="absolute inset-0 size-full object-cover" />
      : <Headphones aria-hidden="true" className={`text-white/25 ${large ? 'size-16' : 'size-10'}`} />}
    {children}
    {share >= 1 && <span data-lecture-share className="absolute inset-x-0 bottom-0 h-[5px] bg-[#42525c]"><span className="block h-full bg-[#8fd0a8]" style={{ width: `${share}%` }} /></span>}
  </div>;
}

function NameDialog({ title, initial, label, maxLength = 200, submit, kind = 'series', onSubmit, onClose }: {
  title: string; initial: string; label: string; maxLength?: number; submit: string; kind?: 'series' | 'lecture'; onSubmit: (name: string) => void; onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  const formMark = kind === 'lecture' ? { 'data-lecture-rename-form': true } : { 'data-series-form': true };
  const inputMark = kind === 'lecture' ? { 'data-lecture-rename-input': true } : { 'data-series-name': true };
  const saveMark = kind === 'lecture' ? { 'data-lecture-rename-save': true } : { 'data-series-save': true };
  return <Modal open onClose={onClose} initialFocus={input} title={title}>
    <form {...formMark} className="flex gap-2" onSubmit={event => { event.preventDefault(); if (value.trim()) onSubmit(value.trim()); }}>
      <input ref={input} {...inputMark} dir="auto" maxLength={maxLength} value={value} onChange={event => setValue(event.target.value)} onFocus={event => event.target.select()} aria-label={label} placeholder={label} className={field} />
      <button type="submit" {...saveMark} disabled={!value.trim()} className="h-10 cursor-pointer rounded-[10px] bg-primary px-4 font-medium text-primary-contrast disabled:cursor-default disabled:opacity-50">{submit}</button>
    </form>
  </Modal>;
}

export function LectureHome({ lectures, series, loaded, menu, onOpen, onAdd, onOnline, onRemove, onChanged, onUpdated, onLength }: {
  lectures: Lecture[]; series: LectureSeries[]; loaded: boolean; menu: React.ReactNode; onOpen: (id: string, seconds?: number, play?: boolean) => void; onAdd: (folder: boolean) => void; onOnline: (added: OnlineAdded) => Promise<void>;
  onRemove: (id: string) => void; onChanged: () => Promise<void>; onUpdated: (lecture: Lecture) => void; onLength: (id: string, seconds: number) => void;
}) {
  const { t, lang, dir } = useThemeLanguage();
  const { books } = useWorkspaceLibrary();
  const { notes } = useStudyNotes();
  const api = window.electronAPI.lectures;
  const [query, setQuery] = useState(() => consumeSourceSearch('lectures') ?? '');
  const [order, setOrder] = useState<LectureOrder>('series');
  const [shown, setShown] = useState<LectureShown>('all');
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
  const [folded, setFolded] = useState<readonly string[]>(() => { try { return readFolded(localStorage.getItem(LECTURES_FOLDED_KEY)); } catch { return []; } });
  const fold = (key: string) => {
    const next = folded.includes(key) ? folded.filter(id => id !== key) : [...folded, key];
    setFolded(next);
    try { localStorage.setItem(LECTURES_FOLDED_KEY, JSON.stringify(next)); } catch { /* it is folded until the window closes */ }
  };
  // How many cards stand in a row: a long series shows two rows of them.
  const [columns, setColumns] = useState(4);
  const lists = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = lists.current;
    if (!element) return;
    const measure = () => { if (element.clientWidth) setColumns(Math.max(1, Math.floor((element.clientWidth + GAP) / (CARD + GAP)))); };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  const [naming, setNaming] = useState<LectureSeries | 'new' | null>(null);
  const [renamingLecture, setRenamingLecture] = useState<Lecture | null>(null);
  const [transcribing, setTranscribing] = useState<Lecture | null>(null);
  /** From YouTube: something new, or the playlist of a series looked at again. */
  const [fromYouTube, setFromYouTube] = useState<LectureSeries | 'new' | null>(null);
  const [deletingSeries, setDeletingSeries] = useState<LectureSeries | null>(null);
  const [seriesPictures, setSeriesPictures] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en');

  useEffect(() => {
    let alive = true;
    void window.electronAPI?.settings?.get?.(COURSE_PICTURES_KEY, {})
      .then(value => { if (alive) setSeriesPictures(readCoursePictures(value)); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const chooseSeriesPicture = async (group: LectureSeries) => {
    try {
      const picked = await window.electronAPI.coursePictures.choose();
      if (!picked) return;
      const rowId = coursePictureId('series', group.id);
      const current = readCoursePictures(await window.electronAPI.settings.get(COURSE_PICTURES_KEY, {}));
      const updated = withCoursePicture(current, rowId, picked);
      await window.electronAPI.settings.set(COURSE_PICTURES_KEY, updated);
      setSeriesPictures(updated);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  const removeSeriesPicture = async (group: LectureSeries) => {
    try {
      const rowId = coursePictureId('series', group.id);
      const current = readCoursePictures(await window.electronAPI.settings.get(COURSE_PICTURES_KEY, {}));
      const updated = withCoursePicture(current, rowId, null);
      await window.electronAPI.settings.set(COURSE_PICTURES_KEY, updated);
      setSeriesPictures(updated);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };

  useEffect(() => {
    const taken = () => { const wanted = consumeSourceSearch('lectures'); if (wanted) setQuery(wanted); };
    window.addEventListener(SOURCE_SEARCH_EVENT, taken);
    return () => window.removeEventListener(SOURCE_SEARCH_EVENT, taken);
  }, []);

  // How long each lecture is, one file after the other; it is kept, so this happens once for each.
  const tried = useRef(new Set<string>());
  const lengthRef = useRef(onLength);
  useEffect(() => { lengthRef.current = onLength; });
  useEffect(() => {
    let alive = true;
    void (async () => {
      for (const lecture of lectures) {
        if (!alive) return;
        if (lecture.duration || lecture.missing || lecture.online || tried.current.has(lecture.id)) continue;
        tried.current.add(lecture.id);
        const seconds = await readLength(lecture.path);
        if (!seconds) continue;
        await api.saveDuration?.(lecture.id, seconds).catch(() => {});
        // Also when the list was loaded again meanwhile: the new round skips this file, so this is the only one to say it.
        lengthRef.current(lecture.id, Math.round(seconds));
      }
    })();
    return () => { alive = false; };
  }, [api, lectures]);

  // What is said in them, from the text that can be searched.
  const asked = useDebouncedValue(query.trim(), 250);
  const [said, setSaid] = useState<{ query: string; results: LibraryFtsResult[] } | null>(null);
  useEffect(() => {
    if (asked.length < 2) return;
    let alive = true;
    void Promise.resolve(window.electronAPI.searchLibraryFullText?.(asked, { workType: 'lecture', limit: 40 })).then(results => { if (alive) setSaid({ query: asked, results: results ?? [] }); }, () => { if (alive) setSaid({ query: asked, results: [] }); });
    return () => { alive = false; };
  }, [asked]);
  const byId = useMemo(() => new Map(lectures.map(item => [item.id, item])), [lectures]);
  const found = query.trim().length >= 2 && said?.query === asked ? said.results.filter(item => byId.has(item.bookId)) : [];
  const waiting = query.trim().length >= 2 && said?.query !== query.trim();

  const covers = useMemo(() => new Map(books.map(book => [book.id, book.coverImage])), [books]);
  const noted = useMemo(() => new Map(lectures.map(item => [item.id, new Set(notesOfLecture(notes, item.id).map(entry => entry.note.id)).size])), [lectures, notes]);
  const groups = useMemo(() => lectureGroups(lectures, series, { order, shown, noted: id => !!noted.get(id), fits: matches(query), searching: !!query.trim() }), [lectures, series, order, shown, noted, query]);
  const go = useMemo(() => lectureToGoOn(lectures, series), [lectures, series]);
  const lastNote = useMemo(() => {
    if (!go) return '';
    const last = notesOfLecture(notes, go.lecture.id).sort((a, b) => b.note.updatedAt.localeCompare(a.note.updatedAt)).find(entry => entry.words);
    const words = last?.words.replace(/!?\[\[[^\]|]*\|?([^\]]*)\]\]/gu, '$1').replace(/\s+/gu, ' ').trim() ?? '';
    return words.length > 140 ? `${words.slice(0, 140).trimEnd()}…` : words;
  }, [go, notes]);

  const apply = async (work: Promise<unknown>) => { try { await work; await onChanged(); setFailed(false); } catch { setFailed(true); } };
  const reorder = (group: LectureSeries, ids: string[]) => void apply(api.series.reorder(group.id, ids));
  const place = (group: LectureSeries, id: string, before: string) => {
    const ids = group.items.map(item => item.workId);
    if (id === before) return;
    if (!ids.includes(id)) { void apply(api.series.assign(id, group.id)); return; }
    const rest = ids.filter(item => item !== id);
    rest.splice(rest.indexOf(before), 0, id);
    reorder(group, rest);
  };
  const notesWord = (count: number) => { const form = new Intl.PluralRules(lang).select(count); return t(form === 'one' ? 'lectureNotesOne' : form === 'two' ? 'lectureNotesTwo' : form === 'few' ? 'lectureNotesFew' : 'lectureNotesOther', { count: number(count) }); };

  const toggleHeard = async (lecture: Lecture) => {
    try {
      const saved = await api.progress(lecture.id).catch(() => null);
      const nextCompleted = !lecture.completed;
      await api.saveProgress(lecture.id, {
        position: saved?.position ?? lecture.position ?? 0,
        rate: saved?.rate ?? 1,
        completed: nextCompleted,
      });
      onUpdated({ ...lecture, completed: nextCompleted });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  const renameLecture = async (lecture: Lecture, title: string) => {
    try {
      const updated = await api.update(lecture.id, { title });
      onUpdated(updated);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };

  const lectureMenu = (lecture: Lecture, group: LectureGroup): MenuItemProps[] => {
    const owner = group.series, ids = owner?.items.map(item => item.workId) ?? [], at = ids.indexOf(lecture.id);
    const move = (by: number) => { const next = [...ids]; [next[at], next[at + by]] = [next[at + by], next[at]]; reorder(owner!, next); };
    const sideBySide = columns > 1;
    const canMove = Boolean(owner && order === 'series');
    return [
      { id: 'rename-lecture', label: t('lectureRename'), icon: <Pencil className="size-4" />, marks: { 'data-lecture-rename': true }, onClick: () => setRenamingLecture(lecture) },
      ...(!lecture.online && !lecture.missing ? [
        { id: 'transcribe-lecture', label: t('lectureWriteDown'), icon: <Captions className="size-4" />, marks: { 'data-lecture-card-transcribe': true }, onClick: () => setTranscribing(lecture) },
      ] : []),
      ...(canMove ? [
        {
          id: 'series-up',
          label: t(sideBySide ? 'lectureSeriesEarlier' : 'lectureSeriesUp'),
          icon: sideBySide ? <ArrowLeft className="size-4 rtl:-scale-x-100" /> : <ArrowUp className="size-4" />,
          disabled: at <= 0,
          separator: true,
          marks: { 'data-series-up': true },
          onClick: () => move(-1),
        },
        {
          id: 'series-down',
          label: t(sideBySide ? 'lectureSeriesLater' : 'lectureSeriesDown'),
          icon: sideBySide ? <ArrowRight className="size-4 rtl:-scale-x-100" /> : <ArrowDown className="size-4" />,
          disabled: at < 0 || at >= ids.length - 1,
          marks: { 'data-series-down': true },
          onClick: () => move(1),
        },
      ] : []),
      { id: 'to-series', label: t(owner ? 'lectureIntoAnotherSeries' : 'lectureAddToSeries'), icon: <Folders className="size-4" />, separator: !canMove, marks: { 'data-series-assign': true }, disabled: !series.length, children: [
        ...series.map(item => ({ id: `series-${item.id}`, label: item.name, icon: item.id === owner?.id ? <Check className="size-4" /> : <span className="inline-block size-4" />, marks: { 'data-series-pick': item.id }, onClick: () => { void apply(api.series.assign(lecture.id, item.id)); } })),
        ...(owner ? [{ id: 'series-none', label: t('lectureNoSeries'), icon: <span className="inline-block size-4" />, separator: true, marks: { 'data-series-pick': 'none' }, onClick: () => { void apply(api.series.assign(lecture.id, null)); } }] : []),
      ] },
      {
        id: 'toggle-heard',
        label: t(lecture.completed ? 'lectureMarkUnheard' : 'lectureMarkHeard'),
        icon: lecture.completed ? <Circle className="size-4" /> : <CheckCircle2 className="size-4" />,
        separator: true,
        marks: { 'data-lecture-toggle-heard': true },
        onClick: () => { void toggleHeard(lecture); },
      },
      { id: 'add-to-ai', label: t('ctxAddToAiConversation'), icon: <Sparkles className="size-4" />, onClick: () => requestAssistant({ sources: [{ target: `media:${lecture.id}`, label: lecture.title }] }) },
      { id: 'remove', label: t('lectureRemove'), icon: <Trash2 className="size-4" />, danger: true, separator: true, marks: { 'data-lecture-remove': true }, onClick: () => onRemove(lecture.id) },
    ];
  };
  const seriesMenu = (group: LectureSeries): MenuItemProps[] => {
    const hasPicture = Boolean(seriesPictures[coursePictureId('series', group.id)]);
    return [
      { id: 'rename', label: t('lectureSeriesRename'), icon: <Pencil className="size-4" />, marks: { 'data-series-rename': true }, onClick: () => setNaming(group) },
      { id: 'autoplay', label: t('lectureSeriesAutoplay'), icon: group.autoplayNext ? <Check className="size-4" /> : <SkipForward className="size-4" />, marks: { 'data-series-autoplay': group.autoplayNext ? 'on' : 'off' }, onClick: () => { void apply(api.series.update(group.id, { autoplayNext: !group.autoplayNext })); } },
      { id: 'picture', label: t(hasPicture ? 'coursePictureChange' : 'lectureSeriesPicture'), icon: <ImageIcon className="size-4" />, marks: { 'data-series-picture': true }, onClick: () => { void chooseSeriesPicture(group); } },
      ...(hasPicture ? [{ id: 'picture-remove', label: t('coursePictureRemove'), icon: <Trash2 className="size-4" />, marks: { 'data-series-picture-remove': true }, onClick: () => { void removeSeriesPicture(group); } }] : []),
      ...(group.playlist ? [
        { id: 'refresh', label: t('lectureOnlineRefresh'), icon: <RefreshCw className="size-4" />, separator: true, marks: { 'data-series-refresh': true }, onClick: () => setFromYouTube(group) },
        { id: 'on-youtube', label: t('lectureOnlinePlaylistOpen'), icon: <ExternalLink className="size-4" />, marks: { 'data-series-on-youtube': true }, onClick: () => { void window.electronAPI.openExternal(playlistAddress(group.playlist!.playlistId)); } },
      ] : []),
      { id: 'delete', label: t('lectureSeriesDelete'), icon: <Trash2 className="size-4" />, danger: true, separator: true, marks: { 'data-series-delete': true }, onClick: () => setDeletingSeries(group) },
    ];
  };
  const dropOn = (id: string, take: (lecture: string) => void) => ({
    onDragOver: (event: React.DragEvent) => { if (!event.dataTransfer.types.includes(LECTURE_DRAG_TYPE)) return; event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move'; setOver(id); },
    onDrop: (event: React.DragEvent) => { if (!event.dataTransfer.types.includes(LECTURE_DRAG_TYPE)) return; event.preventDefault(); event.stopPropagation(); setOver(null); const dragged = event.dataTransfer.getData(LECTURE_DRAG_TYPE); if (dragged) take(dragged); },
  });

  const orders: [LectureOrder, string][] = [['series', t('lectureOrderSeries')], ['title', t('lectureOrderTitle')], ['newest', t('marksSortNewest')], ['heard', t('lectureOrderHeard')]];
  const filters: [LectureShown, string][] = [['all', t('lectureFolderAll')], ['unheard', t('lectureShowUnheard')], ['heard', t('lectureShowHeard')], ['noted', t('lectureShowNoted')]];
  const searching = !!query.trim();
  const nothing = loaded && lectures.length === 0 && series.length === 0;
  const add: MenuItemProps[] = [
    { id: 'files', label: t('lectureAddFiles'), icon: <FileAudio className="size-4" />, marks: { 'data-lecture-add-file': true }, onClick: () => onAdd(false) },
    { id: 'folder', label: t('lectureAddFolder'), icon: <FolderInput className="size-4" />, marks: { 'data-lecture-add-folder': true }, onClick: () => onAdd(true) },
    { id: 'youtube', label: t('lectureOnlineAdd'), icon: <Globe className="size-4" />, marks: { 'data-lecture-add-youtube': true }, onClick: () => setFromYouTube('new') },
    { id: 'series', label: t('lectureSeriesNew'), icon: <FolderPlus className="size-4" />, separator: true, marks: { 'data-series-create-toggle': true }, onClick: () => setNaming('new') },
  ];

  const card = (lecture: Lecture, group: LectureGroup, following: string | null) => {
    const count = noted.get(lecture.id) ?? 0, items = () => lectureMenu(lecture, group);
    const state = [lecture.online && !group.series?.playlist ? t('feedSourceTypeYoutube') : '', lecture.completed ? t('lectureHeard') : lecture.id === following ? t('lectureNextOne') : '', count ? notesWord(count) : ''].filter(Boolean).join(lang === 'ar' ? '، ' : ', ');
    return <ContextMenu as="li" key={lecture.id} tabIndex={-1} data-lecture-row={lecture.id} draggable onOpenMenu={items}
      onDragStart={event => { event.stopPropagation(); event.dataTransfer.setData(LECTURE_DRAG_TYPE, lecture.id); event.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setOver(null)}
      {...(group.series ? dropOn(lecture.id, dragged => place(group.series!, dragged, lecture.id)) : {})} className={`group/card relative min-w-0 rounded-xl ${over === lecture.id ? 'outline-2 outline-offset-4 outline-focus' : ''}`}>
      <button type="button" data-lecture-select onClick={() => onOpen(lecture.id)} className="block w-full cursor-pointer rounded-xl text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus">
        <Picture lecture={lecture} cover={covers.get(lecture.id)}>
          {!!lecture.duration && <span data-lecture-length className="absolute bottom-3 start-3 rounded-md bg-[rgb(12_20_24/.72)] px-2 text-sm font-medium leading-6">{lectureLength(lecture.duration, lang)}</span>}
          <span className="absolute inset-0 grid place-items-center opacity-0 transition-opacity group-hover/card:opacity-100 motion-reduce:transition-none"><span className="grid size-14 place-items-center rounded-full bg-[rgb(12_20_24/.72)]"><Play className="size-6 fill-current" aria-hidden="true" /></span></span>
        </Picture>
        <span dir="auto" className="mt-2.5 block break-words pe-8 text-lg font-medium leading-snug">{lecture.title}</span>
        {(state || lecture.missing || lecture.online?.state === 'gone') && <span className="block text-[15.5px] text-text-muted">{lecture.online?.state === 'gone' ? <span data-lecture-online-gone className="text-danger">{t('lectureOnlineGoneShort')}</span> : lecture.missing ? <span data-lecture-missing-badge className="text-danger">{t('storageStatusMissing')}</span> : <span data-lecture-state={lecture.completed ? 'heard' : lecture.id === following ? 'next' : 'noted'}>{state}</span>}</span>}
      </button>
      <span className="absolute end-2 top-2"><Menu portal align="end" items={[]} onOpenMenu={items} trigger={props => <button {...props} type="button" data-lecture-card-more aria-label={`${t('todayMoreActions')}: ${lecture.title}`} title={t('todayMoreActions')}
        className="grid size-9 cursor-pointer place-items-center rounded-lg bg-[rgb(12_20_24/.72)] text-white opacity-0 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-white aria-expanded:opacity-100 group-hover/card:opacity-100"><MoreHorizontal className="size-[18px]" aria-hidden="true" /></button>} /></span>
    </ContextMenu>;
  };

  return <div data-lecture-home dir={dir} className="@container flex min-h-0 flex-1 flex-col text-text">
    <ScreenBar name={<BarName className="!text-[23px]">{t('lecturesTitle')}</BarName>}
      end={<FilterMenu mark="lectures" onClear={() => { setShown('all'); }} choices={[
        { id: 'order', label: t('lectureOrder'), value: order, onChange: value => setOrder(value as LectureOrder), options: orders.map(([value, label]) => ({ value, label })) },
        { id: 'shown', label: t('lectureShow'), value: shown, none: 'all', onChange: value => setShown(value as LectureShown), options: filters.map(([value, label]) => ({ value, label })) },
      ]} />}
      action={<Menu portal align="end" items={add} trigger={props => <BarAction {...props} data-screen-new data-lecture-add icon={<Plus className="size-4" aria-hidden="true" />}>{t('lectureAdd')}</BarAction>} />}
      menu={menu}>
      <BarSearch value={query} onChange={setQuery} placeholder={t('lectureSearchAll')} inputProps={{ 'data-lecture-search': true }} />
    </ScreenBar>
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1240px] px-6 pb-12 pt-8 @max-[40rem]:px-4 @max-[40rem]:pt-4">
        {failed && <p role="alert" className="mb-4 text-danger">{t('lectureSeriesError')}</p>}
        {shown !== 'all' && <div className="mb-5"><FilterWord mark="lectures" id="shown" onRemove={() => setShown('all')}>{filters.find(([value]) => value === shown)![1]}</FilterWord></div>}
        {nothing && <EmptyState icon={<Headphones className="size-6" />} title={t('lecturesEmpty')} description={t('lectureDropHint')} action={<button type="button" data-lecture-add-first onClick={() => onAdd(false)} className="h-11 cursor-pointer rounded-[10px] bg-primary px-5 font-medium text-primary-contrast">{t('lectureAdd')}</button>} />}

        {go && !searching && shown === 'all' && <section data-lecture-go-on={go.lecture.id} className="mb-12 flex flex-wrap items-center gap-8 @max-[40rem]:mb-8 @max-[40rem]:gap-4">
          <button type="button" onClick={() => onOpen(go.lecture.id, undefined, true)} tabIndex={-1} aria-label={`${t('lectureGoOn')}: ${go.lecture.title}`} className="min-w-0 max-w-[560px] flex-[1_1_420px] cursor-pointer @max-[40rem]:basis-full">
            <Picture lecture={go.lecture} cover={covers.get(go.lecture.id)} large><span className="absolute grid size-[76px] place-items-center rounded-full bg-[rgb(12_20_24/.6)]"><Play className="size-[30px] fill-current" /></span></Picture></button>
          <div className="min-w-0 flex-[1_1_340px]">
            <p className="text-text-muted">{go.begun ? t('lectureStoppedAt', { time: clockTime(go.lecture.position ?? 0) }) : t('lectureNextOne')}</p>
            <h2 dir="auto" className="mb-2 mt-1 text-balance break-words font-display text-4xl font-semibold leading-tight @max-[40rem]:text-2xl">{go.lecture.title}</h2>
            {lastNote && <p className="mb-5 max-w-[420px] text-lg">{t('lectureLastNote')} <q dir="auto" className="[quotes:'“'_'”'] [unicode-bidi:isolate] rtl:[quotes:'«'_'»']">{lastNote}</q></p>}
            <button type="button" data-lecture-go-on-play onClick={() => onOpen(go.lecture.id, undefined, true)} className="mt-1 h-11 cursor-pointer rounded-[10px] bg-primary px-[22px] text-[17px] font-medium text-primary-contrast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">{t(go.begun ? 'lectureGoOn' : 'lectureBegin')}</button>
          </div>
        </section>}

        {found.length > 0 && <section data-lecture-said-results className="mb-10"><h2 className="mb-2 font-display text-[23px] font-semibold">{t('lectureTabSaid')}</h2>
          <ul>{found.map((item, index) => <li key={`${item.bookId}-${item.pageNumber}-${index}`}><button type="button" data-lecture-said-result={item.bookId} onClick={() => onOpen(item.bookId, Number(item.pageNumber) || 0)} className="block w-full cursor-pointer rounded-lg px-3 py-2 text-start hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus">
            <span dir="auto" className="block break-words text-[17px]">{item.parts ? item.parts.map((part, place) => part.hit ? <mark key={place} className="rounded-sm bg-[#f0c33c]/45 text-inherit">{part.text}</mark> : <React.Fragment key={place}>{part.text}</React.Fragment>) : item.snippet.replace(/<\/?mark>/gu, '')}</span>
            <span className="text-[14.5px] text-citation">— <bdi>{byId.get(item.bookId)?.title}</bdi> · <bdi>{clockTime(Number(item.pageNumber) || 0)}</bdi></span></button></li>)}</ul></section>}

        <div ref={lists}>{groups.map(group => {
          const key = group.series?.id ?? 'none', following = nextInSeries(group), named = !!group.series || series.length > 0;
          // What is searched for is never hidden.
          const shut = named && !searching && folded.includes(key), first = searching ? group.lectures.length : firstRows(group.lectures.length, columns), long = first < group.lectures.length, all = !long || whole.has(key);
          return <section key={key} data-lecture-series={key} {...dropOn(key, dragged => void apply(api.series.assign(dragged, group.series?.id ?? null)))} className={`mb-12 rounded-xl last:mb-0 @max-[40rem]:mb-8 ${over === key ? 'outline-2 outline-offset-8 outline-focus' : ''}`}>
            {named && <div className={`group/series flex min-w-0 items-center gap-2 ${shut ? '' : 'mb-4'}`}><h2 className="min-w-0 break-words font-display text-[23px] font-semibold leading-snug"><button type="button" data-lecture-fold={key} aria-expanded={!shut} disabled={searching} onClick={() => fold(key)} className="-ms-2 cursor-pointer rounded-lg px-2 py-0.5 text-start hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:hover:bg-transparent">
              <ChevronDown aria-hidden="true" className={`me-1.5 inline size-5 text-text-muted transition-transform motion-reduce:transition-none ${shut ? 'ltr:-rotate-90 rtl:rotate-90' : ''}`} /><bdi>{group.series?.name ?? t('lectureNoSeries')}</bdi>{' '}
              {group.total > 0 && <span className="ms-1 font-sans text-base font-normal text-text-muted [word-spacing:normal]">{t('lectureSeriesProgress', { finished: number(group.heard), total: number(group.total) })}{group.series?.playlist && <span data-series-youtube> · {t('feedSourceTypeYoutube')}</span>}</span>}</button></h2>
              {group.series && <Menu portal items={[]} onOpenMenu={() => seriesMenu(group.series!)} trigger={props => <button {...props} type="button" data-series-more-menu={group.series!.id} aria-label={`${t('lectureSeriesOptions')}: ${group.series!.name}`} title={t('lectureSeriesOptions')} className={BAR_ICON}><MoreHorizontal className="size-[18px]" aria-hidden="true" /></button>} />}</div>}
            {!shut && (group.lectures.length ? <ul className="lecture-cards">{(all ? group.lectures : group.lectures.slice(0, first)).map(lecture => card(lecture, group, following))}</ul> : <p className="text-text-muted">{t('lectureSeriesEmpty')}</p>)}
            {/* The next row fades out under the button: there is more. */}
            {!shut && !all && <div className="relative mt-7 h-28 overflow-hidden" data-lecture-more-below>
              <div inert aria-hidden="true" className="lecture-cards blur-[2px] [mask-image:linear-gradient(to_bottom,rgb(0_0_0/.55),transparent)]">{group.lectures.slice(first, first + columns).map(lecture => <Picture key={lecture.id} lecture={lecture} cover={covers.get(lecture.id)} />)}</div>
              <button type="button" data-lecture-show-all={key} onClick={() => setWhole(current => new Set([...current, key]))} className="absolute inset-x-0 bottom-3 mx-auto h-10 w-fit cursor-pointer rounded-[10px] border border-border bg-surface px-5 font-medium shadow-md hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-focus">{t('lectureShowMore', { count: number(group.lectures.length - first) })}</button>
            </div>}
            {!shut && long && all && <button type="button" data-lecture-show-less={key} onClick={event => { const section = event.currentTarget.closest('section'); setWhole(current => new Set([...current].filter(id => id !== key))); requestAnimationFrame(() => section?.scrollIntoView({ block: 'nearest' })); }} className="mx-auto mt-6 block h-10 cursor-pointer rounded-[10px] border border-border px-5 font-medium hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus">{t('lectureShowLess')}</button>}
          </section>;
        })}</div>
        {!nothing && loaded && groups.length === 0 && found.length === 0 && !waiting && <p data-lecture-nothing className="text-text-muted">{t('lectureNothingFound')}</p>}
      </div>
    </div>
    {naming && <NameDialog title={t(naming === 'new' ? 'lectureSeriesNew' : 'lectureSeriesRename')} initial={naming === 'new' ? '' : naming.name} label={t('lectureSeriesName')} submit={t(naming === 'new' ? 'lectureSeriesCreate' : 'save')} onClose={() => setNaming(null)}
      onSubmit={name => { void apply(naming === 'new' ? api.series.create(name) : api.series.update(naming.id, { name })); setNaming(null); }} />}
    {renamingLecture && <NameDialog kind="lecture" title={t('lectureRename')} initial={renamingLecture.title} label={t('lectureNameLabel')} maxLength={300} submit={t('save')} onClose={() => setRenamingLecture(null)}
      onSubmit={name => { const target = renamingLecture; setRenamingLecture(null); void renameLecture(target, name); }} />}
    {transcribing && <AutoTranscribeDialog lectureId={transcribing.id} title={transcribing.title} filePath={transcribing.path} onClose={() => setTranscribing(null)}
      onCompleted={() => {}} onOpenTranscript={() => { const id = transcribing.id; setTranscribing(null); onOpen(id); }} />}
    {fromYouTube && <OnlineLecturesDialog series={fromYouTube === 'new' ? undefined : fromYouTube} onAdded={onOnline} onClose={() => setFromYouTube(null)} />}
    <LectureConfirmModal
      open={Boolean(deletingSeries)}
      mark="series-delete"
      title={t('lectureSeriesDelete')}
      subject={deletingSeries?.name}
      message={t('lectureSeriesDeleteConfirm')}
      confirmLabel={t('delete')}
      onCancel={() => setDeletingSeries(null)}
      onConfirm={() => {
        const target = deletingSeries;
        setDeletingSeries(null);
        if (target) void apply(api.series.remove(target.id));
      }}
    />
  </div>;
}
