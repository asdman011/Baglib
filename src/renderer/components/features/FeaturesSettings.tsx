'use client';

/**
 * KEY-587 (A1): Settings -> Add-ons page.
 * Replaces the optional-parts list with a unified Add-ons page grouped by kind
 * (`data`, `engine`, `feature`, `builtin`), reusing `FeatureControls`, `useFeatures`,
 * and `SourceFeedStatus`. Keeps `data-features-settings` for compatibility.
 */

import React, { useMemo, useState } from 'react';
import { FileText } from 'lucide-react';
import {
  ADDON_KINDS,
  ADDONS,
  addonDependents,
  addonSpec,
  addonsByKind,
  enabledDependents,
  missingRequirements,
  parseAddonRequiredByError,
  type AddonId,
  type AddonKind,
  type AddonManifestEntry,
} from '../../../shared/addons';
import type { FeatureId, FeatureStatus } from '../../../shared/features';
import type { TranslationKey } from '../../translations';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { SourceFeedStatus } from '../library/SourceFeedStatus';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { FeatureControls } from './FeatureControls';
import { useAddons } from './useAddons';
import { useFeatures } from './useFeatures';
import {
  WritingExportButton,
  WritingExportStatus,
  useWritingExport,
} from './WritingExportAction';

const ResearchDocumentsReadOnlyList = React.lazy(() =>
  import('../research/ResearchDocumentsReadOnlyList').then(m => ({
    default: m.ResearchDocumentsReadOnlyList,
  }))
);

const KIND_HEADING_KEY: Record<AddonKind, TranslationKey> = {
  data: 'addonKindData',
  engine: 'addonKindEngine',
  feature: 'addonKindFeature',
  builtin: 'addonKindBuiltin',
};

type AddonDisplayState = 'on' | 'off' | 'not-installed' | 'downloading';

function resolveDisplayState(enabled: boolean, feature?: FeatureStatus): AddonDisplayState {
  if (feature) {
    if (feature.phase === 'downloading' || feature.phase === 'checking' || feature.phase === 'unpacking') {
      return 'downloading';
    }
    if (!feature.installed) {
      return 'not-installed';
    }
  }
  return enabled ? 'on' : 'off';
}

const STATE_LABEL_KEY: Record<AddonDisplayState, TranslationKey> = {
  on: 'addonStateOn',
  off: 'addonStateOff',
  'not-installed': 'addonStateNotInstalled',
  downloading: 'addonStateDownloading',
};

const STATE_BADGE_CLASS: Record<AddonDisplayState, string> = {
  on: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  off: 'border-subtle bg-canvas text-muted',
  'not-installed': 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  downloading: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
};

function formatBytes(bytes: number, lang: 'ar' | 'en'): string {
  const large = bytes >= 1024 ** 3;
  return new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    style: 'unit',
    unit: large ? 'gigabyte' : 'megabyte',
    maximumFractionDigits: large ? 1 : 0,
  }).format(bytes / (large ? 1024 ** 3 : 1024 ** 2));
}

function formatMegabytes(megabytes: number, lang: 'ar' | 'en'): string {
  return formatBytes(megabytes * 1024 * 1024, lang);
}

interface PendingToggleConfirmation {
  mode: 'enable' | 'disable';
  addon: AddonManifestEntry;
  affectedIds: readonly AddonId[];
}

