'use client';
// KEY-754: the list of all pathways. One pathway is featured: the one in its final review, else the one with the
// nearest exam or deadline, else the one used last. Other dated pathways follow under "Coming up", then every
// pathway, then the online courses.

import React, { useMemo, useState } from 'react';
import { BookOpen, CalendarDays, ExternalLink, GraduationCap, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { ContextMenu } from '../../ui/ContextMenu';
import { useWorkspace, useThemeLanguage } from '../../context/WorkspaceContext';
import { useAddons } from '../../features/useAddons';
import { normalizeArabicForSearch } from '../../../../shared/poetry';
import { nextTarget } from '../../../../shared/pathway-model';
import { highlightSearchParts, matchesPathwaySearch, reviewDays, type PathwayFocus, type PathwayFocusEntry } from '../../../../shared/pathway-focus';
import { civilDate } from '../../../../shared/study-planner';
import { useCourseSnapshot } from '../../courses/CoursesLeft';
import { CourseCard, useOpenCourse } from '../../courses/CourseCard';
import { PathwaysTabs } from '../../courses/PathwaysTabs';
import { OnlineCoursesPanel } from '../OnlineCoursesPanel';
import { fromCourseraCourse } from '../../../../shared/today-courses';
import type { PathwaysData } from '../PathwaysView';
import { Bar, KindTag, RenamePathwayForm, useDates, useDeadlineText, useRemoved, type PathwayActions } from './pathway-ui';

type Show = 'all' | 'curriculum' | 'research';

function MarkedText({ text, query }: { text: string; query?: string }) {
  if (!query) return <>{text}</>;
  return <>{highlightSearchParts(text, query).map((part, index) => (
    part.hit
      ? <mark key={index} className="rounded bg-amber-200/75 px-0.5 text-text dark:bg-amber-500/30">{part.text}</mark>
      : <React.Fragment key={index}>{part.text}</React.Fragment>
  ))}</>;
}

export function PathwaysHome({ data, focus, actions, onOpen, onCreate }: { data: PathwaysData; focus: PathwayFocus; actions: PathwayActions; onOpen: (id: string) => void; onCreate: () => void }) {
  const { t } = useThemeLanguage();
  const { isEnabled } = useAddons();
  const dates = useDates();
  const removed = useRemoved();
  const [show, setShow] = useState<Show>('all');
  const [query, setQuery] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const counts = { all: focus.all.length, curriculum: focus.all.filter(row => row.kind === 'curriculum').length, research: focus.all.filter(row => row.kind === 'research').length };
  const remove = (id: string) => {
    const name = focus.all.find(row => row.id === id)?.name ?? '';
    void window.electronAPI.pathways.remove(id).then(key => removed(name, key, actions.refresh)).catch(actions.fail);
  };
  const needle = normalizeArabicForSearch(query);
  const searching = needle.length > 0;
  const searchMatches = searching
    ? focus.all.filter(row => {
      const detail = data.details[row.id];
      const question = row.kind === 'research' && detail?.description && detail.description !== t('aiGeneratedMarker') ? detail.description : '';
      return matchesPathwaySearch(row, query, question);
    })
    : [];
  const visible = focus.all.filter(row => show === 'all' || row.kind === show);
  const renderCard = (entry: PathwayFocusEntry, highlightQuery?: string) => {
    const detail = data.details[entry.id];
    if (renamingId === entry.id && detail) {
      return <li key={entry.id} data-pathway-row={entry.id} className="flex h-full w-full flex-col gap-3.5 rounded-2xl border-2 border-primary bg-surface-raised p-5 text-start">
        <span className="flex w-full items-center justify-between gap-2"><KindTag kind={entry.kind} /></span>
        <RenamePathwayForm pathway={detail} onSaved={() => { setRenamingId(null); actions.refresh(); }} onCancel={() => setRenamingId(null)} onFail={actions.fail} />
      </li>;
    }
    return <ContextMenu as="li" key={entry.id} className="list-none outline-none" items={[
      { id: 'open', label: t('pathwayMenuOpen'), icon: <ExternalLink className="size-4 rtl:-scale-x-100" />, onClick: () => onOpen(entry.id) },
      { id: 'rename', label: t('pwRename'), icon: <Pencil className="size-4" />, onClick: () => setRenamingId(entry.id) },
      { id: 'delete', label: t('pathwayDelete'), icon: <Trash2 className="size-4" />, danger: true, separator: true, onClick: () => remove(entry.id) },
    ]}><PathwayCard entry={entry} data={data} onOpen={onOpen} highlightQuery={highlightQuery} /></ContextMenu>;
  };

  return <div className="flex flex-col gap-8" data-pathways-home>
    <div className="-mb-4 empty:hidden"><PathwaysTabs /></div>
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1.5">
        <h1 className="font-serif text-4xl font-bold leading-snug">{t('pathwaysTitle')}</h1>
        <p className="text-base text-text-muted">{t('pwHomeIntro')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {focus.all.length > 0 && <label className="flex h-11 min-w-60 items-center gap-2 rounded-xl border border-border bg-surface-raised px-3.5 focus-within:border-focus">
          <Search className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
          <input type="text" role="searchbox" value={query} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => { if (event.key === 'Escape' && query) { event.preventDefault(); setQuery(''); } }}
            placeholder={t('pwSearch')} aria-label={t('pwSearch')} dir="auto" className="min-w-0 flex-1 bg-transparent text-sm outline-none" data-pathways-search />
          {query && <button type="button" data-pathways-search-clear aria-label={t('pwClearSearch')} title={t('pwClearSearch')} onClick={() => setQuery('')}
            className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text focus-visible:outline-2 focus-visible:outline-focus">
            <X className="size-3.5" aria-hidden="true" />
          </button>}
        </label>}
        <button type="button" onClick={onCreate} data-screen-new data-pathway-new className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-contrast hover:opacity-95">
          <Plus className="size-4" aria-hidden="true" />{t('pwNewPathway')}
        </button>
      </div>
    </header>

    {searching ? <section aria-live="polite" data-pathways-search-results className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold">{t('pwSearchFound', { count: dates.number(searchMatches.length) })}</h2>
        <button type="button" data-pathways-clear-search onClick={() => setQuery('')} className="cursor-pointer text-sm font-medium text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-focus">
          {t('pwClearSearch')}
        </button>
      </div>
      {searchMatches.length === 0
        ? <p data-pathways-no-match className="text-sm text-text-muted">{t('pwNoMatch')}</p>
        : <ul className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(18rem,1fr))]" data-pathway-list>
            {searchMatches.map(entry => renderCard(entry, query))}
          </ul>}
    </section> : <>
      {focus.featured && <FocusCard entry={focus.featured} reason={focus.reason!} data={data} actions={actions} onOpen={onOpen} />}

      {focus.upcoming.length > 0 && <section aria-labelledby="pw-soon" className="flex flex-col gap-3" data-pathways-upcoming>
        <h2 id="pw-soon" className="text-xl font-bold">{t('pwComingUp')}</h2>
        <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(18rem,1fr))]">
          {focus.upcoming.map(entry => <li key={entry.id}><UpcomingRow entry={entry} onOpen={onOpen} /></li>)}
        </ul>
      </section>}

      <section aria-labelledby="pw-all" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="pw-all" className="text-xl font-bold">{t('pwAllPathways')}</h2>
          {focus.all.length > 0 && <div role="group" aria-label={t('pwShow')} className="flex gap-1 rounded-xl border border-border bg-surface p-1">
            {(['all', 'curriculum', 'research'] as const).map(id => <button key={id} type="button" aria-pressed={show === id} data-pathways-show={id} onClick={() => setShow(id)}
              className={`h-9 rounded-lg px-4 text-sm ${show === id ? 'bg-surface-raised font-bold text-text shadow-xs' : 'text-text-muted hover:text-text'}`}>
              {t(id === 'all' ? 'pwFilterAll' : id === 'curriculum' ? 'pwFilterCurricula' : 'pwFilterResearch', { count: counts[id] })}
            </button>)}
          </div>}
        </div>
        <ul className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(18rem,1fr))]" data-pathway-list>
          {visible.map(entry => renderCard(entry))}
          <li>
            <button type="button" onClick={onCreate} data-pathway-new-card className="flex h-full min-h-44 w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border-hover p-5 text-center text-text-muted hover:bg-surface-hover">
              <Plus className="size-7" aria-hidden="true" />
              <span className="text-base font-bold text-text">{t('pwStartNew')}</span>
              <span className="text-sm">{t('pwStartNewHint')}</span>
            </button>
          </li>
        </ul>
      </section>

      {isEnabled('courses') && <OnlineCourses />}
    </>}
  </div>;
}

