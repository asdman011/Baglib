'use client';
/**
 * KEY-436: Renderer hook that reads AI settings (and listens for focus / `baglib:ai-settings-changed`)
 * to resolve the active Learning mode ('off' | 'hints' | 'full') for any module.
 */
import { useCallback, useEffect, useState } from 'react';
import { resolveLearningMode, type AiLearningMode, type AiLearningModule } from '../../../shared/ai-learning-mode';
import type { AISettings } from '../../../shared/types/ai';
import { addonsApi, useAddons } from '../features/useAddons';

export function useLearningMode() {
  const [settings, setSettings] = useState<AISettings | null>(null);
  const { loaded: addonsLoaded, isEnabled } = useAddons();
  const aiAddonEnabled = (addonsLoaded || !addonsApi()) && isEnabled('ai');

  useEffect(() => {
    if (!aiAddonEnabled) return;
    let live = true;
    const load = () => {
      void window.electronAPI?.ai?.getSettings?.()
        .then(value => { if (live) setSettings((value as AISettings | null) ?? null); })
        .catch(() => {});
    };
    load();
    window.addEventListener('focus', load);
    window.addEventListener('baglib:ai-settings-changed', load);
    return () => {
      live = false;
      window.removeEventListener('focus', load);
      window.removeEventListener('baglib:ai-settings-changed', load);
    };
  }, [aiAddonEnabled]);

  // A turned-off AI add-on reads as "no settings" without a state write inside the effect.
  const effectiveSettings = aiAddonEnabled ? settings : null;
  const modeFor = useCallback(
    (module?: AiLearningModule | null, inRevisionOrTest?: boolean): AiLearningMode =>
      resolveLearningMode(effectiveSettings, module, { inRevisionOrTest }),
    [effectiveSettings]
  );

  return { settings: effectiveSettings, modeFor };
}
