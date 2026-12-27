'use client';
// KEY-754: Pathways, redesigned from scratch. One calm column: the list of all pathways with the one to focus on now,
// or one pathway on its own page. Plan and research: docs/features/feature - Pathways redesign (KEY-754).md.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MATERIAL_ADDED_EVENT } from '../add-material/open';
import { useOptionalTab, useWorkspace } from '../context/WorkspaceContext';
import { PATHWAY_OPEN_EVENT, consumePathway } from '../../utils/pathway-navigation';
import { isTabEventTarget, navigateStudyReference, openStudyNote } from '../../utils/study-navigation';
import { useToast } from '../ui/Toast';
import { FeedbackSkeleton } from '../ui/FeedbackSkeleton';
import { pathwayFocus, readSourceMarks, SOURCE_READ_SETTING } from '../../../shared/pathway-focus';
import { civilDate } from '../../../shared/study-planner';
import type { Pathway, PathwayDetail, PathwayItem, PathwayTemplate } from '../../../shared/pathways';
import type { CurriculumExamConfig } from '../../../shared/curriculum-exam';
import type { PrerequisitesMap } from '../../../shared/study-prerequisites';
import { PathwaysHome } from './pathways/PathwaysHome';
import { CurriculumPage } from './pathways/CurriculumPage';
import { ResearchPage } from './pathways/ResearchPage';
import { NewPathwayDialog } from './pathways/NewPathwayDialog';
import type { PathwayActions } from './pathways/pathway-ui';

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
    if (row.kind === 'curriculum') prereqs[row.id] = await api.pathwayPrerequisites?.get?.(row.id).catch((): PrerequisitesMap => ({})) ?? {};
  }));
  return { list, details: Object.fromEntries(full.map(row => [row.id, row])), configs, prereqs };
}

export function PathwaysView() {
  const { t, dir, books, openBookForReading } = useWorkspace();
  const { showToast } = useToast();
  const [data, setData] = useState<PathwaysData | null>(null);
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
  useEffect(() => { const again = () => { void load(); }; window.addEventListener(MATERIAL_ADDED_EVENT, again); return () => window.removeEventListener(MATERIAL_ADDED_EVENT, again); }, [load]);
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
    void navigateStudyReference(item.reference, books, openBookForReading, (id, anchor) => openStudyNote({ id, anchor })).catch(fail);
  }, [books, openBookForReading, fail]);

  const actions: PathwayActions = useMemo(() => ({ refresh: () => void load(), fail, open: openItem }), [load, fail, openItem]);

  const toggleRead = useCallback((id: string, read: boolean) => {
    setReadMarks(current => {
      const next = new Set(current);
      if (read) next.add(id); else next.delete(id);
      void window.electronAPI.settings?.set?.(SOURCE_READ_SETTING, [...next]).catch(() => {});
      return next;
    });
  }, []);

  const focus = useMemo(() => data
    ? pathwayFocus({ pathways: Object.values(data.details), configs: data.configs, prereqs: data.prereqs, today: civilDate(new Date()) })
    : null, [data]);

  const open = openId && data ? data.details[openId] : null;
  const entry = open && focus ? focus.all.find(row => row.id === open.id) ?? null : null;

  return <div ref={scroller} dir={dir} className="min-h-0 flex-1 overflow-auto bg-canvas" data-pathways-space>
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-8 sm:px-8">
      {failed && <p role="alert" className="mb-4 text-sm">{t('pathwayError')} <button type="button" className="underline" onClick={() => void load()}>{t('lookupRetry')}</button></p>}
      {!data || !focus
        ? (failed ? null : <FeedbackSkeleton />)
        : open && entry
          ? open.kind === 'research'
            ? <ResearchPage key={open.id} pathway={open} entry={entry} config={data.configs[open.id] ?? null} actions={actions} readMarks={readMarks} onToggleRead={toggleRead}
                onBack={() => setOpenId(null)} onRemoved={() => { setOpenId(null); void load(); }} onTemplateSaved={saved => setTemplates(current => [...current, saved])} />
            : <CurriculumPage key={open.id} pathway={open} entry={entry} config={data.configs[open.id] ?? null} prereqs={data.prereqs[open.id] ?? {}} actions={actions}
                onBack={() => setOpenId(null)} onRemoved={() => { setOpenId(null); void load(); }} onTemplateSaved={saved => setTemplates(current => [...current, saved])} />
          : <PathwaysHome data={data} focus={focus} actions={actions} onOpen={id => setOpenId(id)} onCreate={() => setCreating(true)} />}
    </div>
    <NewPathwayDialog open={creating} templates={templates} onClose={() => setCreating(false)}
      onTemplateRemoved={id => setTemplates(current => current.filter(row => row.id !== id))}
      onCreated={async (created, message) => { setCreating(false); await load(); setOpenId(created.id); showToast({ message }); }} />
  </div>;
}
