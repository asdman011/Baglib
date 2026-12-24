'use client';

import { Layer } from '../ui/Layer';
import { importErrorKey, importDuplicateReasonKey } from '../../utils/import-errors';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { importResultCounts } from '../../../shared/import-batch';
import { IMPORT_FOLDER_TAGS_SETTING, summarizeFolderTags } from '../../../shared/folder-tags';
import { Modal } from '../ui/Modal';
import {
  UploadCloud,
  FileText,
  X,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Layers,
  Trash2,
  ArrowRight,
  ArrowLeft,
  FileCheck2,
  ShieldCheck,
  Copy,
  FolderPlus,
  Minimize2,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { findBooksOnline } from '../../utils/search-hub';
import { AddBooksTabs } from './AddBooksTabs';
import { resolveDroppedFilePath } from '../../utils/file-path-helper';
import { useImportStaging } from '../../hooks/useImportStaging';
import type { DigitalFileValidationResult } from '../../../shared/types/digital-file';
import {
  DuplicateDetectionResult,
  DuplicateResolutionAction,
  ImportProgressEvent,
  BatchImportSummary,
  DigitalFormat,
  DigitalImportResult
} from '../../types/library';

export interface StagedFileItem {
  id: string;
  name: string;
  path: string;
  size: number;
  format: DigitalFormat;
  folderRoot?: string;
}

interface ImportWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportComplete?: () => void;
  initialPaths?: string[];
  requestId?: number;
}

type WizardStep = 'select' | 'duplicates' | 'importing' | 'summary';

const importResultGroups = {
  imported: { label: 'metricImported', next: 'importImportedNext' },
  duplicates: { label: 'importDuplicates', next: 'importDuplicatesNext' },
  failures: { label: 'metricFailed', next: 'importFailuresNext' },
  cancelled: { label: 'importCancelled', next: 'importCancelledNext' },
} as const;
type ImportResultGroup = keyof typeof importResultGroups;
const importResultGroupKeys = Object.keys(importResultGroups) as ImportResultGroup[];

