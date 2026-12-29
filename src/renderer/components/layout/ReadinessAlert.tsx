'use client';

import React, { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { useReadiness } from '../../hooks/useReadiness';

type ReadinessIssueKey = 'database' | 'index' | 'pdf';

/**
 * The footer used to show whether the database, search index and PDF engine work. It was removed for space, so a
 * problem now shows here instead: a small note in the corner, only while something is wrong. Nothing shows otherwise.
 */
export const ReadinessAlert: React.FC = () => {
  const { t, dir } = useThemeLanguage();
  const readiness = useReadiness();
  const [dismissed, setDismissed] = useState<ReadonlySet<ReadinessIssueKey>>(() => new Set());
  const failed: { key: ReadinessIssueKey; label: string }[] = [
    readiness.database === false ? { key: 'database', label: t('feedbackDatabaseUnavailable') } : null,
    readiness.index === false ? { key: 'index', label: t('feedbackIndexUnavailable') } : null,
    readiness.pdf === false ? { key: 'pdf', label: t('feedbackPdfUnavailable') } : null,
  ].filter((item): item is { key: ReadinessIssueKey; label: string } => item !== null);
  if (!failed.length || failed.every(item => dismissed.has(item.key))) return null;
  return (
    <div dir={dir} data-readiness="limited" role="status" className="absolute bottom-4 start-4 z-[80] max-w-xs rounded-xl border border-amber-500/40 bg-surface p-3 text-start text-xs text-main shadow-lg">
      <div className="flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-300">
        <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">{t('feedbackLimited')}</span>
        <button
          type="button"
          data-readiness-close
          onClick={() => setDismissed(new Set(failed.map(item => item.key)))}
          aria-label={t('close')}
          title={t('close')}
          className="-m-1 ms-1 rounded-lg p-1 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-primary"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <ul className="mt-1 space-y-0.5 leading-relaxed text-muted">
        {failed.map(item => <li key={item.key}>{item.label}</li>)}
      </ul>
    </div>
  );
};
