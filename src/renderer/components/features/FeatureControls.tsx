'use client';

import React, { useState } from 'react';
import { Check, Download, FileArchive, RotateCw, Trash2, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { TranslationKey } from '../../translations';
import {
  addonSpec,
  parseFeatureRequiredByError,
  type AddonId,
  type AddonStatus,
} from '../../../shared/addons';
import type { FeatureError, FeatureId, FeatureStatus } from '../../../shared/features';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { useAddons } from './useAddons';
import { featuresApi } from './useFeatures';
import {
  WritingExportButton,
  WritingExportStatus,
  useWritingExport,
} from './WritingExportAction';

export const FEATURE_NAMES: Record<FeatureId, TranslationKey> = { quran: 'featureQuran', sunnah: 'featureSunnah', poetry: 'featurePoetry', pdfTools: 'featurePdfTools', ocr: 'featureOcr', transcription: 'featureTranscription', researchEditor: 'featureEditor' };
export const FEATURE_HINTS: Record<FeatureId, TranslationKey> = { quran: 'featureQuranHint', sunnah: 'featureSunnahHint', poetry: 'featurePoetryHint', pdfTools: 'featurePdfToolsHint', ocr: 'featureOcrHint', transcription: 'featureTranscriptionHint', researchEditor: 'featureEditorHint' };
const ERRORS: Record<FeatureError, TranslationKey> = { network: 'featureErrorNetwork', space: 'featureErrorSpace', integrity: 'featureErrorIntegrity', unpack: 'featureErrorUnpack', cancelled: 'featureErrorCancelled', 'not-offered': 'featureErrorNotOffered', 'wrong-file': 'featureErrorWrongFile', failed: 'featureErrorFailed' };
const button = 'inline-flex items-center gap-2 rounded-xl border border-subtle px-3 py-2 text-sm hover:bg-canvas focus-visible:outline-2 focus-visible:outline-pale-sky-500 disabled:opacity-50';

/** Get, follow, stop or remove one optional part. */
export function FeatureControls({ feature }: { feature: FeatureStatus }) {
  const { t, lang, dir } = useThemeLanguage();
  const { statuses } = useAddons();
  const [fileError, setFileError] = useState(false);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [removingBusy, setRemovingBusy] = useState(false);
  const [removeBlocked, setRemoveBlocked] = useState<{
    dependents: readonly AddonId[];
    statusesRef: readonly AddonStatus[];
  } | null>(null);
  const [removeFailed, setRemoveFailed] = useState(false);
  const writingExport = useWritingExport(lang);
  const isResearchEditor = feature.id === 'researchEditor';
  const api = featuresApi();

  // Only show the dependency refusal for the current add-on state; any add-on toggle clears it permanently.
  const activeBlockedBy =
    removeBlocked && removeBlocked.statusesRef === statuses ? removeBlocked.dependents : [];

  const featureName = t(FEATURE_NAMES[feature.id]);
  const listSeparator = lang === 'ar' ? '، ' : ', ';
  const size = (bytes: number) => {
    const large = bytes >= 1024 ** 3;
    return new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { style: 'unit', unit: large ? 'gigabyte' : 'megabyte', maximumFractionDigits: large ? 1 : 0 }).format(bytes / (large ? 1024 ** 3 : 1024 ** 2));
  };
  const working = feature.phase === 'downloading' || feature.phase === 'checking' || feature.phase === 'unpacking';
  const run = (action: () => Promise<unknown> | undefined) => {
    setFileError(false);
    setRemoveBlocked(null);
    setRemoveFailed(false);
    void action()?.catch(() => {});
  };

  const handleConfirmRemove = async () => {
    if (removingBusy) return;
    setConfirmRemoveOpen(false);
    setFileError(false);
    setRemoveBlocked(null);
    setRemoveFailed(false);
    setRemovingBusy(true);
    try {
      await api?.remove(feature.id);
    } catch (error) {
      const parsed = parseFeatureRequiredByError(error);
      if (parsed && parsed.dependents.length > 0) {
        setRemoveBlocked({ dependents: parsed.dependents, statusesRef: statuses });
      } else {
        setRemoveFailed(true);
      }
    } finally {
      setRemovingBusy(false);
    }
  };

  const blockedNames = activeBlockedBy
    .map(depId => {
      const spec = addonSpec(depId);
      return spec ? t(spec.nameKey as TranslationKey) : depId;
    })
    .join(listSeparator);

  if (feature.soon) return null;

  return <div className="space-y-2 text-start" dir={dir} data-feature-controls={feature.id} data-feature-phase={feature.phase}>
    <div className="flex flex-wrap items-center gap-2">
      {feature.installed && !working && <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-300"><Check className="size-4" aria-hidden="true" />{t('featureInstalled')}</span>}
      {!feature.installed && !working && <button type="button" data-feature-get disabled={!feature.offered} onClick={() => run(() => api?.install(feature.id))} className={`${button} border-transparent bg-primary font-semibold text-primary-contrast hover:bg-primary/90`}><Download className="size-4" aria-hidden="true" />{t('featureGet', { size: size(feature.bytes) })}</button>}
      {!feature.installed && !working && feature.offered && <button type="button" data-feature-file onClick={() => run(() => api?.installFile(feature.id).catch(error => { setFileError(true); throw error; }))} className={button}><FileArchive className="size-4" aria-hidden="true" />{t('featureFromFile')}</button>}
      {working && <button type="button" data-feature-cancel onClick={() => run(() => api?.cancel(feature.id))} className={button}><X className="size-4" aria-hidden="true" />{t('featureCancel')}</button>}
      {feature.removable && !feature.removing && !working && <button type="button" data-feature-remove disabled={removingBusy} onClick={() => { writingExport.reset(); setConfirmRemoveOpen(true); }} className={button}><Trash2 className="size-4" aria-hidden="true" />{t('featureRemove')}</button>}
    </div>
    {working && <div role="status" className="space-y-1">
      <progress className="h-2 w-full accent-pale-sky-500" value={feature.phase === 'downloading' ? feature.received : undefined} max={feature.bytes} aria-label={t('featureProgress')} />
      <p className="text-xs text-muted">{feature.phase === 'downloading' ? t('featureDownloading', { received: size(feature.received), total: size(feature.bytes) }) : t(feature.phase === 'checking' ? 'featureChecking' : 'featureUnpacking')}</p>
    </div>}
    {!feature.installed && !feature.offered && !working && <p className="text-xs leading-relaxed text-muted" data-feature-not-offered>{t('featureErrorNotOffered')}</p>}
    {feature.error && feature.error !== 'not-offered' && <p role="alert" className="text-sm text-red-600 dark:text-red-400" data-feature-error={feature.error}>{t(ERRORS[feature.error])}</p>}
    {fileError && !feature.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{t('featureErrorFailed')}</p>}
    {activeBlockedBy.length > 0 && (
      <p
        role="alert"
        className="text-sm leading-relaxed text-red-600 dark:text-red-400"
        data-feature-remove-refused={feature.id}
        data-feature-required-by={activeBlockedBy.join(',')}
      >
        {t(activeBlockedBy.length === 1 ? 'featureRemoveRefused' : 'featureRemoveRefusedMultiple', {
          name: featureName,
          names: blockedNames,
        })}
      </p>
    )}
    {removeFailed && activeBlockedBy.length === 0 && (
      <p role="alert" className="text-sm leading-relaxed text-red-600 dark:text-red-400" data-feature-remove-error={feature.id}>
        {t('featureRemoveError', { name: featureName })}
      </p>
    )}
    {feature.removing && <p role="status" className="text-sm" data-feature-removing>{t('featureRemoving')}</p>}
    {feature.restart && feature.installed && <p role="status" className="inline-flex items-center gap-1.5 text-sm" data-feature-restart><RotateCw className="size-4" aria-hidden="true" />{t('featureRestart')}</p>}

    {confirmRemoveOpen && (
      <Modal
        open
        size="sm"
        onClose={() => { if (!writingExport.exporting) setConfirmRemoveOpen(false); }}
        title={t('featureRemoveTitle', { name: featureName })}
      >
        <div
          className="space-y-4 text-start"
          dir={dir}
          data-feature-remove-modal={feature.id}
        >
          {isResearchEditor ? (
            <>
              <p className="text-sm leading-relaxed text-main" data-feature-remove-message>
                {t('researchEditorRemoveBody')}
              </p>
              <WritingExportStatus state={writingExport} t={t} lang={lang} />
            </>
          ) : (
            <>
              <p className="text-sm leading-relaxed text-main" data-feature-remove-message>
                {t('featureRemoveConfirm', { name: featureName })}
              </p>
              <p className="text-xs leading-relaxed text-muted">{t('addonDataKeptNote')}</p>
            </>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {isResearchEditor && <WritingExportButton state={writingExport} t={t} />}
            <Button
              variant="secondary"
              size="sm"
              disabled={writingExport.exporting}
              data-feature-remove-cancel
              onClick={() => setConfirmRemoveOpen(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={writingExport.exporting}
              data-feature-remove-confirm
              onClick={() => void handleConfirmRemove()}
            >
              {t('featureRemove')}
            </Button>
          </div>
        </div>
      </Modal>
    )}
  </div>;
}