function FocusCard({ entry, reason, data, actions, onOpen }: { entry: PathwayFocusEntry; reason: 'final-review' | 'deadline' | 'recent'; data: PathwaysData; actions: PathwayActions; onOpen: (id: string) => void }) {
  const { t } = useThemeLanguage();
  const dates = useDates();
  const deadlineText = useDeadlineText();
  const detail = data.details[entry.id];
  const config = data.configs[entry.id] ?? null;
  const review = reason === 'final-review';
  const stageIndex = entry.stage ? entry.stage.index + 1 : 0;
  const target = useMemo(() => {
    return detail ? nextTarget(detail.items, entry.next) : null;
  }, [detail, entry.next]);
  const days = review && entry.deadline ? reviewDays(civilDate(new Date()), entry.deadline.date, config, 5) : [];
  return <section aria-labelledby="pw-focus" data-pathway-focus={entry.id} data-pathway-focus-reason={reason}
    className="flex flex-wrap items-center justify-between gap-8 rounded-3xl bg-primary p-8 text-primary-contrast">
    <div className="flex min-w-0 flex-[1_1_28rem] flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <p id="pw-focus" className="text-xs font-bold uppercase tracking-[.08em] text-white/80">{t(reason === 'recent' ? 'pwPickUp' : 'pwFocusNow')}</p>
        {entry.deadline && <span data-pathway-focus-badge className="inline-flex items-center gap-1.5 rounded-full bg-[#fbbf24] px-3 py-1 text-xs font-bold text-[#2c221a]">
          <CalendarDays className="size-3.5" aria-hidden="true" />
          {review
            ? (entry.deadline.daysLeft === 0 ? t('pwFinalReviewBadgeToday') : t('pwFinalReviewBadge', { days: dates.number(entry.deadline.daysLeft) }))
            : deadlineText(entry.kind, entry.deadline)}
        </span>}
      </div>
      <h2 dir="auto" className="font-serif text-3xl font-bold leading-snug">{entry.name}</h2>
      {review && <p className="text-[15px] leading-relaxed text-white/85">{t('pwFinalReviewNote')}</p>}
      {entry.next && <div className="flex flex-col gap-1.5">
        <p className="text-sm text-white/80">
          {review ? `${t('pwTodayReview')} · ${t('pathwayProgress', { done: dates.number(entry.stage!.done), total: dates.number(entry.stage!.total) })}`
            : entry.stage?.name ? t('pwNextStepIn', { stage: entry.stage.name }) : t('pwNextStep')}
        </p>
        <p dir="auto" className="text-xl font-medium leading-snug">{entry.next.title}</p>
      </div>}
      {target && <span className="inline-flex max-w-full items-center gap-1.5 self-start rounded-full bg-white/12 px-3 py-1.5 text-sm">
        <BookOpen className="size-4 shrink-0" aria-hidden="true" /><span dir="auto" className="truncate">{target.title}</span>
      </span>}
    </div>
    <div className="flex flex-[0_1_17.5rem] flex-col gap-4">
      {review && days.length > 0
        ? <ol aria-label={t('pwReviewDaysLabel')} className="flex flex-wrap gap-1.5">
            {days.map((day, index) => <li key={day} className={`grid h-9 flex-auto place-items-center whitespace-nowrap rounded-lg px-2 text-xs ${index === 0 ? 'bg-[#8fd0a8] font-bold text-primary' : 'bg-white/18'}`}>{dates.weekday(day)}</li>)}
            <li className="grid h-9 flex-auto place-items-center whitespace-nowrap rounded-lg bg-[#fbbf24] px-2 text-xs font-bold text-[#2c221a]">{t('pwExamDay')}</li>
          </ol>
        : <div className="flex flex-col gap-2">
            <div className="flex justify-between text-sm text-white/80"><span>{t('pwStepsOf', { done: dates.number(entry.done), total: dates.number(entry.total) })}</span>{entry.stage && <span>{t('pwStageOf', { index: dates.number(stageIndex), count: dates.number(entry.stages.length) })}</span>}</div>
            <Bar done={entry.done} total={entry.total} label={t('pwStepsOf', { done: entry.done, total: entry.total })} tone="light" className="h-2.5" />
          </div>}
      <button type="button" data-pathway-focus-continue onClick={() => (entry.next && actions.openStep?.(entry.next) ? undefined : target ? actions.open(target) : onOpen(entry.id))}
        className="h-13 rounded-xl bg-white text-base font-bold text-primary hover:opacity-95">
        {t(review ? 'pwStartReview' : 'pwContinue')}
      </button>
      <button type="button" data-pathway-focus-open onClick={() => onOpen(entry.id)} className="min-h-11 text-center text-sm text-white/85 underline-offset-2 hover:underline">{t('pwSeeWholePath')}</button>
    </div>
  </section>;
}

