'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, ExternalLink, Library, ListTodo, Loader2, PenLine, RefreshCw, RotateCw, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { ScreenSettingsMenu } from '../layout/ScreenSettingsMenu';
import { StepCircle } from '../steps/StepCircle';
import { AddToPathwayRow } from '../steps/AddToPathway';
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

const EMPTY: CourseraViewState = { url: '', title: '', canGoBack: false, canGoForward: false, loading: true, attached: false, signedIn: false };
const tool = 'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 max-md:px-1 py-1.5 text-sm text-main hover:bg-subtle disabled:opacity-40 disabled:hover:bg-transparent';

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
  const { t } = useThemeLanguage();
  // The preload object is untyped (`satisfies`), so name its contract here.
  const api: CoursesAPI | undefined = typeof window !== 'undefined' ? window.electronAPI?.courses : undefined;
  const placeholder = useRef<HTMLDivElement | null>(null);
  const last = useRef<CourseraViewBounds | null>(null);
  const shown = useRef(false);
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

  // Keep the live view over the placeholder; step aside for overlays and hidden tabs.
  const sync = useCallback(async () => {
    if (!api) return;
    const next = placeholderBounds(placeholder.current);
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
      // Capture the page first so the space doesn't go blank while the overlay is open.
      if (previous) setStill(await api.viewSnapshot().catch(() => null));
      api.viewHide();
    }
  }, [api]);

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

  const syncProgress = async () => {
    if (!api) return;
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

  return (
    <section className="flex-1 flex flex-col min-h-0 min-w-0 bg-canvas" data-coursera-view aria-label={t('courseraTitle')}>
      <div className="flex items-center gap-1 border-b border-subtle px-2 py-1.5 min-w-0" role="toolbar" aria-label={t('courseraTitle')}>
        <PathwaysTabs compact />
        <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden="true" />
        <button type="button" className={tool} disabled={!state.canGoBack} onClick={() => command('back')} aria-label={t('courseraBack')} title={t('courseraBack')} data-coursera-back>
          <ArrowLeft className="size-4 rtl:-scale-x-100" />
        </button>
        <button type="button" className={tool} disabled={!state.canGoForward} onClick={() => command('forward')} aria-label={t('courseraForward')} title={t('courseraForward')} data-coursera-forward>
          <ArrowRight className="size-4 rtl:-scale-x-100" />
        </button>
        <button type="button" className={tool} onClick={() => command(state.loading ? 'stop' : 'reload')} aria-label={t(state.loading ? 'courseraStop' : 'courseraReload')} title={t(state.loading ? 'courseraStop' : 'courseraReload')} data-coursera-reload>
          {state.loading ? <X className="size-4" /> : <RotateCw className="size-4" />}
        </button>
        <button type="button" className={`${tool} hidden shrink-0 whitespace-nowrap md:inline-flex`} onClick={() => command('home')} title={t('courseraHome')} data-coursera-home>
          {t('courseraHome')}
        </button>
        <div className="flex-1 min-w-0 px-2 flex items-center gap-2" aria-live="polite">
          {state.loading && <Loader2 className="size-3.5 animate-spin text-muted shrink-0" aria-label={t('courseraLoading')} />}
          <span dir="auto" className="truncate text-sm font-semibold" data-coursera-title>{state.title || t('courseraTitle')}</span>
          <bdi dir="ltr" className="hidden md:inline truncate text-xs text-muted" data-coursera-url>{state.url}</bdi>
        </div>
        <StepCircle reference={openCourse ? courseReference(openCourse.id) : null} place={openCourse?.left?.known ? openCourse.left.finished : null} total={openCourse?.left?.known ? openCourse.left.total : undefined} />
        <button type="button" disabled={!state.url} onClick={() => void write()} title={t('courseraNoteHint')} className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-contrast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50" data-coursera-note>
          <PenLine className="size-4" aria-hidden="true" />{t('courseraNote')}
        </button>
        <button type="button" disabled={!state.url || taking} onClick={() => void picture()} aria-label={t('lectureShotNote')} title={t('courseraShotHint')} className={`${tool} shrink-0 cursor-pointer border border-border`} data-coursera-shot>
          <Camera className="size-4" aria-hidden="true" /><span className="hidden lg:inline">{t('lectureShotNote')}</span>
        </button>
        <button type="button" className={tool} onClick={() => { const slug = courseSlugOf(state.url); void api.notes().then(saved => setNotesOf(Object.entries(saved.courses).find(([, course]) => course.slug === slug)?.[0] ?? ''), () => setNotesOf('')); }} title={t('courseNotesTitle')} aria-label={t('courseNotesTitle')} data-coursera-course-notes>
          <Library className="size-4" />
        </button>
        <button type="button" className={tool} aria-pressed={leftOpen} onClick={() => { setNoting(null); setLeftOpen(value => !value); }} title={t('coursesLeftTitle')} aria-label={t('coursesLeftTitle')} data-coursera-left>
          <ListTodo className="size-4" /><span className="hidden lg:inline">{t('coursesLeftTitle')}</span>{unfinished > 0 && <span className="rounded-full bg-primary/10 px-1.5 text-xs text-primary-text">{unfinished}</span>}
        </button>
        <button type="button" className={tool} disabled={syncing} onClick={() => void syncProgress()} title={t('courseraSyncHint')} data-coursera-sync>
          <RefreshCw className={`size-4 ${syncing ? 'animate-spin' : ''}`} /><span className="hidden lg:inline">{t('courseraSync')}</span>
        </button>
        <button type="button" className={tool} disabled={!state.url} onClick={() => state.url && void window.electronAPI.openExternal(state.url)} aria-label={t('courseraOpenExternal')} title={t('courseraOpenExternal')} data-coursera-external>
          <ExternalLink className="size-4 rtl:-scale-x-100" />
        </button>
        <ScreenSettingsMenu screen="coursera" first={openCourse && (close => <AddToPathwayRow icon material={{ reference: courseReference(openCourse.id), title: openCourse.name, size: openCourse.left?.known ? openCourse.left.total : null }} onDone={close}
          className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-start text-xs font-semibold text-text hover:bg-surface-raised" />)} />
      </div>
      {notesOf !== null && <CourseNotes open onClose={() => setNotesOf(null)} initialCourse={notesOf} />}
      {message && <p role="status" className="border-b border-subtle bg-surface px-3 py-1.5 text-xs" data-coursera-message>{message}</p>}
      <div className="flex flex-1 min-h-0 flex-col md:flex-row">
      <div ref={placeholder} className="relative flex-1 min-h-0 min-w-0 bg-white" data-coursera-placeholder>
        {still && <img src={still} alt="" aria-hidden className="absolute inset-0 size-full object-cover object-top" />}
        {!still && !state.attached && (
          <div className="absolute inset-0 grid place-items-center text-sm text-neutral-500">
            <Loader2 className="size-5 animate-spin" aria-label={t('courseraLoading')} />
          </div>
        )}
      </div>
      {noting && <div ref={setColumn} className="h-[45%] shrink-0 border-t border-subtle md:h-auto md:w-[344px] md:border-s md:border-t-0" data-course-note-column>
        {column && <CourseNoteBox key={noting.id} request={noting} column={column} page={() => placeholder.current} onClose={() => setNoting(null)} />}
      </div>}
      {leftOpen && <aside className="max-h-[45%] w-full shrink-0 overflow-y-auto border-t border-subtle bg-surface p-3 md:max-h-none md:w-80 md:border-s md:border-t-0" aria-label={t('coursesLeftTitle')} data-coursera-left-panel>
        <div className="mb-2 flex items-center justify-between gap-2"><h2 className="text-sm font-bold">{t('coursesLeftTitle')}</h2><button type="button" className={tool} onClick={() => setLeftOpen(false)} aria-label={t('quranClosePanel')} title={t('quranClosePanel')}><X className="size-4" /></button></div>
        <CoursesLeft snapshot={courseSnapshot} limit={5} />
      </aside>}
      </div>
      <p className="border-t border-subtle px-3 py-1 text-[11px] text-muted leading-relaxed" data-coursera-notice>{t('courseraNotice')}</p>
    </section>
  );
}
