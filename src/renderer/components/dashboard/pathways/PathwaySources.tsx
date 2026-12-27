'use client';
// KEY-853: the sources of a pathway beside its plan, always in view. Open: a column with the present step's source large on top.
// Folded: a narrow strip at the edge, and each stage keeps its own sources in the margin beside it where the page has room.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, ExternalLink, Headphones, Library, PanelRightClose, PanelRightOpen, Pin, PinOff, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { ContextMenu } from '../../ui/ContextMenu';
import { MATERIAL_ADDED_EVENT, openAddMaterial } from '../../add-material/open';
import { AddButton, AddIconButton } from '../../add-material/add-ui';
import { useLibrarySeries } from '../../../libs/library-series';
import type { PathwayDetail, PathwayItem } from '../../../../shared/pathways';
import type { StepPart } from '../../../../shared/step-parts';
import { ChoiceMenu, type Choice } from './ChoiceMenu';
import { LibraryPicker } from './LibraryPicker';
import { SourceCover, SourceName } from './SourceCover';
import { sourceOfStep, sourceViews, stageSources, STRIP, type SourceKind, type SourceView, type StageSource, type StepSource } from './pathway-sources';
import { usePartWords } from './part-words';
import type { PathwayActions } from './pathway-ui';

const FOLDED_KEY = 'baglib:pathway-sources-folded';
/** Folded or open is one choice for all pathways, kept between visits. */
export function useSourcesFolded(): [boolean, (folded: boolean) => void] {
  const [folded, setFolded] = useState(() => { try { return localStorage.getItem(FOLDED_KEY) === '1'; } catch { return false; } });
  return [folded, useCallback((next: boolean) => { setFolded(next); try { localStorage.setItem(FOLDED_KEY, next ? '1' : '0'); } catch { /* only for this visit */ } }, [])];
}

export interface PathwaySourcesModel { views: SourceView[]; present: StepSource | null; next: PathwayItem | null; ordered: PathwayItem[] }
export function usePathwaySources(pathway: PathwayDetail | null, next: PathwayItem | null): PathwaySourcesModel {
  const { books } = useWorkspace();
  const { series } = useLibrarySeries(pathway?.items);
  return useMemo(() => {
    const ordered = [...pathway?.items ?? []].sort((a, b) => a.sortOrder - b.sortOrder), views = sourceViews(ordered, books, series);
    return { views, ordered, next, present: sourceOfStep(next, ordered, views) };
  }, [pathway, next, books, series]);
}

export const VerbIcon = ({ kind, className }: { kind: SourceKind; className: string }) => {
  const Icon = kind === 'lecture' ? Headphones : kind === 'deck' ? Sparkles : kind === 'book' || kind === 'article' ? BookOpen : ExternalLink;
  return <Icon className={className} aria-hidden="true" />;
};

export type OpenSource = (view: SourceView, part: StepPart | null, stepId?: string) => void;

function useDetail() {
  const { t } = useWorkspace();
  const words = usePartWords();
  return (view: SourceView) => view.lessons ? words.count('Lessons', view.lessons.length)
    : view.by || (view.kind === 'article' ? t('pathwayKindArticle') : view.kind === 'lecture' ? t('pathwayKindLecture') : view.kind === 'link' ? t('pwOnline') : view.kind === 'note' ? t('pwOneNote') : '');
}

/** Right-click on a source: open, keep on top, take out of the pathway. The library keeps it. */
function useSourceMenu(actions: PathwayActions, open: OpenSource) {
  const { t } = useWorkspace();
  const api = window.electronAPI.pathways, act = (work: Promise<unknown>) => { void work.then(actions.refresh).catch(actions.fail); };
  return (view: SourceView, part: StepPart | null) => [
    { id: 'open', label: t('pathwayMenuOpen'), icon: <ExternalLink className="size-4 rtl:-scale-x-100" />, onClick: () => open(view, part) },
    ...(view.item ? [
      { id: 'pin', label: t(view.item.pinned ? 'pathwayUnpin' : 'pathwayPin'), icon: view.item.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />, onClick: () => act(api.setPinned(view.item!.id, !view.item!.pinned)) },
      { id: 'remove', label: t('pathwayRemoveItem'), icon: <Trash2 className="size-4" />, danger: true, separator: true, onClick: () => act(api.removeItem(view.item!.id)) },
    ] : []),
  ];
}