function UpcomingRow({ entry, onOpen }: { entry: PathwayFocusEntry; onOpen: (id: string) => void }) {
  const { t } = useThemeLanguage();
  const dates = useDates();
  const info = entry.deadline!;
  const research = entry.kind === 'research';
  const pace = t(info.pace === 'behind' ? 'pwBehind' : info.pace === 'past' ? 'pwPast' : 'pwOnPace');
  const stage = entry.stage ? (entry.stages.length > 1 ? t('pwStageOf', { index: dates.number(entry.stage.index + 1), count: dates.number(entry.stages.length) }) : entry.stage.name) : '';
  return <button type="button" data-pathway-upcoming={entry.id} onClick={() => onOpen(entry.id)}
    className="flex w-full items-center gap-4 rounded-2xl border border-border bg-surface-raised px-5 py-4 text-start hover:border-border-hover">
    <span className={`flex w-14 shrink-0 flex-col items-center rounded-xl py-1.5 ${research ? 'bg-focus/12 text-focus' : 'bg-accent/12 text-accent'}`}>
      <strong className="text-xl leading-tight">{dates.number(Math.max(0, info.daysLeft))}</strong>
      <span className="text-xs">{t('pwDaysUnit')}</span>
    </span>
    <span className="flex min-w-0 flex-col gap-1">
      <strong dir="auto" className="truncate text-base">{entry.name}</strong>
      <span className="text-sm text-text-muted">{[t(research ? 'pwDeadlineOn' : 'pwExamOn', { date: dates.short(info.date) }), stage, pace].filter(Boolean).join(' · ')}</span>
    </span>
  </button>;
}

