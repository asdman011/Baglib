'use client';

/**
 * KEY-587 (A1): "Needs X" card shown whenever a turned-off add-on's screen is reached
 * (restored tab, `baglib://` deep link, search result, or command). Never a blank screen.
 * Offers one-click "Turn on", plus existing install controls when backed by an uninstalled part.
 */

import React, { useState } from 'react';
import { Power, Puzzle, Settings } from 'lucide-react';
import { addonSpec, missingRequirements, type AddonId } from '../../../shared/addons';
import type { TranslationKey } from '../../translations';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { FeatureControls } from './FeatureControls';
import { useAddons } from './useAddons';
import { useFeatures } from './useFeatures';

const ResearchDocumentsReadOnlyList = React.lazy(() =>
  import('../research/ResearchDocumentsReadOnlyList').then(m => ({
    default: m.ResearchDocumentsReadOnlyList,
  }))
);

export interface AddonRequiredCardProps {
  addonId: AddonId;
}

export const AddonRequiredCard: React.FC<AddonRequiredCardProps> = ({ addonId }) => {
  const { t, lang, dir } = useThemeLanguage();
  const { enabledMap, setEnabled } = useAddons();
  const features = useFeatures();
  const [busy, setBusy] = useState(false);

  const addon = addonSpec(addonId);
  if (!addon) return null;

  const feature = addon.featureId
    ? features.find(item => item.id === addon.featureId)
    : undefined;
  const name = t(addon.nameKey as TranslationKey);
  const description = t(addon.descriptionKey as TranslationKey);
  const needsInstall = Boolean(feature && !feature.installed);
  const missingReqs = missingRequirements(addon.id, enabledMap);
  const listSeparator = lang === 'ar' ? '، ' : ', ';
  const missingNames = missingReqs
    .map(reqId => {
      const req = addonSpec(reqId);
      return req ? t(req.nameKey as TranslationKey) : reqId;
    })
    .join(listSeparator);

  const handleTurnOn = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await setEnabled(addon.id, true);
    } finally {
      setBusy(false);
    }
  };

  const handleOpenAddonsSettings = () => {
    try {
      sessionStorage.setItem('baglib:pending-settings-panel', 'features');
    } catch {
      /* ignore storage errors */
    }
    window.dispatchEvent(new CustomEvent<string>('baglib:open-settings-panel', { detail: 'features' }));
  };

  return (
    <div
      dir={dir}
      data-addon-required-card={addon.id}
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto bg-canvas p-4 sm:p-8"
    >
      <section
        aria-labelledby={`addon-required-title-${addon.id}`}
        className="w-full max-w-lg space-y-4 rounded-2xl border border-subtle bg-surface p-5 text-start shadow-sm sm:p-6"
      >
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary-text">
            <Puzzle className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <h2
              id={`addon-required-title-${addon.id}`}
              className="text-base font-semibold leading-relaxed text-main"
            >
              {t('addonRequiredTitle', { name })}
            </h2>
            <p className="text-sm leading-relaxed text-muted">{description}</p>
          </div>
        </div>

        <p className="text-xs leading-loose text-muted">{t('addonRequiredDisabledHint')}</p>

        {missingReqs.length > 0 && (
          <p className="text-xs leading-loose text-muted" data-addon-required-deps={missingReqs.join(',')}>
            {t('addonEnableDepsBody', { names: missingNames })}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-addon-turn-on={addon.id}
            disabled={busy}
            onClick={() => void handleTurnOn()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-contrast transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
          >
            <Power className="size-4 shrink-0" aria-hidden="true" />
            <span>{t('addonTurnOnNamed', { name })}</span>
          </button>

          <button
            type="button"
            data-addon-open-settings
            onClick={handleOpenAddonsSettings}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-subtle bg-canvas px-3 py-2 text-sm font-medium text-main transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <Settings className="size-4 shrink-0 text-muted" aria-hidden="true" />
            <span>{t('addonOpenSettings')}</span>
          </button>
        </div>

        {needsInstall && feature && (
          <div className="space-y-2 border-t border-subtle pt-4" data-addon-required-install={addon.id}>
            <p className="text-xs leading-loose text-muted">{t('addonRequiredMissingPartHint')}</p>
            <FeatureControls feature={feature} />
          </div>
        )}
      </section>

      {addon.id === 'researchEditor' && (
        <div className="w-full max-w-3xl">
          <React.Suspense fallback={null}>
            <ResearchDocumentsReadOnlyList previewBadgeKey="researchEditorDisabledPreviewNote" />
          </React.Suspense>
        </div>
      )}
    </div>
  );
};
