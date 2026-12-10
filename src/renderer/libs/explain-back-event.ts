import type { ExplainBackSourceKind } from '../../shared/ai-explain-back';

export interface ExplainBackTrigger {
  kind: ExplainBackSourceKind;
  target: string;
  label: string;
  sourceText?: string;
}

export const EXPLAIN_BACK_EVENT = 'baglib:explain-back';

export function openExplainBack(detail: ExplainBackTrigger): void {
  window.dispatchEvent(new CustomEvent<ExplainBackTrigger>(EXPLAIN_BACK_EVENT, { detail }));
}