function PathwayCard({ entry, data, onOpen, highlightQuery }: { entry: PathwayFocusEntry; data: PathwaysData; onOpen: (id: string) => void; highlightQuery?: string }) {
  const { t } = useThemeLanguage();
  const dates = useDates();
  const deadlineText = useDeadlineText();
  const detail = data.details[entry.id];
  const research = entry.kind === 'research';
  const sources = detail ? detail.items.filter(item => item.kind !== 'step' && !item.reference?.startsWith('note:')).length : 0;
  const notes = detail ? detail.items.filter(item => item.reference?.startsWith('note:')).length : 0;
  const question = research && detail?.description && detail.description !== t('aiGeneratedMarker') ? detail.description : '';
  const when = entry.complete ? t('pwFinished') : entry.done === 0 ? t('pwNotStarted') : dates.ago(entry.lastActivityMs);
  return <button type="button" data-pathway-row={entry.id} onClick={() => onOpen(entry.id)}
    className="flex h-full w-full flex-col gap-3.5 rounded-2xl border border-border bg-surface-raised p-5 text-start hover:border-border-hover">
    <span className="flex w-full items-center justify-between gap-2"><KindTag kind={entry.kind} /><span className="text-xs text-text-muted">{when}</span></span>
    <span dir="auto" className="font-serif text-xl font-bold leading-snug"><MarkedText text={entry.name} query={highlightQuery} /></span>
    {question && <span dir="auto" className="line-clamp-2 text-sm italic leading-relaxed">“<MarkedText text={question} query={highlightQuery} />”</span>}
    {!research && entry.total > 0 && <Bar done={entry.done} total={entry.total} label={t('pwStepsOf', { done: entry.done, total: entry.total })} className="h-1.5 w-full" />}
    {entry.complete
      ? <span className="text-sm font-bold text-success">{t(entry.finishedByUser && entry.done < entry.total ? 'pwMarkedFinished' : 'pathwayAllDone')}</span>
      : research
        ? <span className="text-sm text-text-muted">{t('pwResearchMeta', { sources: dates.number(sources), notes: dates.number(notes) })}{entry.stage?.name ? ` · ${entry.stage.name}` : ''}</span>
        : entry.next && <span dir="auto" className="text-sm leading-relaxed text-text-muted">{t('pathwayNextStep', { title: entry.next.title })}</span>}
    {entry.finalReview && entry.deadline
      ? <span className="text-xs font-bold text-accent">{entry.deadline.daysLeft === 0 ? t('pwFinalReviewBadgeToday') : t('pwFinalReviewBadge', { days: dates.number(entry.deadline.daysLeft) })}</span>
      : entry.deadline && entry.deadline.daysLeft >= 0 && <span className="text-xs font-bold text-accent">{deadlineText(entry.kind, entry.deadline)}</span>}
  </button>;
}

