'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, ExternalLink, FileText, Home, Library, ListTodo, Loader2, MoreHorizontal, PenLine, RefreshCw, RotateCw, Settings, WifiOff, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { BAR_ICON } from '../ui/ScreenBar';
import { openSettingsWindow } from '../../utils/settings-navigation';
import { StepCircle } from '../steps/StepCircle';
import { useAddToPathway } from '../steps/AddToPathway';
import { courseReference } from '../../../shared/step-parts';
import { CourseNoteBox, type CourseNoteRequest } from './CourseNoteBox';
import { CourseNotes } from './CourseNotes';
import { PathwaysTabs } from './PathwaysTabs';
import { courseMomentUrl, courseNoteMoment, courseSlugOf } from '../../../shared/course-notes';
import { keepPicture } from '../../libs/note-pictures';
import { COURSES_SYNCED, CoursesLeft, refreshCourseraInBackground, unfinishedCourses, useCourseSnapshot } from './CoursesLeft';
import type { CourseraViewBounds, CourseraViewCommand, CourseraViewState, CoursesAPI } from '../../../shared/courses';

/**
 * KEY-461: Coursera inside BagLib. The page itself is a live browser view owned by the main process, placed over the
 * placeholder below. BagLib's tools sit around it: navigation, a note beside the page (KEY-824) and progress sync.
 */

// Anything that floats over the workspace. While one is open the live page steps aside and a still image stays.
export const OVERLAY_SELECTOR = '[role="dialog"], [role="menu"], [role="listbox"], [role="alertdialog"], dialog[open], [data-floating-overlay]';

/** The note box and its own lists stand beside the page: they matter only where they really lie on it (KEY-824). */
const BESIDE = '[data-note-window], .cm-tooltip, [data-baglib-menu]';
const meets = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

const EMPTY: CourseraViewState = { url: '', title: '', canGoBack: false, canGoForward: false, loading: true, attached: false, signedIn: false, loadFailed: false };
const tool = 'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 max-md:px-1 py-1.5 text-sm text-main hover:bg-subtle disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent';

/** PTH-11: show one calm address or title in the Coursera bar, never the address twice. */
export function courseraBarAddress(title: string, url: string, fallback: string): string {
  const cleanTitle = title.trim();
  let host = '';
  let hostAndPath = '';
  if (url) {
    try {
      const parsed = new URL(url);
      host = parsed.hostname.replace(/^www\./iu, '');
      hostAndPath = `${host}${parsed.pathname.replace(/\/+$/u, '')}`;
    } catch {
      host = '';
    }
  }
  const looksLikeAddress = !cleanTitle
    || /^https?:\/\//iu.test(cleanTitle)
    || (host && cleanTitle.toLowerCase().replace(/^www\./iu, '').replace(/\/+$/u, '') === hostAndPath.toLowerCase())
    || (host && cleanTitle.toLowerCase().replace(/^www\./iu, '').startsWith(`${host.toLowerCase()}/`))
    || (host && cleanTitle.toLowerCase().replace(/^www\./iu, '') === host.toLowerCase());
  if (!looksLikeAddress) return cleanTitle;
  return host || fallback;
}

function sameBounds(a: CourseraViewBounds | null, b: CourseraViewBounds | null): boolean {
  return Boolean(a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height) || (!a && !b);
}

/** True when a panel that floats (whatever its role) is drawn over the box: the live page would hide it. */
function floatsOver(element: HTMLElement, rect: DOMRect, doc: Document): boolean {
  const view = doc.defaultView;
  if (!view || typeof doc.elementFromPoint !== 'function' || typeof view.getComputedStyle !== 'function') return false;
  for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) {
    const top = doc.elementFromPoint(rect.left + rect.width * i / 8, rect.top + rect.height * j / 8);
    if (!top || element.contains(top) || top.contains(element) || top.closest('[role="status"], [role="alert"], nextjs-portal')) continue;
    for (let node: Element | null = top; node && !node.contains(element); node = node.parentElement) {
      if (!/^(fixed|absolute)$/u.test(view.getComputedStyle(node).position)) continue;
      const box = node.getBoundingClientRect();
      if (box.width > 120 && box.height > 60) return true;
    }
  }
  return false;
}

/** The box the live page should cover, or null when the placeholder is hidden (another tab) or covered by an overlay. */
export function placeholderBounds(element: HTMLElement | null, doc: Document = document): CourseraViewBounds | null {
  if (!element || !element.isConnected) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return null;
  if (element.closest('[hidden], [aria-hidden="true"], [inert]')) return null;
  const overlays = [...doc.querySelectorAll<HTMLElement>(OVERLAY_SELECTOR)].filter(
    node => !element.contains(node) && !node.closest('details:not([open])') && node.getClientRects().length > 0
      && !(node.closest(BESIDE) && !meets(node.getBoundingClientRect(), rect)),
  );
  if (overlays.length || floatsOver(element, rect, doc)) return null;
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
}

