'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FolderOpen,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  DEFAULT_DATA_EXPORT_PARTS,
  estimateSelectedExportBytes,
  formatExportBytes,
  hasAnySelectedExportPart,
  recommendedDataExportFormat,
  type DataExportErrorCode,
  type DataExportEstimate,
  type DataExportOutputFormat,
  type DataExportParts,
  type DataExportProgress,
  type DataExportStage,
  type DataExportWarningCode,
  type DataExportSummary,
} from '../../../shared/data-export';
import type { TranslationKey } from '../../translations';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui/Button';

function stageLabelKey(stage: DataExportStage): TranslationKey {
  switch (stage) {
    case 'settings':
      return 'dataExportStageSettings';
    case 'writing':
      return 'dataExportStageWriting';
    case 'books':
      return 'dataExportStageBooks';
    case 'highlights':
      return 'dataExportStageHighlights';
    case 'bookFiles':
      return 'dataExportStageBookFiles';
    case 'writingOutput':
      return 'dataExportStageWritingOutput';
    default:
      return 'dataExportStagePreparing';
  }
}

/** Each export warning shown in the user's language (KEY-605); the English message stays in the export's README. */
function warningKey(code: DataExportWarningCode): TranslationKey {
  switch (code) {
    case 'missing-book-file': return 'dataExportWarnMissingFile';
    case 'unreadable-book-file': return 'dataExportWarnUnreadableFile';
    case 'book-file-too-large-for-zip': return 'dataExportWarnTooLargeForZip';
    case 'marks-not-in-file-signed': return 'dataExportWarnMarksSigned';
    case 'marks-not-in-file-failed': return 'dataExportWarnMarksFailed';
    case 'epub-marks-protected': return 'dataExportWarnEpubProtected';
    case 'epub-marks-failed': return 'dataExportWarnEpubFailed';
    default: return 'dataExportWarnEpubPartial';
  }
}

interface ExportErrorState {
  code: DataExportErrorCode;
  requiredBytes?: number;
  availableBytes?: number;
}

