'use client';

import React, { useEffect, useState } from 'react';
import { ExternalLink, GraduationCap, LogOut, NotebookPen, RefreshCw, Upload } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { CourseNotes, useOpenCoursera } from '../courses/CourseNotes';
import { isCourseraPage } from '../../../shared/course-notes';
import { COURSES_SYNCED, CourseLeftList } from '../courses/CoursesLeft';
import { CourseCard, useOpenCourse } from '../courses/CourseCard';
import { fromCourseraCourse } from '../../../shared/today-courses';
import { civilDate } from '../../../shared/study-planner';
import type { CourseSessionStatus, CourseSnapshot } from '../../../shared/courses';

const control = 'rounded-lg border border-subtle bg-surface p-2 text-sm text-main min-w-0 w-full';
const button = 'inline-flex items-center gap-1.5 rounded-lg border border-subtle px-3 py-2 text-sm disabled:opacity-50';

const ERROR_KEYS = {
  'coursera-denied': 'coursesDenied',
  'secure-storage-unavailable': 'coursesNoSecureStorage',
  'invalid-export-file': 'coursesInvalidExport',
  'coursera-sign-in-required': 'coursesSignInRequired',
  'coursera-rate-limited': 'coursesRateLimited',
  'coursera-unavailable': 'coursesUnavailable',
} as const;

type CourseErrorCode = keyof typeof ERROR_KEYS;