/** KEY-754: courses from Coursera sit apart from the user's own pathways, with the provider named on each. */
function OnlineCourses() {
  const { t, setViewMode } = useWorkspace();
  const snapshot = useCourseSnapshot();
  const openCourse = useOpenCourse();
  const [manage, setManage] = useState(false);
  const rows = useMemo(() => snapshot?.provider === 'coursera'
    ? snapshot.courses.filter(course => !course.completed).map(course => fromCourseraCourse(course, snapshot.importedAt, new Map(), civilDate(new Date()))).filter(row => row !== null)
    : [], [snapshot]);
  return <section aria-labelledby="pw-courses" className="flex flex-col gap-4" data-pathways-online-courses>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        <h2 id="pw-courses" className="text-xl font-bold">{t('pwOnlineCourses')}</h2>
        <p className="text-sm text-text-muted">{t('pwOnlineCoursesHint')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-expanded={manage} onClick={() => setManage(value => !value)} className="inline-flex min-h-11 items-center rounded-xl border border-border bg-surface-raised px-4 text-sm hover:border-border-hover">{t('pwCoursesManage')}</button>
        <button type="button" onClick={() => setViewMode('coursera')} className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm text-focus hover:bg-surface-hover">
          <GraduationCap className="size-4" aria-hidden="true" />{t('pwOpenCoursera')}
        </button>
      </div>
    </div>
    {rows.length > 0
      ? <ul className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(18rem,1fr))]">
          {rows.map(row => <li key={row!.id} data-course-item><CourseCard row={row!} onOpen={openCourse} /></li>)}
        </ul>
      : !manage && <p className="rounded-2xl border border-dashed border-border-hover p-5 text-sm text-text-muted">{t('pwCoursesEmpty')}</p>}
    {manage && <div className="max-w-xl"><OnlineCoursesPanel /></div>}
  </section>;
}
