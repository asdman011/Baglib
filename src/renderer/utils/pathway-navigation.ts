import { canConsumePendingTabTarget, type TabEventRef } from './study-navigation';

export const PATHWAY_OPEN_EVENT = 'baglib:pathway-open';

export type PathwayTarget =
  | { mode: 'open'; id: string; stepId?: string; tabId?: string }
  | { mode: 'new'; tabId?: string };

let pending: PathwayTarget | null = null;

function dispatch(detail?: unknown): void {
  const Ctor =
    (typeof window !== 'undefined' && (window as unknown as { CustomEvent?: typeof CustomEvent }).CustomEvent) ||
    CustomEvent;
  window.dispatchEvent(new Ctor(PATHWAY_OPEN_EVENT, { detail }));
}

export function openPathway(target: { id: string; stepId?: string; tabId?: string }): void {
  pending = { mode: 'open', id: target.id, stepId: target.stepId, tabId: target.tabId };
  dispatch({ tabId: target.tabId });
}

export function openNewPathway(tabId?: string): void {
  pending = { mode: 'new', tabId };
  dispatch({ tabId });
}

export function consumePathway(tab?: TabEventRef): PathwayTarget | null {
  if (!pending) return null;
  if (!canConsumePendingTabTarget(pending.tabId, tab)) return null;
  const value = pending;
  pending = null;
  return value;
}