/** The two ways to add, wherever a pathway asks for a source. */
export function useAddSource({ pathway, section, here, refresh, fail, extra = [] }: { pathway: Pick<PathwayDetail, 'id' | 'name'>; section: string; here: ReadonlySet<string>; refresh: () => void; fail: () => void; extra?: Choice[] }): { choices: Choice[]; window: React.ReactNode } {
  const { t } = useWorkspace();
  const [picking, setPicking] = useState(false);
  const choices: Choice[] = [
    { id: 'library', label: t('pathwayFromLibrary'), hint: t('pathwayFromLibraryHint'), icon: <Library aria-hidden="true" />, onPick: () => setPicking(true) },
    { id: 'new', label: t('pathwayAddNew'), hint: t('pathwayAddNewHint'), icon: <Plus aria-hidden="true" />, onPick: () => openAddMaterial({ context: { pathwayId: pathway.id, pathwayName: pathway.name, section }, onAdded: refresh }) },
    ...extra,
  ];
  const add = async (picked: { workIds: string[]; seriesIds: string[] }) => {
    setPicking(false);
    try {
      if (picked.workIds.length) await window.electronAPI.addMaterial.toPathway({ workIds: picked.workIds, pathwayId: pathway.id, section });
      for (const seriesId of picked.seriesIds) await window.electronAPI.addMaterial.toPathway({ workIds: [], seriesId, pathwayId: pathway.id, section });
      window.dispatchEvent(new Event(MATERIAL_ADDED_EVENT));
    } catch { fail(); }
  };
  return { choices, window: picking && <LibraryPicker here={here} onPick={picked => void add(picked)} onBack={() => setPicking(false)} onClose={() => setPicking(false)} /> };
}

