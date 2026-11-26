import { applyResearchEditorAppearance, type ResearchEditorBridge } from '../../../src/shared/research-editor';

export function parentBridge(): ResearchEditorBridge | undefined {
  if (window.parent === window) return undefined;
  // Same origin is enforced by the host's URL. Cross-origin access fails closed.
  const quickNoteMode = new URLSearchParams(location.search).get('mode') === 'quicknote';
  const win = window.parent as Window & {
    __baglibResearchEditorBridge?: ResearchEditorBridge;
    __baglibQuickNoteBridge?: ResearchEditorBridge;
  };
  return quickNoteMode ? (win.__baglibQuickNoteBridge ?? win.__baglibResearchEditorBridge) : win.__baglibResearchEditorBridge;
}
export const bridge = parentBridge();
if (bridge) {
  applyResearchEditorAppearance(document.documentElement, bridge.appearance());
  bridge.subscribeAppearance(value => applyResearchEditorAppearance(document.documentElement, value));
}
