'use client';
// KEY-754: Pathways, redesigned from scratch. One calm column: the list of all pathways with the one to focus on now,
// or one pathway on its own page. Plan and research: docs/features/feature - Pathways redesign (KEY-754).md.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MATERIAL_ADDED_EVENT } from '../add-material/open';
import { useOptionalTab, useWorkspace } from '../context/WorkspaceContext';
import { PATHWAY_OPEN_EVENT, consumePathway } from '../../utils/pathway-navigation';
import { isTabEventTarget, navigateStudyReference, openStudyNote, reportMissingLink } from '../../utils/study-navigation';
import { studyLinkWords } from '../../utils/study-link-words';
import { useToast } from '../ui/Toast';
import { FeedbackSkeleton } from '../ui/FeedbackSkeleton';
import { pathwayFocus, readSourceMarks, SOURCE_READ_SETTING } from '../../../shared/pathway-focus';
import { civilDate } from '../../../shared/study-planner';
import { parseBookTarget } from '../../../shared/study-notes';
import type { Pathway, PathwayDetail, PathwayItem, PathwayTemplate } from '../../../shared/pathways';
import type { CurriculumExamConfig } from '../../../shared/curriculum-exam';
import type { PrerequisitesMap } from '../../../shared/study-prerequisites';
import { PathwaysHome } from './pathways/PathwaysHome';
import { PathwayPage } from './pathways/PathwayPage';
import { NewPathwayDialog } from './pathways/NewPathwayDialog';
import type { PathwayActions } from './pathways/pathway-ui';
import { SourcesColumn, SourcesStrip, useAddSource, usePathwaySources, useSourcesFolded, type OpenSource, type SourceReading } from './pathways/PathwaySources';
import { StepWindow } from './pathways/StepWindow';
import { mendLectures, openPart } from '../../../shared/step-parts';
import { kindOfBook, sourcesLayout, STRIP } from './pathways/pathway-sources';
import { rememberStep, STEPS_CHANGED_EVENT, useOpenPart } from '../../utils/use-open-part';

export interface PathwaysData {
  list: Pathway[];
  details: Record<string, PathwayDetail>;
  configs: Record<string, CurriculumExamConfig | null>;
  prereqs: Record<string, PrerequisitesMap>;
}

async function fetchData(): Promise<PathwaysData> {
  const api = window.electronAPI;
  const list: Pathway[] = await api.pathways.list();
  const full: PathwayDetail[] = await Promise.all(list.map(row => api.pathways.get(row.id)));
  const configs: Record<string, CurriculumExamConfig | null> = {};
  const prereqs: Record<string, PrerequisitesMap> = {};
  await Promise.all(full.map(async row => {
    // Research projects keep a deadline in the same settings as a curriculum's exam date (KEY-754).
    configs[row.id] = await api.pathwayExam?.getConfig?.(row.id).catch((): null => null) ?? null;
    prereqs[row.id] = await api.pathwayPrerequisites?.get?.(row.id).catch((): PrerequisitesMap => ({})) ?? {};
  }));
  return { list, details: Object.fromEntries(full.map(row => [row.id, row])), configs, prereqs };
}