export function SourcesColumn({ model, choices, actions, open, onFold, floating }: { model: PathwaySourcesModel; choices: Choice[]; actions: PathwayActions; open: OpenSource; onFold: () => void; /** Over the plan, in a window without room beside it. */ floating?: boolean }) {
  const { t, lang } = useWorkspace();
  const words = usePartWords(), detail = useDetail(), menu = useSourceMenu(actions, open);
  const { views, present, next } = model;
  const rest = views.filter(view => view.key !== present?.view.key).sort((a, b) => Number(b.item?.pinned ?? false) - Number(a.item?.pinned ?? false));
  const presentDetail = present && (present.part ? words.where(present.part) : '');
  useEffect(() => {
    if (!floating) return;
    const leave = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) onFold(); };
    window.addEventListener('keydown', leave); return () => window.removeEventListener('keydown', leave);
  }, [floating, onFold]);
  return <aside aria-label={t('pathwaySources')} data-pathway-sources-column={floating ? 'floating' : 'beside'}
    className={`flex w-[440px] max-w-full flex-col gap-[18px] overflow-y-auto overscroll-contain rounded-[20px] border border-border bg-surface p-5 ${floating ? 'max-h-full shadow-xl' : 'max-h-[calc(100dvh-8rem)]'}`}>
    <div className="flex items-center gap-2.5">
      <h2 className="flex-1 text-lg font-bold leading-snug">{t('pathwaySources')} <span className="font-normal text-text-muted">· {views.length.toLocaleString(lang === 'ar' ? 'ar' : 'en-GB')}</span></h2>
      <ChoiceMenu label={t('pathwaySourceAddLabel')} choices={choices} trigger={props => <AddButton {...props} kind="plain" data-pathway-add-source icon={<Plus className="size-5" aria-hidden="true" />}>{t('pathwaySourceAdd')}</AddButton>} />
      <AddIconButton label={t('pathwaySourcesFold')} data-pathway-sources-fold onClick={onFold} className="text-primary-text"><PanelRightClose className="size-[22px] rtl:-scale-x-100" aria-hidden="true" /></AddIconButton>
    </div>
    {!views.length && !present && <p className="rounded-2xl border border-dashed border-border-hover p-5 text-[15px] leading-relaxed text-text-muted">{t('pathwaySourcesNone')}</p>}
    {present && next && <>
      <h3 className="text-sm font-bold leading-snug text-text-muted">{t('pathwayForStep')}</h3>
      <ContextMenu as="div" items={menu(present.view, present.part)} data-pathway-present-source={present.view.key} className="flex items-center gap-5 rounded-2xl bg-here p-4">
        <button type="button" onClick={() => open(present.view, present.part, next.id)} className="flex w-[116px] shrink-0 cursor-pointer flex-col items-center gap-2.5 pt-1 text-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus">
          <SourceCover view={present.view} width={104} present />
          <span className="flex w-full flex-col gap-px"><SourceName>{present.view.title}</SourceName>{detail(present.view) && <span dir="auto" className="line-clamp-1 text-[13px] leading-snug text-text-muted">{detail(present.view)}</span>}</span>
        </button>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2.5">
          <b dir="auto" className="w-full break-words text-base leading-normal">{next.title}</b>
          {presentDetail && <p className="text-sm leading-normal">{presentDetail}</p>}
          <AddButton data-pathway-present-open onClick={() => open(present.view, present.part, next.id)} icon={<VerbIcon kind={present.view.kind} className="size-[18px]" />}>{words.verb(present.view.kind)}</AddButton>
        </div>
      </ContextMenu>
    </>}
    {rest.length > 0 && <>
      <h3 className="text-sm font-bold leading-snug text-text-muted">{t(present ? 'pathwayRest' : 'pathwayAllSources')}</h3>
      <ul className="grid grid-cols-3 justify-items-center gap-x-2 gap-y-[22px]" data-pathway-rest>
        {rest.map(view => <ContextMenu key={view.key} as="li" items={menu(view, null)} data-pathway-item={view.item?.id} data-pathway-item-kind={view.item?.kind} className="w-full outline-none">
          <button type="button" title={view.title} onClick={() => open(view, null)} className="group flex w-full cursor-pointer flex-col items-center gap-2 text-center outline-none">
            <span className="relative flex rounded-md outline-offset-4 outline-border-hover group-hover:outline-3 group-focus-visible:outline-3 group-focus-visible:outline-focus"><SourceCover view={view} width={92} quiet />
              {view.item?.pinned && <span className="absolute -end-1.5 -top-1.5 grid size-6 place-items-center rounded-full border border-border bg-surface-raised text-accent"><Pin className="size-3.5" role="img" aria-label={t('pathwayPinned')} /></span>}</span>
            <span className="flex w-full flex-col gap-px"><SourceName>{view.title}</SourceName>{detail(view) && <span dir="auto" className="line-clamp-1 text-[13px] leading-snug text-text-muted">{detail(view)}</span>}</span>
          </button>
        </ContextMenu>)}
      </ul>
    </>}
  </aside>;
}

