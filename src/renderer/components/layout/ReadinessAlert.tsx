'use client';

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { useReadiness } from '../../hooks/useReadiness';

/**
 * The footer used to show whether the database, search index and PDF engine work. It was removed for space, so a
 * problem now shows here instead: a small note in the corner, only while something is wrong. Nothing shows otherwise.
 */
export const ReadinessAlert: React.FC = () => {
  const { t } = useThemeLanguage();
  const readiness = useReadiness();
  const issues = [
    readiness.database === false && t('feedbackDatabaseUnavailable'),
    readiness.index === false && t('feedbackIndexUnavailable'),
    readiness.pdf === false && t('feedbackPdfUnavailable'),
  ].filter(Boolean) as string[];
  if (!issues.length) return null;
  return (
    <div data-readiness="limited" role="status" className="absolute bottom-4 inset-x-0 mx-auto w-fit z-[80] max-w-xs rounded-xl border border-amber-500/40 bg-surface p-3 text-xs text-main shadow-lg">
      <div className="flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-300">
        <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
        {t('feedbackLimited')}
      </div>
      <ul className="mt-1 space-y-0.5 leading-relaxed text-muted">
        {issues.map(issue => <li key={issue}>{issue}</li>)}
      </ul>
    </div>
  );
};
