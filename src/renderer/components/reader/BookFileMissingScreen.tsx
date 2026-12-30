import React, { useState } from 'react';
import { AlertCircle, ArrowLeft, FileSearch, FolderOpen, Loader2, Trash2 } from 'lucide-react';
import { errorMessage } from '../../../shared/errors';
import type { TranslationKey } from '../../translations';

export function isMissingPdfError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object' && 'name' in err && (err as { name?: unknown }).name === 'MissingPDFException') {
    return true;
  }
  const msg = errorMessage(err);
  return Boolean(msg && msg.includes('Missing PDF'));
}

export function extractLocalPathFromAssetUrl(url: string): string | null {
  if (!url || !/^(baglib-asset|local-pdf):\/\//i.test(url)) return null;
  const raw = url.replace(/^(baglib-asset|local-pdf):\/\//i, '').split(/[?#]/)[0];
  if (!raw) return null;
  try {
    let decoded = decodeURIComponent(raw);
    if (/^\/[a-zA-Z]:\//.test(decoded)) decoded = decoded.slice(1);
    return decoded;
  } catch {
    return raw;
  }
}

export interface BookFileMissingScreenProps {
  bookTitle?: string;
  workId?: string;
  formatHint?: string;
  /** The book never had a file (KEY-797), so nothing was lost: it only needs one. */
  neverHadFile?: boolean;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  dir?: 'rtl' | 'ltr';
  onRelinked?: (newFilePath: string) => void | Promise<void>;
  onRemoveFromLibrary?: () => void | Promise<void>;
  onBackToLibrary?: () => void;
}

export const BookFileMissingScreen: React.FC<BookFileMissingScreenProps> = ({
  bookTitle,
  workId,
  formatHint,
  neverHadFile = false,
  t,
  dir,
  onRelinked,
  onRemoveFromLibrary,
  onBackToLibrary,
}) => {
  const [locating, setLocating] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [relinkFailed, setRelinkFailed] = useState(false);

  const resolvedDir: 'rtl' | 'ltr' =
    dir ?? (typeof document !== 'undefined' && document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr');

  const handleLocate = async () => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    const pickFile = api?.locateBookFile ? () => api.locateBookFile(formatHint) : api?.openFileDialog ? () => api.openFileDialog() : null;
    if (!pickFile || !api?.storage?.relinkFile || !workId || locating) return;
    setLocating(true);
    setRelinkFailed(false);
    try {
      const pickedPath = await pickFile();
      if (!pickedPath) return;
      const res = await api.storage.relinkFile(workId, pickedPath);
      if (res?.success) {
        await onRelinked?.(res.newFilePath || pickedPath);
      } else {
        setRelinkFailed(true);
      }
    } catch {
      setRelinkFailed(true);
    } finally {
      setLocating(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (removing) return;
    setRemoving(true);
    try {
      await onRemoveFromLibrary?.();
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div
      data-book-file-missing
      dir={resolvedDir}
      style={{ direction: resolvedDir }}
      className="w-full h-full flex flex-col items-center justify-center p-6 sm:p-8 select-none"
    >
      <div className="w-full max-w-md rounded-2xl border border-subtle bg-surface/90 shadow-sm p-6 sm:p-8 flex flex-col items-center text-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-canvas border border-subtle flex items-center justify-center text-muted">
          <FileSearch className="w-6 h-6" aria-hidden="true" />
        </div>

        <div className="space-y-2 w-full">
          {bookTitle ? (
            <h2
              data-missing-file-title
              dir="auto"
              className="text-base sm:text-lg font-semibold text-main leading-snug break-words"
            >
              {bookTitle}
            </h2>
          ) : null}
          <p
            data-missing-file-message
            className="text-sm text-muted leading-relaxed"
          >
            {t(neverHadFile ? 'bookNoFileMessage' : 'readerMissingFileMessage')}
          </p>
        </div>

        {relinkFailed && (
          <p
            data-missing-file-relink-error
            role="status"
            className="text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3.5 py-2 w-full"
          >
            {t('readerMissingFileRelinkFailed')}
          </p>
        )}

        {confirmingRemove ? (
          <div
            data-missing-file-remove-confirm-box
            role="alertdialog"
            aria-labelledby="missing-file-remove-title"
            aria-describedby="missing-file-remove-body"
            className="w-full rounded-xl border border-subtle bg-canvas/80 p-4 text-start space-y-3"
          >
            <h3 id="missing-file-remove-title" className="text-sm font-semibold text-main">
              {t('readerMissingFileRemoveConfirmTitle')}
            </h3>
            <p id="missing-file-remove-body" className="text-xs text-muted leading-relaxed">
              {t('readerMissingFileRemoveConfirmBody')}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                data-missing-file-remove-cancel
                disabled={removing}
                onClick={() => setConfirmingRemove(false)}
                className="rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-main hover:bg-canvas transition-colors cursor-pointer disabled:opacity-50"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                data-missing-file-remove-confirm
                disabled={removing}
                onClick={() => void handleConfirmRemove()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-danger-fill hover:bg-danger-fill/90 text-white px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {removing ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>{t('readerMissingFileRemoveConfirmAction')}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="w-full flex flex-col gap-2 pt-2">
            {workId && (
              <button
                type="button"
                data-missing-file-locate
                disabled={locating}
                onClick={() => void handleLocate()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary text-primary-contrast hover:opacity-95 px-4 py-2.5 text-sm font-semibold transition-opacity cursor-pointer disabled:opacity-60"
              >
                {locating ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FolderOpen className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{locating ? t('readerMissingFileLocating') : t(neverHadFile ? 'bookNoFileAdd' : 'readerMissingFileLocate')}</span>
              </button>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2">
              {onRemoveFromLibrary && (
                <button
                  type="button"
                  data-missing-file-remove
                  disabled={locating}
                  onClick={() => setConfirmingRemove(true)}
                  className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-canvas/70 hover:bg-canvas px-3.5 py-2 text-xs font-semibold text-main transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                  <span>{t('readerMissingFileRemove')}</span>
                </button>
              )}

              {onBackToLibrary && (
                <button
                  type="button"
                  data-missing-file-back
                  disabled={locating}
                  onClick={onBackToLibrary}
                  className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-surface hover:bg-canvas px-3.5 py-2 text-xs font-semibold text-muted hover:text-main transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
                  <span>{t('readerMissingFileBack')}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export interface BookLoadErrorScreenProps {
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  dir?: 'rtl' | 'ltr';
  onRetry: () => void;
}

export const BookLoadErrorScreen: React.FC<BookLoadErrorScreenProps> = ({
  t,
  dir,
  onRetry,
}) => {
  const resolvedDir: 'rtl' | 'ltr' =
    dir ?? (typeof document !== 'undefined' && document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr');

  return (
    <div
      data-book-load-error
      dir={resolvedDir}
      style={{ direction: resolvedDir }}
      className="w-full h-full flex flex-col items-center justify-center p-6 sm:p-8 select-none"
    >
      <div className="w-full max-w-md rounded-2xl border border-subtle bg-surface/90 shadow-sm p-6 sm:p-8 flex flex-col items-center text-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-canvas border border-subtle flex items-center justify-center text-muted">
          <AlertCircle className="w-5 h-5" aria-hidden="true" />
        </div>
        <h3 className="font-semibold text-sm text-main">{t('pdfDocumentLoadFailed')}</h3>
        <p className="text-xs text-muted leading-relaxed max-w-sm">{t('pdfDocumentLoadHelp')}</p>
        <button
          type="button"
          data-pdf-doc-retry
          onClick={onRetry}
          className="mt-1 rounded-xl border border-border bg-surface px-4 py-2 text-xs font-semibold text-main hover:bg-canvas transition-colors cursor-pointer"
        >
          {t('readerRetryPage')}
        </button>
      </div>
    </div>
  );
};