export const ImportWizardModal: React.FC<ImportWizardModalProps> = ({
  isOpen,
  onClose,
  onImportComplete,
  initialPaths,
  requestId = 0,
}) => {
  const { t, dir, lang, refreshBooks, refreshTags, setViewMode } = useWorkspace();
  const { showToast, dismissToast } = useToast();
  const completionToast = useRef<string | null>(null);
  const jobId = useRef<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [resultFilter, setResultFilter] = useState<ImportResultGroup>('imported');
  const [minimized, setMinimized] = useState(false);
  const minimizedRef = useRef(false);
  useEffect(() => {
    minimizedRef.current = minimized;
    if (!minimized && completionToast.current) {
      dismissToast(completionToast.current);
      completionToast.current = null;
    }
  }, [minimized, dismissToast]);
  const [previousRequest, setPreviousRequest] = useState(requestId);
  if (previousRequest !== requestId) {
    setPreviousRequest(requestId);
    setMinimized(false);
  }

  const [step, setStep] = useState<WizardStep>('select');
  const { files: stagedFiles, setFiles: setStagedFiles, discovering, discoveryErrors, addPaths, clear } = useImportStaging();
  const [visibleCount, setVisibleCount] = useState(100);
  const [operationError, setOperationError] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Batch Configuration
  const [batchCategory, setBatchCategory] = useState<string>('');
  const [batchReadingStatus, setBatchReadingStatus] = useState<
    'unread' | 'reading' | 'completed'
  >('unread');
  const [addFolderTags, setAddFolderTags] = useState<boolean>(true);
  const [categoriesList, setCategoriesList] = useState<
    { id: string; nameAr: string; nameEn: string }[]
  >([]);
  const folderTagPreview = useMemo(() => summarizeFolderTags(stagedFiles, 5), [stagedFiles]);

  const handleToggleFolderTags = (checked: boolean) => {
    setAddFolderTags(checked);
    void window.electronAPI?.settings?.set?.(IMPORT_FOLDER_TAGS_SETTING, checked).catch(() => {});
  };

  // Duplicate Resolution States
  const [isScanningDuplicates, setIsScanningDuplicates] = useState(false);
  const scanActive = useRef(false);
  const importActive = useRef(false);
  const [reviewFailures, setReviewFailures] = useState<{ fileName: string; errorCode?: string; error?: string }[]>([]);
  const [duplicateResults, setDuplicateResults] = useState<DuplicateDetectionResult[]>([]);
  const [fileActions, setFileActions] = useState<Record<string, DuplicateResolutionAction>>({});

  // Live Import Progress States
  const [progressEvent, setProgressEvent] = useState<ImportProgressEvent | null>(null);
  const [importSummary, setImportSummary] = useState<BatchImportSummary | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  useEffect(() => {
    if (isOpen && initialPaths?.length) void addPaths(initialPaths);
  }, [isOpen, initialPaths, addPaths]);

  // Load category options and remembered folder-tag preference on modal open
  useEffect(() => {
    if (isOpen && typeof window !== 'undefined' && window.electronAPI) {
      let alive = true;
      window.electronAPI.settings
        ?.get?.(IMPORT_FOLDER_TAGS_SETTING, true)
        .then((saved) => {
          if (alive && typeof saved === 'boolean') setAddFolderTags(saved);
        })
        .catch(() => {});
      window.electronAPI
        .getCategoryTree()
        .then((tree) => {
          if (alive && Array.isArray(tree)) {
            const flat: { id: string; nameAr: string; nameEn: string }[] = [];
            const walk = (nodes: import('../../../shared/types/category').CategoryNode[]) => {
              for (const n of nodes) {
                flat.push({ id: n.id, nameAr: n.nameAr, nameEn: n.nameEn });
                if (n.children && n.children.length > 0) walk(n.children);
              }
            };
            walk(tree);
            setCategoriesList(flat);
          }
        })
        .catch(console.error);
      return () => { alive = false; };
    }
  }, [isOpen]);

  // Reset states when closed
  const handleModalClose = () => {
    if (isImporting || isScanningDuplicates || scanActive.current || importActive.current) return;
    if (completionToast.current) dismissToast(completionToast.current);
    completionToast.current = null;
    setStep('select');
    setCancelling(false);
    clear();
    setOperationError(false);
    setVisibleCount(100);
    setDuplicateResults([]);
    setReviewFailures([]);
    setFileActions({});
    setProgressEvent(null);
    setImportSummary(null);
    setIsImporting(false);
    onClose();
  };

  const dialogRef = React.useRef<HTMLDivElement>(null);

  if (!isOpen) return null;
  if (minimized) {
    const item = <button type="button" data-import-resume onClick={() => setMinimized(false)} className="max-w-52 truncate rounded px-2 py-1 text-start text-xs text-main hover:bg-canvas" title={t(importSummary ? 'importBackgroundFinished' : 'importBackgroundHint')}>
      <span className="font-semibold">{t('importResume')}</span>
      <span role="status" className="ms-2">{importSummary ? t('importBackgroundFinished') : progressEvent ? progressEvent.progressPercentage + '%' : t('importBackgroundHint')}</span>
    </button>;
    const slot = document.getElementById('import-status-slot');
    return slot ? createPortal(item, slot) : <div className="fixed bottom-4 end-4 z-40 max-w-[calc(100vw-2rem)] rounded-xl border border-subtle bg-surface p-2 shadow-xl">{item}</div>;
  }

  const formatBytes = (bytes: number): string => {
    if (!bytes || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const value = bytes / Math.pow(1024, idx);
    return `${value.toFixed(1)} ${units[idx]}`;
  };

  // Native File Picker trigger
  const handleBrowseFiles = async () => {
    if (discovering) return;
    const api = (window).electronAPI;
    if (api?.openFilesDialog) {
      const selectedPaths: string[] = await api.openFilesDialog();
      if (Array.isArray(selectedPaths) && selectedPaths.length > 0) {
        const items = selectedPaths.map((p) => {
          const name = p.split(/[/\\]/).pop() || p;
          return { name, path: p };
        });
        await addPaths(items.map(item => item.path));
      }
    } else if (api?.openFileDialog) {
      const singlePath: string | null = await api.openFileDialog();
      if (singlePath) {
        await addPaths([singlePath]);
      }
    } else {
      fileInputRef.current?.click();
    }
  };

  // HTML fallback input
  const handleFallbackInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const items: { name: string; path: string; size?: number }[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const resolvedPath = await resolveDroppedFilePath(f);
      items.push({
        name: f.name,
        path: resolvedPath,
        size: f.size
      });
    }
    await addPaths(items.map(item => item.path));
  };

  // Drag and Drop handlers inside modal drop zone
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isImporting || isScanningDuplicates || discovering) return;
    setIsDragOver(false);
    const files = e.dataTransfer.files;
    if (!files || files.length === 0) return;
    const items: { name: string; path: string; size?: number }[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const resolvedPath = await resolveDroppedFilePath(f);
      items.push({
        name: f.name,
        path: resolvedPath,
        size: f.size
      });
    }
    await addPaths(items.map(item => item.path));
  };

  const handleRemoveStaged = (id: string) => {
    setStagedFiles((prev) => prev.filter((s) => s.id !== id));
  };

  // Proceed to Step 2: Check Duplicates
  const handleScanDuplicates = async () => {
    if (stagedFiles.length === 0 || discovering || scanActive.current || importActive.current) return;
    scanActive.current = true;
    setIsScanningDuplicates(true);
    setOperationError(false);
    setStep('duplicates');
    setVisibleCount(100);

    try {
      const api = (window).electronAPI;
      if (api?.checkDigitalDuplicates && api?.validateDigitalFiles) {
        const validation: { results: DigitalFileValidationResult[] } = await api.validateDigitalFiles(stagedFiles.map(file => file.path));
        const stagedPaths = new Set(stagedFiles.map(file => file.path));
        if (validation.results.length !== stagedFiles.length || new Set(validation.results.map(file => file.filePath)).size !== stagedPaths.size || validation.results.some(file => !file.filePath || !stagedPaths.has(file.filePath))) throw new Error('Incomplete file validation');
        const invalid = validation.results.filter(file => !file.isValid);
        setReviewFailures(invalid);
        const validPaths = new Set(validation.results.filter(file => file.isValid).map(file => file.filePath));
        const inputs = stagedFiles.filter(file => validPaths.has(file.path)).map((s) => ({
          filePath: s.path
        }));
        const results: DuplicateDetectionResult[] = await api.checkDigitalDuplicates(inputs);
        if (results.length !== inputs.length || new Set(results.map(result => result.filePath)).size !== validPaths.size || results.some(result => !validPaths.has(result.filePath))) throw new Error('Incomplete duplicate review');
        const failures = [...invalid, ...results.filter(result => result.error)];
        setReviewFailures(failures);
        setDuplicateResults(results);

        // Pre-fill default actions
        const initialActions: Record<string, DuplicateResolutionAction> = {};
        for (const res of results) {
          if (res.matchType !== 'none') {
            const suggested: DuplicateResolutionAction =
              res.matchType === 'exact_file'
                ? 'skip'
                : res.matchType === 'same_edition'
                ? 'add_new_edition'
                : 'import_anyway';
            initialActions[res.filePath] = suggested;
          }
        }
        setFileActions(initialActions);
        if (!failures.length && !discoveryErrors && results.every(result => result.matchType === 'none')) {
          await startImport(results, initialActions);
        }
      } else {
        throw new Error('Import validation unavailable');
      }
    } catch (err) {
      console.error('[ImportWizard] Failed to check duplicates:', err);
      setOperationError(true);
      setDuplicateResults([]);
    } finally {
      scanActive.current = false;
      setIsScanningDuplicates(false);
    }
  };

  // Step 3: Trigger batch import backend
  const startImport = async (review: DuplicateDetectionResult[], actions: Record<string, DuplicateResolutionAction>) => {
    if (stagedFiles.length === 0 || importActive.current) return;
    importActive.current = true;
    setIsImporting(true);
    setCancelling(false);
    setOperationError(false);
    setProgressEvent(null);
    jobId.current = crypto.randomUUID();
    setStep('importing');
    setVisibleCount(100);

    // Subscribe to streaming progress
    const api = (window).electronAPI;
    let unsubscribeProgress: (() => void) | undefined;
    try {
      if (api?.onDigitalImportProgress) {
        unsubscribeProgress = api.onDigitalImportProgress((progress: ImportProgressEvent) => {
          if (!progress.jobId || progress.jobId === jobId.current) setProgressEvent(progress);
        });
      }
      const optionsList = stagedFiles.map((s) => ({
        filePath: s.path,
        folderRoot: s.folderRoot,
        addFolderTags,
        targetFormat: s.format,
        primaryCategoryId: batchCategory || undefined,
        readingStatus: batchReadingStatus,
        duplicateAction: actions[s.path] || 'skip',
        skipExactDuplicatesOnly: !actions[s.path],
        existingWorkId: review.find((d) => d.filePath === s.path)
          ?.existingWork?.id
      }));

      const summary: BatchImportSummary = await api.importDigitalFiles(optionsList, jobId.current || undefined);
      setImportSummary(summary);
      setStep('summary');
      setResultFilter('imported');
      if (minimizedRef.current) {
        completionToast.current = showToast({ message: t('importBackgroundFinished'), action: { label: t('importReviewResults'), onClick: () => setMinimized(false) } });
      }

      // A failed refresh must never send a completed batch back to the import action.
      try {
        await refreshBooks();
        await refreshTags();
        onImportComplete?.();
      } catch {
        showToast({ message: t('importRefreshFailed'), type: 'warning' });
      }
    } catch (err) {
      console.error('[ImportWizard] Batch import failed:', err);
      setOperationError(true);
      setStep('duplicates');
    } finally {
      if (unsubscribeProgress) {
        unsubscribeProgress();
      }
      setIsImporting(false);
      importActive.current = false;
      jobId.current = null;
      setCancelling(false);
    }
  };

  const cancelImport = async () => {
    if (!jobId.current || cancelling) return;
    setCancelling(true);
    try {
      await window.electronAPI.cancelDigitalImport(jobId.current);
    } catch {
      setCancelling(false);
      showToast({ message: t('importCancelFailed'), type: 'danger' });
    }
  };

  const retryResults = () => {
    const retryPaths = new Set(importSummary?.results.filter(result => !result.success || result.cancelled).map(result => result.filePath));
    setStagedFiles(files => files.filter(file => retryPaths.has(file.path)));
    setImportSummary(null);
    setProgressEvent(null);
    setOperationError(false);
    setDuplicateResults([]);
    setFileActions({});
    setStep('select');
  };

  const counts = importResultCounts(importSummary?.results || []);
  const filteredResults = importSummary?.results.filter(result => {
    switch (resultFilter) {
      case 'imported': return result.success && !result.skipped;
      case 'duplicates': return result.skipped && !result.cancelled;
      case 'cancelled': return result.cancelled;
      case 'failures': return !result.success;
    }
  }) || [];

  const handleStartImport = () => {
    if (!operationError) return startImport(duplicateResults, fileActions);
  };

  const conflictedResults = duplicateResults.filter((d) => d.matchType !== 'none');
  const BackArrow = dir === 'rtl' ? ArrowRight : ArrowLeft;
  const ForwardArrow = dir === 'rtl' ? ArrowLeft : ArrowRight;

  return (
    <Layer><div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 font-sans">
      <Modal open={isOpen && !minimized} onClose={() => {
    if (isImporting || isScanningDuplicates || scanActive.current || importActive.current) setMinimized(true);
    else handleModalClose();
  }} asChild focusRef={dialogRef} label={t('importWizardTitle')}><div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('importWizardTitle')}
        tabIndex={-1}
        dir={dir}
        className="w-full max-w-4xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[92dvh] bg-surface border border-subtle rounded-3xl shadow-2xl overflow-hidden flex flex-col text-main animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <div className="px-3 sm:px-6 py-4 bg-canvas/80 border-b border-subtle flex items-center justify-between gap-2 shrink-0">
          <div className="flex min-w-0 items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-pale-sky-500/10 border border-pale-sky-500/20 flex items-center justify-center text-pale-sky-500">
              <UploadCloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-base text-main">{t('importWizardTitle')}</h2>
              <p className="text-xs text-muted">{t('importWizardSubtitle')}</p>
            </div>
          </div>

          <button type="button" data-import-minimize onClick={() => setMinimized(true)} title={t('importMinimize')} aria-label={t('importMinimize')} className="ms-auto p-2 rounded-xl text-muted hover:text-main hover:bg-canvas"><Minimize2 className="w-5 h-5" /></button>
          <button
            onClick={() => { if (isImporting || isScanningDuplicates) setMinimized(true); else handleModalClose(); }}
            className="p-2 rounded-xl text-muted hover:text-main hover:bg-canvas transition-colors disabled:opacity-40 cursor-pointer"
            title={t(isImporting || isScanningDuplicates ? 'importMinimize' : 'closeImportWizard')}
            aria-label={t(isImporting || isScanningDuplicates ? 'importMinimize' : 'closeImportWizard')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {(isImporting || isScanningDuplicates) && <p role="status" className="px-3 sm:px-6 py-2 text-xs leading-relaxed text-muted border-b border-subtle">{t(isImporting ? cancelling ? 'importCancelPending' : 'importCancelHint' : 'importBackgroundHint')}</p>}
        {step === 'select' && stagedFiles.length === 0 && !isImporting && !isScanningDuplicates && (
          <div className="shrink-0 border-b border-subtle px-3 py-3 sm:px-6"><AddBooksTabs here="computer" onOther={() => { handleModalClose(); findBooksOnline(); }} /></div>
        )}
        {/* Stepper Navigation Indicator */}
        <div className="px-3 sm:px-6 py-3 bg-canvas/50 border-b border-subtle grid grid-cols-3 gap-2 text-xs leading-relaxed font-semibold shrink-0 [&>span]:hidden [&>div]:min-w-0 [&>div]:flex-wrap [&>div>span:first-child]:shrink-0">
          <div className="flex items-center gap-2">
            <span
              className={`flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${
                step === 'select'
                  ? 'bg-pale-sky-500 text-white shadow-md'
                  : 'bg-pale-sky-500/20 text-pale-sky-500'
              }`}
            >
              1
            </span>
            <span className={step === 'select' ? 'text-pale-sky-500 font-bold' : 'text-muted'}>
              {t('stepSelectFiles')}
            </span>
          </div>

          <span className="text-muted/40">• • •</span>

          <div className="flex items-center gap-2">
            <span
              className={`flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${
                step === 'duplicates'
                  ? 'bg-pale-sky-500 text-white shadow-md'
                  : step === 'importing' || step === 'summary'
                  ? 'bg-emerald-500/20 text-emerald-500'
                  : 'bg-canvas text-muted border border-subtle'
              }`}
            >
              2
            </span>
            <span className={step === 'duplicates' ? 'text-pale-sky-500 font-bold' : 'text-muted'}>
              {t('stepReviewDuplicates')}
            </span>
          </div>

          <span className="text-muted/40">• • •</span>

          <div className="flex items-center gap-2">
            <span
              className={`flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${
                step === 'importing' || step === 'summary'
                  ? 'bg-pale-sky-500 text-white shadow-md'
                  : 'bg-canvas text-muted border border-subtle'
              }`}
            >
              3
            </span>
            <span
              className={
                step === 'importing' || step === 'summary'
                  ? 'text-pale-sky-500 font-bold'
                  : 'text-muted'
              }
            >
              {t('stepImporting')}
            </span>
          </div>
        </div>

        {/* Step Contents */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-6 space-y-6">
          {/* ========================================================================= */}
          {/* STEP 1: FILE SELECTION & STAGING                                          */}
          {/* ========================================================================= */}
          {step === 'select' && (
            <div className="space-y-6">
              {/* Drag & Drop Target Zone */}
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`p-8 border-2 border-dashed rounded-3xl text-center flex flex-col items-center justify-center transition-all cursor-pointer ${
                  isDragOver
                    ? 'border-pale-sky-500 bg-pale-sky-500/10 scale-[0.99]'
                    : 'border-subtle bg-canvas/40 hover:bg-canvas/70'
                }`}
                onClick={handleBrowseFiles}
              >
                <input
                  type="file"
                  multiple
                  ref={fileInputRef}
                  onChange={handleFallbackInputChange}
                  accept=".fb2,.cbz,.pdf,.epub,.mobi,.prc,.azw3,.azw,.txt,.html,.htm,.xhtml,.docx"
                  className="hidden"
                />

                <div className="w-16 h-16 rounded-2xl bg-pale-sky-500/10 border border-pale-sky-500/20 flex items-center justify-center text-pale-sky-500 mb-3 shadow-inner">
                  <UploadCloud className="w-8 h-8 animate-pulse" />
                </div>

                <h3 className="font-bold text-base text-main mb-1">{t('dragDropWizardTitle')}</h3>
                <p className="text-xs text-muted mb-4">{t('dragDropWizardSubtitle')}</p>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    disabled={discovering}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleBrowseFiles();
                    }}
                    className="px-5 py-2.5 rounded-2xl bg-pale-sky-500 text-white text-xs font-bold hover:bg-pale-sky-600 shadow-md shadow-pale-sky-500/20 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <FileText className="w-4 h-4" />
                    <span>{t('browseFilesBtn')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={discovering}
                    onClick={async (event) => {
                      event.stopPropagation();
                      try {
                        const folder = await window.electronAPI?.openDirectoryDialog?.();
                        if (folder) await addPaths([folder]);
                      } catch {
                        setOperationError(true);
                      }
                    }}
                    className="px-5 py-2.5 rounded-2xl bg-surface border border-pale-sky-500/40 text-pale-sky-600 dark:text-pale-sky-400 text-xs font-bold hover:bg-pale-sky-500/10 shadow-sm transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <FolderPlus className="w-4 h-4" />
                    <span>{t('browseImportFolder')}</span>
                  </button>
                </div>
                <p className="mt-3 text-xs text-muted">{t('bulkImportResourceNote')}</p>
                {stagedFiles.length === 0 && <p className="mt-4 border-t border-subtle pt-4 text-xs leading-relaxed text-muted">{t('demoBooksAsk')} <button type="button" data-import-demo-books disabled={discovering} onClick={() => window.dispatchEvent(new Event('baglib:add-demo-books'))} className="rounded font-semibold text-primary-text underline underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50">{t('demoBooksAdd')}</button></p>}
                {discovering && <p role="status" className="mt-2 text-sm">{t('discoveringImportFiles')}</p>}
                {discoveryErrors > 0 && <p role="alert" className="mt-2 text-sm text-red-500">{t('importDiscoveryErrors', { count: discoveryErrors })}</p>}
              </div>

              {/* Staged Items List */}
              {stagedFiles.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs font-bold text-main">
                    <span className="flex items-center gap-2">
                      <FileCheck2 className="w-4 h-4 text-emerald-500" />
                      <span>{t('stagedFilesHeading', { count: stagedFiles.length })}</span>
                    </span>

                    <button
                      onClick={clear}
                      className="text-red-500 hover:text-red-600 transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t('clearAllStaged')}</span>
                    </button>
                  </div>

                  <div className="max-h-52 overflow-y-auto space-y-2 pe-1">
                    {stagedFiles.slice(0, visibleCount).map((file) => (
                      <div
                        key={file.id}
                        className="px-4 py-2.5 rounded-2xl bg-canvas border border-subtle flex items-center justify-between text-xs hover:border-pale-sky-500/30 transition-all"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-xl bg-pale-sky-500/10 text-pale-sky-500 flex items-center justify-center font-bold text-[10px] shrink-0">
                            {file.format}
                          </div>
                          <div className="min-w-0">
                            <span className="font-bold text-main truncate block">{file.name}</span>
                            <span className="text-[10px] text-muted font-mono">
                              {formatBytes(file.size)} • {file.path}
                            </span>
                          </div>
                        </div>

                        <button
                          onClick={() => handleRemoveStaged(file.id)}
                          className="p-1.5 rounded-lg text-muted hover:text-red-500 hover:bg-surface transition-colors cursor-pointer"
                          aria-label={t('removeImportFile')} title={t('removeImportFile')}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Batch Options Accordion / Fields */}
                  <div className="p-4 rounded-2xl bg-canvas/60 border border-subtle space-y-3">
                    <h4 className="text-xs font-bold text-main flex items-center gap-2">
                      <Layers className="w-4 h-4 text-pale-sky-500" />
                      <span>{t('batchOptionsTitle')}</span>
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-[11px] text-muted mb-1 font-medium">
                          {t('batchCategoryLabel')}
                        </label>
                        <select
                          value={batchCategory}
                          onChange={(e) => setBatchCategory(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-surface border border-subtle text-main outline-none focus:border-pale-sky-500 cursor-pointer font-sans text-xs"
                        >
                          <option value="">{t('noDefaultImportCategory')}</option>
                          {categoriesList.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {lang === 'ar' ? cat.nameAr : cat.nameEn}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] text-muted mb-1 font-medium">
                          {t('batchReadingStatusLabel')}
                        </label>
                        <select
                          value={batchReadingStatus}
                          onChange={(e) =>
                            setBatchReadingStatus(
                              e.target.value as 'unread' | 'reading' | 'completed'
                            )
                          }
                          className="w-full px-3 py-2 rounded-xl bg-surface border border-subtle text-main outline-none focus:border-pale-sky-500 cursor-pointer font-sans text-xs"
                        >
                          <option value="unread">{t('statusUnread')}</option>
                          <option value="reading">{t('statusReading')}</option>
                          <option value="completed">{t('statusCompleted')}</option>
                        </select>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-subtle/60 space-y-1.5">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-main cursor-pointer select-none">
                        <input
                          type="checkbox"
                          data-import-folder-tags
                          checked={addFolderTags}
                          onChange={(e) => handleToggleFolderTags(e.target.checked)}
                          className="size-4 rounded border-subtle accent-pale-sky-500 cursor-pointer"
                        />
                        <span>{t('importAddFolderTags')}</span>
                      </label>
                      {addFolderTags && folderTagPreview.shown.length > 0 && (
                        <p
                          data-import-folder-tags-preview
                          className="text-[11px] leading-relaxed text-muted flex flex-wrap items-center gap-1"
                        >
                          <span className="font-semibold text-main/80">
                            {t('importFolderTagsPreviewLabel')}
                          </span>
                          {folderTagPreview.shown.map((tagName, idx) => (
                            <React.Fragment key={`${tagName}-${idx}`}>
                              {idx > 0 && (
                                <span aria-hidden="true" className="opacity-60">
                                  ·
                                </span>
                              )}
                              <bdi dir="auto" className="text-main">
                                {tagName}
                              </bdi>
                            </React.Fragment>
                          ))}
                          {folderTagPreview.extraCount > 0 && (
                            <>
                              <span aria-hidden="true" className="opacity-60">
                                ·
                              </span>
                              <span>
                                {t('importFolderTagsMore', { count: folderTagPreview.extraCount })}
                              </span>
                            </>
                          )}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ========================================================================= */}
          {/* STEP 2: DUPLICATE DETECTION & CONFLICT REVIEW                             */}
          {/* ========================================================================= */}
          {step === 'duplicates' && (
            <div className="space-y-6">
              {reviewFailures.length > 0 && <div role="alert" className="p-4 rounded-xl border border-red-500/30 text-red-500 space-y-2">
                <p>{t('importReviewFailures', { count: reviewFailures.length })}</p>
                {reviewFailures.slice(0, visibleCount).map((file, index) => <p key={index} className="text-sm break-words" dir="auto"><bdi>{file.fileName}</bdi> — {t(importErrorKey(file.errorCode || file.error))}</p>)}
              </div>}
              {isScanningDuplicates ? (
                <div className="p-12 text-center flex flex-col items-center justify-center space-y-4" role="status">
                  <RefreshCw className="w-10 h-10 text-pale-sky-500 animate-spin" />
                  <p className="text-sm font-bold text-main">
                    {t('scanningDuplicatesProgress')}
                  </p>
                </div>
              ) : conflictedResults.length === 0 && !reviewFailures.length && !operationError ? (
                <div className="p-8 rounded-3xl bg-emerald-500/10 border border-emerald-500/20 text-center flex flex-col items-center justify-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 text-emerald-500 flex items-center justify-center">
                    <ShieldCheck className="w-8 h-8" />
                  </div>
                  <h3 className="font-bold text-base text-main">{t('noDuplicatesHeading')}</h3>
                  <p className="text-xs text-muted max-w-md">{t('noDuplicatesDesc')}</p>
                </div>
              ) : conflictedResults.length > 0 ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center gap-3">
                    <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
                    <p className="text-xs font-semibold text-main">
                      {t('importDuplicatesReviewDesc')}
                    </p>
                  </div>

                  <div className="space-y-4 max-h-[50vh] overflow-y-auto pe-1">
                    {conflictedResults.slice(0, visibleCount).map((dup) => {
                      const incomingPath = dup.filePath;
                      const defaultAction: DuplicateResolutionAction =
                        dup.matchType === 'exact_file'
                          ? 'skip'
                          : dup.matchType === 'same_edition'
                          ? 'add_new_edition'
                          : 'import_anyway';
                      const currentAction = fileActions[incomingPath] || defaultAction;

                      return (
                        <div
                          key={incomingPath}
                          className="p-5 rounded-3xl bg-canvas border border-subtle space-y-4"
                        >
                          {/* Match Header Badge */}
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                  dup.matchType === 'exact_file'
                                    ? 'bg-red-500/10 text-red-600 border border-red-500/20'
                                    : dup.matchType === 'same_edition'
                                    ? 'bg-amber-500/10 text-amber-600 border border-amber-500/20'
                                    : 'bg-pale-sky-500/10 text-pale-sky-600 border border-pale-sky-500/20'
                                }`}
                              >
                                {dup.matchType === 'exact_file'
                                  ? t('matchExactHash')
                                  : dup.matchType === 'same_edition'
                                  ? t('matchIsbn')
                                  : t('matchMetadata')}
                              </span>

                              <span className="text-[11px] font-mono text-muted">
                                {t('importMatchPercent', { percent: Math.round(dup.confidence * 100) })}
                              </span>
                            </div>

                            <span className="text-xs text-muted font-medium">{t(importDuplicateReasonKey(dup))}</span>
                          </div>

                          {/* Side-by-Side Comparison */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                            {/* Existing Book Card */}
                            <div className="p-3.5 rounded-2xl bg-surface border border-subtle space-y-2">
                              <span className="text-[11px] font-bold text-pale-sky-500 block">
                                {t(dup.batchDuplicateOf ? 'importBatchFile' : 'existingBookDetails')}
                              </span>
                              <div className="space-y-1">
                                <h5 className="font-bold text-main line-clamp-1">
                                  {dup.batchDuplicateOf?.fileName || dup.existingWork?.title || t('unknownImportTitle')}
                                </h5>
                                <p className="text-[11px] text-muted">
                                  {dup.existingWork?.author || t('noAuthor')}
                                </p>
                                {dup.existingWork?.isbn && (
                                  <p className="text-[10px] text-muted font-mono">
                                    ISBN: {dup.existingWork.isbn}
                                  </p>
                                )}
                                <p className="text-[10px] text-muted/70 truncate font-mono">
                                  {dup.batchDuplicateOf?.filePath || dup.existingWork?.filePath || t('noLinkedImportFile')}
                                </p>
                              </div>
                            </div>

                            {/* Incoming File Card */}
                            <div className="p-3.5 rounded-2xl bg-surface border border-subtle space-y-2">
                              <span className="text-[11px] font-bold text-emerald-500 block">
                                {t('incomingFileDetails')}
                              </span>
                              <div className="space-y-1">
                                <h5 className="font-bold text-main line-clamp-1">
                                  {dup.fileName}
                                </h5>
                                <p className="text-[11px] text-muted">
                                  {formatBytes(dup.fileSizeBytes || 0)}
                                </p>
                                <p className="text-[10px] text-muted/70 truncate font-mono">
                                  {dup.filePath}
                                </p>
                              </div>
                            </div>
                          </div>

                          {/* Resolution Choice Selectors */}
                          <div className="space-y-2 pt-2 border-t border-subtle/50">
                            <span className="text-[11px] font-bold text-main block">
                              {t('resolutionChoiceTitle')}
                            </span>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                              {/* Skip Action */}
                              <label
                                className={`p-2.5 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-all ${
                                  currentAction === 'skip'
                                    ? 'bg-pale-sky-500/10 border-pale-sky-500 text-main'
                                    : 'bg-surface border-subtle hover:bg-surface/80 text-muted'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`action-${incomingPath}`}
                                  value="skip"
                                  checked={currentAction === 'skip'}
                                  onChange={() =>
                                    setFileActions((prev) => ({ ...prev, [incomingPath]: 'skip' }))
                                  }
                                  className="mt-0.5 text-pale-sky-500 cursor-pointer"
                                />
                                <div>
                                  <span className="font-bold text-xs text-main block">
                                    {t('actionSkip')}
                                  </span>
                                  <span className="text-[10px] text-muted leading-tight block">
                                    {t('actionSkipDesc')}
                                  </span>
                                </div>
                              </label>

                              {!dup.batchDuplicateOf && <>
                              {/* Add as New Edition Action */}
                              <label
                                className={`p-2.5 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-all ${
                                  currentAction === 'add_new_edition'
                                    ? 'bg-pale-sky-500/10 border-pale-sky-500 text-main'
                                    : 'bg-surface border-subtle hover:bg-surface/80 text-muted'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`action-${incomingPath}`}
                                  value="add_new_edition"
                                  checked={currentAction === 'add_new_edition'}
                                  onChange={() =>
                                    setFileActions((prev) => ({
                                      ...prev,
                                      [incomingPath]: 'add_new_edition'
                                    }))
                                  }
                                  className="mt-0.5 text-pale-sky-500 cursor-pointer"
                                />
                                <div>
                                  <span className="font-bold text-xs text-main block">
                                    {t('actionAddNewEdition')}
                                  </span>
                                  <span className="text-[10px] text-muted leading-tight block">
                                    {t('actionAddNewEditionDesc')}
                                  </span>
                                </div>
                              </label>

                              {/* Replace Action */}
                              <label
                                className={`p-2.5 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-all ${
                                  currentAction === 'replace'
                                    ? 'bg-pale-sky-500/10 border-pale-sky-500 text-main'
                                    : 'bg-surface border-subtle hover:bg-surface/80 text-muted'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`action-${incomingPath}`}
                                  value="replace"
                                  checked={currentAction === 'replace'}
                                  onChange={() =>
                                    setFileActions((prev) => ({
                                      ...prev,
                                      [incomingPath]: 'replace'
                                    }))
                                  }
                                  className="mt-0.5 text-pale-sky-500 cursor-pointer"
                                />
                                <div>
                                  <span className="font-bold text-xs text-main block">
                                    {t('actionReplace')}
                                  </span>
                                  <span className="text-[10px] text-muted leading-tight block">
                                    {t('actionReplaceDesc')}
                                  </span>
                                </div>
                              </label>

                              {/* Import Anyway Action */}
                              <label
                                className={`p-2.5 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-all ${
                                  currentAction === 'import_anyway'
                                    ? 'bg-pale-sky-500/10 border-pale-sky-500 text-main'
                                    : 'bg-surface border-subtle hover:bg-surface/80 text-muted'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`action-${incomingPath}`}
                                  value="import_anyway"
                                  checked={currentAction === 'import_anyway'}
                                  onChange={() =>
                                    setFileActions((prev) => ({
                                      ...prev,
                                      [incomingPath]: 'import_anyway'
                                    }))
                                  }
                                  className="mt-0.5 text-pale-sky-500 cursor-pointer"
                                />
                                <div>
                                  <span className="font-bold text-xs text-main block">
                                    {t('actionImportAnyway')}
                                  </span>
                                  <span className="text-[10px] text-muted leading-tight block">
                                    {t('actionImportAnywayDesc')}
                                  </span>
                                </div>
                              </label>
                              </>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* ========================================================================= */}
          {/* STEP 3A: STREAMING IMPORT PROGRESS                                        */}
          {/* ========================================================================= */}
          {step === 'importing' && (
            <div className="p-8 space-y-6 text-center">
              <div className="w-16 h-16 rounded-3xl bg-pale-sky-500/10 border border-pale-sky-500/20 text-pale-sky-500 flex items-center justify-center mx-auto shadow-inner">
                <RefreshCw className="w-8 h-8 animate-spin" />
              </div>

              <div>
                <h3 className="font-bold text-base text-main">{t('importingLiveHeading')}</h3>
                <p className="text-xs text-muted mt-1">
                  {progressEvent
                    ? t('importProgressLabel', {
                        current: progressEvent.currentFileIndex,
                        total: progressEvent.totalFiles,
                        file: progressEvent.currentFilename
                      })
                    : t('startingBulkImport')}
                </p>
              </div>

              {/* Progress Bar */}
              <div className="w-full max-w-md mx-auto space-y-2">
                <div className="h-2.5 w-full bg-canvas border border-subtle rounded-full overflow-hidden p-0.5" role="progressbar" aria-label={t('importingLiveHeading')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressEvent?.progressPercentage || 0}>
                  <div
                    className="h-full bg-gradient-to-r from-pale-sky-500 to-emerald-500 rounded-full transition-all duration-300"
                    style={{ width: `${progressEvent?.progressPercentage || 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-muted font-mono">
                  <span>{progressEvent?.progressPercentage || 0}%</span>
                  <span>
                    {progressEvent
                      ? progressEvent.status === 'validating'
                        ? t('phaseValidating')
                        : progressEvent.status === 'extracting'
                        ? t('phaseExtracting')
                        : progressEvent.status === 'saving'
                        ? t('phaseSaving')
                        : progressEvent.status === 'completed' ? t('metricImported') : progressEvent.status === 'skipped' ? t('metricSkipped') : progressEvent.status === 'failed' ? t('metricFailed') : t('scanningDuplicatesProgress')
                      : ''}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* STEP 3B: BATCH IMPORT FINAL SUMMARY REPORT                                */}
          {/* ========================================================================= */}
          {step === 'summary' && importSummary && (
            <div className="space-y-6">
              <div className="p-6 rounded-3xl bg-canvas border border-subtle space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 flex items-center justify-center">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-main">
                      {t(counts.cancelled > 0 ? 'importStoppedHeading' : counts.failures > 0 ? 'importIssuesHeading' : 'importCompletedHeading')}
                    </h3>
                    <p className="text-xs text-muted">{t(counts.cancelled > 0 ? 'importStoppedSummary' : 'importCompletedSummary')} · {t('metricTotal')}: {importSummary.totalFiles.toLocaleString(lang)}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-import-summary>
                  {importResultGroupKeys.map(kind => (
                    <button
                      key={kind}
                      type="button"
                      data-import-result={kind}
                      aria-pressed={resultFilter === kind}
                      onClick={() => { setResultFilter(kind); setVisibleCount(100); }}
                      className={'rounded-xl border p-3 text-start ' + (resultFilter === kind ? 'border-primary bg-primary/10' : 'border-subtle bg-surface')}
                    >
                      <span className="block text-xs text-muted">{t(importResultGroups[kind].label)}</span>
                      <span className="block text-lg font-semibold" data-import-count={kind}>{counts[kind].toLocaleString(lang)}</span>
                    </button>
                  ))}
                </div>
                <p className="text-sm text-muted leading-relaxed">{t(importResultGroups[resultFilter].next)}</p>
                {(resultFilter === 'failures' || resultFilter === 'cancelled') && (counts.failures + counts.cancelled > 0) && (
                  <Button data-import-retry variant="secondary" onClick={retryResults}>{t('importRetryRemaining')}</Button>
                )}
              </div>

              {/* Individual Item Results */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-main">{t('processedImportFiles')}</h4>
                <div className="max-h-52 overflow-y-auto space-y-2 pe-1">
                  {filteredResults.slice(0, visibleCount).map((res: DigitalImportResult, i: number) => (
                    <div
                      key={i}
                      className="px-4 py-2.5 rounded-2xl bg-canvas border border-subtle flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {res.skipped ? (
                          <Copy className="w-4 h-4 text-pale-sky-500 shrink-0" />
                        ) : res.success ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <span className="font-bold text-main truncate block">{res.fileName}</span>
                          <span className="text-[11px] text-muted leading-relaxed truncate block">
                            {res.extractedMetadata?.title
                              ? `${res.extractedMetadata.title} • ${
                                  res.extractedMetadata.author || ''
                                }`
                              : !res.success ? t(importErrorKey(res.errorCode || res.error)) : res.duplicateMatchType ? t(importDuplicateReasonKey({ matchType: res.duplicateMatchType })) : res.filePath}
                          </span>
                        </div>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${
                          res.skipped
                            ? 'bg-pale-sky-500/10 text-pale-sky-500'
                            : res.success
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : 'bg-red-500/10 text-red-500'
                        }`}
                      >
                        {res.cancelled ? t('importCancelled') : res.skipped
                          ? t('importDuplicates')
                          : res.success
                          ? t('metricImported')
                          : t('metricFailed')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {operationError && <p role="alert" className="px-6 py-2 text-sm text-red-500">{t('bulkImportFailed')}</p>}
        {(step === 'select' ? stagedFiles.length : step === 'duplicates' ? conflictedResults.length : step === 'summary' ? filteredResults.length : 0) > visibleCount &&
          <button type="button" className="px-6 py-2 text-sm text-main" onClick={() => setVisibleCount(count => count + 100)}>{t('showMoreImportFiles')}</button>}
        {/* Modal Footer Controls */}
        <div className="px-3 sm:px-6 py-4 bg-canvas/80 border-t border-subtle flex flex-wrap items-center justify-between gap-2 shrink-0">
          {step === 'select' && (
            <>
              <button
                type="button"
                onClick={handleModalClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-muted hover:text-main hover:bg-canvas transition-colors cursor-pointer"
              >
                {t('cancel')}
              </button>

              <button
                type="button"
                disabled={stagedFiles.length === 0 || discovering}
                onClick={handleScanDuplicates}
                className="px-5 py-2.5 rounded-2xl bg-pale-sky-500 text-white text-xs font-bold hover:bg-pale-sky-600 disabled:opacity-40 disabled:cursor-not-allowed shadow-md shadow-pale-sky-500/20 transition-all flex items-center gap-2 cursor-pointer"
              >
                <span>{t('scanDuplicatesBtn')}</span>
                <ForwardArrow className="w-4 h-4" />
              </button>
            </>
          )}

          {step === 'duplicates' && (
            <>
              <button
                type="button"
                disabled={isScanningDuplicates}
                onClick={() => setStep('select')}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-muted hover:text-main hover:bg-canvas transition-colors flex items-center gap-2 cursor-pointer"
              >
                <BackArrow className="w-4 h-4" />
                <span>{t('backToImportFiles')}</span>
              </button>

              <button
                type="button"
                disabled={isScanningDuplicates || operationError}
                onClick={handleStartImport}
                className="px-6 py-2.5 rounded-2xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-40 shadow-md shadow-emerald-600/20 transition-all flex items-center gap-2 cursor-pointer"
              >
                <span>{t('startImportBtn')}</span>
                <ForwardArrow className="w-4 h-4" />
              </button>
            </>
          )}

          {step === 'importing' && (
            <div className="w-full flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setMinimized(true)}>{t('importMinimize')}</Button>
              <Button data-import-cancel variant="ghost" disabled={cancelling} onClick={cancelImport}>{t(cancelling ? 'importCancelPending' : 'importCancelRemaining')}</Button>
            </div>
          )}

          {step === 'summary' && (
            <div className="w-full flex justify-end">
              <button
                type="button"
                onClick={() => { setViewMode('library'); handleModalClose(); }}
                className="px-6 py-2.5 rounded-2xl bg-pale-sky-500 text-white text-xs font-bold hover:bg-pale-sky-600 shadow-md shadow-pale-sky-500/20 transition-all cursor-pointer"
              >
                {t('finishAndExploreBtn')}
              </button>
            </div>
          )}
        </div>
      </div></Modal>
    </div></Layer>
  );
};