export function CourseraView() {
  const { t, lang } = useThemeLanguage();
  // The preload object is untyped (`satisfies`), so name its contract here.
  const api: CoursesAPI | undefined = typeof window !== 'undefined' ? window.electronAPI?.courses : undefined;
  const placeholder = useRef<HTMLDivElement | null>(null);
  const last = useRef<CourseraViewBounds | null>(null);
  const shown = useRef(false);
  const loadFailedRef = useRef(false);
  const [state, setState] = useState<CourseraViewState>(EMPTY);
  const [still, setStill] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [leftOpen, setLeftOpen] = useState(false);
  const [noting, setNoting] = useState<CourseNoteRequest | null>(null);
  const [column, setColumn] = useState<HTMLElement | null>(null);
  const [notesOf, setNotesOf] = useState<string | null>(null);
  const courseSnapshot = useCourseSnapshot();
  const unfinished = unfinishedCourses(courseSnapshot).length;
  const openSlug = courseSlugOf(state.url), openCourse = openSlug ? courseSnapshot?.courses.find(row => row.url && courseSlugOf(row.url) === openSlug) : undefined;
  const pathwayItem = useAddToPathway(openCourse ? { reference: courseReference(openCourse.id), title: openCourse.name, size: openCourse.left?.known ? openCourse.left.total : null } : null);
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US');

  // Keep the live view over the placeholder; step aside for overlays, hidden tabs, and offline errors.
  const sync = useCallback(async () => {
    if (!api) return;
    const next = loadFailedRef.current ? null : placeholderBounds(placeholder.current);
    if (sameBounds(next, last.current) && shown.current === Boolean(next)) return;
    const previous = last.current;
    last.current = next;
    if (next && !shown.current) {
      shown.current = true;
      setState(await api.viewShow(next));
      setStill(null);
    } else if (next) {
      api.viewBounds(next);
    } else if (shown.current) {
      shown.current = false;
      // Capture the page first so the space doesn't go blank while an overlay is open, except when unreachable.
      if (previous && !loadFailedRef.current) setStill(await api.viewSnapshot().catch(() => null));
      else setStill(null);
      api.viewHide();
    }
  }, [api]);

  useEffect(() => {
    loadFailedRef.current = Boolean(state.loadFailed);
    if (state.loadFailed) setStill(null);
    void sync();
  }, [state.loadFailed, sync]);

  useEffect(() => {
    if (!api) return;
    let frame = 0;
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { void sync(); }); };
    const resize = new ResizeObserver(schedule);
    if (placeholder.current) resize.observe(placeholder.current);
    resize.observe(document.body);
    const mutations = new MutationObserver(schedule);
    mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'open', 'hidden', 'aria-hidden', 'class', 'style'] });
    window.addEventListener('resize', schedule);
    const off = api.onViewState(setState);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', schedule);
      off();
      if (shown.current) api.viewHide();
      // KEY-734: the learner may have moved on in a course; bring the Today card and pathways up to date.
      if (shown.current) void refreshCourseraInBackground(true);
      shown.current = false;
      last.current = null;
    };
  }, [api, sync]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  /** The words selected on the page are read only now, when they are asked for. */
  const write = async () => {
    if (!api) return;
    const picked = await api.viewSelection();
    setLeftOpen(false);
    // Nothing new selected on the same page: the box that is open is the one that was meant.
    if (noting && !picked.text.trim() && picked.url === noting.url) { document.querySelector<HTMLElement>('[data-course-note-box] .cm-content')?.focus(); return; }
    setNoting({ id: crypto.randomUUID(), text: picked.text.trim(), url: picked.url || state.url, title: picked.title || state.title });
  };

  /** KEY-831: what the lecture shows now goes into the note, with its moment; the lecture plays on. */
  const [taking, setTaking] = useState(false);
  const picture = async () => {
    if (!api || taking) return;
    setTaking(true);
    try {
      const frame = await api.viewFrame();
      if (!frame) throw new Error('no-picture');
      const bytes = Uint8Array.from(atob(frame.png), char => char.charCodeAt(0));
      const moment = courseNoteMoment(frame.at, null);
      const kept = await keepPicture(new File([bytes], 'lecture.png', { type: 'image/png' }), moment);
      const url = frame.url || state.url, title = frame.title || state.title;
      const picture = { id: crypto.randomUUID(), words: frame.at === null ? kept : `${kept}\n[▶ ${moment}](${courseMomentUrl(url, frame.at)})` };
      setLeftOpen(false);
      // Into the note that is open on this page, else into a new one.
      setNoting(current => current && current.url === url ? { ...current, picture } : { id: crypto.randomUUID(), text: '', url, title, picture });
    } catch { setMessage(t('lectureShotFailed')); } finally { setTaking(false); }
  };

  const openCourseNotes = () => {
    if (!api) return;
    const slug = courseSlugOf(state.url);
    void api.notes().then(saved => setNotesOf(Object.entries(saved.courses).find(([, course]) => course.slug === slug)?.[0] ?? ''), () => setNotesOf(''));
  };

  const syncProgress = async () => {
    if (!api) return;
    if (state.loadFailed) {
      setMessage(t('coursesUnavailable'));
      return;
    }
    setSyncing(true);
    try {
      const snapshot = await api.syncSession();
      window.dispatchEvent(new Event(COURSES_SYNCED));
      if (!noting) setLeftOpen(true);
      setMessage(t('courseraSynced', { count: snapshot.courses.length }));
    } catch (cause) {
      const text = String(cause instanceof Error ? cause.message : cause);
      setMessage(t(/sign-in-required/u.test(text) ? 'coursesSignInRequired' : /rate-limited/u.test(text) ? 'coursesRateLimited' : 'coursesUnavailable'));
    } finally { setSyncing(false); }
  };

  const command = (name: CourseraViewCommand) => { if (api) void api.viewCommand(name).then(setState).catch(() => undefined); };

  if (!api) return <div className="flex-1 bg-canvas" />;

  const barAddress = courseraBarAddress(state.title, state.url, t('courseraTitle'));
  const menuItems = (): MenuItemProps[] => [
    ...(pathwayItem ? [pathwayItem] : []),
    { id: 'forward', label: t('courseraForward'), icon: <ArrowRight className="size-4 rtl:-scale-x-100" />, disabled: !state.canGoForward, separator: Boolean(pathwayItem), marks: { 'data-coursera-forward': true }, onClick: () => command('forward') },
    { id: 'home', label: t('courseraHome'), icon: <Home className="size-4" />, marks: { 'data-coursera-home': true }, onClick: () => command('home') },
    { id: 'shot', label: <span title={t('courseraShotHint')}>{t('lectureShotNote')}</span>, icon: <Camera className="size-4" />, disabled: !state.url || taking || Boolean(state.loadFailed), separator: true, marks: { 'data-coursera-shot': true }, onClick: () => { void picture(); } },
    { id: 'course-notes', label: t('courseNotesTitle'), icon: <Library className="size-4" />, marks: { 'data-coursera-course-notes': true }, onClick: openCourseNotes },
    { id: 'sync', label: <span title={t('courseraSyncHint')}>{t('courseraSync')}</span>, icon: <RefreshCw className={`size-4 ${syncing ? 'animate-spin' : ''}`} />, disabled: syncing, marks: { 'data-coursera-sync': true }, onClick: () => { void syncProgress(); } },
    { id: 'external', label: t('courseraOpenExternal'), icon: <ExternalLink className="size-4 rtl:-scale-x-100" />, disabled: !state.url, separator: true, marks: { 'data-coursera-external': true }, onClick: () => { if (state.url) void window.electronAPI.openExternal(state.url); } },
    { id: 'settings', label: t('settingsForThisScreen'), icon: <Settings className="size-4" />, marks: { 'data-screen-settings-entry': 'courses' }, onClick: () => openSettingsWindow({ section: 'courses' }) },
  ];

  return (
    <section className="flex-1 flex flex-col min-h-0 min-w-0 bg-canvas" data-coursera-view aria-label={t('courseraTitle')}>
      <div className="flex items-center gap-1.5 border-b border-subtle px-2.5 py-1.5 min-w-0" role="toolbar" aria-label={t('courseraTitle')}>
        <PathwaysTabs compact />
        <button type="button" className={tool} disabled={!state.canGoBack} onClick={() => command('back')} aria-label={t('courseraBack')} title={t('courseraBack')} data-coursera-back>
          <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
        </button>
        <button type="button" className={tool} onClick={() => command(state.loading ? 'stop' : 'reload')} aria-label={t(state.loading ? 'courseraStop' : 'courseraReload')} title={t(state.loading ? 'courseraStop' : 'courseraReload')} data-coursera-reload>
          {state.loading ? <X className="size-4" aria-hidden="true" /> : <RotateCw className="size-4" aria-hidden="true" />}
        </button>
        <div className="flex-1 min-w-0 px-1.5 flex items-center gap-2" aria-live="polite">
          {state.loading && <Loader2 className="size-3.5 animate-spin text-muted shrink-0" aria-label={t('courseraLoading')} />}
          <span className="truncate text-sm text-text-muted" data-coursera-title><bdi dir="auto">{barAddress}</bdi></span>
        </div>
        <StepCircle reference={openCourse ? courseReference(openCourse.id) : null} place={openCourse?.left?.known ? openCourse.left.finished : null} total={openCourse?.left?.known ? openCourse.left.total : undefined} />
        <button type="button" className={tool} aria-pressed={leftOpen} onClick={() => { setNoting(null); setLeftOpen(value => !value); }} title={t('coursesLeftTitle')} aria-label={t('coursesLeftTitle')} data-coursera-left>
          <ListTodo className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">{t('coursesLeftTitle')}</span>
          {unfinished > 0 && <span className="text-xs font-semibold tabular-nums text-text-muted">· {number(unfinished)}</span>}
        </button>
        <button type="button" disabled={!state.url || Boolean(state.loadFailed)} onClick={() => void write()} title={t('courseraNoteHint')} className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] bg-primary px-3.5 py-1.5 text-sm font-medium text-primary-contrast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50" data-coursera-note>
          <PenLine className="size-4" aria-hidden="true" />{t('courseraNote')}
        </button>
        <Menu portal align="end" items={[]} onOpenMenu={menuItems} trigger={props => (
          <button {...props} type="button" data-screen-more-menu="coursera" aria-label={t('todayMoreActions')} title={t('todayMoreActions')} className={BAR_ICON}>
            <MoreHorizontal className="size-[18px]" aria-hidden="true" />
          </button>
        )} />
      </div>
      {notesOf !== null && <CourseNotes open onClose={() => setNotesOf(null)} initialCourse={notesOf} />}
      {message && <p role="status" className="border-b border-subtle bg-surface px-3 py-1.5 text-xs" data-coursera-message>{message}</p>}
      <div className="flex flex-1 min-h-0 flex-col md:flex-row">
      <div ref={placeholder} className={`relative flex-1 min-h-0 min-w-0 ${state.loadFailed ? 'bg-canvas' : 'bg-white'}`} data-coursera-placeholder>
        {state.loadFailed ? (
          <div role="status" data-coursera-offline className="absolute inset-0 grid place-items-center overflow-y-auto p-6 text-center">
            <div className="flex max-w-md flex-col items-center gap-4">
              <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary-text">
                <WifiOff className="size-6" aria-hidden="true" />
              </span>
              <div className="space-y-2">
                <h2 className="text-lg font-bold leading-snug text-text">{t('courseraUnreachableTitle')}</h2>
                <p className="text-sm leading-relaxed text-text-muted">{t('courseraUnreachableBody')}</p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  data-coursera-retry
                  onClick={() => command('reload')}
                  className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-medium text-primary-contrast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <RotateCw className="size-4" aria-hidden="true" />
                  <span>{t('lectureTryAgain')}</span>
                </button>
                <button
                  type="button"
                  data-coursera-offline-notes
                  onClick={openCourseNotes}
                  className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-border bg-surface px-4 text-sm font-medium text-text hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-focus"
                >
                  <FileText className="size-4 text-text-muted" aria-hidden="true" />
                  <span>{t('courseNotesTitle')}</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {still && <img src={still} alt="" aria-hidden className="absolute inset-0 size-full object-cover object-top" />}
            {!still && !state.attached && (
              <div className="absolute inset-0 grid place-items-center text-sm text-text-muted">
                <Loader2 className="size-5 animate-spin" aria-label={t('courseraLoading')} />
              </div>
            )}
          </>
        )}
      </div>
      {noting && <div ref={setColumn} className="h-[45%] shrink-0 border-t border-subtle md:h-auto md:w-[344px] md:border-s md:border-t-0" data-course-note-column>
        {column && <CourseNoteBox key={noting.id} request={noting} column={column} page={() => placeholder.current} onClose={() => setNoting(null)} />}
      </div>}
      {leftOpen && <aside className="max-h-[45%] w-full shrink-0 overflow-y-auto border-t border-subtle bg-surface p-3 md:max-h-none md:w-80 md:border-s md:border-t-0" aria-label={t('coursesLeftTitle')} data-coursera-left-panel>
        <div className="mb-2 flex items-center justify-between gap-2"><h2 className="text-sm font-bold">{t('coursesLeftTitle')}</h2><button type="button" className={tool} onClick={() => setLeftOpen(false)} aria-label={t('quranClosePanel')} title={t('quranClosePanel')}><X className="size-4" aria-hidden="true" /></button></div>
        <CoursesLeft snapshot={courseSnapshot} limit={5} />
      </aside>}
      </div>
    </section>
  );
}
