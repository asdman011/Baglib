'use client';

import React from 'react';
import { FileText } from 'lucide-react';
import { FeatureNotice } from '../features/FeatureNotice';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { ResearchDocumentsReadOnlyList } from './ResearchDocumentsReadOnlyList';

export function ResearchEditorUnavailable() {
  const { t, dir } = useThemeLanguage();

  return (
    <div
      dir={dir}
      data-research-editor-unavailable="true"
      className="flex flex-1 flex-col gap-4 overflow-y-auto bg-canvas p-6 text-text-primary"
    >
      <div className="mx-auto w-full max-w-3xl rounded-xl border border-border-subtle bg-surface p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-text-secondary">
            <FileText className="h-5 w-5" />
          </div>
          <div className="flex-1 text-start">
            <h2 className="text-base font-semibold text-text-primary">{t('researchEditorOptionalTitle')}</h2>
            <p className="mt-1 text-sm leading-relaxed text-text-secondary">{t('researchEditorOptionalBody')}</p>
          </div>
        </div>
      </div>

      <FeatureNotice id="researchEditor" />

      <div className="mx-auto w-full max-w-3xl">
        <ResearchDocumentsReadOnlyList previewBadgeKey="researchEditorReadOnlyPreview" />
      </div>
    </div>
  );
}
