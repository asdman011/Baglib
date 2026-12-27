'use client';
// KEY-862: "Add to pathway", from the menu of whatever is open. The host does the work, since a menu is gone the moment it is used.

import { useCallback, useEffect, useState } from 'react';
import type { Pathway } from '../../shared/pathways';
import { MATERIAL_ADDED_EVENT } from '../components/add-material/open';
import { STEPS_CHANGED_EVENT } from './use-open-part';

export interface PathwayMaterial { /** book:, deck: or course: */ reference: string; title: string; /** A book is read by pages, a lecture heard by minutes; cards and courses have neither. */ by?: 'pages' | 'seconds'; /** How many pages, seconds or course parts there are, when known. */ size?: number | null }
export interface PutRequest { material: PathwayMaterial; /** Null: into a pathway that is made now. */ pathway: { id: string; name: string } | null }
export const PUT_IN_PATHWAY_EVENT = 'baglib:put-in-pathway';
export const putInPathway = (request: PutRequest): void => { window.dispatchEvent(new CustomEvent<PutRequest>(PUT_IN_PATHWAY_EVENT, { detail: request })); };

/** The pathways, the one touched last first, and which of them already hold this. */
export function usePathwayChoices(reference: string | null): { pathways: Pathway[]; holding: ReadonlySet<string> } {
  const [state, setState] = useState<{ pathways: Pathway[]; holding: ReadonlySet<string> }>({ pathways: [], holding: new Set() });
  const load = useCallback(() => {
    const api = window.electronAPI?.pathways;
    if (!reference || !api?.holding) return;
    void Promise.all([api.list(), api.holding(reference)]).then(([list, holding]) => setState({ pathways: [...list].sort((a, b) => (b.lastActivity ?? '').localeCompare(a.lastActivity ?? '')), holding: new Set(holding) }), () => {});
  }, [reference]);
  useEffect(() => {
    load();
    const names = [MATERIAL_ADDED_EVENT, STEPS_CHANGED_EVENT, 'focus'];
    for (const name of names) window.addEventListener(name, load);
    return () => { for (const name of names) window.removeEventListener(name, load); };
  }, [load]);
  return state;
}