export function SourcesStrip({ model, choices, onOpen }: { model: PathwaySourcesModel; choices: Choice[]; onOpen: () => void }) {
  const { t, lang } = useWorkspace();
  const { views, present } = model;
  const rest = views.filter(view => view.key !== present?.view.key);
  return <nav aria-label={t('pathwaySources')} data-pathway-sources-strip style={{ width: STRIP }} className="flex shrink-0 flex-col items-center gap-4 overflow-y-auto overscroll-contain border-s border-border bg-surface pb-24 pt-5 [scrollbar-width:none]">
    <button type="button" title={t('pathwaySourcesOpen')} aria-label={t('pathwaySourcesOpen')} data-pathway-sources-open onClick={onOpen}
      className="flex w-[76px] shrink-0 cursor-pointer flex-col items-center gap-3 rounded-xl py-1.5 hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-focus">
      <PanelRightOpen className="size-6 text-primary-text rtl:-scale-x-100" aria-hidden="true" />
      <span className="text-center text-sm font-bold leading-snug">{t('pathwaySources')}<br />{views.length.toLocaleString(lang === 'ar' ? 'ar' : 'en-GB')}</span>
    </button>
    <ChoiceMenu label={t('pathwaySourceAddLabel')} choices={choices} trigger={props => <button type="button" {...props} aria-label={t('pathwaySourceAddLabel')} title={t('pathwaySourceAddLabel')} data-pathway-add-source
      className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl border border-border-hover bg-surface-raised hover:bg-text/5 focus-visible:outline-2 focus-visible:outline-focus"><Plus className="size-5" aria-hidden="true" /></button>} />
    {(present || rest.length > 0) && <button type="button" tabIndex={-1} aria-hidden="true" onClick={onOpen} className="flex shrink-0 cursor-pointer flex-col items-center gap-4">
      {present && <span className="my-1 flex"><SourceCover view={present.view} width={56} present /></span>}
      {rest.map(view => <span key={view.key} className="group flex" title={view.title}><SourceCover view={view} width={56} quiet /></span>)}
    </button>}
  </nav>;
}

/** The sources of one stage, beside it. The present step's is larger and in colour. */
export function StageMargin({ width, section, state, steps, model, open }: { width: number; section: string; state: 'done' | 'now' | 'later'; /** How many of its steps are shown: the margin is no taller than its stage. */ steps: number; model: PathwaySourcesModel; open: OpenSource }) {
  const { t, lang } = useWorkspace();
  const words = usePartWords(), detail = useDetail();
  const rows = stageSources(section, model.ordered, model.views, model.present, model.next?.section ?? null);
  if (!rows.length) return null;
  const line = (row: StageSource) => state === 'done' ? t('pathwayStageFinished') : row.part ? [lesson(row), words.where(row.part)].filter(Boolean).join(lang === 'ar' ? '، ' : ', ') || detail(row.view) : detail(row.view);
  const lesson = (row: StageSource) => { const at = row.view.lessons?.indexOf(row.part!.reference.replace(/^book:/u, '')) ?? -1; return at < 0 ? '' : t('pathwayLesson', { position: at + 1 }); };
  const room = 130 + steps * 56, small = state === 'now' ? 72 : 54, tall = (row: StageSource) => (row.present ? 96 : small) * 1.425 + 14;
  let used = 0;
  // A finished stage is folded to one line: its first source has its name, the others stand beside it as covers.
  const shown = state === 'done' ? rows.slice(0, 1) : rows.filter((row, index) => { used += tall(row); return index === 0 || used <= room; });
  const more = state === 'done' ? rows.slice(1, 1 + Math.max(0, Math.floor((width - 250) / 62))) : [];
  return <div className="absolute start-[calc(100%+32px)] top-0 flex gap-5" style={{ width }} data-pathway-margin={section}>
    <span aria-hidden="true" className="absolute -start-8 top-10 h-0.5 w-6 bg-border-hover" />
    <ul className="flex min-w-0 flex-col gap-3.5">
      {shown.map(row => <li key={row.view.key}>
        <button type="button" title={row.view.title} onClick={() => open(row.view, row.part, row.present ? model.next?.id : undefined)} data-pathway-margin-source={row.view.key}
          className={`group flex max-w-full cursor-pointer items-center gap-4 rounded-xl text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus ${row.present ? 'py-1.5 ps-1' : ''}`}>
          <SourceCover view={row.view} width={row.present ? 96 : small} quiet={!row.present} present={row.present} />
          <span className={`flex min-w-0 flex-col items-start gap-0.5 ${row.present ? 'ps-2' : ''}`}><SourceName large>{row.view.title}</SourceName>{line(row) && <span dir="auto" className="line-clamp-2 text-sm leading-snug text-text-muted">{line(row)}</span>}</span>
        </button>
      </li>)}
    </ul>
    {more.map(row => <button key={row.view.key} type="button" title={row.view.title} aria-label={row.view.title} onClick={() => open(row.view, row.part)} data-pathway-margin-source={row.view.key} className="group flex shrink-0 cursor-pointer self-start rounded focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"><SourceCover view={row.view} width={54} quiet /></button>)}
  </div>;
}
