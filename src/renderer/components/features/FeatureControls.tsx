'use client';

import React, { useState } from 'react';
import { Check, Download, FileArchive, RotateCw, Trash2, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { TranslationKey } from '../../translations';
import type { FeatureError, FeatureId, FeatureStatus } from '../../../shared/features';
import { featuresApi } from './useFeatures';

export const FEATURE_NAMES: Record<FeatureId, TranslationKey> = { quran: 'featureQuran', sunnah: 'featureSunnah', poetry: 'featurePoetry', pdfTools: 'featurePdfTools', ocr: 'featureOcr', transcription: 'featureTranscription', researchEditor: 'featureEditor' };
export const FEATURE_HINTS: Record<FeatureId, TranslationKey> = { quran: 'featureQuranHint', sunnah: 'featureSunnahHint', poetry: 'featurePoetryHint', pdfTools: 'featurePdfToolsHint', ocr: 'featureOcrHint', transcription: 'featureTranscriptionHint', researchEditor: 'featureEditorHint' };
const ERRORS: Record<FeatureError, TranslationKey> = { network: 'featureErrorNetwork', space: 'featureErrorSpace', integrity: 'featureErrorIntegrity', unpack: 'featureErrorUnpack', cancelled: 'featureErrorCancelled', 'not-offered': 'featureErrorNotOffered', 'wrong-file': 'featureErrorWrongFile', failed: 'featureErrorFailed' };
const button = 'inline-flex items-center gap-2 rounded-xl border border-subtle px-3 py-2 text-sm hover:bg-canvas focus-visible:outline-2 focus-visible:outline-pale-sky-500 disabled:opacity-50';

/** Get, follow, stop or remove one optional part. */
export function FeatureControls({ feature }: { feature: FeatureStatus }) {
  const { t, lang } = useWorkspace();
  const [fileError, setFileError] = useState(false);
  const api = featuresApi();
  const size = (bytes: number) => {
    const large = bytes >= 1024 ** 3;
    return new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { style: 'unit', unit: large ? 'gigabyte' : 'megabyte', maximumFractionDigits: large ? 1 : 0 }).format(bytes / (large ? 1024 ** 3 : 1024 ** 2));
  };
  const working = feature.phase === 'downloading' || feature.phase === 'checking' || feature.phase === 'unpacking';
  const run = (action: () => Promise<unknown> | undefined) => { setFileError(false); void action()?.catch(() => {}); };
  return <div className="space-y-2" data-feature-controls={feature.id} data-feature-phase={feature.phase}>
    <div className="flex flex-wrap items-center gap-2">
      {feature.installed && !working && <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-300"><Check className="size-4" aria-hidden="true" />{t('featureInstalled')}</span>}
      {!feature.installed && !working && <button type="button" data-feature-get disabled={!feature.offered} onClick={() => run(() => api?.install(feature.id))} className={`${button} border-transparent bg-primary font-semibold text-primary-contrast hover:bg-primary/90`}><Download className="size-4" aria-hidden="true" />{t('featureGet', { size: size(feature.bytes) })}</button>}
      {!feature.installed && !working && feature.offered && <button type="button" data-feature-file onClick={() => run(() => api?.installFile(feature.id).catch(error => { setFileError(true); throw error; }))} className={button}><FileArchive className="size-4" aria-hidden="true" />{t('featureFromFile')}</button>}
      {working && <button type="button" data-feature-cancel onClick={() => run(() => api?.cancel(feature.id))} className={button}><X className="size-4" aria-hidden="true" />{t('featureCancel')}</button>}
      {feature.removable && !feature.removing && !working && <button type="button" data-feature-remove onClick={() => { if (window.confirm(t('featureRemoveConfirm', { name: t(FEATURE_NAMES[feature.id]) }))) run(() => api?.remove(feature.id)); }} className={button}><Trash2 className="size-4" aria-hidden="true" />{t('featureRemove')}</button>}
    </div>
    {working && <div role="status" className="space-y-1">
      <progress className="h-2 w-full accent-pale-sky-500" value={feature.phase === 'downloading' ? feature.received : undefined} max={feature.bytes} aria-label={t('featureProgress')} />
      <p className="text-xs text-muted">{feature.phase === 'downloading' ? t('featureDownloading', { received: size(feature.received), total: size(feature.bytes) }) : t(feature.phase === 'checking' ? 'featureChecking' : 'featureUnpacking')}</p>
    </div>}
    {!feature.installed && !feature.offered && !working && <p className="text-xs leading-relaxed text-muted" data-feature-not-offered>{t('featureErrorNotOffered')}</p>}
    {feature.error && feature.error !== 'not-offered' && <p role="alert" className="text-sm text-red-600 dark:text-red-400" data-feature-error={feature.error}>{t(ERRORS[feature.error])}</p>}
    {fileError && !feature.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{t('featureErrorFailed')}</p>}
    {feature.removing && <p role="status" className="text-sm" data-feature-removing>{t('featureRemoving')}</p>}
    {feature.restart && feature.installed && <p role="status" className="inline-flex items-center gap-1.5 text-sm" data-feature-restart><RotateCw className="size-4" aria-hidden="true" />{t('featureRestart')}</p>}
  </div>;
}
