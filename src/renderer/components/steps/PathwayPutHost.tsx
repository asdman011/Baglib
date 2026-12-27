'use client';
// KEY-862: puts the open material in a pathway, says so with Undo, and offers to choose its pages or minutes.

import React, { useCallback, useEffect, useState } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useToast } from '../ui/Toast';
import { MATERIAL_ADDED_EVENT } from '../add-material/open';
import { STEPS_CHANGED_EVENT } from '../../utils/use-open-part';
import { PUT_IN_PATHWAY_EVENT, type PathwayMaterial, type PutRequest } from '../../utils/add-to-pathway';
import type { PathwayItem, PathwayTemplate } from '../../../shared/pathways';

const StepWindow = React.lazy(() => import('../dashboard/pathways/StepWindow').then(module => ({ default: module.StepWindow })));
const NewPathwayDialog = React.lazy(() => import('../dashboard/pathways/NewPathwayDialog').then(module => ({ default: module.NewPathwayDialog })));

const changed = () => { for (const name of [MATERIAL_ADDED_EVENT, STEPS_CHANGED_EVENT]) window.dispatchEvent(new Event(name)); };

export function PathwayPutHost() {
  const { t } = useWorkspace();
  const { showToast } = useToast();
  const [making, setMaking] = useState<PathwayMaterial | null>(null), [templates, setTemplates] = useState<PathwayTemplate[]>([]);
  const [setting, setSetting] = useState<{ step: PathwayItem; name: string } | null>(null);
  const fail = useCallback(() => { showToast({ type: 'danger', message: t('studyActionFailed') }); }, [showToast, t]);

  const put = useCallback(async (material: PathwayMaterial, pathway: { id: string; name: string }, fresh = false) => {
    try {
      const api = window.electronAPI.pathways, placed = await api.place({ pathwayId: pathway.id, reference: material.reference, title: material.title, total: material.size ?? undefined });
      changed();
      const { by } = material;
      showToast({
        message: t(placed.itemId || fresh ? 'addedToPathway' : 'alreadyInPathway', { name: pathway.name }), duration: 9000,
        wide: { mark: 'pathway', ...(placed.itemId && !fresh ? { quiet: { label: t('addUndo'), onClick: async () => { await api.unplace(placed); changed(); } } } : {}) },
        ...(by ? { action: { label: t(by === 'pages' ? 'choosePages' : 'chooseMinutes'), onClick: () => setSetting({ name: pathway.name, step: {
          id: '', pathwayId: pathway.id, section: placed.section, kind: 'step', reference: null, title: material.title, url: null, pinned: false, sortOrder: 0, createdAt: '', done: false,
          parts: [{ id: '', reference: material.reference, title: material.title, unit: by, start: by === 'seconds' ? 0 : null, end: by === 'seconds' && material.size ? Math.floor(material.size) : null, reached: null, done: false }],
        } }) } } : {}),
      });
    } catch { fail(); }
  }, [fail, showToast, t]);

  useEffect(() => {
    const asked = (event: Event) => {
      const { material, pathway } = (event as CustomEvent<PutRequest>).detail;
      if (pathway) { void put(material, pathway); return; }
      void window.electronAPI.pathways.templates().then(setTemplates, () => {});
      setMaking(material);
    };
    window.addEventListener(PUT_IN_PATHWAY_EVENT, asked); return () => window.removeEventListener(PUT_IN_PATHWAY_EVENT, asked);
  }, [put]);

  return <React.Suspense fallback={null}>
    {making && <NewPathwayDialog open templates={templates} also={making} onClose={() => setMaking(null)} onTemplateRemoved={id => setTemplates(rows => rows.filter(row => row.id !== id))}
      onCreated={async created => { setMaking(null); await put(making, created, true); }} />}
    {setting && <StepWindow step={setting.step} pathwayName={setting.name} first={new Set()} onClose={() => setSetting(null)} onSaved={changed} fail={fail} />}
  </React.Suspense>;
}
