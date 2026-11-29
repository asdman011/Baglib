'use client';

import React, { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import type { Manuscript, ManuscriptDocument } from '../../../shared/manuscripts';
import { FeatureNotice } from '../features/FeatureNotice';
import { useWorkspace } from '../context/WorkspaceContext';

export function ResearchEditorUnavailable() {
  const { t, dir } = useWorkspace();
  const [manuscripts, setManuscripts] = useState<Manuscript[]>([]);
  const [docsByManuscript, setDocsByManuscript] = useState<Record<string, ManuscriptDocument[]>>({});
  const [selectedDoc, setSelectedDoc] = useState<ManuscriptDocument | null>(null);

  useEffect(() => {
    let alive = true;
    const api = window.electronAPI?.manuscripts;
    if (!api) return;
    void api.list(false).then(async list => {
      if (!alive || !Array.isArray(list)) return;
      setManuscripts(list);
      const entries = await Promise.all(
        list.map(async m => [m.id, await api.documents(m.id, false).catch(() => [])] as const)
      );
      if (!alive) return;
      const map: Record<string, ManuscriptDocument[]> = {};
      let firstDoc: ManuscriptDocument | null = null;
      for (const [id, docs] of entries) {
        map[id] = docs;
        if (!firstDoc && docs.length > 0) firstDoc = docs[0];
      }
      setDocsByManuscript(map);
      if (firstDoc) {
        const full = await api.document(firstDoc.id).catch(() => null);
        if (alive) setSelectedDoc(full ?? firstDoc);
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const openReadOnly = (doc: ManuscriptDocument) => {
    const api = window.electronAPI?.manuscripts;
    if (!api) {
      setSelectedDoc(doc);
      return;
    }
    void api.document(doc.id).then(full => setSelectedDoc(full ?? doc)).catch(() => setSelectedDoc(doc));
  };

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

      {manuscripts.length > 0 && (
        <div className="mx-auto grid w-full max-w-3xl gap-4 md:grid-cols-[240px_1fr]">
          <div className="rounded-xl border border-border-subtle bg-surface p-3">
            <div className="mb-2 px-2 text-xs font-semibold text-text-secondary">
              {t('researchEditorExistingManuscripts')}
            </div>
            <div className="flex flex-col gap-2">
              {manuscripts.map(m => (
                <div key={m.id} className="flex flex-col gap-1">
                  <div className="px-2 text-xs font-medium text-text-primary">{m.title}</div>
                  {(docsByManuscript[m.id] ?? []).map(doc => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => openReadOnly(doc)}
                      className={`rounded-md px-2 py-1.5 text-start text-xs transition ${
                        selectedDoc?.id === doc.id
                          ? 'bg-primary/10 font-medium text-primary'
                          : 'text-text-secondary hover:bg-surface-muted'
                      }`}
                    >
                      {doc.title}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border-subtle bg-surface p-4">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
              <span className="text-sm font-semibold text-text-primary">{selectedDoc?.title ?? ''}</span>
              <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-[11px] text-text-secondary">
                {t('researchEditorReadOnlyPreview')}
              </span>
            </div>
            {selectedDoc?.plain_text ? (
              <div dir="auto" className="whitespace-pre-wrap text-sm leading-relaxed text-text-primary">
                {selectedDoc.plain_text}
              </div>
            ) : (
              <p className="text-sm text-text-secondary">{t('researchEditorEmptyPreview')}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