/** Unified Add-ons settings page (replaces optional-parts view). */
export function FeaturesSettings() {
  const { t, lang, dir } = useThemeLanguage();
  const { enabledMap, isEnabled, setEnabled } = useAddons();
  const features = useFeatures();
  const [busyId, setBusyId] = useState<AddonId | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingToggleConfirmation | null>(null);
  const [exportDocsModalOpen, setExportDocsModalOpen] = useState(false);
  const writingExport = useWritingExport(lang);

  const featureById = useMemo(
    () => new Map<FeatureId, FeatureStatus>(features.map(item => [item.id, item])),
    [features]
  );

  const enabledCount = useMemo(
    () => ADDONS.reduce((count, addon) => count + (isEnabled(addon.id) ? 1 : 0), 0),
    [isEnabled]
  );

  const installedPartBytes = useMemo(
    () =>
      features.reduce((sum, feature) => {
        if (!feature.installed) return sum;
        const spec = addonSpec(feature.id);
        const bytes = feature.bytes > 0 ? feature.bytes : (spec?.megabytes ?? 0) * 1024 * 1024;
        return sum + bytes;
      }, 0),
    [features]
  );

  const listSeparator = lang === 'ar' ? '، ' : ', ';

  const formatAddonNames = (ids: readonly AddonId[]): string =>
    ids
      .map(id => {
        const spec = addonSpec(id);
        return spec ? t(spec.nameKey as TranslationKey) : id;
      })
      .join(listSeparator);

  const commitToggle = async (addon: AddonManifestEntry, nextEnabled: boolean, cascade = false) => {
    if (busyId === addon.id) return;
    setBusyId(addon.id);
    try {
      await setEnabled(addon.id, nextEnabled, cascade ? { cascade: true } : undefined);
    } catch (error) {
      const requiredBy = parseAddonRequiredByError(error);
      if (!nextEnabled && requiredBy && requiredBy.dependents.length > 0) {
        setPendingConfirm({
          mode: 'disable',
          addon,
          affectedIds: requiredBy.dependents,
        });
      }
    } finally {
      setBusyId(current => (current === addon.id ? null : current));
    }
  };

  const handleToggle = (addon: AddonManifestEntry, nextEnabled: boolean) => {
    if (busyId === addon.id) return;
    if (nextEnabled) {
      const missing = missingRequirements(addon.id, enabledMap);
      if (missing.length > 0) {
        setPendingConfirm({ mode: 'enable', addon, affectedIds: missing });
        return;
      }
      void commitToggle(addon, true);
      return;
    }

    const dependents = enabledDependents(addon.id, enabledMap);
    if (dependents.length > 0 || addon.id === 'researchEditor') {
      writingExport.reset();
      setPendingConfirm({ mode: 'disable', addon, affectedIds: dependents });
      return;
    }
    void commitToggle(addon, false);
  };

  const handleConfirmPending = async () => {
    if (!pendingConfirm || writingExport.exporting) return;
    const { mode, addon, affectedIds } = pendingConfirm;
    setPendingConfirm(null);
    if (mode === 'enable') {
      await commitToggle(addon, true);
    } else {
      await commitToggle(addon, false, affectedIds.length > 0);
    }
  };

  return (
    <div className="space-y-5 text-start" dir={dir} data-features-settings data-addons-settings>
      <div className="space-y-2">
        <p className="text-sm leading-loose text-muted">{t('featuresHint')}</p>
        <p className="text-xs leading-relaxed text-muted">{t('addonCoreNote')}</p>
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
          <span
            data-addons-summary-active
            className="inline-flex items-center rounded-full border border-subtle bg-canvas px-2.5 py-1 font-medium text-main"
          >
            {t('addonSummaryActive', {
              enabled: enabledCount.toLocaleString(lang),
              total: ADDONS.length.toLocaleString(lang),
            })}
          </span>
          {installedPartBytes > 0 && (
            <span
              data-addons-summary-disk
              className="inline-flex items-center rounded-full border border-subtle bg-canvas px-2.5 py-1 font-medium text-muted"
            >
              {t('addonSummaryDisk', { size: formatBytes(installedPartBytes, lang) })}
            </span>
          )}
        </div>
      </div>

      {ADDON_KINDS.map(kind => {
        const items = addonsByKind(kind);
        if (items.length === 0) return null;
        const headingId = `addons-group-heading-${kind}`;
        return (
          <section
            key={kind}
            data-addon-group={kind}
            aria-labelledby={headingId}
            className="space-y-2.5"
          >
            <h3 id={headingId} className="text-xs font-bold uppercase tracking-wide text-muted">
              {t(KIND_HEADING_KEY[kind])}
            </h3>
            <div className="space-y-2.5">
              {items.map(addon => {
                const enabled = isEnabled(addon.id);
                const feature = addon.featureId ? featureById.get(addon.featureId) : undefined;
                const displayState = resolveDisplayState(enabled, feature);
                const name = t(addon.nameKey as TranslationKey);
                const description = t(addon.descriptionKey as TranslationKey);
                const dependents = addonDependents(addon.id);
                const sizeLabel = feature?.bytes
                  ? formatBytes(feature.bytes, lang)
                  : addon.megabytes
                    ? formatMegabytes(addon.megabytes, lang)
                    : null;

                return (
                  <article
                    key={addon.id}
                    data-addon-card={addon.id}
                    data-addon-kind={addon.kind}
                    data-addon-enabled={String(enabled)}
                    className="space-y-3 rounded-xl border border-subtle bg-surface p-3.5 transition-colors"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-semibold leading-relaxed text-main">{name}</h4>
                          <span
                            data-addon-state={displayState}
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-normal ${STATE_BADGE_CLASS[displayState]}`}
                          >
                            {t(STATE_LABEL_KEY[displayState])}
                          </span>
                          {sizeLabel && (
                            <span
                              data-addon-size={addon.id}
                              className="inline-flex items-center rounded-full border border-subtle bg-canvas px-2 py-0.5 text-[11px] text-muted tabular-nums"
                            >
                              {sizeLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-xs leading-relaxed text-muted sm:text-sm">{description}</p>
                        {addon.requires.length > 0 && (
                          <p
                            data-addon-requires={addon.id}
                            className="text-xs leading-relaxed text-muted"
                          >
                            {t('addonRequires', {
                              names: addon.requires
                                .map(reqId => {
                                  const req = addonSpec(reqId);
                                  return req ? t(req.nameKey as TranslationKey) : reqId;
                                })
                                .join(listSeparator),
                            })}
                          </p>
                        )}
                        {dependents.length > 0 && (
                          <p
                            data-addon-needed-by={addon.id}
                            className="text-xs leading-relaxed text-muted"
                          >
                            {t('addonNeededBy', {
                              names: dependents
                                .map(dep => t(dep.nameKey as TranslationKey))
                                .join(listSeparator),
                            })}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2 self-center">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={t(enabled ? 'addonTurnOffNamed' : 'addonTurnOnNamed', { name })}
                          data-addon-toggle={addon.id}
                          disabled={busyId === addon.id}
                          onClick={() => handleToggle(addon, !enabled)}
                          className={`inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50 ${
                            enabled
                              ? 'justify-end border-primary bg-primary'
                              : 'justify-start border-subtle bg-canvas'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`block size-4.5 rounded-full shadow-xs transition-transform ${
                              enabled ? 'bg-primary-contrast' : 'bg-muted/70'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {feature && <FeatureControls feature={feature} />}

                    {addon.id === 'researchEditor' && !enabled && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          variant="secondary"
                          size="sm"
                          data-research-export-docs-btn
                          onClick={() => setExportDocsModalOpen(true)}
                        >
                          <FileText className="me-1.5 size-3.5 shrink-0" aria-hidden="true" />
                          <span>{t('researchEditorExportSavedDocs')}</span>
                        </Button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}

      <SourceFeedStatus />

      {pendingConfirm && (() => {
        const isResearchEditorDisable =
          pendingConfirm.mode === 'disable' && pendingConfirm.addon.id === 'researchEditor';
        const confirmLabel =
          pendingConfirm.mode === 'enable'
            ? t('addonEnableDepsConfirm')
            : pendingConfirm.affectedIds.length === 0
              ? t('researchEditorTurnOffConfirm')
              : t(
                  pendingConfirm.affectedIds.length === 1
                    ? 'addonDisableDepsConfirmBoth'
                    : 'addonDisableDepsConfirmAll'
                );

        return (
          <Modal
            open
            size="sm"
            onClose={() => {
              if (!writingExport.exporting) setPendingConfirm(null);
            }}
            title={t(
              pendingConfirm.mode === 'enable' ? 'addonEnableDepsTitle' : 'addonDisableDepsTitle',
              { name: t(pendingConfirm.addon.nameKey as TranslationKey) }
            )}
          >
            <div
              className="space-y-4 text-start"
              dir={dir}
              data-addon-confirm-modal={pendingConfirm.mode}
              data-addon-confirm-target={pendingConfirm.addon.id}
              data-addon-confirm-affected={pendingConfirm.affectedIds.join(',')}
            >
              {isResearchEditorDisable ? (
                <>
                  {pendingConfirm.affectedIds.length > 0 && (
                    <p className="text-sm leading-relaxed text-main">
                      {t(
                        pendingConfirm.affectedIds.length === 1
                          ? 'addonDisableDepsSingle'
                          : 'addonDisableDepsMultiple',
                        { names: formatAddonNames(pendingConfirm.affectedIds) }
                      )}
                    </p>
                  )}
                  <p className="text-sm leading-relaxed text-main" data-addon-confirm-message>
                    {t('researchEditorTurnOffBody')}
                  </p>
                  <WritingExportStatus state={writingExport} t={t} lang={lang} />
                </>
              ) : (
                <>
                  <p className="text-sm leading-relaxed text-main" data-addon-confirm-message>
                    {pendingConfirm.mode === 'enable'
                      ? t('addonEnableDepsBody', { names: formatAddonNames(pendingConfirm.affectedIds) })
                      : t(
                          pendingConfirm.affectedIds.length === 1
                            ? 'addonDisableDepsSingle'
                            : 'addonDisableDepsMultiple',
                          { names: formatAddonNames(pendingConfirm.affectedIds) }
                        )}
                  </p>
                  {pendingConfirm.mode === 'disable' && (
                    <p className="text-xs leading-relaxed text-muted">{t('addonDataKeptNote')}</p>
                  )}
                </>
              )}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {isResearchEditorDisable && <WritingExportButton state={writingExport} t={t} />}
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={writingExport.exporting}
                  data-addon-confirm-cancel
                  onClick={() => setPendingConfirm(null)}
                >
                  {t('cancel')}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={writingExport.exporting}
                  data-addon-confirm-yes
                  onClick={() => void handleConfirmPending()}
                >
                  {confirmLabel}
                </Button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {exportDocsModalOpen && (
        <Modal
          open
          size="xl"
          onClose={() => setExportDocsModalOpen(false)}
          title={t('researchEditorExistingManuscripts')}
        >
          <div className="text-start" dir={dir} data-research-export-docs-modal>
            <React.Suspense fallback={null}>
              <ResearchDocumentsReadOnlyList
                hideWhenEmpty={false}
                previewBadgeKey="researchEditorDisabledPreviewNote"
              />
            </React.Suspense>
          </div>
        </Modal>
      )}
    </div>
  );
}
