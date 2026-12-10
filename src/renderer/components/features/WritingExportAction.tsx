'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import type {
  WritingExportErrorCode,
  WritingExportProgress,
  WritingExportSummary,
} from '../../../shared/writing-export';
import type { TranslationKey } from '../../translations';
import { Button } from '../ui/Button';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

export interface WritingExportState {
  exporting: boolean;
  progress: WritingExportProgress | null;
  saved: WritingExportSummary | null;
  cancelled: boolean;
  error: WritingExportErrorCode | null;
  startExport: () => Promise<void>;
  cancelExport: () => Promise<void>;
  reset: () => void;
}

/**
 * Shared state hook for the "Export a copy first" combined Markdown ZIP job (KEY-598).
 * Subscribes to `writing-export:progress` only while an export is active.
 */
export function useWritingExport(lang: 'ar' | 'en'): WritingExportState {
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<WritingExportProgress | null>(null);
  const [saved, setSaved] = useState<WritingExportSummary | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState<WritingExportErrorCode | null>(null);

  useEffect(() => {
    if (!exporting) return;
    const unsubscribe = window.electronAPI?.writingExport?.onProgress?.(update => {
      setProgress(update);
    });
    return () => {
      unsubscribe?.();
    };
  }, [exporting]);

  const startExport = useCallback(async () => {
    if (exporting) return;
    const api = window.electronAPI?.writingExport;
    if (!api?.exportZip) {
      setError('failed');
      return;
    }
    setExporting(true);
    setProgress({ stage: 'preparing', done: 0, total: 1 });
    setSaved(null);
    setCancelled(false);
    setError(null);
    try {
      const result = await api.exportZip(lang);
      if (result.ok) {
        if (!result.canceled) {
          setSaved({
            filePath: result.filePath,
            notesCount: result.notesCount,
            manuscriptsCount: result.manuscriptsCount,
            documentsCount: result.documentsCount,
            picturesCount: result.picturesCount,
            entriesCount: result.entriesCount,
          });
        }
      } else if (result.cancelled || result.error === 'cancelled') {
        setCancelled(true);
      } else {
        setError(result.error);
      }
    } catch {
      setError('failed');
    } finally {
      setExporting(false);
    }
  }, [exporting, lang]);

  const cancelExport = useCallback(async () => {
    try {
      await window.electronAPI?.writingExport?.cancel?.();
    } catch {
      // Ignore cancel IPC failures.
    }
  }, []);

  const reset = useCallback(() => {
    setProgress(null);
    setSaved(null);
    setCancelled(false);
    setError(null);
  }, []);

  return { exporting, progress, saved, cancelled, error, startExport, cancelExport, reset };
}

function stageLabelKey(stage: WritingExportProgress['stage'] | undefined): TranslationKey {
  switch (stage) {
    case 'notes':
      return 'writingExportStageNotes';
    case 'documents':
      return 'writingExportStageDocuments';
    case 'zipping':
      return 'writingExportStageZipping';
    default:
      return 'writingExportWorking';
  }
}

function errorLabelKey(error: WritingExportErrorCode): TranslationKey {
  switch (error) {
    case 'busy':
      return 'writingExportBusy';
    case 'too-large':
      return 'writingExportTooLarge';
    case 'cancelled':
      return 'writingExportCancelled';
    default:
      return 'writingExportFailed';
  }
}

export function WritingExportStatus({
  state,
  t,
  lang,
}: {
  state: WritingExportState;
  t: Translate;
  lang: 'ar' | 'en';
}) {
  const { exporting, progress, saved, cancelled, error, cancelExport } = state;

  if (exporting) {
    const hasDeterminate = Boolean(progress && progress.stage === 'zipping' && progress.total > 0);
    return (
      <div
        role="status"
        data-writing-export-progress
        className="space-y-2 rounded-lg border border-subtle bg-canvas p-3 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-main">{t(stageLabelKey(progress?.stage))}</span>
          <button
            type="button"
            data-writing-export-cancel
            onClick={() => void cancelExport()}
            className="inline-flex items-center gap-1 rounded-md border border-subtle bg-surface px-2 py-1 text-xs font-medium text-main hover:bg-canvas"
          >
            <X className="size-3.5" aria-hidden="true" />
            <span>{t('writingExportCancel')}</span>
          </button>
        </div>
        <progress
          className="h-1.5 w-full accent-pale-sky-500"
          value={hasDeterminate ? progress!.done : undefined}
          max={hasDeterminate ? progress!.total : undefined}
          aria-label={t('writingExportWorking')}
        />
      </div>
    );
  }

  if (saved) {
    return (
      <div
        role="status"
        data-writing-export-done
        data-writing-export-path={saved.filePath}
        className="space-y-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs leading-relaxed text-emerald-800 dark:text-emerald-200"
      >
        <p>
          {t('writingExportSaved', {
            notes: saved.notesCount.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US'),
            documents: saved.documentsCount.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US'),
          })}
        </p>
        <p dir="ltr" className="break-all text-start font-mono text-[11px]">
          {saved.filePath}
        </p>
      </div>
    );
  }

  if (cancelled) {
    return (
      <p
        role="status"
        data-writing-export-cancelled
        className="text-xs leading-relaxed text-muted"
      >
        {t('writingExportCancelled')}
      </p>
    );
  }

  if (error) {
    return (
      <p
        role="alert"
        data-writing-export-error={error}
        className="text-xs leading-relaxed text-red-600 dark:text-red-400"
      >
        {t(errorLabelKey(error))}
      </p>
    );
  }

  return null;
}

export function WritingExportButton({
  state,
  t,
}: {
  state: WritingExportState;
  t: Translate;
}) {
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={state.exporting}
      data-writing-export-first
      onClick={() => void state.startExport()}
    >
      <Download className="me-1.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>{t('writingExportFirst')}</span>
    </Button>
  );
}
