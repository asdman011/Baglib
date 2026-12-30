'use client';
// KEY-754: creating a pathway. A name and the material, then two questions of one line each (KEY-866): how
// the plan is made, and whether there is an exam or a deadline. Only what the chosen answer needs is shown under it.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Library, Plus, Sparkles, X } from 'lucide-react';
import { useThemeLanguage, useWorkspace } from '../../context/WorkspaceContext';
import { AddButton, AddIconButton, Hint, Segments } from '../../add-material/add-ui';
import { openAddMaterial } from '../../add-material/open';
import { useLibrarySeries } from '../../../libs/library-series';
import { seriesListRef } from '../../../../shared/library-series';
import { ChoiceWords } from './ChoiceMenu';
import { LibraryPicker, type Picked } from './LibraryPicker';
import { SourceCover } from './SourceCover';
import { sourceViews } from './pathway-sources';
import { Button, Modal } from '../../ui';
import { useRemoteConsent } from '../../ai/useRemoteConsent';
import { useLearningMode } from '../../ai/useLearningMode';
import { summarizeOutline } from '../../../../shared/pathway-model';
import { parseOutline, type Pathway, type PathwayKind, type PathwayTemplate } from '../../../../shared/pathways';
import { DeadlineFields, emptyDeadline, saveDeadline, type DeadlineValue } from './DeadlineFields';
import { field } from './pathway-ui';
import { buildTemplateChoices, formatPlanSummary, OutlinePlanInput, StagesInOrderToggle, TemplateChoiceList, type PlanChoice } from './PathwayPlanPicker';

/** 'none': only a name and the material; steps come later. */
type Mode = 'none' | 'template' | 'outline' | 'ai';

