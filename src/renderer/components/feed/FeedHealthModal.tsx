'use client';

import React, { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { FeedSource } from '../../../shared/feed';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import {
  describeFeedSourceProblem,
  formatFeedHealthTitle,
  formatFeedItemTime,
} from './feed-ui-helpers';

interface FeedHealthModalProps {
  open: boolean;
  sources: FeedSource[];
  syncing: boolean;
  onClose: () => void;
  onRetry: (sourceId: string) => void;
  onEdit?: (source: FeedSource) => void;
}

/** Feed health: plain-language reasons for sources that do not answer and the one action that helps. */
export const FeedHealthModal: React.FC<FeedHealthModalProps> = ({ open, sources, syncing, onClose, onRetry, onEdit }) => {
  const { t, dir, lang } = useThemeLanguage();
  const problems = useMemo(
    () =>
      sources
        .filter((s) => s.healthStatus !== 'ok')
        .sort((a, b) => (a.healthStatus === b.healthStatus ? b.consecutiveFailures - a.consecutiveFailures : a.healthStatus === 'error' ? -1 : 1)),
    [sources],
  );
  if (!open) return null;
  const title = formatFeedHealthTitle(problems.length, lang, t);
  return (
    <Modal open={open} onClose={onClose} size="lg" title={title}>
      <div dir={dir} data-feed-health className="max-h-[70vh] overflow-y-auto p-5 space-y-3 text-start">
        {problems.length === 0 && <p role="status" className="text-sm text-text">{t('feedHealthNone')}</p>}
        {problems.map((src) => {
          const isError = src.healthStatus === 'error';
          const info = describeFeedSourceProblem(src, t);
          const needsEdit = info.action === 'edit' && Boolean(onEdit);
          return (
            <div key={src.id} data-feed-health-source={src.id} className="rounded-xl border border-border bg-canvas/50 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex items-center gap-2">
                  <AlertTriangle className={`w-4 h-4 shrink-0 ${isError ? 'text-danger' : 'text-warning'}`} aria-hidden="true" />
                  <span className="text-sm font-bold text-text truncate" dir="auto">{src.title}</span>
                </div>
                <div className="shrink-0">
                  {needsEdit && onEdit ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      data-feed-health-edit
                      onClick={() => onEdit(src)}
                    >
                      {t('feedHealthEdit')}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      data-feed-health-retry
                      disabled={syncing}
                      onClick={() => onRetry(src.id)}
                    >
                      {t('feedHealthRetry')}
                    </Button>
                  )}
                </div>
              </div>
              <p data-feed-health-reason className="text-sm leading-relaxed text-text">
                {info.reason}
              </p>
              <p data-feed-health-meta className="text-xs text-text-muted tabular-nums">
                {info.transient
                  ? t('feedHealthAutoRetry')
                  : `${t('feedHealthLastOk')} ${src.lastFetchedAt ? formatFeedItemTime(src.lastFetchedAt, lang) : t('feedHealthNever')}`}
              </p>
            </div>
          );
        })}
      </div>
    </Modal>
  );
};
