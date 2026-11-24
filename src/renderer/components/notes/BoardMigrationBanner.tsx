'use client';

import React, { useEffect, useState } from 'react';
import { LayoutGrid, X } from 'lucide-react';
import type { BoardMigrationResult, BoardMigrationStatus } from '../../../shared/board-migration';
import { requestOpenManuscriptDocument } from '../../../shared/manuscript-transfer';
import { useWorkspace } from '../context/WorkspaceContext';

export function BoardMigrationBanner() {
  const { researchEditorAvailable, dir, t } = useWorkspace();
  const [status, setStatus] = useState<BoardMigrationStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BoardMigrationResult | null>(null);
  const [error, setError] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!researchEditorAvailable) return;
    const api = window.electronAPI?.boards;
    if (!api?.migrationStatus) return;
    let alive = true;
    void api
      .migrationStatus()
      .then(s => {
        if (alive) setStatus(s);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [researchEditorAvailable]);

  if (!researchEditorAvailable || hidden) return null;
  if (!result && (!status || status.pendingCount === 0 || status.promptDismissed)) {
    return null;
  }

  const handleMigrate = async () => {
    if (busy) return;
    const api = window.electronAPI?.boards;
    if (!api?.migrateToCanvas) return;
    setBusy(true);
    setError(false);
    try {
      const res = await api.migrateToCanvas({
        manuscriptTitle: t('boardsMigrateManuscriptTitle'),
        untitledLabel: t('boardsUntitled'),
        dir,
      });
      setResult(res);
      setStatus(prev => (prev ? { ...prev, pendingCount: 0 } : prev));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const handleDismiss = async () => {
    setHidden(true);
    if (!result) {
      await window.electronAPI?.boards?.dismissMigration?.().catch(() => undefined);
    }
  };

  const allUnmapped = result ? result.migrated.flatMap(m => m.unmapped) : [];
  const firstDocId = result?.migrated[0]?.documentId;

  return (
    <div
      role="status"
      data-board-migration-banner
      dir={dir}
      className="fixed bottom-4 end-4 z-[90] w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-subtle bg-surface p-4 shadow-xl text-sm space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-main">
          <LayoutGrid className="size-4 text-primary shrink-0" aria-hidden="true" />
          <span>
            {result
              ? t('boardsMigrateDoneTitle', { count: result.migrated.length })
              : t('boardsMigratePromptTitle')}
          </span>
        </div>
        <button
          type="button"
          data-board-migration-dismiss
          onClick={() => void handleDismiss()}
          aria-label={t('boardsMigrateDismiss')}
          title={t('boardsMigrateDismiss')}
          className="rounded-lg p-1 text-muted hover:text-main hover:bg-canvas transition-colors"
        >
          <X className="size-4" />
        </button>
      </div>

      {!result ? (
        <>
          <p className="text-xs text-muted leading-relaxed">
            {t('boardsMigratePromptBody', { count: status?.pendingCount ?? 0 })}
          </p>
          {error && <p className="text-xs text-rose-500">{t('boardsMigrateError')}</p>}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              data-board-migration-start
              onClick={() => void handleMigrate()}
              disabled={busy}
              className="px-3 py-1.5 rounded-xl bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary/90 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {busy ? t('boardsMigrateRunning') : t('boardsMigrateAction')}
            </button>
            <button
              type="button"
              onClick={() => void handleDismiss()}
              disabled={busy}
              className="px-3 py-1.5 rounded-xl bg-canvas border border-subtle text-xs font-semibold text-muted hover:text-main transition-colors cursor-pointer"
            >
              {t('boardsMigrateLater')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="text-xs text-muted leading-relaxed">{t('boardsMigrateDoneSummary')}</p>
          {allUnmapped.length > 0 && (
            <div data-board-migration-unmapped className="rounded-xl bg-canvas border border-subtle p-2.5 space-y-1 max-h-32 overflow-y-auto">
              <div className="text-[11px] font-semibold text-main">
                {t('boardsMigrateUnmappedHeading', { count: allUnmapped.length })}
              </div>
              <ul className="text-[11px] text-muted list-disc ps-4 space-y-0.5">
                {allUnmapped.slice(0, 8).map((u, idx) => (
                  <li key={`${u.kind}-${idx}`}>{u.detail}</li>
                ))}
              </ul>
            </div>
          )}
          {firstDocId && (
            <div className="pt-1">
              <button
                type="button"
                data-board-migration-open
                onClick={() => {
                  requestOpenManuscriptDocument(firstDocId);
                  setHidden(true);
                }}
                className="px-3 py-1.5 rounded-xl bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary/90 transition-colors cursor-pointer"
              >
                {t('boardsMigrateOpenCanvas')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