/** The width there is for the page, kept up to date. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null), [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    setWidth(element.clientWidth);
    const watch = new ResizeObserver(() => setWidth(element.clientWidth));
    watch.observe(element); return () => watch.disconnect();
  }, []);
  return [ref, width];
}

export function PathwaysView() {
  const { t, dir, lang, books, openBookForReading } = useWorkspace();
  const { showToast } = useToast();
  const [stored, setData] = useState<PathwaysData | null>(null);
  // A link to an ayah kept earlier is shown with the surah's name (KEY-842); what is stored stays as it is.
  const data = useMemo(() => stored && { ...stored, details: Object.fromEntries(Object.entries(stored.details).map(([id, detail]) => [id, { ...detail, items: detail.items.map(item => item.kind !== 'step' && item.reference?.startsWith('quran:') ? { ...item, title: studyLinkWords(item.reference, item.title, lang) } : item) }])) }, [stored, lang]);
  const [failed, setFailed] = useState(false);
  const [templates, setTemplates] = useState<PathwayTemplate[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [readMarks, setReadMarks] = useState<Set<string>>(new Set());
  const [focusStepId, setFocusStepId] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fail = useCallback(() => setFailed(true), []);

  const load = useCallback(async () => {
    try { setData(await fetchData()); setFailed(false); } catch { setFailed(true); }
  }, []);

  const viewTab = useOptionalTab();
  const viewTabRef = useRef(viewTab);
  useEffect(() => { viewTabRef.current = viewTab; }, [viewTab]);
  const openPending = useCallback((event?: Event) => {
    if (event && !isTabEventTarget(viewTabRef.current, event)) return;
    const target = consumePathway(viewTabRef.current);
    if (!target) return;
    if (target.mode === 'new') { setCreating(true); return; }
    setOpenId(target.id); setFocusStepId(target.stepId ?? null);
  }, []);
  useEffect(() => {
    void load().then(() => openPending());
    void window.electronAPI.pathways.templates().then(setTemplates).catch(() => {});
    void window.electronAPI.settings?.get?.(SOURCE_READ_SETTING, []).then(value => setReadMarks(readSourceMarks(value))).catch(() => {});
  }, [load, openPending]);
  useEffect(() => {
    const showNew = () => setCreating(true);
    window.addEventListener('baglib:new-pathway', showNew);
    window.addEventListener(PATHWAY_OPEN_EVENT, openPending);
    return () => { window.removeEventListener('baglib:new-pathway', showNew); window.removeEventListener(PATHWAY_OPEN_EVENT, openPending); };
  }, [openPending]);
  // What came in from "Add material", or was taken back there.
  useEffect(() => { const again = () => { void load(); }; for (const name of [MATERIAL_ADDED_EVENT, STEPS_CHANGED_EVENT]) window.addEventListener(name, again); return () => { for (const name of [MATERIAL_ADDED_EVENT, STEPS_CHANGED_EVENT]) window.removeEventListener(name, again); }; }, [load]);
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [openId]);
  // A pathway opened from Today shows with its step in view.
  useEffect(() => {
    if (!focusStepId || !openId || !data?.details[openId]) return;
    const timer = window.setTimeout(() => {
      const step = document.querySelector<HTMLElement>(`[data-pathway-item="${CSS.escape(focusStepId)}"]`);
      if (step) {
        step.scrollIntoView({ block: 'center', behavior: 'smooth' });
        step.setAttribute('data-pathway-item-focus', '');
        window.setTimeout(() => step.removeAttribute('data-pathway-item-focus'), 2400);
      }
      setFocusStepId(null);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusStepId, openId, data]);

  const openItem = useCallback((item: PathwayItem) => {
    if (item.url && !item.reference) { void window.electronAPI.openExternal(item.url); return; }
    if (!item.reference) return;
    void navigateStudyReference(item.reference, books, openBookForReading, (id, anchor) => openStudyNote({ id, anchor }))
      .catch(error => { if (!reportMissingLink(error, item.kind === 'step' ? undefined : () => window.electronAPI.pathways.removeItem(item.id).then(() => load()).catch(fail))) fail(); });
  }, [books, openBookForReading, fail, load]);

  const openStepPart = useOpenPart();
  const openStep = useCallback((step: PathwayItem) => { const part = openPart(step); if (part) void openStepPart(part, step.id).catch(error => { if (!reportMissingLink(error, () => window.electronAPI.pathways.setParts(step.id, (step.parts ?? []).filter(row => row.id !== part.id)).then(() => load()).catch(fail))) fail(); }); return Boolean(part); }, [openStepPart, fail, load]);
  const actions: PathwayActions = useMemo(() => ({ refresh: () => void load(), fail, open: openItem, openStep }), [load, fail, openItem, openStep]);

  const toggleRead = useCallback((id: string, read: boolean) => {
    setReadMarks(current => {
      const next = new Set(current);
      if (read) next.add(id); else next.delete(id);
      void window.electronAPI.settings?.set?.(SOURCE_READ_SETTING, [...next]).catch(() => {});
      return next;
    });
  }, []);

  // Steps made before videos had their own kind of part, or while a new video was not in the library yet, ask for pages of it.
  const mended = useRef(new Set<string>());
  useEffect(() => {
    if (!data || !books.length) return;
    const heard = new Map(books.filter(book => kindOfBook(book) === 'lecture').map(book => [book.id, book]));
    const steps = Object.values(data.details).flatMap(row => row.items).filter(item => item.parts?.length && !mended.current.has(item.id));
    const pages = steps.flatMap(step => { const parts = mendLectures(step.parts!, id => heard.has(id) ? null : undefined); return parts ? [{ step, parts }] : []; });
    if (!pages.length) return;
    for (const { step } of pages) mended.current.add(step.id);
    void Promise.all(pages.map(({ step, parts }) => window.electronAPI.pathways.setParts(step.id, parts))).then(() => load(), fail);
  }, [data, books, load, fail]);

  const focus = useMemo(() => data
    ? pathwayFocus({ pathways: Object.values(data.details), configs: data.configs, prereqs: data.prereqs, today: civilDate(new Date()) })
    : null, [data]);

  const open = openId && data ? data.details[openId] : null;
  const entry = open && focus ? focus.all.find(row => row.id === open.id) ?? null : null;

  const reading: SourceReading = useMemo(() => {
    const byId = new Map(books.map(book => [book.id, book]));
    const finished = (item: PathwayItem) => { const id = item.reference?.startsWith('book:') ? parseBookTarget(item.reference)?.id : null; return Boolean(id && byId.get(id)?.readingStatus === 'completed'); };
    return { finished, isRead: item => readMarks.has(item.id) || finished(item), toggle: toggleRead };
  }, [books, readMarks, toggleRead]);
  const sources = usePathwaySources(open ?? null, entry?.next ?? null);
  const [setting, setSetting] = useState<PathwayItem | null>(null);
  useEffect(() => setSetting(null), [openId]);
  const openSource: OpenSource = useCallback((view, part, stepId) => {
    if (part) { void openStepPart(part, stepId).catch(error => { if (!reportMissingLink(error)) fail(); }); return; }
    if (stepId && view.item?.reference) rememberStep(view.item.reference, stepId);
    if (view.item) openItem(view.item);
  }, [openStepPart, openItem, fail]);
  const here = useMemo(() => new Set(sources.views.map(view => view.key)), [sources.views]);
  const adding = useAddSource({ pathway: open ?? { id: '', name: '' }, section: entry?.next?.section ?? entry?.stage?.name ?? '', here, refresh: actions.refresh, fail });
  const [folded, setFolded] = useSourcesFolded();
  const [floating, setFloating] = useState(false);
  const [frame, width] = useWidth<HTMLDivElement>();
  const layout = sourcesLayout(width, folded);
  useEffect(() => { setFloating(false); }, [openId, layout.place]);

  return <div ref={frame} dir={dir} className="relative flex min-h-0 min-w-0 flex-1 bg-canvas" data-pathways-space data-pathway-sources={open ? floating ? 'floating' : layout.place : undefined}>
  <div ref={scroller} className="min-h-0 min-w-0 flex-1 overflow-auto" style={open && layout.margin ? { paddingInlineStart: STRIP } : undefined}>
    <div className={open ? `grid w-full gap-y-6 pb-16 pt-8 ${layout.place === 'column' ? 'grid-cols-[minmax(24px,1fr)_minmax(0,768px)_minmax(516px,1fr)]' : 'grid-cols-[minmax(16px,1fr)_minmax(0,768px)_minmax(16px,1fr)]'} [&>*]:col-start-2` : 'mx-auto w-full max-w-6xl px-4 pb-16 pt-8 sm:px-8'}>
      {failed && <p role="alert" className="mb-4 text-sm">{t('pathwayError')} <button type="button" className="underline" onClick={() => void load()}>{t('lookupRetry')}</button></p>}
      {!data || !focus
        ? (failed ? null : <FeedbackSkeleton />)
        : open && entry
          ? <><PathwayPage key={open.id} sources={{ model: sources, margin: layout.margin, open: openSource, choices: adding.choices, setStep: setSetting }} pathway={open} entry={entry} config={data.configs[open.id] ?? null} prereqs={data.prereqs[open.id] ?? {}} templates={templates} actions={actions}
                onBack={() => setOpenId(null)} onRemoved={() => { setOpenId(null); void load(); }} onTemplateSaved={saved => setTemplates(current => [...current, saved])} onTemplateRemoved={id => setTemplates(current => current.filter(row => row.id !== id))} />
              {layout.place === 'column' && <div className="!col-start-3 row-start-1 ms-[52px]"><div className="sticky top-8"><SourcesColumn model={sources} reading={reading} choices={adding.choices} actions={actions} open={openSource} onFold={() => setFolded(true)} /></div></div>}</>
          : <PathwaysHome data={data} focus={focus} actions={actions} onOpen={id => setOpenId(id)} onCreate={() => setCreating(true)} />}
    </div>
  </div>
    {open && layout.place === 'folded' && <SourcesStrip model={sources} choices={adding.choices} onOpen={() => { if (sourcesLayout(width, false).place === 'column') setFolded(false); else setFloating(true); }} />}
    {open && floating && <div className="absolute inset-0 z-20" onPointerDown={event => { if (event.target === event.currentTarget) setFloating(false); }}><div className="absolute inset-y-3 end-3 flex max-w-[calc(100%-24px)] items-start"><SourcesColumn floating model={sources} reading={reading} choices={adding.choices} actions={actions} open={openSource} onFold={() => setFloating(false)} /></div></div>}
    {adding.window}
    {setting && <StepWindow key={setting.id} step={open?.items.find(item => item.id === setting.id) ?? setting} pathwayName={open?.name ?? ''} first={here} onClose={() => setSetting(null)} onSaved={actions.refresh} fail={fail} />}
    <NewPathwayDialog open={creating} templates={templates} onClose={() => setCreating(false)}
      onTemplateRemoved={id => setTemplates(current => current.filter(row => row.id !== id))}
      onCreated={async (created, message) => { setCreating(false); await load(); setOpenId(created.id); showToast({ message }); }} />
  </div>;
}