export function NewPathwayDialog({ open, templates, also, onClose, onCreated, onTemplateRemoved }: {
  open: boolean; templates: PathwayTemplate[]; /** What the pathway is made for (KEY-862); whoever asks puts it in. */ also?: { reference: string; title: string }; onClose: () => void;
  onCreated: (pathway: Pathway, message: string) => void | Promise<void>; onTemplateRemoved: (id: string) => void;
}) {
  const { t, dir, lang } = useThemeLanguage();
  const choices: PlanChoice[] = useMemo(() => buildTemplateChoices(templates, t), [t, templates]);
  const { books } = useWorkspace();
  const { series } = useLibrarySeries(books);
  const [mode, setMode] = useState<Mode>('none');
  const [material, setMaterial] = useState<Picked>({ workIds: [], seriesIds: [] });
  const [picking, setPicking] = useState(false);
  const nameBox = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<string>('staged');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<PathwayKind>('curriculum');
  const [outline, setOutline] = useState('');
  const [subject, setSubject] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [drafted, setDrafted] = useState(false);
  const [needsConsent, setNeedsConsent] = useState(false);
  const [draftFailed, setDraftFailed] = useState(false);
  const [deadline, setDeadline] = useState<DeadlineValue>(emptyDeadline);
  const [inOrder, setInOrder] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const consent = useRemoteConsent();
  const { modeFor } = useLearningMode();
  const aiOff = modeFor('notes') === 'off';

  useEffect(() => {
    if (!open) return;
    setMode('none'); setMaterial({ workIds: [], seriesIds: [] }); setPicking(false); setChosen('staged'); setName(''); setKind('curriculum'); setOutline(''); setSubject('');
    setDrafted(false); setNeedsConsent(false); setDraftFailed(false); setDeadline(emptyDeadline()); setInOrder(true); setFailed(false);
  }, [open]);

  const template = choices.find(row => row.id === chosen) ?? null;
  const text = mode === 'none' ? '' : mode === 'template' ? template?.outline ?? '' : outline;
  const pathKind: PathwayKind = mode === 'none' ? 'curriculum' : mode === 'template' ? template?.kind ?? 'curriculum' : kind;
  const steps = useMemo(() => parseOutline(text), [text]);
  const summary = useMemo(() => summarizeOutline(text), [text]);
  const stageCount = summary.sections.length;
  const finalName = (name.trim() || (mode === 'template' ? template?.name ?? '' : '')).slice(0, 200);
  const ready = finalName.length > 0 && (mode !== 'template' || steps.length > 0);
  const views = sourceViews([...(also ? [also.reference] : []), ...material.seriesIds.map(id => seriesListRef(id)), ...material.workIds.map(id => `book:${id}`)].map((reference, index) => ({ id: reference, pathwayId: '', section: '', kind: 'resource' as const, reference, title: reference === also?.reference ? also.title : '', url: null, pinned: false, sortOrder: index, createdAt: '', done: false })), books, series);
  const take = (more: Picked) => setMaterial(current => ({ workIds: [...new Set([...current.workIds, ...more.workIds])], seriesIds: [...new Set([...current.seriesIds, ...more.seriesIds])] }));
  const drop = (key: string) => setMaterial(current => ({ workIds: current.workIds.filter(id => `book:${id}` !== key), seriesIds: current.seriesIds.filter(id => seriesListRef(id) !== key) }));

  const aiDraft = async () => {
    const status = await consent.check().catch(() => ({ local: false, allowed: false }));
    if (!status.local && !status.allowed) { setNeedsConsent(true); return; }
    setNeedsConsent(false); setDrafting(true); setDraftFailed(false);
    try {
      setOutline(await window.electronAPI.pathways.draft(subject, lang));
      setKind('curriculum'); setDrafted(true);
      if (!name.trim()) setName(subject);
    } catch { setDraftFailed(true); }
    finally { setDrafting(false); }
  };

  const create = async () => {
    if (!ready) return;
    setBusy(true); setFailed(false);
    try {
      const aiMade = (mode === 'ai' && drafted) || (mode === 'template' && Boolean(template?.aiGenerated));
      const created = await window.electronAPI.pathways.save({ name: finalName, description: aiMade ? t('aiGeneratedMarker') : '', kind: pathKind, outline: text });
      if (deadline.date) await saveDeadline(created.id, { ...deadline, finalReview: pathKind === 'curriculum' && stageCount >= 2 && deadline.finalReview });
      if (pathKind === 'curriculum' && inOrder && stageCount >= 2) {
        const map = Object.fromEntries(summary.sections.slice(1).map((section, index) => [section, [summary.sections[index]]]));
        await window.electronAPI.pathwayPrerequisites?.save?.(created.id, map);
      }
      const put = window.electronAPI.addMaterial?.toPathway, section = steps[0]?.section ?? '';
      if (material.workIds.length) await put({ workIds: material.workIds, pathwayId: created.id, section });
      for (const seriesId of material.seriesIds) await put({ workIds: [], seriesId, pathwayId: created.id, section });
      await onCreated(created, mode === 'template' && template ? t('pathwayCreatedFromTemplate', { name: template.name }) : t('pathwayCreated'));
    } catch { setFailed(true); }
    finally { setBusy(false); }
  };

  const removeTemplate = (id: string) => {
    void window.electronAPI.pathways.removeTemplate(id).then(() => { onTemplateRemoved(id); if (chosen === id) setChosen('staged'); }).catch(() => setFailed(true));
  };

  if (!open) return null;
  const planSummary = summary.steps > 0 ? formatPlanSummary(stageCount, summary.steps, lang === 'ar' ? 'ar' : 'en', t) : '';
  return <><Modal asChild open onClose={onClose} label={t('pwNewPathway')} initialFocus={nameBox}>
    <div dir={dir} data-pathway-create className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 p-4 outline-none"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <form className="flex max-h-[min(88vh,calc(100vh-2rem))] w-full max-w-[680px] flex-col overflow-hidden rounded-[20px] border border-border bg-surface shadow-xl" onSubmit={event => { event.preventDefault(); void create(); }}>
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border py-3.5 pe-5 ps-7">
          <h2 className="font-display text-2xl font-bold leading-normal [word-spacing:.1em]">{t('pwNewPathway')}</h2>
          <AddIconButton label={t('close')} onClick={onClose}><X className="size-[22px]" aria-hidden="true" /></AddIconButton>
        </header>

        <div data-pathway-create-body className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-7 py-6">
          <label className="flex flex-col gap-2 text-[15px] font-bold">{t('pathwayNameLabel')}
            <input ref={nameBox} autoFocus className="h-[52px] w-full min-w-0 rounded-xl border border-border-hover bg-surface-raised px-4 text-[17px] font-normal text-text outline-none focus-visible:outline-2 focus-visible:outline-focus" value={name} onChange={event => setName(event.target.value)} maxLength={200} placeholder={template && mode === 'template' ? template.name : ''} dir="auto" data-pathway-name />
          </label>
          <section aria-labelledby="pw-material" className="flex flex-col gap-3" data-pathway-material>
            <h3 id="pw-material" className="text-[15px] font-bold">{t('pathwayMaterial')}</h3>
            {views.length > 0 && <ul className="flex max-h-72 flex-wrap gap-3.5 overflow-y-auto pe-2 pt-2">{views.map(view => <li key={view.key} className="group relative" data-pathway-material-item={view.key}>
              <span title={view.title}><SourceCover view={view} width={84} /></span>
              {view.key !== also?.reference && <button type="button" onClick={() => drop(view.key)} aria-label={t('pathwayMaterialRemove', { title: view.title })} title={t('pathwayMaterialRemove', { title: view.title })}
                className="absolute -end-2 -top-2 grid size-7 cursor-pointer place-items-center rounded-full border border-border-hover bg-surface-raised text-text opacity-0 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus group-hover:opacity-100 [@media(hover:none)]:opacity-100"><X className="size-4" aria-hidden="true" /></button>}
            </li>)}</ul>}
            <div className="grid gap-2.5 sm:grid-cols-2">
              {([['library', t('pathwayFromLibrary'), t('pathwayFromLibraryHint'), <Library key="i" aria-hidden="true" />, () => setPicking(true)], ['new', t('pathwayAddNew'), t('pathwayAddNewHint'), <Plus key="i" aria-hidden="true" />, () => openAddMaterial({ onAdded: added => take(added.seriesId ? { workIds: [], seriesIds: [added.seriesId] } : { workIds: added.workIds, seriesIds: [] }) })]] as const)
                .map(([id, label, hint, icon, pick]) => <button key={id} type="button" data-choice={id} onClick={pick} className="flex min-h-[68px] cursor-pointer items-center gap-3.5 rounded-xl bg-canvas px-3.5 py-2.5 text-start hover:bg-primary-subtle focus-visible:outline-2 focus-visible:outline-focus [&>svg]:size-[22px] [&>svg]:shrink-0 [&>svg]:text-primary-text">{icon}<ChoiceWords label={label} hint={hint} /></button>)}
            </div>
          </section>
          <section aria-labelledby="pw-plan" className="flex flex-col gap-3" data-pathway-plan={mode}>
            <h3 id="pw-plan" className="text-[15px] font-bold">{t('pwPlan')}</h3>
            <Segments<Mode> labelledBy="pw-plan" mark="pathway-create-mode" value={mode} onChange={setMode} options={[{ id: 'none', label: t('pwModeNone') }, { id: 'template', label: t('pwModeTemplate') }, { id: 'outline', label: t('pwModeOutline') },
              { id: 'ai', label: t('pwModeAi'), disabled: aiOff, title: aiOff ? t('aiLearningModeOffNotice') : undefined }]} />
            {mode === 'none' && <Hint>{t('pwModeNoneHint')}</Hint>}

          {mode === 'template' && <TemplateChoiceList choices={choices} chosen={chosen} onSelect={setChosen} onRemove={removeTemplate} />}

          {mode === 'ai' && <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <input className={`${field} flex-1 basis-60`} value={subject} onChange={event => setSubject(event.target.value)} maxLength={300} placeholder={t('pathwayAiSubject')} aria-label={t('pathwayAiSubject')} dir="auto" />
              <Button type="button" variant="secondary" icon={<Sparkles className="size-4" />} disabled={drafting || aiOff || !subject.trim()} onClick={() => void aiDraft()}>{t(drafting ? 'pathwayAiDrafting' : 'pathwayAiDraft')}</Button>
            </div>
            {needsConsent && <div data-curriculum-ai-consent role="alertdialog" className="space-y-2 rounded-xl border border-accent/50 p-3 text-sm leading-loose">
              <p>{t('assistantConsentAsk', { provider: consent.customName ?? t(consent.providerLabel) })}</p>
              <div className="flex gap-2"><Button type="button" size="sm" onClick={async () => { await consent.allow(); await aiDraft(); }}>{t('assistantConsentAllow')}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setNeedsConsent(false)}>{t('assistantConsentCancel')}</Button></div>
            </div>}
            {draftFailed && <p role="alert" className="text-sm">{t('pathwayAiError')}</p>}
            {drafted && <p className="text-xs leading-relaxed text-text-muted">{t('pathwayAiNotice')}</p>}
          </div>}

          {(mode === 'outline' || (mode === 'ai' && drafted)) && <OutlinePlanInput value={outline} onChange={setOutline} />}

            {(mode === 'outline' || mode === 'ai' && drafted) && <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><span id="pw-kind" className="text-[15px]">{t('pathwayKind')}</span>
              <Segments<PathwayKind> labelledBy="pw-kind" mark="pathway-kind" value={kind} onChange={setKind} options={[{ id: 'curriculum', label: t('pathwayKindCurriculum') }, { id: 'research', label: t('pathwayKindResearch') }]} /></div>}
            {pathKind === 'curriculum' && stageCount >= 2 && <StagesInOrderToggle checked={inOrder} onChange={setInOrder} />}
          </section>
          <DeadlineFields kind={pathKind} value={deadline} onChange={setDeadline} outline={steps} stageCount={stageCount} />
          {failed && <p role="alert" className="text-sm">{t('pathwayError')}</p>}
        </div>

        <footer data-pathway-create-footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-surface px-7 py-4">
          <span className="text-xs text-text-muted" data-pathway-create-summary>
            {(mode === 'outline' || mode === 'ai') && !steps.length ? t('pwOutlineNeeded') : planSummary}
          </span>
          <AddButton type="submit" big disabled={!ready || busy} data-pathway-create-submit>{t('pathwayCreate')}</AddButton>
        </footer>
      </form>
    </div>
  </Modal>
  {picking && <LibraryPicker here={new Set(views.map(view => view.key))} onPick={picked => { take(picked); setPicking(false); }} onBack={() => setPicking(false)} onClose={() => setPicking(false)} />}</>;
}