export const ExportDataSettings: React.FC = () => {
  const { t, lang, dir } = useThemeLanguage();
  const [parts, setParts] = useState<DataExportParts>({ ...DEFAULT_DATA_EXPORT_PARTS });
  const [manualFormat, setManualFormat] = useState<DataExportOutputFormat | null>(null);
  const [estimate, setEstimate] = useState<DataExportEstimate | null>(null);
  const [estimating, setEstimating] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<DataExportProgress | null>(null);
  const [saved, setSaved] = useState<DataExportSummary | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState<ExportErrorState | null>(null);

  useEffect(() => {
    const api = window.electronAPI?.dataExport;
    let alive = true;
    if (!api?.estimate) {
      Promise.resolve().then(() => {
        if (alive) setEstimating(false);
      });
      return () => {
        alive = false;
      };
    }
    void api.estimate().then(
      next => {
        if (alive) {
          setEstimate(next);
          setEstimating(false);
        }
      },
      () => {
        if (alive) setEstimating(false);
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  const refreshEstimate = useCallback(async () => {
    const api = window.electronAPI?.dataExport;
    if (!api?.estimate) return;
    setEstimating(true);
    try {
      const next = await api.estimate();
      setEstimate(next);
    } catch {
      // Leave current estimate if refresh fails.
    } finally {
      setEstimating(false);
    }
  }, []);

  const recommended = useMemo(
    () => recommendedDataExportFormat(parts, estimate),
    [parts, estimate],
  );
  const format: DataExportOutputFormat = manualFormat ?? recommended;

  useEffect(() => {
    if (!exporting) return;
    const unsubscribe = window.electronAPI?.dataExport?.onProgress?.(update => {
      setProgress(update);
    });
    return () => {
      unsubscribe?.();
    };
  }, [exporting]);

  const selectedBytes = useMemo(
    () => estimateSelectedExportBytes(parts, estimate),
    [parts, estimate],
  );
  const anySelected = hasAnySelectedExportPart(parts);

  const togglePart = (key: keyof DataExportParts) => {
    setParts(prev => ({ ...prev, [key]: !prev[key] }));
    if (key === 'bookFiles') {
      // Re-apply smart recommendation whenever digital book copies is toggled.
      setManualFormat(null);
    }
    setError(null);
  };

  const selectFormat = (next: DataExportOutputFormat) => {
    setManualFormat(next);
    setError(null);
  };

  const startExport = async () => {
    if (exporting) return;
    if (!anySelected) {
      setError({ code: 'empty-selection' });
      return;
    }
    const api = window.electronAPI?.dataExport;
    if (!api?.run) {
      setError({ code: 'failed' });
      return;
    }

    setExporting(true);
    setProgress({
      stage: 'preparing',
      bytesDone: 0,
      bytesTotal: 1,
      itemsDone: 0,
      itemsTotal: 1,
    });
    setSaved(null);
    setCancelled(false);
    setError(null);

    try {
      const result = await api.run({ parts, format, lang });
      if (result.ok) {
        if (!result.canceled) {
          setSaved({
            outputFormat: result.outputFormat,
            outputPaths: result.outputPaths,
            primaryPath: result.primaryPath,
            totalBytes: result.totalBytes,
            filesCount: result.filesCount,
            counts: result.counts,
            warnings: result.warnings,
          });
        }
      } else if (result.cancelled || result.error === 'cancelled') {
        setCancelled(true);
      } else {
        setError({
          code: result.error,
          requiredBytes: result.requiredBytes,
          availableBytes: result.availableBytes,
        });
      }
    } catch {
      setError({ code: 'failed' });
    } finally {
      setExporting(false);
    }
  };

  const cancelExport = async () => {
    try {
      await window.electronAPI?.dataExport?.cancel?.();
    } catch {
      // Ignore cancel IPC failure.
    }
  };

  const openOutput = async (targetPath: string) => {
    try {
      await window.electronAPI?.dataExport?.openOutput?.(targetPath);
    } catch {
      // Ignore shell reveal failure.
    }
  };

  const pct =
    progress && progress.bytesTotal > 0
      ? Math.max(0, Math.min(100, Math.round((progress.bytesDone / progress.bytesTotal) * 100)))
      : 0;

  const partRows: {
    key: keyof DataExportParts;
    label: TranslationKey;
    desc: TranslationKey;
    count: number | null;
    bytes: number | null;
    privacyNote?: boolean;
    missingCount?: number;
  }[] = [
    {
      key: 'settings',
      label: 'dataExportPartSettings',
      desc: 'dataExportPartSettingsDesc',
      count: estimate ? estimate.settings.count : null,
      bytes: estimate ? estimate.settings.bytes : null,
      privacyNote: true,
    },
    {
      key: 'writing',
      label: 'dataExportPartWriting',
      desc: 'dataExportPartWritingDesc',
      count: estimate ? estimate.writing.count : null,
      bytes: estimate ? estimate.writing.bytes : null,
    },
    {
      key: 'books',
      label: 'dataExportPartBooks',
      desc: 'dataExportPartBooksDesc',
      count: estimate ? estimate.books.count : null,
      bytes: estimate ? estimate.books.bytes : null,
    },
    {
      key: 'highlights',
      label: 'dataExportPartHighlights',
      desc: 'dataExportPartHighlightsDesc',
      count: estimate ? estimate.highlights.count : null,
      bytes: estimate ? estimate.highlights.bytes : null,
    },
    {
      key: 'bookFiles',
      label: 'dataExportPartBookFiles',
      desc: 'dataExportPartBookFilesDesc',
      count: estimate ? estimate.bookFiles.count : null,
      bytes: estimate ? estimate.bookFiles.bytes : null,
      missingCount: estimate?.bookFiles.missingCount,
    },
  ];

  const renderErrorText = (err: ExportErrorState): string => {
    switch (err.code) {
      case 'empty-selection':
        return t('dataExportErrorEmpty');
      case 'insufficient-space':
        return t('dataExportErrorSpace', {
          required: formatExportBytes(err.requiredBytes ?? 0, lang),
          available: formatExportBytes(err.availableBytes ?? 0, lang),
        });
      case 'busy':
        return t('dataExportErrorBusy');
      case 'cancelled':
        return t('dataExportErrorCancelled');
      default:
        return t('dataExportErrorFailed');
    }
  };

  return (
    <div data-export-data-panel dir={dir} className="space-y-5 text-start">
      <p className="text-xs leading-loose text-muted">{t('dataExportIntro')}</p>

      {/* Part selection checklist */}
      <fieldset disabled={exporting} className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <legend className="text-sm font-semibold leading-loose text-main">
            {t('dataExportWhatToInclude')}
          </legend>
          <button
            type="button"
            data-export-refresh-estimate
            disabled={estimating || exporting}
            onClick={() => void refreshEstimate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-canvas px-2.5 py-1 text-xs text-muted hover:text-main disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw size={13} className={estimating ? 'animate-spin' : ''} aria-hidden="true" />
            <span>{t('dataExportEstimateRefresh')}</span>
          </button>
        </div>

        <div className="space-y-2">
          {partRows.map(row => {
            const checked = parts[row.key];
            return (
              <label
                key={row.key}
                data-export-part-row={row.key}
                className={`flex items-start gap-3 rounded-xl border p-3 transition-colors cursor-pointer ${
                  checked
                    ? 'border-primary/40 bg-primary/5'
                    : 'border-subtle bg-canvas hover:bg-surface'
                }`}
              >
                <input
                  type="checkbox"
                  data-export-part={row.key}
                  checked={checked}
                  disabled={exporting}
                  onChange={() => togglePart(row.key)}
                  className="mt-1 size-4 shrink-0 accent-primary cursor-pointer"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="text-sm font-semibold leading-relaxed text-main">
                      {t(row.label)}
                    </span>
                    <span
                      data-export-part-meta={row.key}
                      className="text-xs text-muted whitespace-nowrap"
                    >
                      {estimating && row.count === null
                        ? t('dataExportEstimateLoading')
                        : `${t('dataExportCountLabel', { count: row.count ?? 0 })} · ${formatExportBytes(row.bytes ?? 0, lang)}`}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-muted">{t(row.desc)}</p>
                  {row.privacyNote && (
                    <p
                      data-export-settings-privacy-note
                      className="flex items-start gap-1.5 text-xs leading-relaxed text-emerald-700 dark:text-emerald-300"
                    >
                      <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{t('dataExportPartSettingsPrivacyNote')}</span>
                    </p>
                  )}
                  {row.missingCount !== undefined && row.missingCount > 0 && (
                    <p className="flex items-start gap-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-300">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{t('dataExportMissingFilesNote', { missing: row.missingCount })}</span>
                    </p>
                  )}
                </div>
              </label>
            );
          })}
        </div>
      </fieldset>

      {/* Live estimated total */}
      <div
        data-export-estimated-total
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-subtle bg-canvas px-4 py-2.5 text-xs"
      >
        <span className="font-medium text-muted">{t('dataExportEstimatedTotal')}</span>
        <span className="font-semibold text-main">
          {estimating && !estimate
            ? t('dataExportEstimateLoading')
            : formatExportBytes(selectedBytes, lang)}
        </span>
      </div>

      {/* Output format choice */}
      <div className="space-y-2" role="radiogroup" aria-label={t('dataExportOutputLabel')}>
        <span className="block text-sm font-semibold leading-loose text-main">
          {t('dataExportOutputLabel')}
        </span>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            role="radio"
            aria-checked={format === 'zip'}
            data-export-format="zip"
            disabled={exporting}
            onClick={() => selectFormat('zip')}
            className={`flex flex-col gap-1.5 rounded-xl border p-3 text-start transition-colors cursor-pointer disabled:opacity-60 ${
              format === 'zip'
                ? 'border-primary bg-primary/10 text-main'
                : 'border-subtle bg-canvas text-main hover:bg-surface'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <Archive size={16} className="shrink-0 text-primary-text" aria-hidden="true" />
              <span className="text-sm font-semibold leading-relaxed">
                {t('dataExportFormatZip')}
              </span>
              {recommended === 'zip' && (
                <span className="ms-auto rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary-text">
                  {t('dataExportRecommendedBadge')}
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted">{t('dataExportFormatZipDesc')}</p>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={format === 'folder'}
            data-export-format="folder"
            disabled={exporting}
            onClick={() => selectFormat('folder')}
            className={`flex flex-col gap-1.5 rounded-xl border p-3 text-start transition-colors cursor-pointer disabled:opacity-60 ${
              format === 'folder'
                ? 'border-primary bg-primary/10 text-main'
                : 'border-subtle bg-canvas text-main hover:bg-surface'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <FolderOpen size={16} className="shrink-0 text-primary-text" aria-hidden="true" />
              <span className="text-sm font-semibold leading-relaxed">
                {t('dataExportFormatFolder')}
              </span>
              {recommended === 'folder' && (
                <span
                  data-export-folder-recommended
                  className="ms-auto rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary-text"
                >
                  {t('dataExportRecommendedBadge')}
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted">{t('dataExportFormatFolderDesc')}</p>
          </button>
        </div>
      </div>

      {/* Live progress */}
      {exporting && progress && (
        <div
          data-export-progress
          role="status"
          aria-live="polite"
          className="space-y-2 rounded-xl border border-subtle bg-canvas p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-main">{t(stageLabelKey(progress.stage))}</span>
            <span className="text-muted">
              {progress.stage === 'writingOutput'
                ? `${formatExportBytes(progress.bytesDone, lang)} / ${formatExportBytes(progress.bytesTotal, lang)} (${pct}%)`
                : `${pct}%`}
            </span>
          </div>
          {progress.item && (
            <p className="truncate text-xs text-muted">
              <bdi dir="auto">{progress.item}</bdi>
            </p>
          )}
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-label={t(stageLabelKey(progress.stage))}
            className="h-2 w-full overflow-hidden rounded-full bg-subtle"
          >
            <div
              className="h-full rounded-full bg-primary transition-all duration-150"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {/* Completion summary */}
      {!exporting && saved && (
        <div
          data-export-saved
          role="status"
          className="space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 size={15} className="shrink-0" aria-hidden="true" />
              <span>{t('dataExportSavedTitle')}</span>
            </span>
            <Button
              variant="secondary"
              size="sm"
              data-export-open-output
              icon={<FolderOpen size={14} />}
              onClick={() => void openOutput(saved.primaryPath)}
            >
              {t('dataExportOpenFolder')}
            </Button>
          </div>
          <p className="text-emerald-900/90 dark:text-emerald-100/90">
            {t('dataExportSavedSummary', {
              files: saved.filesCount,
              size: formatExportBytes(saved.totalBytes, lang),
            })}
          </p>
          <ul className="space-y-1">
            {saved.outputPaths.map(outPath => (
              <li key={outPath} className="break-all font-mono text-[11px] text-main">
                <bdi dir="ltr">{outPath}</bdi>
              </li>
            ))}
          </ul>
          {saved.warnings.length > 0 && (
            <div
              data-export-warnings
              className="mt-2 space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-900 dark:text-amber-200"
            >
              <p className="font-semibold">
                {t('dataExportWarningsTitle', { count: saved.warnings.length })}
              </p>
              <ul className="list-disc space-y-0.5 ps-4">
                {saved.warnings.map((w, idx) => (
                  <li key={`${w.code}-${idx}`}>
                    {w.title && <><bdi dir="auto">{w.title}</bdi>{lang === 'ar' ? '، ' : ': '}</>}
                    <span>{t(warningKey(w.code), { count: w.count ?? 0 })}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Cancelled banner */}
      {!exporting && cancelled && (
        <p
          data-export-cancelled
          role="status"
          className="rounded-xl border border-subtle bg-canvas px-3.5 py-2.5 text-xs text-muted"
        >
          {t('dataExportErrorCancelled')}
        </p>
      )}

      {/* Error banner */}
      {!exporting && error && (
        <p
          data-export-error
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs text-danger"
        >
          {renderErrorText(error)}
        </p>
      )}

      {/* Action buttons */}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        {exporting ? (
          <Button
            variant="secondary"
            data-export-cancel-btn
            icon={<X size={15} />}
            onClick={() => void cancelExport()}
          >
            {t('dataExportCancel')}
          </Button>
        ) : (
          <Button
            variant="primary"
            data-export-start-btn
            disabled={!anySelected}
            icon={<Download size={15} />}
            onClick={() => void startExport()}
          >
            {t('dataExportStart')}
          </Button>
        )}
      </div>
    </div>
  );
};
