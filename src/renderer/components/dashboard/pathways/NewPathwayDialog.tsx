'use client';
// KEY-754: creating a pathway. Pick how to begin (template, own outline or an AI draft), name it, and optionally give
// it an exam date or deadline, with study days, a final-review stage and a check that the plan fits before saving.

import React, { useEffect, useMemo, useState } from 'react';
import { Check, FileText, Layers, Sparkles, Trash2, X } from 'lucide-react';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { Button, Modal } from '../../ui';
import { ContextMenu } from '../../ui/ContextMenu';
import { useRemoteConsent } from '../../ai/useRemoteConsent';
import { useLearningMode } from '../../ai/useLearningMode';
import { BUILT_IN_TEMPLATES } from '../PathwayTemplateGallery';
import { summarizeOutline } from '../../../../shared/pathway-model';
import { parseOutline, type Pathway, type PathwayKind, type PathwayTemplate } from '../../../../shared/pathways';
import { DeadlineFields, emptyDeadline, saveDeadline, type DeadlineValue } from './DeadlineFields';
import { field } from './pathway-ui';

type Mode = 'template' | 'outline' | 'ai';
type Choice = { id: string; name: string; kind: PathwayKind; outline: string; builtIn: boolean; aiGenerated?: boolean };

export function NewPathwayDialog({ open, templates, onClose, onCreated, onTemplateRemoved }: {
  open: boolean; templates: PathwayTemplate[]; onClose: () => void;
  onCreated: (pathway: Pathway, message: string) => void | Promise<void>; onTemplateRemoved: (id: string) => void;
}) {
  const { t, dir, lang } = useThemeLanguage();
  const choices: Choice[] = useMemo(() => [
    ...BUILT_IN_TEMPLATES.map(row => ({ id: row.id, name: t(row.name), kind: row.kind, outline: t(row.outline), builtIn: true })),
    ...templates.map(row => ({ id: row.id, name: row.name, kind: row.kind, outline: row.outline, builtIn: false, aiGenerated: row.aiGenerated })),
  ], [t, templates]);
  const [mode, setMode] = useState<Mode>('template');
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
    setMode('template'); setChosen('staged'); setName(''); setKind('curriculum'); setOutline(''); setSubject('');
    setDrafted(false); setNeedsConsent(false); setDraftFailed(false); setDeadline(emptyDeadline()); setInOrder(true); setFailed(false);
  }, [open]);

  const template = choices.find(row => row.id === chosen) ?? null;
  const text = mode === 'template' ? template?.outline ?? '' : outline;
  const pathKind: PathwayKind = mode === 'template' ? template?.kind ?? 'curriculum' : kind;
  const steps = useMemo(() => parseOutline(text), [text]);
  const summary = useMemo(() => summarizeOutline(text), [text]);
  const stageCount = summary.sections.length;
  const finalName = (name.trim() || (mode === 'template' ? template?.name ?? '' : '')).slice(0, 200);
  const ready = finalName.length > 0 && (mode !== 'template' || steps.length > 0);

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
      await onCreated(created, mode === 'template' && template ? t('pathwayCreatedFromTemplate', { name: template.name }) : t('pathwayCreate'));
    } catch { setFailed(true); }
    finally { setBusy(false); }
  };

  const removeTemplate = (id: string) => {
    void window.electronAPI.pathways.removeTemplate(id).then(() => { onTemplateRemoved(id); if (chosen === id) setChosen('staged'); }).catch(() => setFailed(true));
  };

  if (!open) return null;
  const modeButton = (id: Mode, label: string, hint: string, icon: React.ReactNode, disabled = false) =>
    <button key={id} type="button" role="radio" aria-checked={mode === id} disabled={disabled} data-pathway-create-mode={id} onClick={() => setMode(id)}
      title={disabled ? t('aiLearningModeOffNotice') : undefined}
      className={`flex min-h-20 flex-1 basis-44 flex-col items-start gap-1 rounded-xl p-3.5 text-start disabled:opacity-50 ${mode === id ? 'border-2 border-primary bg-primary/8' : 'border border-border bg-surface-raised hover:border-border-hover'}`}>
      <span className="flex items-center gap-2 text-sm font-bold">{icon}{label}</span>
      <span className="text-xs leading-relaxed text-text-muted">{hint}</span>
    </button>;

  return <Modal asChild open onClose={onClose} label={t('pwCreateTitle')}>
    <div dir={dir} data-pathway-create className="fixed inset-0 z-[200] flex items-start justify-center overflow-auto bg-black/40 p-4 sm:pt-[6vh] outline-none"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <form className="w-full max-w-3xl rounded-2xl bg-surface shadow-xl" onSubmit={event => { event.preventDefault(); void create(); }}>
        <header className="flex items-start justify-between gap-4 border-b border-border px-7 py-5">
          <div className="space-y-1">
            <h2 className="font-serif text-2xl font-bold">{t('pwCreateTitle')}</h2>
            <p className="text-sm text-text-muted">{t('pwCreateIntro')}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('close')} className="grid size-10 shrink-0 place-items-center rounded-xl hover:bg-surface-hover"><X className="size-5" aria-hidden="true" /></button>
        </header>

        <div className="flex flex-col gap-6 px-7 py-6">
          <div className="flex flex-col gap-2">
            <span id="pw-begin" className="text-sm font-bold">{t('pwHowToBegin')}</span>
            <div role="radiogroup" aria-labelledby="pw-begin" className="flex flex-wrap gap-2.5">
              {modeButton('template', t('pwModeTemplate'), t('pwModeTemplateHint'), <Layers className="size-4" aria-hidden="true" />)}
              {modeButton('outline', t('pwModeOutline'), t('pwModeOutlineHint'), <FileText className="size-4" aria-hidden="true" />)}
              {modeButton('ai', t('pwModeAi'), t('pwModeAiHint'), <Sparkles className="size-4" aria-hidden="true" />, aiOff)}
            </div>
          </div>

          {mode === 'template' && <div className="flex flex-col gap-3">
            <ul role="radiogroup" aria-label={t('pwModeTemplate')} className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(13rem,1fr))]">
              {choices.map(row => {
                const meta = summarizeOutline(row.outline);
                const on = row.id === chosen;
                const card = <button type="button" role="radio" aria-checked={on} data-template-use={row.id} onClick={() => setChosen(row.id)}
                  className={`flex h-full w-full flex-col items-start gap-1.5 rounded-xl p-3.5 text-start ${on ? 'border-2 border-primary bg-primary/8' : 'border border-border bg-surface-raised hover:border-border-hover'}`}>
                  <span className="flex w-full items-center justify-between gap-2"><span dir="auto" className="font-bold leading-snug">{row.name}</span>{on && <Check className="size-4 shrink-0 text-primary-text" aria-label={t('pwChosen')} />}</span>
                  <span className="text-xs text-text-muted">{t(row.kind === 'research' ? 'pathwayKindResearch' : 'pathwayKindCurriculum')} · {t('pwTemplateMeta', { stages: meta.sections.length, steps: meta.steps })}</span>
                  {row.aiGenerated && <span className="text-xs text-text-muted">{t('aiGeneratedMarker')}</span>}
                </button>;
                return row.builtIn
                  ? <li key={row.id} data-template-card={row.id}>{card}</li>
                  : <ContextMenu key={row.id} as="li" data-template-card={row.id} items={[{ id: 'remove', label: t('pathwayRemoveTemplate'), icon: <Trash2 className="size-4" />, danger: true, onClick: () => removeTemplate(row.id) }]}>{card}</ContextMenu>;
              })}
            </ul>
            {template && summary.sections.length > 0 && <div className="rounded-xl bg-surface-raised p-4 text-sm">
              <p className="mb-2 font-bold">{t('pwWhatYouGet')}</p>
              <ol className="flex flex-wrap gap-2">{summary.sections.map((section, index) => <li key={section} dir="auto" className="rounded-full border border-border px-3 py-1">{index + 1}. {section}</li>)}</ol>
              <p className="mt-2 text-xs text-text-muted">{t('pwAddBooksAfter')}</p>
            </div>}
          </div>}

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

          {(mode === 'outline' || (mode === 'ai' && drafted)) && <label className="flex flex-col gap-1.5 text-sm">{t('pathwayOutline')}
            <textarea className="min-h-40 w-full rounded-xl border border-border bg-surface-raised p-3 text-sm leading-loose" rows={8} value={outline} onChange={event => setOutline(event.target.value)} maxLength={20000} placeholder={t('pathwayOutlineHint')} dir="auto" data-pathway-outline />
            {summary.steps > 0 && <span className="text-xs text-text-muted">{t('pwTemplateMeta', { stages: summary.sections.length, steps: summary.steps })}</span>}
          </label>}

          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <label className="flex flex-col gap-1.5 text-sm">{t('pathwayName')}
              <input className={field} value={name} onChange={event => setName(event.target.value)} maxLength={200} placeholder={template && mode === 'template' ? template.name : ''} dir="auto" data-pathway-name />
            </label>
            {mode !== 'template' && <label className="flex flex-col gap-1.5 text-sm">{t('pathwayKind')}
              <select className={field} value={kind} onChange={event => setKind(event.target.value as PathwayKind)} data-pathway-kind-select>
                <option value="curriculum">{t('pathwayKindCurriculum')}</option><option value="research">{t('pathwayKindResearch')}</option>
              </select>
            </label>}
          </div>

          <div className="rounded-2xl border border-border p-5">
            <DeadlineFields kind={pathKind} value={deadline} onChange={setDeadline} outline={steps} stageCount={stageCount} />
          </div>

          {pathKind === 'curriculum' && stageCount >= 2 && <label className="flex items-center gap-2.5 text-sm">
            <input type="checkbox" checked={inOrder} onChange={event => setInOrder(event.target.checked)} className="size-5 accent-[var(--color-primary)]" data-pathway-in-order />{t('pwStagesInOrder')}
          </label>}
          {failed && <p role="alert" className="text-sm">{t('pathwayError')}</p>}
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-7 py-4">
          {mode !== 'template' && !steps.length && <span className="me-auto text-xs text-text-muted">{t('pwOutlineNeeded')}</span>}
          <Button type="button" variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button type="submit" disabled={!ready || busy} data-pathway-create-submit>{t('pathwayCreate')}</Button>
        </footer>
      </form>
    </div>
  </Modal>;
}
