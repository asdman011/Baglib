'use client';

import React, { useMemo } from 'react';
import { AlertTriangle, Pencil, RefreshCw } from 'lucide-react';
import type { FeedSource } from '../../../shared/feed';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';

interface FeedHealthModalProps {
  open: boolean;
  sources: FeedSource[];
  syncing: boolean;
  onClose: () => void;
  onRetry: (sourceId: string) => void;
  onEdit?: (source: FeedSource) => void;
}

/** Feed health: the sources that fail to update, why, when they last worked, and a retry or edit for each. */
export const FeedHealthModal: React.FC<FeedHealthModalProps> = ({ open, sources, syncing, onClose, onRetry, onEdit }) => {
  const { t, dir, lang } = useThemeLanguage();
  const problems = useMemo(
    () =>
      sources
        .filter((s) => s.healthStatus !== 'ok')
        .sort((a, b) => (a.healthStatus === b.healthStatus ? b.consecutiveFailures - a.consecutiveFailures : a.healthStatus === 'error' ? -1 : 1)),
    [sources],
  );
  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium', timeStyle: 'short' }),
    [lang],
  );
  if (!open) return null;
  return (
    <Modal open={open} onClose={onClose} size="lg" title={t('feedHealthTitle')}>
      <div dir={dir} data-feed-health className="max-h-[70vh] overflow-y-auto p-5 space-y-3 text-start">
        <p className="text-xs leading-relaxed text-text-muted">{t('feedHealthIntro')}</p>
        {problems.length === 0 && <p role="status" className="text-sm text-text">{t('feedHealthNone')}</p>}
        {problems.map((src) => {
          const isError = src.healthStatus === 'error';
          return (
            <div key={src.id} data-feed-health-source={src.id} className="rounded-xl border border-border bg-canvas/50 p-3 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex items-center gap-1.5">
                  <AlertTriangle className={`w-4 h-4 shrink-0 ${isError ? 'text-red-500' : 'text-amber-500'}`} aria-hidden="true" />
                  <span className="text-sm font-bold text-text truncate" dir="auto">{src.title}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-feed-health-retry
                    disabled={syncing}
                    onClick={() => onRetry(src.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs text-text hover:bg-surface-raised cursor-pointer disabled:opacity-40"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                    <span>{t('feedHealthRetry')}</span>
                  </button>
                  {onEdit && (
                    <button
                      type="button"
                      onClick={() => onEdit(src)}
                      className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs text-text hover:bg-surface-raised cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{t('feedHealthEdit')}</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="text-xs text-text-muted space-y-0.5">
                <div>{isError ? t('feedHealthError') : t('feedHealthWarning')}{src.consecutiveFailures > 0 ? ` · ${t('feedHealthFailures', { count: src.consecutiveFailures })}` : ''}</div>
                <div>
                  {t('feedHealthLastOk')}{' '}
                  {src.lastFetchedAt ? dateFormat.format(new Date(src.lastFetchedAt)) : t('feedHealthNever')}
                </div>
                {src.lastError && (
                  <div className="break-all rounded bg-surface px-1.5 py-0.5 font-mono text-[11px]" dir="ltr">{src.lastError}</div>
                )}
                <div className="truncate text-[11px]" dir="ltr">{src.feedUrl}</div>
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
};