/** KEY-257: Coursera progress for personal learners (export file or isolated sign-in) and organisations. */
export function OnlineCoursesPanel() {
  const { t, lang, setViewMode } = useWorkspace();
  const api = window.electronAPI.courses;
  const [account, setAccount] = useState({ organizationId: '', learner: '', key: '', secret: '' });
  const [state, setState] = useState<{ saved: boolean; secureStorage: boolean } | null>(null);
  const [sessionState, setSessionState] = useState<CourseSessionStatus | null>(null);
  const [snapshot, setSnapshot] = useState<CourseSnapshot | null>(null);
  const [error, setError] = useState<CourseErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [notesOf, setNotesOf] = useState<string | null>(null);
  const openCoursera = useOpenCoursera();
  const openCourse = useOpenCourse();

  useEffect(() => {
    void api.account().then(saved => {
      setState(saved);
      setAccount(current => ({ ...current, organizationId: saved.organizationId, learner: saved.learner }));
    }).catch(() => setError('coursera-unavailable'));
    void api.sessionStatus().then(setSessionState).catch(() => {});
    const load = () => { void api.snapshot().then(setSnapshot).catch(() => {}); };
    load();
    window.addEventListener(COURSES_SYNCED, load);
    return () => window.removeEventListener(COURSES_SYNCED, load);
  }, [api]);

  const fail = (cause: unknown) => {
    const raw = String(cause instanceof Error ? cause.message : cause);
    const match = raw.match(/coursera-denied|secure-storage-unavailable|invalid-export-file|coursera-sign-in-required|coursera-rate-limited/u)?.[0] as CourseErrorCode | undefined;
    setError(match ?? 'coursera-unavailable');
  };

  const importExport = async () => {
    setBusy(true); setError(null);
    try {
      const next = await api.importExportFile();
      if (next) setSnapshot(next);
    } catch (cause) { fail(cause); } finally { setBusy(false); }
  };


  const syncSession = async () => {
    setBusy(true); setError(null);
    try {
      const next = await api.syncSession();
      setSnapshot(next);
      window.dispatchEvent(new Event(COURSES_SYNCED));
      setSessionState(await api.sessionStatus());
    } catch (cause) { fail(cause); } finally { setBusy(false); }
  };

  const signOut = async () => {
    setBusy(true); setError(null);
    try {
      setSessionState(await api.signOutSession());
    } catch (cause) { fail(cause); } finally { setBusy(false); }
  };

  const save = async () => {
    setError(null);
    try {
      await api.saveAccount(account);
      setState(current => current && { ...current, saved: true });
      setAccount(current => ({ ...current, key: '', secret: '' }));
    } catch (cause) { fail(cause); }
  };

  const run = async () => {
    setBusy(true); setError(null);
    try { setSnapshot(await api.importProgress()); } catch (cause) { fail(cause); } finally { setBusy(false); }
  };

  const field = (name: keyof typeof account, label: Parameters<typeof t>[0], secret = false) => (
    <input
      className={control}
      type={secret ? 'password' : 'text'}
      autoComplete="off"
      dir="ltr"
      value={account[name]}
      onChange={event => setAccount(current => ({ ...current, [name]: event.target.value }))}
      placeholder={t(label)}
      aria-label={t(label)}
    />
  );

  const date = (value: string) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium' }).format(new Date(value));

  return (<>
    {notesOf !== null && <CourseNotes open onClose={() => setNotesOf(null)} initialCourse={notesOf} />}
    <details className="rounded-xl border border-subtle p-3" data-online-courses>
      <summary className="cursor-pointer text-sm font-bold">{t('coursesTitle')}</summary>
      <div className="space-y-3 pt-3">
        <p className="text-xs text-muted leading-relaxed">{t('coursesPersonalNotice')}</p>
        <p className="text-xs text-muted leading-relaxed" data-coursera-notice>{t('courseraNotice')}</p>
        <details className="rounded-lg border border-subtle p-2.5" data-courses-howto open={!snapshot}>
          <summary className="cursor-pointer text-xs font-semibold">{t('coursesHowToTitle')}</summary>
          <ol className="list-decimal ps-5 pt-2 space-y-1.5 text-xs text-muted leading-relaxed">
            <li>{t('coursesHowToSession')}</li>
            <li>{t('coursesHowToExport')}</li>
          </ol>
        </details>

        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={busy} data-courses-import-export onClick={() => void importExport()}>
            <Upload className="size-4" />{t('coursesImportExport')}
          </button>
          <button type="button" className={button} data-courses-open-tab onClick={() => setViewMode('coursera')}>
            <GraduationCap className="size-4" />{t('coursesOpenInBaglib')}
          </button>
          <button type="button" className={button} disabled={busy} data-courses-sync onClick={() => void syncSession()}>
            <RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} />{t('coursesSyncSession')}
          </button>
          <button type="button" className={button} data-courses-notes onClick={() => setNotesOf('')}>
            <NotebookPen className="size-4" />{t('courseNotesTitle')}
          </button>
          {(sessionState?.signedIn || sessionState?.windowOpen) && (
            <button type="button" className={button} disabled={busy} data-courses-signout onClick={() => void signOut()}>
              <LogOut className="size-4 rtl:-scale-x-100" />{t('coursesSignOut')}
            </button>
          )}
        </div>

        {sessionState && (
          <p className="text-xs text-muted" data-courses-session-status>
            {sessionState.signedIn ? t('coursesSessionSignedIn') : t('coursesSessionSignedOut')}
          </p>
        )}
        <p className="text-xs text-muted leading-relaxed" data-courses-tos-notice>{t('coursesTermsNotice')}</p>

        <details className="rounded-lg border border-subtle p-2.5" data-courses-org>
          <summary className="cursor-pointer text-xs font-semibold text-muted">{t('coursesOrgSection')}</summary>
          <div className="space-y-2 pt-2">
            <p className="text-xs text-muted leading-relaxed">{t('coursesNotice')}</p>
            {state && !state.secureStorage && <p role="alert" className="text-xs">{t('coursesNoSecureStorage')}</p>}
            {field('organizationId', 'coursesOrganization')}
            {field('learner', 'coursesLearner')}
            {field('key', 'coursesKey', true)}
            {field('secret', 'coursesSecret', true)}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={button} disabled={!state?.secureStorage || !account.organizationId || !account.learner || !account.key || !account.secret} onClick={() => void save()}>{t('coursesSave')}</button>
              <button type="button" className={button} disabled={!state?.saved || busy} onClick={() => void run()}><RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} />{t('coursesImport')}</button>
              {state?.saved && <button type="button" className={button} onClick={() => void api.forget().then(() => setState(current => current && { ...current, saved: false }))}>{t('coursesForget')}</button>}
            </div>
            {state?.saved && <p className="text-xs text-muted">{t('coursesSaved')}</p>}
          </div>
        </details>

        {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-xs leading-relaxed"><span className="min-w-0 flex-1">{t(ERROR_KEYS[error])}</span>{error === 'coursera-sign-in-required' && <button type="button" className={button} onClick={() => setViewMode('coursera')}><GraduationCap className="size-4" />{t('coursesOpenInBaglib')}</button>}</div>}

        {snapshot && (
          <>
            <p className="text-xs text-muted">{t('coursesImportedAt', { date: date(snapshot.importedAt), count: snapshot.courses.length })}</p>
            <ul className="space-y-2">
              {snapshot.courses.map(course => {
                // KEY-735: a course being taken looks as it does on Today and on Coursera.
                const row = snapshot.provider === 'coursera' ? fromCourseraCourse(course, snapshot.importedAt, new Map(), civilDate(new Date())) : null;
                if (row) return <li key={course.id} data-course-item className="space-y-2">
                  <CourseCard row={row} onOpen={openCourse} />
                  <div className="space-y-1 px-2.5">
                    <button type="button" data-course-item-notes={course.id} className="inline-flex items-center gap-1 text-xs font-semibold text-primary-text hover:underline" onClick={() => setNotesOf(course.id)}><NotebookPen className="size-3.5" />{t('courseNotesOfCourse')}</button>
                    {course.left && <CourseLeftList course={course} />}
                  </div>
                </li>;
                return (
                <li key={course.id} data-course-item className="space-y-1 rounded-lg border border-subtle p-2">
                  <div className="flex items-start justify-between gap-2">
                    <span dir="auto" className="text-sm font-bold break-words">{course.name}</span>
                    {course.url && (
                      <button type="button" className="shrink-0" aria-label={t('coursesOpen')} title={t('coursesOpen')} onClick={() => { if (isCourseraPage(course.url!)) openCoursera(course.url!); else void window.electronAPI.openExternal(course.url!); }}>
                        <ExternalLink className="size-4 rtl:-scale-x-100" />
                      </button>
                    )}
                  </div>
                  <div className="h-1.5 rounded-full bg-subtle overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={course.progress} aria-label={course.name}>
                    <div className="h-full bg-emerald-600" style={{ width: `${course.progress}%` }} />
                  </div>
                  <p className="text-xs text-muted">
                    <bdi>{course.progress}%</bdi>
                    {course.completed && ` · ${t('coursesCompleted')}`}
                    {course.lastActivity && <> · <bdi>{date(course.lastActivity)}</bdi></>}
                    {course.program && <> · <span dir="auto">{course.program}</span></>}
                  </p>
                  {snapshot.provider === 'coursera' && <button type="button" data-course-item-notes={course.id} className="inline-flex items-center gap-1 text-xs font-semibold text-primary-text hover:underline" onClick={() => setNotesOf(course.id)}><NotebookPen className="size-3.5" />{t('courseNotesOfCourse')}</button>}
                  {!course.completed && course.left && <CourseLeftList course={course} />}
                </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </details>
  </>);
}
