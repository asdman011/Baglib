'use client';
import React, { useEffect, useState } from 'react';
import { ChevronDown, Clock, Combine, FileDown, FileOutput, FilePlus2, FolderOpen, Lock, Save } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { Layer } from '../ui/Layer';
import { useOpenFiles } from './useOpenFiles';
import { lastOpened, recentlyOpened } from '../../../shared/recent-books';
const PdfWorkstationPanel = React.lazy(() => import('./PdfWorkstationPanel').then(m => ({ default: m.PdfWorkstationPanel })));

export interface ReaderFileMenuProps {
  currentBookId?: string;
  onSave?: () => void; saveDisabled?: boolean;
  onExportPdf?: () => void;
  onSaveAsOther: () => void;
  onCombine: () => void;
  onProtect: () => void;
}

/**
 * KEY-749: the top of the reader's Menu panel, as in Acrobat: the file section, then save and export.
 * Every entry opens something BagLib already has; all tools follow below it.
 */
export function ReaderFileMenu({ currentBookId, onSave, saveDisabled, onExportPdf, onSaveAsOther, onCombine, onProtect }: ReaderFileMenuProps) {
  const { t, books, openBookForReading, refreshBooks } = useWorkspace();
  const { openFiles, opening } = useOpenFiles();
  const [openedAt, setOpenedAt] = useState<ReadonlyMap<string, number>>(new Map());
  const [recentOpen, setRecentOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    let alive = true;
    void Promise.resolve(window.electronAPI?.reader?.getRecentActivity?.() ?? []).then(activity => { if (alive) setOpenedAt(lastOpened(activity)); }, () => {});
    return () => { alive = false; };
  }, []);
  const recent = recentlyOpened(books, openedAt, currentBookId);
  const row = 'flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-start text-xs text-text hover:bg-surface focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50';
  const heading = 'px-2 pb-1 pt-1 text-[11px] font-semibold text-text-muted';
  return (
    <div data-reader-file-menu className="space-y-1 border-b border-border pb-3">
      <div role="group" aria-label={t('readerFileSection')}>
        <div className={heading}>{t('readerFileSection')}</div>
        <button type="button" data-reader-open-files className={row} disabled={opening} onClick={() => { void openFiles(); }}>
          <FolderOpen size={15} className="shrink-0 text-text-muted" /><span className="flex-1">{t('readerOpenFiles')}</span><kbd className="text-[10px] text-text-muted" dir="ltr">Ctrl+O</kbd>
        </button>
        <button type="button" data-reader-recent aria-expanded={recentOpen} className={row} onClick={() => setRecentOpen(value => !value)}>
          <Clock size={15} className="shrink-0 text-text-muted" /><span className="flex-1">{t('readerRecentFiles')}</span>
          <ChevronDown size={14} className={`shrink-0 text-text-muted transition-transform motion-reduce:transition-none ${recentOpen ? 'rotate-180' : ''}`} />
        </button>
        {recentOpen && (
          <ul className="ms-7 space-y-0.5">
            {recent.length === 0 && <li className="px-2 py-1.5 text-xs text-text-muted">{t('readerNoRecentFiles')}</li>}
            {recent.map(book => (
              <li key={book.id}>
                <button type="button" data-reader-recent-book={book.id} className={`${row} py-1.5`} title={book.title} onClick={() => openBookForReading(book)}>
                  <span className="truncate" dir="auto">{book.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" data-reader-create className={row} onClick={() => setCreating(true)}>
          <FilePlus2 size={15} className="shrink-0 text-text-muted" /><span className="flex-1">{t('pdfNewBlank')}</span>
        </button>
        <button type="button" data-reader-combine className={row} onClick={onCombine}>
          <Combine size={15} className="shrink-0 text-text-muted" /><span className="flex-1">{t('readerCombineFiles')}</span>
        </button>
      </div>
      <div role="group" aria-label={t('readerSaveSection')} className="pt-1">
        <div className={heading}>{t('readerSaveSection')}</div>
        {onSave && (
          <button type="button" data-reader-menu-save className={row} disabled={saveDisabled} onClick={onSave}>
            <Save size={15} className="shrink-0 text-text-muted" /><span className="flex-1">{t('save')}</span><kbd className="text-[10px] text-text-muted" dir="ltr">Ctrl+S</kbd>
          </button>
        )}
        <button type="button" data-reader-save-as-other className={row} onClick={onSaveAsOther}>
          <FileOutput size={15} className="shrink-0 text-text-muted" /><span className="flex-1">{t('readerSaveAsOther')}</span>
        </button>
        {onExportPdf && (
          <button type="button" data-reader-export-pdf className={row} onClick={onExportPdf}>
            <FileDown size={15} className="shrink-0 text-text-muted" /><span className="flex-1">{t('exportPdfMenu')}</span>
          </button>
        )}
        <button type="button" data-reader-protect className={row} onClick={onProtect}>
          <Lock size={15} className="shrink-0 text-text-muted" /><span className="flex-1">{t('readerProtectPassword')}</span>
        </button>
      </div>
      {creating && (
        <React.Suspense fallback={null}>
          <Layer><PdfWorkstationPanel onClose={() => { setCreating(false); void refreshBooks(); }} /></Layer>
        </React.Suspense>
      )}
    </div>
  );
}
