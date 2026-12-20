'use client';

import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { Manuscript, ManuscriptDocument } from '../../../shared/manuscripts';
import type { TranslationKey } from '../../translations';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { ResearchExportModal } from './ResearchExportModal';

export interface ResearchDocumentsReadOnlyListProps {
  previewBadgeKey?: TranslationKey;
  hideWhenEmpty?: boolean;
  className?: string;
}

/**
 * Read-only list + preview + Export dialog for existing research manuscripts and documents.
 * Uses only read-only `alwaysOn` channels (`manuscripts:list`, `manuscripts:documents`,
 * `manuscripts:document`, `manuscripts:export`) so exporting keeps working even when the
 * Research Editor add-on is turned off or uninstalled (KEY-598).
 */
export function ResearchDocumentsReadOnlyList({
  previewBadgeKey = 'researchEditorDisabledPreviewNote',
  hideWhenEmpty = true,
  className = '',
}: ResearchDocumentsReadOnlyListProps) {
  const { t, lang, dir } = useThemeLanguage();
  const [manuscripts, setManuscripts] = useState<Manuscript[]>([]);
  const [docsByManuscript, setDocsByManuscript] = useState<Record<string, ManuscriptDocument[]>>({});
  const [selectedManuscript, setSelectedManuscript] = useState<Manuscript | null>(null);
  const [selectedDoc, setSelectedDoc] = useState<ManuscriptDocument | null>(null);
  const [loading, setLoading] = useState(
    () => typeof window !== 'undefined' && Boolean(window.electronAPI?.manuscripts),
  );
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    const api = window.electronAPI?.manuscripts;
    if (!api) return;
    void api
      .list(false)
      .then(async list => {
        if (!alive || !Array.isArray(list)) return;
        setManuscripts(list);
        const entries = await Promise.all(
          list.map(async m => [m, await api.documents(m.id, false).catch(() => [])] as const),
        );
        if (!alive) return;
        const map: Record<string, ManuscriptDocument[]> = {};
        let firstManuscript: Manuscript | null = null;
        let firstDoc: ManuscriptDocument | null = null;
        for (const [m, docs] of entries) {
          map[m.id] = docs;
          if (!firstDoc && docs.length > 0) {
            firstManuscript = m;
            firstDoc = docs[0];
          }
        }
        setDocsByManuscript(map);
        setSelectedManuscript(firstManuscript ?? list[0] ?? null);
        if (firstDoc) {
          const full = await api.document(firstDoc.id).catch(() => null);
          if (alive) setSelectedDoc(full ?? firstDoc);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const openReadOnly = (manuscript: Manuscript, doc: ManuscriptDocument) => {
    setSelectedManuscript(manuscript);
    const api = window.electronAPI?.manuscripts;
    if (!api) {
      setSelectedDoc(doc);
      return;
    }
    void api
      .document(doc.id)
      .then(full => setSelectedDoc(full ?? doc))
      .catch(() => setSelectedDoc(doc));
  };

  if (loading || (hideWhenEmpty && manuscripts.length === 0)) {
    return null;
  }

  if (manuscripts.length === 0) {
    return (
      <p className="text-sm leading-relaxed text-muted" dir={dir} data-research-readonly-empty>
        {t('researchEditorEmptyPreview')}
      </p>
    );
  }

  return (
    <div
      dir={dir}
      data-research-readonly-list
      className={`grid w-full gap-4 text-start md:grid-cols-[240px_1fr] ${className}`.trim()}
    >
      <div className="rounded-xl border border-subtle bg-surface p-3">
        <div className="mb-2 px-2 text-xs font-semibold text-muted">
          {t('researchEditorExistingManuscripts')}
        </div>
        <div className="flex flex-col gap-2">
          {manuscripts.map(m => (
            <div key={m.id} className="flex flex-col gap-1" data-readonly-manuscript={m.id}>
              <div className="px-2 text-start text-xs font-medium text-main">
                <bdi>{m.title}</bdi>
              </div>
              {(docsByManuscript[m.id] ?? []).map(doc => (
                <button
                  key={doc.id}
                  type="button"
                  data-readonly-document={doc.id}
                  onClick={() => openReadOnly(m, doc)}
                  className={`rounded-md px-2 py-1.5 text-start text-xs transition ${
                    selectedDoc?.id === doc.id
                      ? 'bg-primary/15 font-medium text-primary-text'
                      : 'text-muted hover:bg-canvas hover:text-main'
                  }`}
                >
                  <bdi>{doc.title}</bdi>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-subtle bg-surface p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-2">
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-main" dir="auto">
            {selectedDoc?.title ?? selectedManuscript?.title ?? ''}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <span className="rounded-full bg-canvas px-2.5 py-0.5 text-[11px] text-muted">
              {t(previewBadgeKey)}
            </span>
            {selectedManuscript && (
              <button
                type="button"
                data-research-readonly-export
                onClick={() => setExportOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-subtle bg-canvas px-2.5 py-1 text-xs font-medium text-main transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <Download className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t('researchExport')}</span>
              </button>
            )}
          </div>
        </div>
        {selectedDoc?.plain_text ? (
          <div
            dir="auto"
            data-research-readonly-preview
            className="whitespace-pre-wrap text-sm leading-relaxed text-main"
          >
            {selectedDoc.plain_text}
          </div>
        ) : (
          <p className="text-sm text-muted">{t('researchEditorEmptyPreview')}</p>
        )}
      </div>

      {exportOpen && selectedManuscript && (
        <ResearchExportModal
          language={lang}
          isOpen={exportOpen}
          onClose={() => setExportOpen(false)}
          manuscript={selectedManuscript}
          currentDocument={selectedDoc}
        />
      )}
    </div>
  );
}
