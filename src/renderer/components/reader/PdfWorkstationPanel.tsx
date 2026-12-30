'use client';
import { PDF_REASONS, pdfNotice, resolveInteractiveHubTool } from '../pdf-workstation/pdf-reasons';
import { proposePdfSaveFilename } from '../../../shared/pdf-filename';
import { Layer } from '../ui/Layer';
import type { ReaderHeaderProps } from './ReaderHeader';
import { clampZoom } from '../../libs/reader/pdf-zoom';
import { Button } from '../ui/Button';
import { readerEdge } from '../../../shared/reader-immersive';
import { PdfMarksList } from './PdfMarksList';
import type { KnowledgeItemDTO } from '../../../shared/types/knowledge';
import { setReaderOverlay, type ReaderOverlay } from '../../../shared/reader-overlay';
import { matchesShortcut } from '../actions/shortcuts';
import { useAddonEnabled } from '../features/useAddons';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  X,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ZoomIn,
  ZoomOut,
  CheckCircle2,
  RotateCcw,
  RotateCw,
  History,
  Bookmark,
  MessageSquare,
  Plus,
  Trash2,
  Save,
  Check,
  CornerDownRight,
  ExternalLink,
  FileText,
  Layers,
  Shield,
  Cpu,
  Folder,
  FolderInput,
  Search,
  Sun,
  Moon,
  Maximize2,
  Pin,
  Minimize2,
  ChevronFirst,
  ChevronLast,
  ShieldCheck,
  Eye,
  BookOpen,
  LayoutGrid,
  Highlighter,
  MoreHorizontal,
  FileDown,
  GitCompare,
  Settings,
} from 'lucide-react';
import { openSettingsWindow } from '../../utils/settings-navigation';
import type {
  PdfCapability,
  PdfJob,
  PdfSession,
  PdfOperation,
  PdfFeature,
  PdfInspection,
  PdfEditorAPI,
  PdfTextBlock,
  StirlingEngineInfo,
  StirlingProcessorTelemetry,
  PdfVersionItem,
  WatchedFolderSource,
} from '../../../shared/types/pdf-editor';
import type { PdfReview } from '../../../shared/types/pdf-collaboration';
import { useWorkspace } from '../context/WorkspaceContext';
import { outputAfterFailedJob } from '../../libs/reader/pdf-output-state';
import type { TranslationKey } from '../../translations';
import { PdfInlineEditor } from './PdfInlineEditor';
import { MarkupBarCompact } from './ReaderMarkupBar';
import { useOverflowLevel } from '../../hooks/useOverflowLevel';
import type { FileSaveState, SaveNotice } from '../../hooks/useMaterialSave';
import type { MaterialSaveStatus } from '../../../shared/material-save';
import { SaveIncidentBanner } from './FileSaveUi';
// KEY-749: the Menu's file section loads when the Menu is first opened.
const ReaderFileMenu = React.lazy(() => import('./ReaderFileMenu').then(module => ({ default: module.ReaderFileMenu })));
import type { ReaderToolsSection } from './ReaderHeader';
import { PdfNativeViewer } from './PdfNativeViewer';
import { PdfSavedActions } from './PdfSavedActions';
import type { PdfToolSectionId } from './pdf-tool-catalogue';
import { PdfToolDirectory, type OcrIntegrationProps } from './PdfToolDirectory';
import { PdfReadingOrderOverlay } from './PdfReadingOrderOverlay';
import type {
  PdfAccessibilityReadingOrderItem,
  PdfAccessibilityBaseReport,
} from '../../../shared/types/pdf-accessibility';
import { reflowPageText } from '../../../shared/pdf-accessibility-utils';
import { pageContentText } from '../../../shared/utils/pdf-page-text';
import type { PdfCanvasUse, StirlingWorkstationMode } from './PdfWorkstationTools';
import type { PdfPageEditorHandle } from './PdfPageEditor';
import { PdfPageThumbnail } from './PdfPageThumbnail';
import type { PdfViewDocument } from '../../libs/reader/pdf-view-document';
import {
  clearPdfPassword,
  createPdfPasswordHolderId,
  getPdfPassword,
  releasePdfPassword,
  setPdfPassword,
} from '../../../shared/pdf-password';

// KEY-762: heavy PDF workstation tools and dialogs load on first open.
const PdfAccessibilityDrawer = React.lazy(() => import('./PdfAccessibilityDrawer').then(m => ({ default: m.PdfAccessibilityDrawer })));
const PdfReflowModal = React.lazy(() => import('./PdfReflowModal').then(m => ({ default: m.PdfReflowModal })));
const PdfWorkstationTools = React.lazy(() => import('./PdfWorkstationTools').then(m => ({ default: m.PdfWorkstationTools })));
const StirlingToolsHub = React.lazy(() => import('../pdf-workstation/StirlingToolsHub').then(m => ({ default: m.StirlingToolsHub })));
const PdfPageEditor = React.lazy(() => import('./PdfPageEditor').then(m => ({ default: m.PdfPageEditor })));

const featureKeys: Record<PdfCapability['feature'], TranslationKey> = {
  preview: 'pdfSuitePreview',
  split: 'pdfSuiteSplit',
  'repair-metadata': 'pdfSuiteRepair',
  'verify-signatures': 'pdfSuiteVerifySignatures',
  inspect: 'pdfSuiteInspect',
  'export-html': 'pdfSuiteHtml',
  create: 'pdfSuiteCreate',
  'edit-content': 'pdfSuiteEdit',
  organize: 'pdfSuiteOrganize',
  ocr: 'pdfSuiteOcr',
  'export-docx': 'pdfSuiteDocx',
  'export-xlsx': 'pdfSuiteXlsx',
  'export-pptx': 'pdfSuitePptx',
  'export-markdown': 'stirlingExportMarkdown',
  'export-text': 'stirlingExportTxt',
  'export-csv': 'stirlingExportCsv',
  'scale-pages': 'stirlingScalePages',
  'multi-page-layout': 'stirlingMultiPageLayout',
  'pdf-to-single-page': 'stirlingSingleLongPage',
  'edit-toc': 'stirlingEditToc',
  sanitize: 'stirlingSanitize',
  watermark: 'stirlingWatermark',
  compress: 'stirlingCompress',
  'page-numbers': 'stirlingPageNumbering',
  'add-image': 'stirlingInsertImage',
  'unlock-forms': 'stirlingUnlockForms',
  'extract-images': 'stirlingExtractImages',
  redact: 'pdfSuiteRedact',
  encrypt: 'pdfSuiteEncrypt',
  validate: 'pdfSuiteValidate',
  sign: 'pdfSuiteSign',
  review: 'pdfSuiteReview',
  summarize: 'pdfSuiteSummary',
  cloud: 'pdfSuiteCloud',
  crop: 'stirlingCrop',
  'document-properties': 'stirlingDocProperties',
  'basic-info': 'stirlingBasicInfo',
  'convert-file-pdf': 'stirlingConvertFile',
  accessibility: 'pdfA11yCheck',
};

const PDF_TYPE_LABELS: Record<string, TranslationKey> = { book: 'pdfTypeBook', research_paper: 'pdfTypeResearch', article: 'pdfTypeArticle', lecture: 'pdfTypeLecture' };

const MODE_TABS: { id: StirlingWorkstationMode; labelKey: TranslationKey; defaultTool: PdfFeature }[] = [
  { id: 'view', labelKey: 'stirlingModeView', defaultTool: 'inspect' },
  { id: 'organize', labelKey: 'stirlingModeOrganize', defaultTool: 'organize' },
  { id: 'edit', labelKey: 'stirlingModeEdit', defaultTool: 'edit-content' },
  { id: 'security', labelKey: 'stirlingModeSecurity', defaultTool: 'redact' },
  { id: 'convert', labelKey: 'stirlingModeConvert', defaultTool: 'export-docx' },
];

const HUB_WINDOWS: Partial<Record<PdfFeature, string>> = { 'convert-file-pdf': 'convert-file-to-pdf', crop: 'crop', inspect: 'doc-properties', 'repair-metadata': 'repair-pdf' };

const OPERATION_FILENAME_LABELS: Partial<Record<PdfOperation, TranslationKey>> = {
  'edit-content': 'pdfFilenameEdited',
  'page-numbers': 'pdfFilenameNumbered',
  compress: 'pdfFilenameCompressed',
  organize: 'pdfFilenameOrganized',
  watermark: 'pdfFilenameWatermarked',
  redact: 'pdfFilenameRedacted',
  encrypt: 'pdfFilenameProtected',
  sanitize: 'pdfFilenameCleaned',
  sign: 'pdfFilenameSigned',
  ocr: 'pdfFilenameOcr',
  'scale-pages': 'pdfFilenameScaled',
  'multi-page-layout': 'pdfFilenameLayout',
  'pdf-to-single-page': 'pdfFilenameSinglePage',
  'add-image': 'pdfFilenameEdited',
  'unlock-forms': 'pdfFilenameUnlocked',
  'edit-toc': 'pdfFilenameToc',
  crop: 'pdfFilenameCropped',
};

export function PdfWorkstationPanel({
  workId,
  sourceId,
  filePath,
  onClose,
  embedded = false,
  readOnly = false,
  initialPage = 1,
  onPageChange,
  readPageText,
  fileUrl,
  readerIntegration,
  readingActions,
  annotationPanel,
  markupBar,
  fileSave,
  renderReaderHeader,
  focusMode,
  onReviewsChange,
  ocrIntegration,
}: {
  renderReaderHeader?: (controls: Pick<ReaderHeaderProps, 'viewMode' | 'onViewMode' | 'zoom' | 'onZoom' | 'fitMode' | 'onFitMode' | 'redactPicture' | 'editPicture' | 'openTool' | 'pageOperation' | 'onFit' | 'onReflow' | 'onTools' | 'onOpenTools' | 'toolsSection' | 'onSave' | 'saveState' | 'saveLabel' | 'saveDisabled' | 'overflowItems'> & { closeTools: () => void; openOcrTool?: () => void }) => React.ReactNode;
  focusMode?: boolean;
  onReviewsChange?: (reviews: PdfReview[]) => void;
  workId?: string;
  sourceId?: string;
  filePath?: string;
  onClose: () => void;
  embedded?: boolean;
  readOnly?: boolean;
  initialPage?: number;
  onPageChange?: (page: number) => void;
  /** The words of a page as search and reading aloud use them, once the reader has prepared them. */
  readPageText?: (page: number) => string | undefined;
  fileUrl?: string;
  readingActions?: { onReadAloud: () => void; onAutoScroll: () => void; autoScrolling: boolean; onBookmark: () => void; bookmarked: boolean; onSearch?: () => void; onCompare?: () => void };
  annotationPanel?: { open: boolean; content: React.ReactNode; onToggle: () => void; onClose: () => void; count: number };
  markupBar?: React.ReactNode;
  ocrIntegration?: OcrIntegrationProps;
  /** ADR-012: writing BagLib's marks into this PDF, and the selective export. */
  fileSave?: {
    state: FileSaveState;
    status: MaterialSaveStatus | null;
    notice: SaveNotice;
    onSave: () => Promise<boolean>;
    onClearNotice: () => void;
    onExport: () => void;
    onRestore: () => void;
    onKeep: () => void;
    onEmbedOcr?: () => void;
    embedOcrDisabled?: boolean;
    onUndoMark?: (options?: { silentEmpty?: boolean }) => Promise<boolean>;
    onRedoMark?: () => Promise<boolean>;
    onReloadMarks?: () => Promise<void>;
  };
  readerIntegration?: Pick<React.ComponentProps<typeof PdfNativeViewer>, 'highlights' | 'cardMarkIds' | 'activeSelectionInfo' | 'onSelectionChange' | 'onHighlightClick' | 'onPictureMenu' | 'onPdfDocLoaded' | 'onOutlineLoaded' | 'onTotalPagesLoaded' | 'contentContainerRef' | 'autoCropMargins' | 'direction' | 'ocrPages' | 'ocrShowDebug' | 'activeOcrWordIndex' | 'onOcrWordClick' | 'bookTitle' | 'workId' | 'onFileMissing' | 'onRelinked' | 'onRemoveFromLibrary' | 'onBackToLibrary' | 'passwordHolderId' | 'onPasswordRequired' | 'onPasswordUnlocked'> & {
    onMakeCard?: (item: KnowledgeItemDTO) => void;
  };
}) {
  const { lang, dir, t, theme: appTheme, books, openBookForReading } = useWorkspace();
  const toolbarId = useId();
  const [localImmersive, setImmersive] = useState(false);
  const immersive = focusMode ?? localImmersive;
  const [readerToolsVisible, setReaderToolsVisible] = useState(!embedded);
  const [fitMode, setFitMode] = useState<'page' | 'width'>('page');
  const [activeOverlay, setActiveOverlay] = useState<ReaderOverlay>(null);
  useEffect(() => {
    if (activeOverlay && annotationPanel?.open) annotationPanel.onClose();
  }, [activeOverlay, annotationPanel]);
  const previousOverlay = useRef<ReaderOverlay>(null);
  const pageEditorRef = useRef<PdfPageEditorHandle>(null);
  const [organizerOpenedFor, setOrganizerOpenedFor] = useState<string | null>(null);
  const overlayTrigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (activeOverlay && !previousOverlay.current) {
      overlayTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    } else if (!activeOverlay && previousOverlay.current) {
      if (overlayTrigger.current?.isConnected) overlayTrigger.current.focus();
      overlayTrigger.current = null;
    }
    previousOverlay.current = activeOverlay;
  }, [activeOverlay]);
  const [pinnedChrome, setPinnedChrome] = useState<string[]>([]);
  const [collapsedChrome, setCollapsedChrome] = useState<string[]>([]);
  const [isReflowModalOpen, setIsReflowModalOpen] = useState(false);
  const [showReadingOrderOverlay, setShowReadingOrderOverlay] = useState(false);
  const [readingOrderItems, setReadingOrderItems] = useState<PdfAccessibilityReadingOrderItem[]>([]);
  const [isReadingOrderTagged, setIsReadingOrderTagged] = useState(false);
  const [a11yReport, setA11yReport] = useState<PdfAccessibilityBaseReport | null>(null);
  const chromeLabels = { top: 'pdfChromeTop', rail: 'pdfChromeRail', library: 'pdfChromeLibrary', tools: 'pdfDirectoryTitle', bottom: 'pdfChromeBottom' } as const;
  const pinChrome = (zone: keyof typeof chromeLabels) => <div className="flex shrink-0 items-center"><button type="button" aria-pressed={pinnedChrome.includes(zone)} title={t(pinnedChrome.includes(zone) ? 'unpinDrawer' : 'pinDrawer')} aria-label={t(pinnedChrome.includes(zone) ? 'unpinDrawer' : 'pinDrawer')} onClick={() => setPinnedChrome(previous => previous.includes(zone) ? previous.filter(item => item !== zone) : [...previous, zone])} className="rounded-lg p-2 hover:bg-primary/20"><Pin size={14} className={pinnedChrome.includes(zone) ? 'text-primary-text' : ''} /></button><button type="button" aria-label={t('pdfChromeHide', { region: t(chromeLabels[zone]) })} title={t('pdfChromeHide', { region: t(chromeLabels[zone]) })} onClick={() => setCollapsedChrome(previous => [...previous.filter(item => item !== zone), zone])} className="rounded-lg p-1 hover:bg-primary/20"><X size={12} /></button></div>;
  const workstationRoot = useRef<HTMLElement | null>(null);
  /**
   * How compact the header is: 0 shows everything; 1 moves the secondary actions into the More menu; 2 also shrinks the
   * markup bar to its current tool and palette; 3 also moves the PDF tools and Marks buttons into More and shortens the
   * saved pill. The header steps down only when its row overflows, and back up once the wider row (whose width was
   * recorded when it overflowed) fits again, so it never oscillates.
   */
  const headerRef = useRef<HTMLElement | null>(null);
  const headerDensity = useOverflowLevel(headerRef, 3);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const setRevealedEdge = useCallback((edge: string) => { workstationRoot.current?.setAttribute('data-revealed-edge', edge); }, []);
  const hideChromeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!renderReaderHeader && event.key === 'F11') { event.preventDefault(); setRevealedEdge(''); setImmersive(value => !value); }
      if (event.key === 'Escape') { setActiveOverlay(null); setImmersive(false); setHeaderMenuOpen(false); }
    };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); if (hideChromeTimer.current) clearTimeout(hideChromeTimer.current); };
  }, [setRevealedEdge, renderReaderHeader]);
  const initialLanguage = useRef(lang);
  const [session, setSession] = useState<PdfSession | null>(null);
  const [mode, setMode] = useState<StirlingWorkstationMode>(workId ? 'view' : 'edit');
  if (mode === 'organize' && session && organizerOpenedFor !== session.id) setOrganizerOpenedFor(session.id);
  const isToolsHubOpen = activeOverlay === 'hub';
  const quickToolsOpen = activeOverlay === 'quick-tools';
  const setIsToolsHubOpen = (open: boolean) => setActiveOverlay(current => setReaderOverlay(current, 'hub', open));
  const setQuickToolsOpen = (open: boolean) => setActiveOverlay(current => setReaderOverlay(current, 'quick-tools', open));
  /** Tools whose own window does the work: the panel only leads to them. */
  const openInHub = (selected: PdfFeature) => {
    const window = HUB_WINDOWS[selected];
    if (!window) return false;
    setHubInitialTool(window);
    setIsToolsHubOpen(true);
    return true;
  };
  const [quickToolsSearch, setQuickToolsSearch] = useState('');
  const [hubView, setHubView] = useState<'columns' | 'pipelines'>('columns');
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const pageSearch = useRef<HTMLInputElement | null>(null);
  const [themeOverride, setWorkstationTheme] = useState<'dark' | 'light' | 'sepia' | null>(null);
  const workstationTheme = themeOverride || appTheme;
  const [tintPdfPages, setTintPdfPages] = useState(false);
  const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState(false);
  const [activeRailTab, setActiveRailTab] = useState<'view' | 'organize' | 'edit' | 'security' | 'convert' | 'processor'>('view');
  const [fileFilter, setFileFilter] = useState('');
  const [processorTelemetry, setProcessorTelemetry] = useState<StirlingProcessorTelemetry>({
    activePipelines: 0,
    totalPipelines: 0,
    processedToday: 0,
    watchedFolders: 0,
  });
  const [watchedFoldersList, setWatchedFoldersList] = useState<WatchedFolderSource[]>([]);
  const [isPoliciesOpen, setIsPoliciesOpen] = useState(false);
  const [hubInitialTool, setHubInitialTool] = useState<string | undefined>();
  const [directorySection, setDirectorySection] = useState<PdfToolSectionId | undefined>(undefined);
  // KEY-749: which button of the reader's bar opened the tools: the Menu (file, save, then all tools) or one group.
  const [barSection, setBarSection] = useState<ReaderToolsSection | undefined>(undefined);
  const [toolDirectoryOpen, setToolDirectoryOpen] = useState(Boolean(workId));
  const [engineStatus, setEngineStatus] = useState<StirlingEngineInfo>({ status: 'stopped', version: '3.2.2' });
  const [viewMode, setViewMode] = useState<'single' | 'double' | 'scroll'>('single');
  const [zoom, setZoom] = useState(100);
  const [picked, setPicked] = useState<{ text: string } | null>(null);
  // What the last change came to. The page is drawn anew by a job of its own, which must not wipe it away.
  const [outcome, setOutcome] = useState<PdfJob['result']>(undefined);
  const [imageCrop, setImageCrop] = useState('');
  const [sources, setSources] = useState<{ id: string; filename: string }[]>([]);
  const [capabilities, setCapabilities] = useState<PdfCapability[]>([]);
  const [job, setJob] = useState<PdfJob | null>(null);
  const [ownPasswordHolder] = useState(() => createPdfPasswordHolderId('pdf-workstation'));
  const activePasswordHolder = readerIntegration?.passwordHolderId || ownPasswordHolder;
  const pendingEncryptJob = useRef<{ jobId: string; mode: 'encrypt' | 'decrypt'; userPassword?: string } | null>(null);
  const stagedLock = useRef<{ jobId: string; locked: boolean; userPassword?: string } | null>(null);
  const [stagedLockJobId, setStagedLockJobId] = useState<string | null>(null);
  const [lastEncryptUsedPassword, setLastEncryptUsedPassword] = useState(false);
  useEffect(() => () => {
    pendingEncryptJob.current = null;
    stagedLock.current = null;
    releasePdfPassword(ownPasswordHolder);
  }, [ownPasswordHolder]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [starting, setStarting] = useState(false);
  const [tool, setTool] = useState<PdfFeature>(workId ? 'inspect' : 'create');
  const [requestedEditSubtool, setRequestedEditSubtool] = useState<'find-replace' | 'text' | 'ink' | 'image' | 'numbers' | 'forms' | undefined>(undefined);
  const [inspection, setInspection] = useState<PdfInspection | null>(null);
  const [preview, setPreview] = useState<{ page: number; image: string; width: number; height: number } | null>(null);
  const [output, setOutput] = useState<PdfJob | null>(null);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [page, setPage] = useState(initialPage);
  const [nativeTotalPages, setNativeTotalPages] = useState(1);
  const [workingFileUrl, setWorkingFileUrl] = useState<string | null>(null);
  const displayFileUrl = workingFileUrl || fileUrl;
  const handleNativePageChange = useCallback((value: number) => {
    setPage(value);
    onPageChange?.(value);
  }, [onPageChange]);
  const handleNativePageCount = useCallback((total: number) => {
    setNativeTotalPages(total);
    setPage(current => Math.max(1, Math.min(total, current)));
    readerIntegration?.onTotalPagesLoaded?.(total);
  }, [readerIntegration?.onTotalPagesLoaded]);
  const nativeReading = Boolean(displayFileUrl);
  const [canvasUse, setCanvasUse] = useState<PdfCanvasUse>('none');
  const [redactionMarks, setRedactionMarks] = useState<{ page: number; rect: number[] }[]>([]);
  const showPagePreview = Boolean(preview) && preview?.page === page && (canvasUse !== 'none' || !displayFileUrl);
  const [pdfDocument, setPdfDocument] = useState<PdfViewDocument | null>(null);
  const loadPageText = React.useMemo(() => pdfDocument ? (at: number) => pdfDocument.textContent(at).then(pageContentText) : undefined, [pdfDocument]);
  const handlePdfDocument = useCallback((document: PdfViewDocument) => {
    setPdfDocument(document);
    readerIntegration?.onPdfDocLoaded?.(document);
  }, [readerIntegration?.onPdfDocLoaded]);
  const totalPages = inspection?.totalPages || nativeTotalPages;
  const [rect, setRect] = useState([36, 36, 400, 180]);
  // Pictures chosen in the reader to be redacted (KEY-508).
  const [pictureMarks, setPictureMarks] = useState<{ id: string; page: number; rect: number[] }[]>([]);
  const requestedPreview = useRef('');
  const [boxPage, setBoxPage] = useState<number | null>(null);
  const handleCanvasUse = useCallback((value: PdfCanvasUse) => {
    setCanvasUse(value);
    if (value === 'none') setBoxPage(null);
  }, []);
  const [text, setText] = useState('');
  const openingPage = useRef(initialPage);
  const originalSession = useRef<string | null>(null);
  const [saveMode, setSaveMode] = useState<'edition' | 'new-work'>('new-work');
  const stagedPdf = output?.outputs?.length === 1 && output.outputs[0].format === 'pdf';
  const [title, setTitle] = useState('');
  const isVersionHistoryOpen = activeOverlay === 'versions';
  const setIsVersionHistoryOpen = (open: boolean) => setActiveOverlay(current => setReaderOverlay(current, 'versions', open));
  const [versions, setVersions] = useState<PdfVersionItem[]>([]);
  const [markHistory, setMarkHistory] = useState<Array<{ batch: string; at: string; action: string; kind: string; shape: string | null; page: number | null; preview: string; origin: 'reader' | 'notes'; items: number; status: 'active' | 'undone' | 'branch'; undone: boolean }>>([]);
  const [revertingBatch, setRevertingBatch] = useState<string | null>(null);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [versionActionMessage, setVersionActionMessage] = useState<string | null>(null);
  const [zone2Tab, setZone2Tab] = useState<'thumbnails' | 'bookmarks' | 'comments' | 'marks'>('thumbnails');
  const [comments, setComments] = useState<PdfReview[]>([]);
  useEffect(() => { onReviewsChange?.(comments); }, [comments, onReviewsChange]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [newCommentText, setNewCommentText] = useState('');
  const [newCommentAuthor, setNewCommentAuthor] = useState('');
  const [replyingToCommentId, setReplyingToCommentId] = useState<string | null>(null);
  const [commentReplyText, setCommentReplyText] = useState('');
  const [quickSaveFeedback, setQuickSaveFeedback] = useState<string | null>(null);
  const extraSessions = useRef<string[]>([]);
  const drag = useRef<number[] | null>(null);
  const replacementJob = useRef<string | null>(null);
  const api = (): PdfEditorAPI => window.electronAPI.pdfEditor;
  const pdfToolsEnabled = useAddonEnabled('pdfTools');
  const pdfBooks = React.useMemo(() => books.filter(book => /\.pdf$/iu.test(book.filePath || '')), [books]);
  const pdfTypeCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const book of pdfBooks) {
      const type = String(book.workType || 'other');
      counts.set(type, (counts.get(type) ?? 0) + 1);
    }
    return [...counts].sort((first, second) => second[1] - first[1]);
  }, [pdfBooks]);
  const recentPdfBooks = React.useMemo(() => pdfBooks
    .filter(book => book.id === workId || !typeFilter || String(book.workType || 'other') === typeFilter)
    .sort((first, second) => Number(second.id === workId) - Number(first.id === workId) || Number(Boolean(second.lastReadLocation)) - Number(Boolean(first.lastReadLocation)) || String(second.createdAt || '').localeCompare(String(first.createdAt || '')))
    .slice(0, 5), [pdfBooks, typeFilter, workId]);
  const signatureResult = (job?.result?.signature || (job?.operation === 'verify-signatures' ? job.result : null)) as {
    status: string;
    pendingFields?: string[];
    signatures?: { subject: string; fingerprint: string }[];
  } | null;
  const jobId = job?.id;
  const jobState = job?.state;
  const observedPage = useRef(initialPage);
  const pendingPage = useRef<number | null>(null);
  const mounted = useRef(false);
  const stagedOutputs = useRef<HTMLElement | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Subscribe to engine status (KEY-684: defer past first-page paint in embedded reading mode)
  useEffect(() => {
    if (readOnly || !pdfToolsEnabled) return;
    const editor = window.electronAPI?.pdfEditor;
    if (!editor) return;
    let alive = true;
    const timer = setTimeout(() => {
      void editor.engineStatus?.().then(res => {
        if (alive && res?.ok && res.data) setEngineStatus(res.data);
      }).catch(() => {});
    }, embedded && fileUrl ? 600 : 0);
    const unsub = editor.onEngineStatusChanged?.(info => {
      setEngineStatus(info);
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      unsub?.();
    };
  }, [readOnly, pdfToolsEnabled, embedded, fileUrl]);

  // Listen to processor telemetry / watched folders only while the Tools Hub is open (KEY-684)
  useEffect(() => {
    if (readOnly || !pdfToolsEnabled || !isToolsHubOpen) return;
    let alive = true;
    const refresh = async () => {
      const editor = window.electronAPI?.pdfEditor;
      try {
        const [telemetry, folders] = await Promise.all([editor?.getProcessorTelemetry?.(), editor?.getWatchedFolders?.()]);
        if (!alive) return;
        if (telemetry?.ok) setProcessorTelemetry(previous => JSON.stringify(previous) === JSON.stringify(telemetry.data) ? previous : telemetry.data);
        if (folders?.ok) setWatchedFoldersList(previous => JSON.stringify(previous) === JSON.stringify(folders.data) ? previous : folders.data);
      } catch {}
    };
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, [isToolsHubOpen, readOnly, pdfToolsEnabled]);

  useEffect(() => {
    if (!readOnly && pdfToolsEnabled && (mode !== 'view' || isToolsHubOpen)) void window.electronAPI?.pdfEditor?.warmEngine?.().catch(() => {});
  }, [mode, isToolsHubOpen, readOnly, pdfToolsEnabled]);

  useEffect(() => {
    if (readOnly || !pdfToolsEnabled) return;
    const editor = window.electronAPI?.pdfEditor;
    if (!editor?.onSourceChanged) return;
    let alive = true;
    const unsub = editor.onSourceChanged(changed => {
      if (changed.workId === workId || (session?.workId && changed.workId === session.workId)) {
        const changedWorkId = changed.workId || workId || session?.workId;
        if (!changedWorkId) return;
        setWorkingFileUrl(null);
        setOutput(null);
        setInspection(null);
        setPreview(null);
        setThumbnails({});
        void editor.open({ workId: changedWorkId, sourceId }).then(async result => {
          if (!alive) { if (result.ok) await editor.close(result.data.id); return; }
          if (result.ok) extraSessions.current.push(result.data.id);
          if (!result.ok) { setError(result.error); return; }
          const preview = !nativeReading ? await editor.start({ sessionId: result.data.id, operation: 'preview', payload: { page }, language: initialLanguage.current }) : null;
          if (!alive) return;
          setSession(result.data);
          if (preview?.ok) setJob(preview.data);
        }).catch(() => { if (alive) setError('storage'); });
      }
    });
    return () => { alive = false; unsub(); };
  }, [workId, sourceId, session, page, nativeReading, readOnly, pdfToolsEnabled]);

  useEffect(() => {
    if (nativeReading) {
      const timer = setTimeout(() => setPage(initialPage), 0);
      return () => clearTimeout(timer);
    }
    if (observedPage.current !== initialPage) {
      observedPage.current = initialPage;
      if (initialPage !== preview?.page) pendingPage.current = initialPage;
    }
    if (!embedded || !session || session.id !== originalSession.current || starting || jobState === 'running' || pendingPage.current === null)
      return;
    const requested = pendingPage.current;
    const timer = setTimeout(() => {
      pendingPage.current = null;
      setPage(requested);
      setStarting(true);
      void window.electronAPI.pdfEditor
        .start({ sessionId: session.id, operation: 'preview', payload: { page: requested }, language: initialLanguage.current })
        .then(result => {
          if (!mounted.current) return;
          if (result.ok) setJob(result.data);
          else setError(result.error);
        })
        .catch(() => {
          if (mounted.current) setError('storage');
        })
        .finally(() => {
          if (mounted.current) setStarting(false);
        });
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [initialPage, embedded, session, starting, jobState, preview?.page, nativeReading]);

  useEffect(() => {
    if (preview && preview.page === page && observedPage.current === initialPage && pendingPage.current === null && session?.id === originalSession.current)
      onPageChange?.(preview.page);
  }, [preview, page, initialPage, session?.id, onPageChange]);

  useEffect(() => {
    if (readOnly || !pdfToolsEnabled) return;
    let alive = true;
    let opened: PdfSession | null = null;
    const editorApi = window.electronAPI?.pdfEditor;
    const timer = setTimeout(() => {
      if (!editorApi) {
        setError('unavailable');
        return;
      }
      void (async () => {
        void editorApi
          .capabilities()
          .then(features => {
            if (alive) setCapabilities(features);
          })
          .catch(() => {
            if (alive) setError('unavailable');
          });
        const result = await (workId ? editorApi.open({ workId, sourceId }) : editorApi.blankSession());
        if (result.ok === true) opened = result.data;
        if (!alive) {
          if (opened) await editorApi.close(opened.id);
          return;
        }
        if (result.ok === true) {
          originalSession.current = result.data.id;
          setSession(result.data);
          // A new document gets its first page at once: there is nothing to write on before.
          if (!workId || !fileUrl) {
            setStarting(true);
            try {
              const initialPreview = await editorApi.start({
                sessionId: result.data.id,
                ...(workId ? { operation: 'preview' as const, payload: { page: openingPage.current } } : { operation: 'create' as const }),
                language: initialLanguage.current,
              });
              if (!alive) return;
              if (initialPreview.ok === true) setJob(initialPreview.data);
              else setError(initialPreview.error);
            } finally {
              if (alive) setStarting(false);
            }
          }
        } else {
          setError(result.error);
          if (result.error === 'source-required' && workId) {
            const available = await editorApi.sources(workId);
            if (alive && available.ok === true) setSources(available.data);
          }
        }
      })().catch(() => {
        if (alive) setError('storage');
      });
    }, embedded && fileUrl ? 600 : 0);
    return () => {
      alive = false;
      clearTimeout(timer);
      if (opened) void editorApi?.close(opened.id);
      for (const id of extraSessions.current) void editorApi?.close(id);
      extraSessions.current = [];
    };
  }, [workId, sourceId, readOnly, pdfToolsEnabled]);

  useEffect(() => {
    if (!pdfToolsEnabled || !jobId || jobState !== 'running') return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await window.electronAPI.pdfEditor.status(jobId);
        if (!alive) return;
        if (result.ok === true) {
          setJob(result.data);
          if (result.data.state === 'running') timer = setTimeout(() => void poll(), 350);
          else if (result.data.state === 'completed') {
            if (result.data.operation !== 'preview') setOutcome(result.data.result);
            if (replacementJob.current === result.data.id) {
              setInspection(null);
              setPreview(null);
              setThumbnails({});
              replacementJob.current = null;
            }
            if (result.data.inspection) setInspection(result.data.inspection);
            if (result.data.result?.image) setPreview({ ...(result.data.result as unknown as NonNullable<typeof preview>), page: Number(result.data.result.page) || page });
            if (result.data.outputs?.length) {
              setOutput(result.data);
              requestedPreview.current = '';
              // What was written on the page is not offered a second time.
              if (result.data.operation === 'edit-content') { setText(''); setBoxPage(null); }
            }
            const pendingEncrypt = pendingEncryptJob.current?.jobId === result.data.id ? pendingEncryptJob.current : null;
            if (pendingEncrypt) {
              pendingEncryptJob.current = null;
              if (pendingEncrypt.mode === 'encrypt' && pendingEncrypt.userPassword) {
                if (result.data.previewUrl) setPdfPassword(result.data.previewUrl, pendingEncrypt.userPassword, activePasswordHolder);
                stagedLock.current = { jobId: result.data.id, locked: true, userPassword: pendingEncrypt.userPassword };
                setStagedLockJobId(result.data.id);
              } else if (pendingEncrypt.mode === 'decrypt') {
                if (result.data.previewUrl) clearPdfPassword(result.data.previewUrl);
                stagedLock.current = { jobId: result.data.id, locked: false };
                setStagedLockJobId(null);
              }
            }
            if (result.data.previewUrl) {
              setWorkingFileUrl(result.data.previewUrl);
              setInspection(null);
              setPreview(null);
              setThumbnails({});
              if (result.data.operation === 'redact') setPictureMarks([]);
              // PDF-09: the tool stays open, with what was done and the save buttons at its foot. Only the pages' own screen closes.
              else if (result.data.operation === 'organize') {
                setMode('view');
                setToolDirectoryOpen(true);
                setPage(1);
              }
            }
            if (Array.isArray(result.data.result?.thumbnails))
              setThumbnails(prev => ({
                ...prev,
                ...Object.fromEntries(
                  (result.data.result!.thumbnails as { key?: string; page: number; image: string }[]).map(item => [item.key || item.page, item.image]),
                ),
              }));
          } else if (result.data.state === 'failed') {
            if (pendingEncryptJob.current?.jobId === result.data.id) pendingEncryptJob.current = null;
            const failed = result.data;
            setOutput(current => outputAfterFailedJob(current, failed));
          }
        } else setError(result.error);
      } catch {
        if (alive) setError('storage');
      }
    };
    timer = setTimeout(() => void poll(), 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [jobId, jobState, pdfToolsEnabled]);

  const start = async (operation: PdfOperation, payload?: Record<string, unknown>) => {
    if (operation === 'preview' && nativeReading && canvasUse === 'none') {
      const requestedPage = Math.max(1, Math.min(nativeTotalPages, Number(payload?.page) || page));
      setPage(requestedPage);
      onPageChange?.(requestedPage);
      return;
    }
    if (!session || starting || job?.state === 'running') return;
    setStarting(true);
    setError(null);
    setSaved(false);
    if (operation !== 'preview') setOutcome(undefined);
    try {
      let requestPayload = payload;
      let explicitPassword: string | undefined;
      if (operation === 'encrypt' && payload?.mode === 'decrypt' && typeof payload.password === 'string') {
        explicitPassword = payload.password || undefined;
        const { password: _omitted, ...rest } = payload;
        requestPayload = rest;
      }
      const effectivePassword = explicitPassword || getPdfPassword(displayFileUrl) || getPdfPassword(fileUrl);
      const result = await api().start({
        sessionId: session.id,
        operation,
        payload: requestPayload,
        language: lang,
        ...(effectivePassword ? { password: effectivePassword } : {}),
      });
      if (result.ok === true) {
        if (operation === 'edit-content' && Array.isArray(requestPayload?.textReplacements)) replacementJob.current = result.data.id;
        if (operation === 'encrypt') {
          setLastEncryptUsedPassword(Boolean(effectivePassword));
          if (requestPayload?.mode === 'decrypt') {
            pendingEncryptJob.current = { jobId: result.data.id, mode: 'decrypt' };
          } else {
            pendingEncryptJob.current = {
              jobId: result.data.id,
              mode: 'encrypt',
              userPassword: typeof requestPayload?.userPassword === 'string' ? requestPayload.userPassword : undefined,
            };
          }
        }
        setJob(result.data);
      } else {
        if (operation === 'preview') requestedPreview.current = '';
        setError(result.error);
      }
    } catch {
      if (operation === 'preview') requestedPreview.current = '';
      setError('storage');
    } finally {
      setStarting(false);
    }
  };

  // Tools that draw on the page get a page image in the background; the viewer stays on screen until it arrives.
  const requestPreview = useRef(start);
  useEffect(() => { requestPreview.current = start; });
  useEffect(() => {
    if (canvasUse === 'none' || !session || starting || jobState === 'running') return;
    const key = `${session.id}:${session.sha256}:${page}`;
    if (preview?.page === page || requestedPreview.current === key) return;
    requestedPreview.current = key;
    void requestPreview.current('preview', { page });
  }, [canvasUse, session, starting, jobState, page, preview?.page]);

  const point = (event: React.PointerEvent<HTMLDivElement>) => {
    const area = event.currentTarget.getBoundingClientRect();
    return [((event.clientX - area.left) / area.width) * preview!.width, ((event.clientY - area.top) / area.height) * preview!.height];
  };

  const switchSource = (value: PdfSession) => {
    setWorkingFileUrl(value.previewUrl || null);
    extraSessions.current.push(value.id);
    setSession(value);
    setInspection(null);
    setPreview(null);
    setOutput(null);
    setPage(1);
    setError(null);
    setOutcome(undefined);
  };

  const loadVersions = async () => {
    if (!session?.id && !workId) return;
    setLoadingVersions(true);
    try {
      const [fileRes, markRes] = await Promise.all([
        session?.id ? window.electronAPI.pdfEditor.listVersions(session.id).catch(() => null) : Promise.resolve(null),
        workId && window.electronAPI?.materialSave?.history ? window.electronAPI.materialSave.history(workId, 50).catch(() => null) : Promise.resolve(null),
      ]);
      if (fileRes?.ok && Array.isArray(fileRes.data)) {
        setVersions(fileRes.data);
      } else if (!session?.id) {
        setVersions([]);
      }
      if (markRes?.ok && Array.isArray(markRes.data)) {
        setMarkHistory(markRes.data);
      } else if (!workId) {
        setMarkHistory([]);
      }
    } catch {
      /* ignore */
    } finally {
      setLoadingVersions(false);
    }
  };

  const undoChange = async () => {
    if (!session || starting || job?.state === 'running') return;
    setStarting(true);
    try {
      const res = await api().undoChange!(session.id);
      if (res.ok === false) { setError(res.error); return; }
      setOutput(res.data);
      setWorkingFileUrl(res.data?.previewUrl || session.previewUrl || null);
      setOutcome(undefined);
      setJob(null);
      setInspection(null);
      setPreview(null);
      requestedPreview.current = '';
      setThumbnails({});
      stagedLock.current = null;
      setStagedLockJobId(null);
      setQuickSaveFeedback(t('pdfChangeUndone'));
      setTimeout(() => setQuickSaveFeedback(null), 3000);
    } catch {
      setError('storage');
    } finally {
      setStarting(false);
    }
  };

  const handleUndo = async () => {
    if (starting || job?.state === 'running') return;
    if (stagedPdf) { await undoChange(); return; }
    if (fileSave?.onUndoMark) {
      const undone = await fileSave.onUndoMark({ silentEmpty: Boolean(session) });
      if (undone) {
        if (isVersionHistoryOpen) void loadVersions();
        return;
      }
      if (!session) return;
    }
    if (!session) return;
    setStarting(true);
    try {
      const res = await window.electronAPI.pdfEditor.undoVersion(session.id);
      if (res?.ok && res.data.restored) {
        if (res.data.session) setSession(res.data.session);
        setWorkingFileUrl(res.data.session?.previewUrl || null);
        setOutput(null);
        setJob(null);
        setInspection(null);
        setPreview(null);
        setThumbnails({});
        setMode('view');
        setQuickSaveFeedback(t('pdfUndoSuccess'));
        setTimeout(() => setQuickSaveFeedback(null), 3500);
        if (isVersionHistoryOpen) void loadVersions();
      } else {
        setError(res?.error || 'failure');
      }
    } catch {
      setError('storage');
    } finally {
      setStarting(false);
    }
  };

  const handleRedo = async () => {
    if (!fileSave?.onRedoMark || starting || job?.state === 'running') return;
    const redone = await fileSave.onRedoMark();
    if (redone && isVersionHistoryOpen) void loadVersions();
  };

  const loadVersionsRef = useRef(loadVersions);
  useEffect(() => { loadVersionsRef.current = loadVersions; });
  useEffect(() => {
    if (!isVersionHistoryOpen) return;
    const onChanged = () => { void loadVersionsRef.current(); };
    window.addEventListener('baglib:mark-history-changed', onChanged);
    window.addEventListener('baglib:notes-changed', onChanged);
    return () => {
      window.removeEventListener('baglib:mark-history-changed', onChanged);
      window.removeEventListener('baglib:notes-changed', onChanged);
    };
  }, [isVersionHistoryOpen]);

  const runMarkBatchAction = async (
    batch: string,
    action: (targetWorkId: string, targetBatch: string) => Promise<{ ok: boolean; error?: string }>,
    successKey: TranslationKey,
  ) => {
    if (!workId || revertingBatch) return;
    setRevertingBatch(batch);
    try {
      const res = await action(workId, batch);
      if (res?.ok) {
        await fileSave?.onReloadMarks?.();
        setVersionActionMessage(t(successKey));
        setTimeout(() => setVersionActionMessage(null), 3000);
        await loadVersions();
      } else {
        setVersionActionMessage(t(res?.error === 'history-unappliable' ? 'historyUnappliable' : 'studyActionFailed'));
        setTimeout(() => setVersionActionMessage(null), 3500);
      }
    } catch {
      setVersionActionMessage(t('studyActionFailed'));
      setTimeout(() => setVersionActionMessage(null), 3500);
    } finally {
      setRevertingBatch(null);
    }
  };

  const handleRevertMarkBatch = (batch: string) =>
    runMarkBatchAction(batch, (id, b) => window.electronAPI.materialSave.revertBatch(id, b), 'pdfMarkHistoryReverted');
  const handleRedoMarkBatch = (batch: string) =>
    runMarkBatchAction(batch, (id, b) => window.electronAPI.materialSave.redoBatch(id, b), 'pdfMarkHistoryRedone');
  const handleRestoreMarkBatch = (batch: string) =>
    runMarkBatchAction(batch, (id, b) => window.electronAPI.materialSave.restoreBatch(id, b), 'pdfMarkHistoryRestored');

  const handleRestoreVersion = async (versionFilename: string) => {
    if (!session || starting || job?.state === 'running') return;
    setStarting(true);
    try {
      const res = await window.electronAPI.pdfEditor.restoreVersion(session.id, versionFilename);
      if (res?.ok && res.data.restored) {
        if (res.data.session) setSession(res.data.session);
        setWorkingFileUrl(res.data.session?.previewUrl || null);
        setOutput(null);
        setJob(null);
        setInspection(null);
        setPreview(null);
        setThumbnails({});
        setMode('view');
        setVersionActionMessage(t('pdfVersionRestored'));
        setTimeout(() => setVersionActionMessage(null), 3000);
        void loadVersions();
      } else {
        setError(res?.error || 'failure');
      }
    } catch {
      setError('storage');
    } finally {
      setStarting(false);
    }
  };

  const handleDeleteVersion = async (versionFilename: string) => {
    if (!session) return;
    try {
      const res = await window.electronAPI.pdfEditor.deleteVersion(session.id, versionFilename);
      if (res?.ok) {
        setVersionActionMessage(t('pdfVersionDeleted'));
        setTimeout(() => setVersionActionMessage(null), 3000);
        void loadVersions();
      }
    } catch {
      /* ignore */
    }
  };

  const loadComments = async () => {
    if (!session?.id) return;
    setLoadingComments(true);
    try {
      const res = await window.electronAPI.pdfCollaboration.reviews(session.id);
      if (res?.ok && Array.isArray(res.data)) {
        setComments(res.data);
      }
    } catch {
      /* ignore */
    } finally {
      setLoadingComments(false);
    }
  };

  useEffect(() => {
    if ((zone2Tab === 'comments' || zone2Tab === 'marks') && session?.id) {
      const timer = setTimeout(() => { void loadComments(); }, 0);
      return () => clearTimeout(timer);
    }
  }, [zone2Tab, session?.id]);

  const handleAddComment = async () => {
    if (!session?.id || !newCommentText.trim()) return;
    try {
      const res = await window.electronAPI.pdfCollaboration.saveReview(session.id, {
        page,
        rect,
        kind: 'sticky',
        author: newCommentAuthor.trim() || t('pdfCommentDefaultAuthor'),
        text: newCommentText.trim(),
        status: 'open',
      });
      if (res?.ok) {
        setNewCommentText('');
        void loadComments();
      }
    } catch {
      /* ignore */
    }
  };

  const handleClearAllComments = async () => {
    if (!session) return;
    void start('sanitize');
    setComments([]);
  };

  const handleLocateComment = (comment: PdfReview) => {
    setPage(comment.page);
    setRect(comment.rect || [36, 36, 400, 180]);
    if (!nativeReading) void start('preview', { page: comment.page });
    onPageChange?.(comment.page);
  };

  const handleReplyComment = async (comment: PdfReview) => {
    if (!commentReplyText.trim() || !session) return;
    try {
      const res = await window.electronAPI.pdfCollaboration.reply(
        session.id,
        comment.id,
        newCommentAuthor.trim() || t('pdfReplyDefaultAuthor'),
        commentReplyText.trim(),
        comment.updatedAt,
      );
      if (res?.ok) {
        setCommentReplyText('');
        setReplyingToCommentId(null);
        void loadComments();
      }
    } catch {
      /* ignore */
    }
  };

  const proposedOutputName = (targetOutput: PdfJob, outputIndex: number): string => {
    const item = targetOutput.outputs?.[outputIndex];
    const format = item?.format ?? 'pdf';
    const currentBookTitle = readerIntegration?.bookTitle || books.find(book => book.id === workId)?.title || '';
    let actionLabel = '';
    if (targetOutput.operation === 'split') {
      actionLabel = t('pdfFilenamePart', { number: (outputIndex + 1).toLocaleString(lang) });
    } else if (targetOutput.operation === 'edit-content' && outcome?.replaced !== undefined) {
      actionLabel = t('pdfFilenameWordsReplaced');
    } else if (format === 'pdf') {
      const key = OPERATION_FILENAME_LABELS[targetOutput.operation];
      if (key) actionLabel = t(key);
    } else if ((targetOutput.outputs?.length ?? 0) > 1) {
      actionLabel = t('pdfFilenamePart', { number: (outputIndex + 1).toLocaleString(lang) });
    }
    return proposePdfSaveFilename({
      bookTitle: currentBookTitle,
      sourceFilename: session?.filename,
      actionLabel,
      format,
      fallbackStem: item?.filename,
    });
  };

  const openInteractiveHubTool = (toolId: string, pickedPath?: string) => {
    setHubView('columns');
    setHubInitialTool(undefined);
    setIsToolsHubOpen(false);
    if (pickedPath && filePath && pickedPath !== filePath) {
      const other = books.find(book => book.filePath === pickedPath);
      if (other) {
        openBookForReading(other);
        return;
      }
    }
    const target = resolveInteractiveHubTool(toolId);
    if (!target) return;
    if (target.kind === 'compare') {
      readingActions?.onCompare?.();
      return;
    }
    setReaderToolsVisible(true);
    setCollapsedChrome(previous => previous.filter(zone => zone !== 'tools'));
    setBarSection(undefined);
    setRequestedEditSubtool(target.editSubtool);
    setTool(target.tool);
    setMode(target.mode);
    setToolDirectoryOpen(false);
  };

  const saveStagedOutput = async (
    targetOutput: PdfJob,
    outputIndex: number,
    mode: 'copy' | 'overwrite' | 'edition' | 'new-work',
    saveTitle?: string,
  ) => {
    const lockInfo = stagedLock.current?.jobId === targetOutput.id ? stagedLock.current : null;
    const previousFilePassword = fileUrl ? getPdfPassword(fileUrl) : undefined;
    // Register the new password for the canonical file before overwrite so onSourceChanged reloads seamlessly.
    if (mode === 'overwrite' && lockInfo?.locked && lockInfo.userPassword && fileUrl) {
      setPdfPassword(fileUrl, lockInfo.userPassword, activePasswordHolder);
    }
    try {
      const suggestedName = mode === 'copy' ? proposedOutputName(targetOutput, outputIndex) : undefined;
      const res = await api().save({
        jobId: targetOutput.id,
        outputIndex,
        mode,
        ...(saveTitle !== undefined ? { title: saveTitle } : {}),
        ...(suggestedName ? { suggestedName } : {}),
      });
      if (res.ok) {
        if (mode === 'overwrite') {
          if (lockInfo?.locked && lockInfo.userPassword) {
            if (res.data.session?.previewUrl) setPdfPassword(res.data.session.previewUrl, lockInfo.userPassword, activePasswordHolder);
          } else if (lockInfo && !lockInfo.locked) {
            if (fileUrl) clearPdfPassword(fileUrl);
            if (res.data.session?.previewUrl) clearPdfPassword(res.data.session.previewUrl);
          }
        } else if ((mode === 'edition' || mode === 'new-work') && lockInfo?.locked && lockInfo.userPassword && res.data.session?.previewUrl) {
          setPdfPassword(res.data.session.previewUrl, lockInfo.userPassword, activePasswordHolder);
        }
        if (lockInfo) {
          stagedLock.current = null;
          setStagedLockJobId(null);
        }
      } else if (mode === 'overwrite' && lockInfo?.locked && fileUrl) {
        if (previousFilePassword) setPdfPassword(fileUrl, previousFilePassword, activePasswordHolder);
        else clearPdfPassword(fileUrl);
      }
      return res;
    } catch (err) {
      if (mode === 'overwrite' && lockInfo?.locked && fileUrl) {
        if (previousFilePassword) setPdfPassword(fileUrl, previousFilePassword, activePasswordHolder);
        else clearPdfPassword(fileUrl);
      }
      throw err;
    }
  };

  const saveStaged = async (index: number, mode: 'copy' | 'overwrite' | 'edition' | 'new-work') => {
    if (!output) return;
    try {
      const result = await saveStagedOutput(output, index, mode, title);
      if (result.ok === false) { setError(result.error); return; }
      setSaved(result.data.saved);
      if (!result.data.session) return;
      if (result.data.session.id !== session?.id) {
        setSources([]);
        switchSource(result.data.session);
        setJob(null);
      } else setSession(result.data.session);
    } catch {
      setError('storage');
    }
  };

  const handleQuickSave = async () => {
    if (!session) return;
    if ((output?.outputs?.length || 0) > 1) {
        setCollapsedChrome(previous => previous.filter(zone => zone !== 'tools'));
      setRevealedEdge('end');
      setQuickSaveFeedback(t('pdfChooseSplitOutput'));
      requestAnimationFrame(() => {
        if (!mounted.current) return;
        stagedOutputs.current?.scrollIntoView({ block: 'nearest' });
        stagedOutputs.current?.querySelector<HTMLButtonElement>('button')?.focus();
      });
      return;
    }
    if (output?.outputs?.length) {
      const willOverwrite = Boolean(session?.sha256 && output.outputs[0].format === 'pdf');
      // Before overwriting a book with a newly locked copy, direct the user to the panel warning first.
      if (willOverwrite && stagedLockJobId === output.id) {
        setCollapsedChrome(previous => previous.filter(zone => zone !== 'tools'));
        setRevealedEdge('end');
        requestAnimationFrame(() => {
          if (!mounted.current) return;
          stagedOutputs.current?.scrollIntoView({ block: 'nearest' });
          stagedOutputs.current?.querySelector<HTMLButtonElement>('button')?.focus();
        });
        return;
      }
      try {
        const res = await saveStagedOutput(output, 0, willOverwrite ? 'overwrite' : 'copy');
        if (res.ok) {
          setSaved(true);
          setOutput(null);
          setQuickSaveFeedback(t('pdfDocumentSaved'));
          setTimeout(() => setQuickSaveFeedback(null), 3000);
          if (res.data.session) setSession(res.data.session);
          if (fileSave) await fileSave.onSave();
        } else if ('error' in res) {
          setQuickSaveFeedback(t(res.error === 'signed-document-locked' ? 'pdfSignedLocked' : 'saveFailed'));
          setTimeout(() => setQuickSaveFeedback(null), 6000);
        }
      } catch {
        setError('storage');
      }
    } else if (fileSave && fileSave.state !== 'saved') {
      const saved = await fileSave.onSave();
      if (saved) { setQuickSaveFeedback(t('saveStateSaved')); setTimeout(() => setQuickSaveFeedback(null), 2500); }
    } else {
      setQuickSaveFeedback(t('pdfDocumentUpToDate'));
      setTimeout(() => setQuickSaveFeedback(null), 2500);
    }
  };
  // Save problems (or a file changed outside BagLib) appear in the same feedback toast.
  const stagedBusy = starting || job?.state === 'running';
  const outcomeNotes = <>
    {outcome?.notice && <p role="status" data-pdf-notice={outcome.notice} className="rounded-lg border border-border bg-surface p-2 text-xs leading-relaxed">{pdfNotice(t, lang, outcome.notice, outcome.noticePages)}</p>}
    {outcome?.replaced !== undefined && <p role="status" data-pdf-replaced={outcome.replaced} className="rounded-lg border border-border bg-surface p-2 text-xs leading-relaxed">{t('pdfWordsReplaced', { count: outcome.replaced })}</p>}
  </>;
  const saveNoticeText = fileSave?.notice ? t(fileSave.notice) : null;

  useEffect(() => {
    if (readOnly) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (matchesShortcut(e, 'reader-save', 'reader')) {
        e.preventDefault();
        void handleQuickSave();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [session, output, fileSave, readOnly]);

  const toggleAnnotations = () => {
    if (!annotationPanel) return;
    setActiveOverlay(null);
    setCollapsedChrome(previous => previous.filter(region => region !== 'tools'));
    setRevealedEdge('end');
    annotationPanel.onToggle();
  };
  /** What the header row has no room for, at the current density, in the order of the row. */
  const headerMenuItems: { id: string; label: string; icon: React.ReactNode; checked?: boolean; disabled?: boolean }[] = [
    ...(headerDensity >= 3 ? [{ id: 'tools', label: t('pdfCompactToolsBtn'), icon: <Cpu size={14} /> }] : []),
    ...(headerDensity >= 3 && annotationPanel ? [{ id: 'marks', label: annotationPanel.count ? `${t('annotationsDrawerTitle')} (${annotationPanel.count})` : t('annotationsDrawerTitle'), icon: <MessageSquare size={14} />, checked: annotationPanel.open }] : []),
    ...(readingActions?.onCompare ? [{ id: 'compare', label: t('compareTitle'), icon: <GitCompare size={14} /> }] : []),
    ...(readingActions ? [
      { id: 'read-aloud', label: t('ttsReadAloud'), icon: <BookOpen size={14} /> },
      { id: 'auto-scroll', label: t('autoScrollPlay'), icon: <ChevronDown size={14} />, checked: readingActions.autoScrolling },
      { id: 'bookmark', label: t('addBookmarkBtn'), icon: <Bookmark size={14} />, checked: readingActions.bookmarked },
    ] : []),
    ...(fileSave ? [{ id: 'export', label: t('exportPdfMenu'), icon: <FileDown size={14} /> }] : []),
    ...(fileSave?.onEmbedOcr ? [{ id: 'embed-ocr', label: t('ocrEmbedTextLayer'), icon: <Layers size={14} />, disabled: fileSave.embedOcrDisabled }] : []),
    { id: 'undo', label: t('pdfUndo'), icon: <RotateCcw size={14} />, disabled: (!session && !workId) || starting || job?.state === 'running' },
    ...(fileSave?.onRedoMark ? [{ id: 'redo', label: t('pdfPageEditorRedo'), icon: <RotateCw size={14} />, disabled: !workId || starting || job?.state === 'running' }] : []),
    { id: 'history', label: t('pdfVersionHistory'), icon: <History size={14} />, disabled: !session && !workId },
    { id: 'page-only', label: t('zenModePurePage'), icon: <Maximize2 size={14} />, checked: immersive },
    { id: 'pin-top', label: t('pdfPinTopBar'), icon: <Pin size={14} />, checked: pinnedChrome.includes('top') },
    { id: 'hide-top', label: t('pdfChromeHide', { region: t(chromeLabels.top) }), icon: <X size={14} /> },
    { id: 'screen-settings', label: t('settingsForThisScreen'), icon: <Settings size={14} /> },
  ];
  const runHeaderItem = (id: string) => {
    setHeaderMenuOpen(false);
    if (id === 'tools') setIsToolsHubOpen(true);
    else if (id === 'marks') toggleAnnotations();
    else if (id === 'compare') readingActions?.onCompare?.();
    else if (id === 'read-aloud') readingActions?.onReadAloud();
    else if (id === 'auto-scroll') readingActions?.onAutoScroll();
    else if (id === 'bookmark') readingActions?.onBookmark();
    else if (id === 'export') fileSave?.onExport();
    else if (id === 'embed-ocr') fileSave?.onEmbedOcr?.();
    else if (id === 'undo') void handleUndo();
    else if (id === 'redo') void handleRedo();
    else if (id === 'history') { setIsVersionHistoryOpen(true); void loadVersions(); }
    else if (id === 'page-only') { setRevealedEdge(''); setImmersive(value => !value); }
    else if (id === 'pin-top') setPinnedChrome(previous => previous.includes('top') ? previous.filter(item => item !== 'top') : [...previous, 'top']);
    else if (id === 'hide-top') setCollapsedChrome(previous => [...previous.filter(item => item !== 'top'), 'top']);
    else if (id === 'screen-settings') openSettingsWindow({ section: 'reader' });
  };

  const toolsShown = !readOnly && (!renderReaderHeader || readerToolsVisible || tool !== 'inspect');

  return (
    <aside
      role="region"
      aria-label={t('pdfSuiteTitle')}
      dir={dir}
      data-pdf-workstation
      data-reader-shared-frame={renderReaderHeader ? true : undefined}
      data-pdf-job-id={job?.id}
      data-pdf-job-state={job?.state}
      data-pdf-action-step={job?.actionStep}
      data-reader-overlay={activeOverlay || undefined}
      data-workstation-theme={workstationTheme}
      data-immersive={immersive || undefined}
      data-pinned-chrome={pinnedChrome.join(' ')}
      data-collapsed-chrome={collapsedChrome.join(' ')}
      onPointerLeave={() => {
        if (hideChromeTimer.current) clearTimeout(hideChromeTimer.current);
        hideChromeTimer.current = setTimeout(() => setRevealedEdge(''), 400);
      }}
      ref={workstationRoot}
      onPointerMove={event => {
        if (!immersive) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - bounds.left;
        const target = event.target as HTMLElement;
        if (target.closest('header, [data-pdf-bottom-navigation]') || target.closest('aside') !== event.currentTarget) {
          if (hideChromeTimer.current) clearTimeout(hideChromeTimer.current);
          return;
        }
        const edge = readerEdge(x, event.clientY - bounds.top, bounds.width, bounds.height, dir);
        if (hideChromeTimer.current) clearTimeout(hideChromeTimer.current);
        if (edge) setRevealedEdge(edge);
        else hideChromeTimer.current = setTimeout(() => setRevealedEdge(''), 400);
      }}
      className={
        embedded
          ? `relative w-full h-full min-h-0 ${workstationTheme === 'dark' ? 'bg-canvas text-text' : 'bg-canvas text-text'} flex flex-col overflow-hidden`
          : `fixed top-12 z-50 border ${workId ? 'bottom-6 inset-x-3 mx-auto max-w-[1600px] rounded-2xl' : 'bottom-0 inset-x-0'} ${workstationTheme === 'dark' ? 'border-border bg-canvas text-text' : 'border-border bg-canvas text-text'} shadow-2xl flex flex-col overflow-hidden`
      }
    >
      {/* Keyboard focus continues to reveal the header through :focus-within. */}
      {!renderReaderHeader && (immersive || collapsedChrome.includes('top')) && <Button
        variant="secondary"
        size="sm"
        data-reader-toolbar-toggle
        aria-controls={toolbarId}
        aria-expanded={pinnedChrome.includes('top') && !collapsedChrome.includes('top')}
        aria-keyshortcuts="Alt+M"
        onClick={() => {
          setCollapsedChrome(previous => previous.filter(zone => zone !== 'top'));
          setPinnedChrome(previous => previous.includes('top') ? previous.filter(zone => zone !== 'top') : [...previous, 'top']);
        }}
        className="absolute top-1 start-1/2 -translate-x-1/2 rtl:translate-x-1/2 z-40 min-h-9 max-w-[calc(100vw-2rem)] text-primary-text shadow-sm motion-reduce:transition-none"
      >{t(pinnedChrome.includes('top') ? 'readerToolbarUnpin' : 'readerToolbarShow')}</Button>}
      {/* HEADER RIBBON */}
      {collapsedChrome.length > 0 && <details data-reader-recovery className="absolute end-2 top-2 z-[60] rounded-xl border border-border bg-surface p-2 text-text shadow-xl"><summary className="cursor-pointer text-xs">{t('pdfChromeRestore')}</summary><div className="mt-2 flex flex-col gap-1">{collapsedChrome.map(zone => <button key={zone} type="button" className="rounded-lg px-2 py-1 text-start text-xs hover:bg-canvas" onClick={() => setCollapsedChrome(previous => previous.filter(item => item !== zone))}>{t(chromeLabels[zone as keyof typeof chromeLabels])}</button>)}</div></details>}
      {/* eslint-disable-next-line react-hooks/refs -- Header callbacks defer ref-dependent operations until user events. */}
      {renderReaderHeader ? renderReaderHeader({
        viewMode: viewMode === 'double' ? 'two-column' : viewMode === 'scroll' ? 'scrolled' : 'single',
        onViewMode: value => setViewMode(value === 'two-column' ? 'double' : value === 'scrolled' ? 'scroll' : 'single'),
        zoom, onZoom: value => setZoom(clampZoom(value)),
        fitMode, onFitMode: value => { setFitMode(value); setZoom(100); },
        redactPicture: readOnly ? undefined : (pictureAt, rect) => {
          setPage(pictureAt);
          setPictureMarks(previous => [...previous, { id: `picture-${Date.now()}`, page: pictureAt, rect }]);
          setReaderToolsVisible(true); setToolDirectoryOpen(false); setDirectorySection(undefined); setMode('security'); setTool('redact');
          setCollapsedChrome(previous => previous.filter(zone => zone !== 'tools'));
        },
        openTool: readOnly ? undefined : (selected, selectedMode) => {
          if (openInHub(selected)) return;
          setReaderToolsVisible(true); setToolDirectoryOpen(false); setDirectorySection(undefined); setTool(selected); setMode(selectedMode);
          setCollapsedChrome(previous => previous.filter(zone => zone !== 'tools'));
        },
        pageOperation: readOnly ? undefined : (kind, changed) => {
          if (!session || totalPages < 1) return;
          const pages = Array.from({ length: totalPages }, (_, index) => ({ page: index + 1, sessionId: session.id, rotation: kind === 'rotate' && index + 1 === changed ? 90 : 0, blank: false, splitAfter: false })).filter(entry => kind !== 'delete' || entry.page !== changed);
          if (pages.length) void start('organize', { pages });
        },
        editPicture: readOnly ? undefined : (pictureOn, rect, payload) => {
          void (async () => {
            let image: string | undefined;
            if (payload.action === 'replace') {
              const chosen = await api().chooseAsset('image');
              if (chosen.ok === false) { setError(chosen.error); return; }
              if (!chosen.data) return;
              image = chosen.data.id;
            }
            await start('edit-image', { page: pictureOn, rect, ...payload, ...(image ? { image } : {}) });
          })();
        },
        onFit: () => { setZoom(100); setFitMode(previous => previous === 'page' ? 'width' : 'page'); },
        onReflow: readOnly ? undefined : () => setIsReflowModalOpen(true),
        onTools: readOnly ? undefined : () => { setReaderToolsVisible(value => !value); setTool('inspect'); setToolDirectoryOpen(true); setDirectorySection(undefined); setBarSection(undefined); setCollapsedChrome(previous => previous.filter(zone => zone !== 'tools')); },
        toolsSection: readerToolsVisible && toolDirectoryOpen ? barSection : undefined,
        onOpenTools: readOnly ? undefined : section => {
          const same = readerToolsVisible && toolDirectoryOpen && barSection === section;
          setReaderToolsVisible(!same); setTool('inspect'); setToolDirectoryOpen(true); setBarSection(same ? undefined : section);
          setDirectorySection(section === 'menu' ? undefined : section);
          setCollapsedChrome(previous => previous.filter(zone => zone !== 'tools'));
        },
        closeTools: () => { setReaderToolsVisible(false); setTool('inspect'); setBarSection(undefined); },
        openOcrTool: readOnly ? undefined : () => {
          setReaderToolsVisible(true);
          setToolDirectoryOpen(true);
          setDirectorySection('ocr');
          requestAnimationFrame(() => {
            const section = workstationRoot.current?.querySelector<HTMLElement>('section[data-tool-section=ocr]');
            section?.scrollIntoView({ block: 'start' });
            section?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
          });
          setTool('inspect');
          setMode('convert');
        },
        onSave: readOnly ? undefined : () => { void handleQuickSave(); },
        saveState: readOnly ? 'readonly' : output?.outputs?.length ? 'staged' : fileSave?.state ?? 'saved',
        saveLabel: readOnly ? t('docxViewOnlyBadge') : t(output?.outputs?.length ? 'pdfUnsavedPill' : fileSave?.state === 'saving' ? 'saveStateSaving' : fileSave?.state === 'saved' ? 'saveStateSaved' : fileSave?.state === 'signed' ? 'saveStateSigned' : 'saveStateRecorded'),
        saveDisabled: readOnly || !session || starting || job?.state === 'running',
        overflowItems: [
          {
            id: 'menu-document',
            label: t('readerMenuFile'),
            icon: <FileDown className="size-4" />,
            children: [
              ...(!readOnly && fileSave ? [{ label: t('exportPdfMenu'), onClick: fileSave.onExport }] : []),
              ...(readingActions?.onCompare ? [{ label: t('compareTitle'), icon: <GitCompare size={14} />, onClick: readingActions.onCompare }] : []),
              ...(!readOnly && fileSave?.onEmbedOcr ? [{ label: t('ocrEmbedTextLayer'), disabled: fileSave.embedOcrDisabled, onClick: fileSave.onEmbedOcr }] : []),
              ...(!readOnly ? [
                { label: t('pdfUndo'), icon: <RotateCcw size={14} />, separator: true, disabled: (!session && !workId) || starting || job?.state === 'running', onClick: () => { void handleUndo(); } },
                ...(fileSave?.onRedoMark ? [{ label: t('pdfPageEditorRedo'), icon: <RotateCw size={14} />, disabled: !workId || starting || job?.state === 'running', onClick: () => { void handleRedo(); } }] : []),
                { label: t('pdfVersionHistory'), icon: <History size={14} />, disabled: !session && !workId, onClick: () => { setIsVersionHistoryOpen(true); void loadVersions(); } },
              ] : []),
              { label: t('pdfOriginalPageColors'), icon: <Moon size={14} />, separator: true, onClick: () => setTintPdfPages(value => !value) },
            ],
          },
        ],
      }) : (
      <header id={toolbarId} ref={headerRef} data-pdf-header data-density={headerDensity} className="flex h-11 min-h-11 flex-nowrap items-center gap-1.5 border-b border-border px-2 bg-canvas/60 shrink-0">
        {embedded && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t('backToLibrary')}
            title={t('backToLibrary')}
            className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-border bg-surface hover:bg-canvas text-xs font-semibold text-text transition-all cursor-pointer shrink-0"
          >
            <ArrowLeft size={14} className="rtl:rotate-180 text-text-muted" />
            <span className="hidden lg:inline">{t('backToLibrary')}</span>
          </button>
        )}
        <h2 className={`${headerDensity >= 3 ? 'min-w-10' : 'min-w-16'} truncate font-bold text-sm`} dir="auto" title={session?.filename || undefined}>{session?.filename || t('pdfSuiteTitle')}</h2>
        {(inspection || nativeReading) && (
          <span data-pdf-document-page-count className="hidden shrink-0 text-[11px] text-text-muted xl:inline">
            {t('pdfDocumentPageCount', { count: totalPages })}
          </span>
        )}
        {(() => {
          const staged = !!output?.outputs?.length;
          const state = staged ? 'staged' : fileSave?.state ?? 'saved';
          const label = staged ? t('pdfUnsavedPill') : state === 'recorded' ? t('saveStateRecorded') : state === 'saving' ? t('saveStateSaving') : state === 'signed' ? t('saveStateSigned') : state === 'no-engine' || state === 'incident' ? t('saveStateRecorded') : t('pdfSavedPill');
          const warm = staged || state === 'recorded' || state === 'signed' || state === 'no-engine' || state === 'incident';
          const tone = warm ? `bg-warning/15 ${workstationTheme === 'dark' ? 'text-warning' : 'text-warning'}` : state === 'saving' ? 'bg-primary/15 text-primary-text dark:text-primary-text' : `bg-primary/15 ${workstationTheme === 'dark' ? 'text-primary-text' : 'text-primary-text'}`;
          const title = state === 'no-engine' ? t('saveStateNoEngine') : state === 'saved' && fileSave?.status?.lastSavedAt ? `${t('saveStateSaved')} · ${new Date(fileSave.status.lastSavedAt).toLocaleString(lang === 'ar' ? 'ar' : 'en-GB')}` : label;
          return <span data-pdf-save-state={state} role="status" title={title} className={`flex min-w-0 shrink items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${tone}`}>
            {!warm && state !== 'saving' && <Check size={11} aria-hidden="true" className="shrink-0" />}
            <span className={headerDensity >= 2 ? 'sr-only' : 'truncate'}>{label}</span>
            {headerDensity >= 2 && warm ? <span aria-hidden="true">•</span> : null}
          </span>;
        })()}
        <span
          role="status"
          title={t(engineStatus.status === 'ready' ? 'stirlingEngineReady' : engineStatus.status === 'starting' ? 'stirlingEngineStarting' : engineStatus.status === 'processing' ? 'stirlingEngineProcessing' : engineStatus.status === 'error' ? 'stirlingEngineError' : 'stirlingEngineStatus')}
          aria-label={t(engineStatus.status === 'ready' ? 'stirlingEngineReady' : engineStatus.status === 'starting' ? 'stirlingEngineStarting' : engineStatus.status === 'processing' ? 'stirlingEngineProcessing' : engineStatus.status === 'error' ? 'stirlingEngineError' : 'stirlingEngineStatus')}
          className={`inline-block size-2 shrink-0 rounded-full ${engineStatus.status === 'ready' ? 'bg-primary' : engineStatus.status === 'starting' ? 'bg-warning animate-pulse' : engineStatus.status === 'processing' ? 'bg-primary animate-pulse' : engineStatus.status === 'error' ? 'bg-danger' : 'bg-surface'}`}
        />

        <div className="ms-auto flex shrink-0 items-center gap-1">
          {/* Accessibility & Reflow Buttons */}
          <button
            type="button"
            tabIndex={0}
            data-pdf-accessibility-button
            onClick={() => setTool(tool === 'accessibility' ? 'inspect' : 'accessibility')}
            aria-label={t('pdfA11yCheck')}
            title={t('pdfA11yCheck')}
            className={`p-1.5 rounded-lg border transition-all cursor-pointer flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-focus ${
              tool === 'accessibility'
                ? 'bg-primary text-white border-border shadow-sm'
                : 'border-border bg-surface text-text-muted hover:text-text'
            }`}
          >
            <ShieldCheck size={14} />
            <span className="hidden xl:inline text-xs font-semibold">{t('pdfA11yCheck')}</span>
          </button>
          <button
            type="button"
            tabIndex={0}
            data-pdf-reflow-top-button
            onClick={() => setIsReflowModalOpen(true)}
            aria-label={t('pdfA11yReflowReader')}
            title={t('pdfA11yReflowReader')}
            className="p-1.5 rounded-lg border border-border bg-surface text-text-muted hover:text-text transition-all cursor-pointer flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-focus"
          >
            <BookOpen size={14} />
            <span className="hidden xl:inline text-xs font-semibold">{t('pdfA11yReflowReader')}</span>
          </button>
          {/* Compact PDF Tools & Processor Button + Popover */}
          <div className={headerDensity >= 3 ? 'hidden' : 'relative'}>
            <button
              type="button"
              onClick={() => setQuickToolsOpen(!quickToolsOpen)}
              title={t('pdfCompactToolsBtn')}
              className="flex items-center gap-1.5 rounded-lg border border-border/30 bg-primary/10 hover:bg-primary/20 px-2.5 py-1.5 text-xs text-primary-text dark:text-primary-text font-semibold transition-all cursor-pointer"
             aria-label={t('pdfCompactToolsBtn')}>
              <Cpu size={14} />
              <span className="hidden lg:inline">{t('pdfCompactToolsBtn')}</span>
            </button>

            {quickToolsOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setQuickToolsOpen(false)}
                />
                <div
                  className={`absolute end-0 top-full mt-2 w-72 rounded-xl border shadow-2xl p-3 space-y-3 z-50 ${
                    workstationTheme === 'dark'
                      ? 'bg-canvas border-border text-text'
                      : 'bg-white border-border text-text shadow-xl'
                  }`}
                  onClick={e => e.stopPropagation()}
                >
                  <div className="relative">
                    <Search className={`absolute inset-y-0 start-2.5 my-auto size-3.5 ${workstationTheme === 'dark' ? 'text-text' : 'text-text'}`} />
                    <input
                      type="search"
                      placeholder={t('pdfQuickFilterPlaceholder')}
                      value={quickToolsSearch}
                      onChange={e => setQuickToolsSearch(e.target.value)}
                      className={`w-full ${
                        workstationTheme === 'dark'
                          ? 'bg-canvas border-border text-white'
                          : 'bg-canvas border-border text-text'
                      } border rounded-lg ps-8 pe-2 py-1 text-xs outline-none focus:border-border`}
                    />
                  </div>

                  <div className="space-y-1">
                    {[
                      { id: 'manual-redact', name: t(featureKeys.redact), mode: 'security' as const, tool: 'redact' as const },
                      { id: 'compress-pdf', name: t(featureKeys.compress), mode: 'convert' as const, tool: 'compress' as const },
                      { id: 'ocr-pdf', name: t(featureKeys.ocr), mode: 'convert' as const, tool: 'ocr' as const },
                      { id: 'cert-sign', name: t(featureKeys.sign), mode: 'security' as const, tool: 'sign' as const },
                      { id: 'split', name: t(featureKeys.split), mode: 'organize' as const, tool: 'split' as const },
                      { id: 'merge', name: t(featureKeys.organize), mode: 'organize' as const, tool: 'organize' as const },
                    ]
                      .filter(item => !quickToolsSearch || item.name.toLowerCase().includes(quickToolsSearch.toLowerCase()))
                      .map(item => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setMode(item.mode);
                            setTool(item.tool);
                            setToolDirectoryOpen(false);
                            setQuickToolsOpen(false);
                          }}
                          className={`w-full text-start px-2 py-1.5 rounded-lg ${
                            workstationTheme === 'dark'
                              ? 'hover:bg-canvas text-text hover:text-white'
                              : 'hover:bg-canvas text-text hover:text-text'
                          } text-xs transition-all flex items-center justify-between cursor-pointer`}
                        >
                          <span>{item.name}</span>
                          <ChevronRight size={12} className="rtl:rotate-180 text-text" />
                        </button>
                      ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setQuickToolsOpen(false);
                      setIsToolsHubOpen(true);
                    }}
                    className="w-full py-2 rounded-lg bg-primary/20 hover:bg-primary/30 text-primary-text dark:text-primary-text border border-border/30 text-xs font-bold text-center block transition-all cursor-pointer"
                  >
                    {t('pdfMoreToolsLink')}
                  </button>
                </div>
              </>
            )}
          </div>

          <MarkupBarCompact.Provider value={headerDensity >= 2}>{markupBar}</MarkupBarCompact.Provider>
          {headerDensity === 0 && readingActions?.onCompare && <button type="button" data-compare-open aria-label={t('compareTitle')} title={t('compareTitle')} onClick={readingActions.onCompare} className="shrink-0 rounded-lg border border-border bg-surface p-1.5 text-text hover:bg-canvas"><GitCompare size={14} aria-hidden="true" /></button>}
          {headerDensity === 0 && readingActions && (
            <>
              <button type="button" onClick={readingActions.onReadAloud} aria-label={t('ttsReadAloud')} title={t('ttsReadAloud')} className="rounded-lg border border-border p-1.5 text-text hover:bg-surface"><BookOpen size={14} /></button>
              <button type="button" onClick={readingActions.onAutoScroll} aria-pressed={readingActions.autoScrolling} aria-label={t(readingActions.autoScrolling ? 'autoScrollPause' : 'autoScrollPlay')} title={t(readingActions.autoScrolling ? 'autoScrollPause' : 'autoScrollPlay')} className="rounded-lg border border-border p-1.5 text-text hover:bg-surface"><ChevronDown size={14} /></button>
              <button type="button" onClick={readingActions.onBookmark} aria-pressed={readingActions.bookmarked} aria-label={t('addBookmarkBtn')} title={t('addBookmarkBtn')} className="rounded-lg border border-border p-1.5 text-text hover:bg-surface"><Bookmark size={14} fill={readingActions.bookmarked ? 'currentColor' : 'none'} /></button>
            </>
          )}
          {annotationPanel && headerDensity < 3 && <button
            type="button"
            data-pdf-annotations-toggle
            aria-pressed={annotationPanel.open}
            aria-label={t('annotationsDrawerTitle')}
            title={t('annotationsDrawerTitle')}
            onClick={toggleAnnotations}
            className={`rounded-lg border border-border p-1.5 flex items-center gap-1 text-text hover:bg-surface ${annotationPanel.open ? 'ring-1 ring-focus bg-primary/10' : ''}`}
          ><MessageSquare size={14} />{annotationPanel.count > 0 && <span className="text-[10px] tabular-nums">{annotationPanel.count}</span>}</button>}
          {headerDensity === 0 && fileSave && <button type="button" data-export-open aria-label={t('exportPdfMenu')} title={t('exportPdfMenu')} onClick={fileSave.onExport} className="rounded-lg border border-border p-1.5 text-text hover:bg-surface"><FileDown size={14} aria-hidden="true" /></button>}
          {headerDensity === 0 && <><button
            type="button"
            disabled={(!session && !workId) || starting || job?.state === 'running'}
            onClick={() => void handleUndo()}
            className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs text-text-muted hover:text-text hover:bg-surface disabled:opacity-40 transition-all cursor-pointer"
            title={t('pdfUndo')}
           aria-label={t('pdfUndo')}>
            <RotateCcw size={13} />
            <span className="hidden 2xl:inline">{t('pdfUndo')}</span>
          </button>

          <button
            type="button"
            disabled={!session && !workId}
            onClick={() => {
              setIsVersionHistoryOpen(true);
              void loadVersions();
            }}
            className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs text-text-muted hover:text-text hover:bg-surface disabled:opacity-40 transition-all cursor-pointer"
            title={t('pdfVersionHistory')}
           aria-label={t('pdfVersionHistory')}>
            <History size={13} />
            <span className="hidden 2xl:inline">{t('pdfVersionHistory')}</span>
          </button></>}

          <button
            type="button"
            disabled={!session || starting || job?.state === 'running'}
            onClick={() => void handleQuickSave()}
            className="flex items-center gap-1 rounded-lg border border-border/30 bg-primary/10 hover:bg-primary/20 px-2.5 py-1.5 text-xs text-primary-text dark:text-primary-text font-semibold disabled:opacity-40 transition-all cursor-pointer"
            title={t('pdfSaveDocument')}
           aria-label={t('pdfSaveDocument')}>
            <Save size={13} />
            <span className="hidden md:inline">{t('save')}</span>
          </button>

          {headerDensity === 0 && <>
            <button type="button" aria-pressed={immersive} title={t('zenModePurePage')} aria-label={t('zenModePurePage')} onClick={event => { event.currentTarget.blur(); setRevealedEdge(''); setImmersive(value => !value); }} className="rounded-lg p-1.5 text-text hover:bg-surface"><Maximize2 size={14} /></button>
            {pinChrome('top')}
          </>}
          <div className="relative shrink-0">
            <button type="button" data-pdf-header-more aria-haspopup="menu" aria-expanded={headerMenuOpen} aria-label={t('pdfHeaderMore')} title={t('pdfHeaderMore')} onClick={() => setHeaderMenuOpen(open => !open)} className={`rounded-lg border border-border p-1.5 text-text hover:bg-surface ${headerMenuOpen ? 'bg-surface' : ''}`}><MoreHorizontal size={14} aria-hidden="true" /></button>
            {headerMenuOpen && <>
              <div className="fixed inset-0 z-40" onClick={() => setHeaderMenuOpen(false)} />
              <div
                role="menu"
                aria-label={t('pdfHeaderMore')}
                data-pdf-header-menu
                ref={menu => { if (menu && !menu.contains(document.activeElement)) menu.querySelector<HTMLElement>('[role^=menuitem]:not(:disabled)')?.focus(); }}
                onKeyDown={event => {
                  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                  event.preventDefault();
                  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)'));
                  const at = items.indexOf(document.activeElement as HTMLElement);
                  items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
                }}
                className="absolute end-0 top-full z-50 mt-2 w-60 max-w-[calc(100vw-1rem)] rounded-xl border border-border bg-surface p-1 text-text shadow-2xl"
              >
                {headerMenuItems.map(item => <button
                  key={item.id}
                  type="button"
                  role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                  aria-checked={item.checked}
                  data-pdf-header-item={item.id}
                  disabled={item.disabled}
                  onClick={() => runHeaderItem(item.id)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-xs hover:bg-canvas focus:bg-canvas focus:outline-none disabled:opacity-40"
                >
                  <span className="shrink-0 text-text-muted" aria-hidden="true">{item.icon}</span>
                  <span className="min-w-0 flex-1 leading-snug">{item.label}</span>
                  {item.checked && <Check size={13} aria-hidden="true" className="shrink-0 text-primary-text" />}
                </button>)}
              </div>
            </>}
          </div>
          {!embedded && (
            <button type="button" aria-label={t('studyClose')} title={t('studyClose')} onClick={onClose} className="rounded-lg p-1.5 text-text-muted hover:text-text hover:bg-canvas"><X size={16} /></button>
          )}
        </div>
      </header>
      )}
      {job?.operation === 'saved-action' && job.state === 'running' && <div role="status" data-action-progress className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-3 py-2 text-xs leading-relaxed text-text">
        <span>{t('pdfActionStep', { step: job.actionStep ?? 1, total: job.actionSteps ?? 1 })}</span>
        <button type="button" onClick={() => { void api().cancel(job.id); }} className="rounded border border-border px-2 py-1">{t('cancel')}</button>
      </div>}
      {job?.operation === 'saved-action' && job.state === 'failed' && <p role="alert" data-action-error className="shrink-0 border-b border-border bg-surface px-3 py-2 text-xs leading-relaxed text-danger">{t('pdfActionFailed', { step: job.actionStep ?? 1 })}</p>}

      {fileSave?.status?.incident && <SaveIncidentBanner status={fileSave.status} onRestore={fileSave.onRestore} onKeep={fileSave.onKeep} t={t} />}

      {/* Floating Quick-Save / Undo Toast Feedback */}
      {(quickSaveFeedback || saveNoticeText) && (
        <div role="status" data-save-feedback className="fixed top-14 inset-x-0 mx-auto w-fit z-50 flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold shadow-xl animate-bounce">
          <Check size={14} />
          <span>{quickSaveFeedback || saveNoticeText}</span>
        </div>
      )}

      {/* WORKSPACE BODY: 4-ZONE WORKSTATION LAYOUT */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* ZONE 1: FAR-LEFT ACTIVITY RAIL (44px) */}
        {!renderReaderHeader && <aside data-reader-chrome="rail" className="w-11 shrink-0 border-e border-border bg-canvas flex flex-col items-center py-3 space-y-2 z-10">
          {pinChrome('rail')}
          <button type="button" title={t('pdfRailLibrary')} aria-label={t('pdfRailLibrary')} onClick={onClose} className="size-8 rounded-xl flex items-center justify-center text-text hover:bg-surface transition-all">
            <BookOpen size={16} />
          </button>
          {[
            { id: 'organize' as const, icon: LayoutGrid, title: t('stirlingModeOrganize') },
            { id: 'view' as const, icon: Eye, title: t('stirlingModeView') },
            { id: 'security' as const, icon: Shield, title: t('stirlingModeSecurity') },
          ].map(tab => {
            const isActive = mode === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                title={tab.title}
                aria-label={tab.title}
                aria-pressed={isActive}
                onClick={() => {
                  setMode(tab.id);
                  const def = MODE_TABS.find(m => m.id === tab.id)?.defaultTool || 'inspect';
                  setTool(def);
                  setToolDirectoryOpen(false);
                }}
                className={`size-8 rounded-xl flex items-center justify-center transition-all ${
                  isActive
                    ? 'bg-primary text-white shadow-md shadow-primary/30'
                    : 'text-text hover:bg-surface'
                }`}
              >
                <Icon size={16} />
              </button>
            );
          })}
          <button type="button" title={t('pdfRailFiles')} aria-label={t('pdfRailFiles')} aria-pressed={!leftSidebarCollapsed && !collapsedChrome.includes('library')} onClick={() => { setCollapsedChrome(previous => previous.filter(zone => zone !== 'library')); setLeftSidebarCollapsed(value => !value); }} className="size-8 rounded-xl flex items-center justify-center text-text hover:bg-surface transition-all">
            <Folder size={16} />
          </button>
          <button type="button" title={t('pdfRailPipelines')} aria-label={t('pdfRailPipelines')} onClick={() => { setHubView('pipelines'); setIsToolsHubOpen(true); }} className="size-8 rounded-xl flex items-center justify-center text-warning dark:text-warning hover:bg-warning/15 transition-all">
            <Cpu size={16} />
          </button>
          <button
            type="button"
            title={t('pdfRailSearch')}
            aria-label={t('pdfRailSearch')}
            onClick={() => {
              if (readingActions?.onSearch) { readingActions.onSearch(); return; }
              setCollapsedChrome(previous => previous.filter(zone => zone !== 'library'));
              setLeftSidebarCollapsed(false);
              requestAnimationFrame(() => pageSearch.current?.focus());
            }}
            className="size-8 rounded-xl flex items-center justify-center text-text hover:bg-surface transition-all"
          >
            <Search size={16} />
          </button>

          <div className="flex-1" />

          {/* Workstation Theme Toggle */}
          <button
            type="button"
            data-pdf-page-tint
            aria-pressed={tintPdfPages}
            title={t(tintPdfPages ? 'pdfOriginalPageColors' : 'pdfEnableDarkPages')}
            aria-label={t(tintPdfPages ? 'pdfOriginalPageColors' : 'pdfEnableDarkPages')}
            onClick={() => setTintPdfPages(value => !value)}
            className={`size-8 rounded-lg flex items-center justify-center hover:bg-primary/20 focus-visible:outline-2 focus-visible:outline-focus ${tintPdfPages ? 'bg-primary/20 text-primary-text ring-1 ring-inset ring-focus' : 'text-text'}`}
          ><Moon size={15} /></button>
          <button
            type="button"
            title={t(workstationTheme === 'dark' ? 'pdfThemeLight' : workstationTheme === 'light' ? 'pdfThemeSepia' : 'pdfThemeDark')}
            aria-label={t(workstationTheme === 'dark' ? 'pdfThemeLight' : workstationTheme === 'light' ? 'pdfThemeSepia' : 'pdfThemeDark')}
            onClick={() => setWorkstationTheme(workstationTheme === 'dark' ? 'light' : workstationTheme === 'light' ? 'sepia' : 'dark')}
            className="size-8 rounded-xl flex items-center justify-center text-text hover:bg-surface transition-all"
          >
            {workstationTheme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </aside>}

        {/* ZONE 2: COLLAPSIBLE LEFT SIDEBAR (PDF Library / Active Files - 250px) */}
        {!renderReaderHeader && !leftSidebarCollapsed && (
          <aside data-reader-chrome="library" className={`w-[250px] shrink-0 border-e ${
            workstationTheme === 'dark'
              ? 'border-border bg-canvas text-text'
              : 'border-border bg-white text-text'
          } flex flex-col min-h-0 overflow-hidden hidden md:flex`}>
            {/* Header & Search */}
            {pinChrome('library')}
            <div className={`p-3 border-b ${workstationTheme === 'dark' ? 'border-border' : 'border-border'} space-y-2`}>
              <div className="flex items-center justify-between">
                <span className={`font-bold text-xs uppercase tracking-wider ${workstationTheme === 'dark' ? 'text-text' : 'text-text'}`}>{t('pdfChromeLibrary')}</span>
                <span className="text-[10px] font-mono text-primary-text dark:text-primary-text">
                  {t('pdfDocumentPageCount', { count: totalPages })}
                </span>
              </div>
              <div className="relative">
                <Search className={`absolute inset-y-0 start-2.5 my-auto size-3.5 ${workstationTheme === 'dark' ? 'text-text' : 'text-text'}`} />
                <input
                  ref={pageSearch}
                  type="search"
                  aria-label={t('pdfSearchPages')}
                  placeholder={t('pdfSearchPages')}
                  value={fileFilter}
                  onChange={e => setFileFilter(e.target.value)}
                  className={`w-full ${
                    workstationTheme === 'dark'
                      ? 'bg-canvas border-border text-white placeholder-[#686e80]'
                      : 'bg-canvas border-border text-text placeholder-[#94a3b8]'
                  } border rounded-lg ps-8 pe-2 py-1 text-xs outline-none focus:border-border`}
                />
              </div>
            </div>

            {/* RECENT PDFs with the active document as a blue pill */}
            <div className={`px-3 py-2 border-b ${workstationTheme === 'dark' ? 'border-border' : 'border-border'} space-y-1 text-[11px]`}>
              <span className={`block font-bold uppercase tracking-wider text-[10px] ${workstationTheme === 'dark' ? 'text-text' : 'text-text'}`}>{t('pdfSidebarRecent')}</span>
              {recentPdfBooks.map(book => (
                <button
                  key={book.id}
                  type="button"
                  dir="auto"
                  aria-current={book.id === workId ? 'true' : undefined}
                  onClick={() => { if (book.id !== workId) openBookForReading(book); }}
                  className={`block w-full truncate rounded-full px-2.5 py-1 text-start text-xs transition-colors ${book.id === workId ? 'bg-primary font-semibold text-white' : workstationTheme === 'dark' ? 'text-text hover:bg-canvas' : 'text-text hover:bg-surface'}`}
                >
                  {book.title}
                </button>
              ))}
            </div>

            {/* TYPES with document counts */}
            {pdfTypeCounts.length > 0 && (
              <div className={`px-3 py-2 border-b ${workstationTheme === 'dark' ? 'border-border' : 'border-border'} space-y-1`}>
                <span className={`block font-bold uppercase tracking-wider text-[10px] ${workstationTheme === 'dark' ? 'text-text' : 'text-text'}`}>{t('pdfSidebarTypes')}</span>
                <div className="flex flex-wrap gap-1">
                  {pdfTypeCounts.map(([type, count]) => (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={typeFilter === type}
                      onClick={() => setTypeFilter(current => current === type ? null : type)}
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${typeFilter === type ? 'border-border bg-primary/15 text-primary-text dark:text-primary-text' : workstationTheme === 'dark' ? 'border-border text-text' : 'border-border text-text'}`}
                    >
                      {t(PDF_TYPE_LABELS[type] ?? 'pdfTypeOther')} <span className="tabular-nums opacity-80">{count}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* FOLDERS with live Watching badge & Dynamic Watched Folders */}
            <div className={`px-3 py-2 border-b ${workstationTheme === 'dark' ? 'border-border' : 'border-border'} space-y-1.5 text-[11px]`}>
              <div className={`flex items-center justify-between ${workstationTheme === 'dark' ? 'text-text' : 'text-text'}`}>
                <span className="font-bold uppercase tracking-wider text-[10px] flex items-center gap-1">
                  <FolderInput size={11} className="text-primary-text" />
                  <span>{t('pdfWatchedFoldersTitle')}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsToolsHubOpen(true)}
                  className="text-[10px] text-primary-text hover:underline flex items-center gap-0.5 font-semibold cursor-pointer"
                  title={t('pdfWatchedFolderAdd')}
                 aria-label={t('pdfWatchedFolderAdd')}>
                  <Plus size={10} />
                  <span>{t('pdfWatchedFolderAdd')}</span>
                </button>
              </div>

              {watchedFoldersList.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setIsToolsHubOpen(true)}
                  className={`flex items-center justify-between p-1 rounded-md cursor-pointer transition-colors ${
                    workstationTheme === 'dark' ? 'hover:bg-canvas' : 'hover:bg-surface'
                  }`}
                >
                  <div className={`flex items-center gap-1.5 text-xs ${workstationTheme === 'dark' ? 'text-text' : 'text-text'}`}>
                    <FolderInput size={13} className="text-primary-text" />
                    <span className="truncate">{t('pdfNoWatchedFolders')}</span>
                  </div>
                </button>
              ) : (
                <div className="space-y-1 max-h-[85px] overflow-y-auto">
                  {watchedFoldersList.map(folder => (
                    <div
                      key={folder.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setIsToolsHubOpen(true)}
                      className={`flex items-center justify-between p-1 rounded-md cursor-pointer transition-colors ${
                        workstationTheme === 'dark' ? 'hover:bg-canvas' : 'hover:bg-surface'
                      }`}
                    >
                      <div className={`flex items-center gap-1.5 text-xs min-w-0 ${workstationTheme === 'dark' ? 'text-text' : 'text-text'}`}>
                        <FolderInput size={13} className="text-primary-text shrink-0" />
                        <span className="truncate font-medium">{folder.name}</span>
                      </div>
                      <span className={`flex items-center gap-1 text-[10px] font-bold shrink-0 ${folder.status === 'watching' ? 'text-primary-text dark:text-primary-text' : folder.status === 'paused' ? 'text-warning dark:text-warning' : 'text-danger dark:text-danger'}`}>
                        <span className={`size-1.5 rounded-full bg-current ${folder.status === 'watching' ? 'animate-pulse' : ''}`} />
                        {t(folder.status === 'watching' ? 'pdfWatchedFolderStatusWatching' : folder.status === 'paused' ? 'pdfWatchedFolderPaused' : 'pdfWatchedFolderError')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* FILES: the open document and its restorable versions */}
            <div className={`px-3 py-2 border-b ${workstationTheme === 'dark' ? 'border-border' : 'border-border'} space-y-1`}>
              <span className={`block font-bold uppercase tracking-wider text-[10px] ${workstationTheme === 'dark' ? 'text-text' : 'text-text'}`}>{t('pdfSidebarFiles')}</span>
              <div className="flex items-center gap-1.5 text-xs">
                <FileText size={13} className="shrink-0 text-primary-text" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate" dir="auto">{session?.filename || t('pdfSuiteTitle')}</span>
                <button
                  type="button"
                  disabled={!session}
                  aria-label={t('pdfVersionHistory')}
                  title={t('pdfVersionHistory')}
                  onClick={() => { setIsVersionHistoryOpen(true); void loadVersions(); }}
                  className="shrink-0 rounded-md p-1 text-primary-text hover:bg-primary/15 disabled:opacity-40 dark:text-primary-text"
                >
                  <History size={13} />
                </button>
              </div>
            </div>

            {/* Zone 2 Sub-Navigation Tabs: Thumbnails | Bookmarks | Comments */}
            <div className={`flex items-center border-b ${workstationTheme === 'dark' ? 'border-border bg-canvas' : 'border-border bg-canvas'} text-xs font-semibold p-1 gap-1 shrink-0`}>
              {[
                { id: 'thumbnails' as const, label: t('pdfThumbnailsTab'), icon: LayoutGrid },
                { id: 'bookmarks' as const, label: t('pdfBookmarksTab'), icon: Bookmark },
                { id: 'comments' as const, label: t('pdfCommentsTab'), icon: MessageSquare },
                // Study marks and review comments in one list (Wave 9.2).
                { id: 'marks' as const, label: t('marksTab'), icon: Highlighter },
              ].map(tabItem => {
                const isActive = zone2Tab === tabItem.id;
                const Icon = tabItem.icon;
                return (
                  <button
                    key={tabItem.id}
                    type="button"
                    data-zone2-tab={tabItem.id}
                    aria-pressed={isActive}
                    aria-label={tabItem.label}
                    title={tabItem.label}
                    onClick={() => setZone2Tab(tabItem.id)}
                    // Four tabs share a narrow panel: the active one shows its name, the others only their icon.
                    className={`${isActive ? 'flex-[2]' : 'flex-1'} min-w-0 flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] transition-all cursor-pointer ${
                      isActive
                        ? workstationTheme === 'dark'
                          ? 'bg-canvas text-white shadow-xs'
                          : 'bg-white text-primary-text shadow-xs'
                        : workstationTheme === 'dark'
                        ? 'text-text hover:text-white'
                        : 'text-text hover:text-text'
                    }`}
                  >
                    <Icon size={12} className="shrink-0" />
                    {isActive && <span className="truncate">{tabItem.label}</span>}
                  </button>
                );
              })}
            </div>

            {zone2Tab === 'marks' && <PdfMarksList
              items={readerIntegration?.highlights ?? []}
              reviews={comments}
              cardMarkIds={readerIntegration?.cardMarkIds}
              onMakeCard={readerIntegration?.onMakeCard}
              t={t}
              onJump={target => { setPage(target); if (!nativeReading) void start('preview', { page: target }); onPageChange?.(target); }}
            />}

            {/* TAB 1: THUMBNAILS LIST */}
            {zone2Tab === 'thumbnails' && (
              <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter(p => !fileFilter || String(p).includes(fileFilter))
                  .map(p => {
                    const isCurrent = page === p;
                    const thumbUrl = thumbnails[`current:${p}`] || thumbnails[p];
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          setPage(p);
                          if (!nativeReading) void start('preview', { page: p });
                          onPageChange?.(p);
                        }}
                        className={`w-full rounded-xl border p-1.5 text-center transition-all flex items-center gap-3 cursor-pointer ${
                          isCurrent
                            ? 'border-border bg-primary/10 shadow-sm'
                            : workstationTheme === 'dark'
                            ? 'border-border bg-canvas hover:border-border'
                            : 'border-border bg-canvas hover:border-border'
                        }`}
                      >
                        <div className={`w-14 aspect-[3/4] bg-white rounded border ${workstationTheme === 'dark' ? 'border-border' : 'border-border'} flex items-center justify-center overflow-hidden shrink-0`}>
                          <PdfPageThumbnail document={pdfDocument} page={p} image={thumbUrl} alt={`${t('page')} ${p}`} fallback={<span className="text-xs font-mono text-text-muted">{p}</span>} />
                        </div>
                        <div className="text-start min-w-0">
                          <span className={`text-xs block font-bold ${isCurrent ? 'text-primary-text dark:text-primary-text' : workstationTheme === 'dark' ? 'text-white' : 'text-text'}`}>
                            {t('page')} {p}
                          </span>
                          <span className={`text-[10px] ${workstationTheme === 'dark' ? 'text-text' : 'text-text'} block truncate`}>
                            {isCurrent ? t('pdfActivePage') : ''}
                          </span>
                        </div>
                      </button>
                    );
                  })}
              </div>
            )}

            {/* TAB 2: BOOKMARKS (OUTLINE JUMP) */}
            {zone2Tab === 'bookmarks' && (
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {inspection?.outline && inspection.outline.length > 0 ? (
                  inspection.outline
                    .filter(item => !fileFilter || item.title.toLowerCase().includes(fileFilter.toLowerCase()))
                    .map((item, idx) => {
                      const isCurrent = page === item.page;
                      return (
                        <button
                          key={`${item.title}-${item.page}-${idx}`}
                          type="button"
                          onClick={() => {
                            setPage(item.page);
                            if (!nativeReading) void start('preview', { page: item.page });
                            onPageChange?.(item.page);
                          }}
                          style={{ marginInlineStart: `${item.level * 12}px` }}
                          className={`w-full text-start p-2 rounded-lg border text-xs transition-all flex items-center justify-between cursor-pointer ${
                            isCurrent
                              ? 'border-border bg-primary/10 font-bold text-primary-text dark:text-primary-text'
                              : workstationTheme === 'dark'
                              ? 'border-border bg-canvas hover:border-border text-text'
                              : 'border-border bg-canvas hover:border-border text-text'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Bookmark size={12} className="shrink-0 text-primary-text" />
                            <span className="truncate">{item.title}</span>
                          </div>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-subtle/20 shrink-0 ms-2">
                            p. {item.page}
                          </span>
                        </button>
                      );
                    })
                ) : (
                  <div className="text-center py-8 px-2 space-y-3">
                    <Bookmark className="size-7 mx-auto text-text-muted/50" />
                    <p className="text-xs text-text-muted">{t('pdfNoBookmarks')}</p>
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        disabled={!session || starting || job?.state === 'running'}
                        onClick={() => void start('inspect')}
                        className="w-full py-1.5 rounded-lg border border-border bg-surface hover:bg-canvas text-xs font-semibold"
                      >
                        {t('pdfSuiteInspect')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('view');
                          setTool('edit-toc');
                          setToolDirectoryOpen(false);
                        }}
                        className="w-full py-1.5 rounded-lg bg-primary/15 hover:bg-primary/25 border border-border/30 text-primary-text dark:text-primary-text text-xs font-bold"
                      >
                        {t('stirlingEditToc')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: COMMENTS & ANNOTATIONS */}
            {zone2Tab === 'comments' && (
              <div className="flex-1 overflow-y-auto p-3 flex flex-col space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-text-muted">{comments.length} {t('pdfCommentsTab')}</span>
                  {comments.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleClearAllComments()}
                      className="text-[11px] text-danger hover:text-danger underline cursor-pointer"
                    >
                      {t('pdfClearAllComments')}
                    </button>
                  )}
                </div>

                {/* Add Comment Input */}
                <div className={`p-2.5 rounded-xl border ${workstationTheme === 'dark' ? 'bg-canvas border-border' : 'bg-canvas border-border'} space-y-2`}>
                  <span className="text-[11px] font-bold block">{t('pdfAddComment')} ({t('page')} {page})</span>
                  <textarea
                    dir="auto"
                    rows={2}
                    placeholder={t('pdfCommentTextPlaceholder')}
                    value={newCommentText}
                    onChange={e => setNewCommentText(e.target.value)}
                    className={`w-full text-xs p-2 rounded-lg border outline-none ${
                      workstationTheme === 'dark' ? 'bg-canvas border-border text-white' : 'bg-white border-border text-text'
                    }`}
                  />
                  <div className="flex items-center gap-2">
                    <input
                      dir="auto"
                      placeholder={t('pdfCommentAuthorPlaceholder')}
                      value={newCommentAuthor}
                      onChange={e => setNewCommentAuthor(e.target.value)}
                      className={`flex-1 text-[11px] px-2 py-1 rounded border outline-none ${
                        workstationTheme === 'dark' ? 'bg-canvas border-border text-white' : 'bg-white border-border text-text'
                      }`}
                    />
                    <button
                      type="button"
                      disabled={!newCommentText.trim() || !session?.id}
                      onClick={() => void handleAddComment()}
                      className="px-2.5 py-1 rounded-lg bg-primary hover:bg-primary text-white text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                    >
                      <Plus size={13} className="inline me-0.5" />
                      {t('pdfAddComment')}
                    </button>
                  </div>
                </div>

                {/* Comments List */}
                {loadingComments ? (
                  <div className="text-center py-6 text-xs text-text-muted">
                    <div className="inline-block size-4 border-2 border-border border-t-transparent rounded-full animate-spin mb-1" />
                  </div>
                ) : comments.length === 0 ? (
                  <div className="text-center py-8 text-xs text-text-muted border border-dashed border-border rounded-xl p-4">
                    <MessageSquare className="size-6 mx-auto mb-2 text-text-muted/50" />
                    <p>{t('pdfNoComments')}</p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {comments.map(c => (
                      <article
                        key={c.id}
                        className={`p-2.5 rounded-xl border text-xs space-y-2 ${
                          page === c.page
                            ? 'border-border/60 bg-primary/5'
                            : workstationTheme === 'dark'
                            ? 'border-border bg-canvas'
                            : 'border-border bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[11px] text-primary-text">{c.author || t('uiUser')}</span>
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-subtle/30 text-text-muted">
                            {t('uiPageShort', { page: c.page })}
                          </span>
                        </div>
                        <p dir="auto" className="leading-relaxed whitespace-pre-wrap">{c.text}</p>

                        {/* Replies list */}
                        {c.replies?.map(r => (
                          <div key={r.id} className="border-s-2 border-border/40 ps-2 py-0.5 space-y-0.5">
                            <span className="text-[10px] font-semibold text-text-muted block">{r.author}</span>
                            <p dir="auto" className="text-[11px]">{r.text}</p>
                          </div>
                        ))}

                        {/* Action Buttons */}
                        <div className="flex items-center justify-between pt-1 border-t border-border/30 text-[11px]">
                          <button
                            type="button"
                            onClick={() => handleLocateComment(c)}
                            className="text-primary-text hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <ExternalLink size={11} />
                            <span>{t('pdfLocateInDocument')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setReplyingToCommentId(replyingToCommentId === c.id ? null : c.id)}
                            className="text-text-muted hover:text-text underline cursor-pointer"
                          >
                            {t('pdfCommentReply')}
                          </button>
                        </div>

                        {/* Reply Input Form */}
                        {replyingToCommentId === c.id && (
                          <div className="pt-2 space-y-1.5">
                            <input
                              dir="auto"
                              placeholder={t('pdfCommentReplyPlaceholder')}
                              value={commentReplyText}
                              onChange={e => setCommentReplyText(e.target.value)}
                              className={`w-full text-xs p-1.5 rounded border outline-none ${
                                workstationTheme === 'dark' ? 'bg-canvas border-border text-white' : 'bg-canvas border-border text-text'
                              }`}
                            />
                            <button
                              type="button"
                              disabled={!commentReplyText.trim()}
                              onClick={() => void handleReplyComment(c)}
                              className="w-full py-1 rounded bg-primary hover:bg-primary text-white text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                            >
                              <CornerDownRight size={11} className="inline me-1" />
                              {t('pdfCommentSendReply')}
                            </button>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </div>
            )}
          </aside>
        )}

        {/* CENTER HIGH-DPI CANVAS VIEWPORT OR MULTI-TOOL PAGE EDITOR */}
        <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden relative" style={{ backgroundColor: workstationTheme === 'dark' ? '#111317' : workstationTheme === 'sepia' ? '#eae5db' : '#eef1f5' }}>
          {session && (mode === 'organize' || organizerOpenedFor === session.id) && (
            <div aria-hidden={mode !== 'organize' || undefined} data-pdf-arranging={mode === 'organize' || undefined} data-beside-tools={renderReaderHeader && toolsShown ? barSection ? 'start' : 'end' : undefined} style={{ display: mode === 'organize' ? 'flex' : 'none' }} className="w-full h-full overflow-hidden flex-col data-[beside-tools=start]:ps-[290px] data-[beside-tools=end]:pe-[290px]">
              <React.Suspense fallback={null}>
              <PdfPageEditor
                ref={pageEditorRef}
                key={`${session.id}:${totalPages}:${workingFileUrl ?? ''}`}
                session={session}
                totalPages={totalPages}
                thumbnails={thumbnails}
                document={pdfDocument}
                busy={starting || job?.state === 'running'}
                theme={workstationTheme}
                onLeave={() => { setMode('view'); setTool('inspect'); setToolDirectoryOpen(true); }}
                onViewPage={p => {
                  setPage(p);
                  setTool('inspect');
                  setMode('view');
                  setToolDirectoryOpen(true);
                  if (!fileUrl) void start('preview', { page: p });
                  onPageChange?.(p);
                }}
                onApply={plan => {
                  const sanitizedPlan = plan.map(item => ({
                    ...(typeof item.page === 'number' ? { page: item.page } : {}),
                    sessionId: item.sessionId || session.id,
                    rotation: item.rotation || 0,
                    blank: item.blank || false,
                    splitAfter: item.splitAfter === true,
                  }));
                  void start('organize', { pages: sanitizedPlan });
                }}
              />
              </React.Suspense>
            </div>
          )}
          <div className={mode === 'organize' && session ? 'absolute inset-0 invisible pointer-events-none flex flex-col' : 'contents'}>
          {/* Central Scrollable Canvas */}
          <div className="relative flex-1 min-h-0 min-w-0 overflow-hidden flex items-center justify-center">
            {displayFileUrl && (
              <div className={`pdf-viewport-container w-full h-full${showPagePreview ? ' invisible' : ''}`} dir="ltr">
                <PdfNativeViewer
                  {...(readerIntegration ? (({ onMakeCard: _omitted, ...rest }) => rest)(readerIntegration) : undefined)}
                  onPdfDocLoaded={handlePdfDocument}
                  theme={workstationTheme}
                  tintPages={tintPdfPages}
                  fileUrl={displayFileUrl}
                  currentPage={page}
                  totalPages={nativeTotalPages}
                  onTotalPagesLoaded={handleNativePageCount}
                  onPageChange={handleNativePageChange}
                  viewMode={viewMode === 'double' ? 'two-column' : viewMode === 'scroll' ? 'scrolled' : 'single'}
                  zoom={zoom / 100}
                  fitMode={fitMode}
                />
                {showReadingOrderOverlay && (
                  <PdfReadingOrderOverlay
                    pageNumber={page}
                    items={readingOrderItems}
                    isTagged={isReadingOrderTagged}
                  />
                )}
              </div>
            )}
            {showPagePreview && preview && (
              <div className="absolute inset-0 overflow-auto p-4 flex">
              <div
                dir="ltr"
                data-pdf-page-preview
                className={`relative m-auto shrink-0 bg-white shadow-2xl rounded-sm overflow-hidden select-none touch-none max-w-full${canvasUse === 'box' ? ' cursor-crosshair' : ''}`}
                style={{
                  width: `${preview.width * (zoom / 100)}px`,
                  aspectRatio: `${preview.width}/${preview.height}`,
                }}
                onPointerDown={event => {
                  if (canvasUse !== 'box') return;
                  drag.current = point(event);
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerUp={event => {
                  const begin = drag.current;
                  if (!begin) return;
                  const end = point(event);
                  drag.current = null;
                  if (Math.abs(end[0] - begin[0]) > 3 && Math.abs(end[1] - begin[1]) > 3) {
                    setPage(preview.page);
                    setBoxPage(preview.page);
                    setRect([
                      Math.max(0, Math.min(begin[0], end[0])),
                      Math.max(0, Math.min(begin[1], end[1])),
                      Math.min(preview.width, Math.max(begin[0], end[0])),
                      Math.min(preview.height, Math.max(begin[1], end[1])),
                    ]);
                  }
                }}
              >
                {/* High-DPI rendered page */}
                <img
                  src={preview.image}
                  alt={t('pdfPagePreview', { page: preview.page })}
                  draggable={false}
                  className="w-full h-full pointer-events-none block"
                />

                {/* The boxes waiting to be redacted: the page is seen as it will be covered, through the boxes. */}
                {canvasUse === 'box' && redactionMarks.filter(mark => mark.page === preview.page).map((mark, index) => (
                  <div
                    key={index}
                    data-redaction-box
                    className="absolute border border-danger bg-danger/30 pointer-events-none"
                    style={{
                      left: `${(mark.rect[0] / preview.width) * 100}%`,
                      top: `${(mark.rect[1] / preview.height) * 100}%`,
                      width: `${((mark.rect[2] - mark.rect[0]) / preview.width) * 100}%`,
                      height: `${((mark.rect[3] - mark.rect[1]) / preview.height) * 100}%`,
                    }}
                  />
                ))}

                {/* Box drawn for a tool that places something on the page */}
                {canvasUse === 'box' && boxPage === preview.page && (
                  <div
                    className="absolute border-2 border-border bg-primary/15 pointer-events-none"
                    style={{
                      left: `${(rect[0] / preview.width) * 100}%`,
                      top: `${(rect[1] / preview.height) * 100}%`,
                      width: `${((rect[2] - rect[0]) / preview.width) * 100}%`,
                      height: `${((rect[3] - rect[1]) / preview.height) * 100}%`,
                    }}
                  />
                )}

                {/* Text Blocks highlighting */}
                {canvasUse === 'text' &&
                  inspection?.pages
                    .find(item => item.page === preview.page)
                    ?.blocks.filter(block => block.text.trim()).map((block, index) => (
                      <button
                        key={index}
                        type="button"
                        aria-label={t('pdfEditBlock', { text: block.text.slice(0, 80) })}
                        title={block.text}
                        onPointerDown={event => event.stopPropagation()}
                        onClick={() => setPicked({ text: block.text.trim() })}
                        className="absolute z-10 border border-transparent hover:border-border hover:bg-primary/10 cursor-pointer"
                        style={{
                          left: `${(block.x / preview.width) * 100}%`,
                          top: `${(block.y / preview.height) * 100}%`,
                          width: `${(block.width / preview.width) * 100}%`,
                          height: `${(block.height / preview.height) * 100}%`,
                        }}
                      />
                    ))}
              </div>
              </div>
            )}
          </div>

          </div>
        </div>

        {toolsShown && <aside data-reader-chrome="tools" data-tools-side={renderReaderHeader && barSection ? 'start' : 'end'} className={`w-[290px] shrink-0 ${renderReaderHeader && barSection ? '' : 'border-s'} border-border bg-surface text-text ${
          // KEY-749: opened from Menu, Edit, Organize or Convert, the panel slides in on the bar's start side, beside
          // those buttons, as in Acrobat (mirrored in Arabic); the wrench still opens it on the end side.
          renderReaderHeader ? `absolute ${barSection ? 'start-0 border-e z-50' : 'end-0 z-40'} top-11 bottom-0 max-w-full flex shadow-2xl` : mode === 'organize' ? 'hidden md:flex' : 'flex'
        } flex-col min-h-0 overflow-y-auto p-3 space-y-3.5 text-sm select-none backdrop-blur-md`}>
          {renderReaderHeader ? (
            <div className="flex items-center justify-between border-b border-border pb-2">
              <span className="text-xs font-bold text-text">{t('pdfDirectoryTitle')}</span>
              <Button variant="ghost" size="sm" onClick={() => { setReaderToolsVisible(false); setTool('inspect'); }} aria-label={t('close')}>
                <X size={14} />
              </Button>
            </div>
          ) : pinChrome('tools')}
          {annotationPanel?.open ? <div data-pdf-annotations-panel className="flex-1 min-h-0 overflow-hidden">{annotationPanel.content}</div> : <>
          {/* PDF Processor Status Bar (shown only in standalone Workstation) */}
          {!renderReaderHeader && (
            <div className="p-3 rounded-xl border border-border bg-surface-raised space-y-1.5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-text flex items-center gap-1.5">
                  <Cpu size={14} className="text-primary-text" />
                  {t('pdfProcessorLiveTitle')}
                </span>
                <span role="status" className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                  engineStatus.status === 'ready' || engineStatus.status === 'processing'
                    ? 'bg-primary/10 text-primary-text dark:text-primary-text border border-border/20'
                    : 'bg-warning/10 text-warning dark:text-warning border border-warning/20'
                }`}>
                  {t(engineStatus.status === 'ready' || engineStatus.status === 'processing' ? 'pdfEngineLive' : engineStatus.status === 'starting' ? 'stirlingEngineStarting' : 'pdfEngineOffline')}
                </span>
              </div>
              <p className="text-[10px] text-text-muted font-mono">
                {t('pdfProcessorTelemetry', {
                  pipelines: processorTelemetry.activePipelines,
                  today: processorTelemetry.processedToday,
                  folders: processorTelemetry.watchedFolders ?? watchedFoldersList.length,
                })}
              </p>
            </div>
          )}

          {/* Tool Directory / Tools View */}
          {toolDirectoryOpen ? (
            <PdfToolDirectory
              onRunAction={action => { void start('saved-action', { action }); }}
              capabilities={capabilities}
              labels={featureKeys}
              disabled={!session || starting || job?.state === 'running'}
              ocrIntegration={ocrIntegration}
              defaultSection={directorySection}
              onlySection={barSection && barSection !== 'menu' ? barSection : undefined}
              prefix={barSection === 'menu' ? <React.Suspense fallback={null}><ReaderFileMenu currentBookId={workId}
                onSave={readOnly ? undefined : () => { void handleQuickSave(); }} saveDisabled={readOnly || !session || starting || job?.state === 'running'}
                onExportPdf={!readOnly && fileSave ? fileSave.onExport : undefined}
                onSaveAsOther={() => { setBarSection('convert'); setDirectorySection('convert'); }}
                onCombine={() => { setHubInitialTool('merge'); setIsToolsHubOpen(true); }}
                onProtect={() => { setHubInitialTool('add-password'); setIsToolsHubOpen(true); }} /></React.Suspense> : undefined}
              onSelect={(selected, selectedMode) => {
                if (openInHub(selected)) return;
                setRequestedEditSubtool(undefined);
                setTool(selected);
                setMode(selectedMode);
                setToolDirectoryOpen(false);
              }}
            />
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="w-fit gap-1 text-xs text-text-muted hover:text-text"
              onClick={() => setToolDirectoryOpen(true)}
            >
              <ChevronLeft size={14} className="rtl:rotate-180" />
              {t('pdfDirectoryBack')}
            </Button>
          )}
          {session && !toolDirectoryOpen && (
            <React.Suspense fallback={null}>
              <PdfWorkstationTools
              getOrganizerPages={mode === 'organize' ? () => {
                if (pageEditorRef.current?.sessionId !== session.id) throw new Error('Organizer unavailable');
                return pageEditorRef.current.getPages();
              } : undefined}
              onAppendPages={mode === 'organize' ? pages => {
                if (pageEditorRef.current?.sessionId !== session.id) throw new Error('Organizer unavailable');
                pageEditorRef.current.appendPages(pages);
              } : undefined}
              key={`${session.id}:${tool}:${requestedEditSubtool ?? ''}`}
              tool={tool}
              mode={mode}
              initialEditSubtool={requestedEditSubtool}
              session={session}
              page={page}
              rect={rect}
              inspection={inspection}
              output={output}
              thumbnails={thumbnails}
              boxDrawn={boxPage === page}
              picked={picked}
              job={job}
              initialMarks={pictureMarks}
              onMarks={setRedactionMarks}
              onCanvasUse={handleCanvasUse}
              text={text}
              setText={setText}
              busy={starting || job?.state === 'running'}
              run={(op, pl) => void start(op, pl)}
              onPage={p => {
                setPage(p);
                onPageChange?.(p);
                void start('preview', { page: p });
              }}
              onSource={src => extraSessions.current.push(src.id)}
            />
            </React.Suspense>
          )}

          {/* Job State & Diagnostics */}
          {(error || job?.error) && (
            <p role="alert" className="text-xs text-danger">
              {t(
                job?.error === 'text-does-not-fit'
                  ? 'pdfTextDoesNotFit'
                  : job?.error === 'signed-document-locked'
                  ? 'pdfSignedLocked'
                  : error === 'source-required'
                  ? 'pdfSuiteSourceRequired'
                  : error === 'encrypted' || job?.error === 'encrypted'
                  ? (job?.operation === 'encrypt' && lastEncryptUsedPassword ? 'pdfWrongPassword' : 'pdfSuiteEncrypted')
                  : error === 'source-changed' || job?.error === 'source-changed'
                  ? 'pdfSuiteSourceChanged'
                  : error === 'engine-missing' || job?.error === 'engine-missing'
                  ? 'pdfEngineComponentMissing'
                  : job?.error === 'redaction-unverified'
                  ? 'pdfRedactionUnverified'
                  : (job?.error && PDF_REASONS[job.error]) || 'pdfSuiteFailure',
              )}
              {job?.error === 'redaction-unverified' && job.errorPages?.length ? ` ${t('pdfRedactionUnverifiedPages', { pages: job.errorPages.join(lang === 'ar' ? '، ' : ', ') })}` : ''}
            </p>
          )}

          {job?.state === 'running' && (
            <div role="status" data-pdf-running-status className="p-3 rounded-xl border border-border/30 bg-primary/10 flex items-center justify-between gap-2">
              <p className="text-xs text-primary-text dark:text-primary-text">
                {job.operation === 'saved-action'
                  ? t('pdfActionStep', { step: (job.actionStep ?? 1).toLocaleString(lang), total: (job.actionSteps ?? 1).toLocaleString(lang) })
                  : job.total > 0 && job.current > 0
                    ? t('pdfSuiteProgress', { current: job.current.toLocaleString(lang), total: job.total.toLocaleString(lang) })
                    : t('pdfToolWorking')}
              </p>
              <button
                type="button"
                data-pdf-running-stop
                onClick={() => {
                  void window.electronAPI.pdfEditor
                    .cancel(job.id)
                    .then(() => window.electronAPI.pdfEditor.status(job.id))
                    .then(res => {
                      if (res.ok) setJob(res.data);
                    })
                    .catch(() => setError('storage'));
                }}
                className="shrink-0 text-xs font-semibold underline text-primary-text dark:text-primary-text cursor-pointer"
              >
                {t('pdfSuiteCancel')}
              </button>
            </div>
          )}

          {!output?.outputs && outcomeNotes}
          {saved && <p role="status" className="text-xs text-primary-text font-bold">{t('pdfSuiteSaved')}</p>}

          <button
            type="button"
            data-pdf-tools-home
            onClick={() => setIsToolsHubOpen(true)}
            className="w-full py-2 rounded-xl bg-primary/15 hover:bg-primary/25 border border-border/30 text-primary-text text-xs font-bold transition-all text-center block mt-3"
          >
            {t('pdfMoreToolsLink')}
          </button>
          {output?.outputs && (
            <section ref={stagedOutputs} data-pdf-staged-outputs aria-label={t('pdfUnsavedPill')} className="sticky -bottom-3 z-10 -mx-3 -mb-3 mt-auto space-y-2 border-t border-border bg-surface-raised p-3 shadow-[0_-6px_16px_-8px_rgb(0_0_0/0.15)]">
              <p role="status" className="flex items-start gap-2 text-sm font-semibold leading-relaxed text-primary-text">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span data-pdf-replaced={outcome?.replaced}>{outcome?.replaced !== undefined ? t('pdfWordsReplaced', { count: outcome.replaced }) : t('pdfToolNamedDone', { tool: t(featureKeys[output.operation as PdfCapability['feature']] ?? 'pdfUnsavedPill') })}</span>
              </p>
              {outcome?.notice && <p data-pdf-notice={outcome.notice} className="text-xs leading-relaxed text-text">{pdfNotice(t, lang, outcome.notice, outcome.noticePages)}</p>}
              <p className="text-xs leading-relaxed text-text-muted">{t('pdfStagedHint')}</p>
              {stagedPdf && session?.sha256 && stagedLockJobId === output.id && (
                <p role="note" data-pdf-lock-overwrite-warning className="rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-2 text-xs leading-relaxed text-text">
                  {t('pdfLockOverwriteWarning')}
                </p>
              )}
              {stagedPdf ? <>
                {session?.sha256 && <Button data-pdf-save-here className="w-full gap-2" disabled={stagedBusy} onClick={() => void saveStaged(0, 'overwrite')}><Save className="size-4" aria-hidden="true" />{t('pdfSaveHere')}</Button>}
                <Button data-pdf-save-copy variant={session?.sha256 ? 'secondary' : undefined} className="w-full" disabled={stagedBusy} onClick={() => void saveStaged(0, 'copy')}>{t('pdfSaveNewFile')}</Button>
                <Button data-pdf-undo-change variant="ghost" size="sm" className="w-full gap-2" disabled={stagedBusy} onClick={() => void undoChange()}><RotateCcw className="size-4 rtl:-scale-x-100" aria-hidden="true" />{t('pdfUndoChange')}</Button>
                <p data-pdf-new-file-hint className="text-xs leading-relaxed text-text-muted">{t('pdfNewFileNamed', { name: proposedOutputName(output, 0) })}</p>
                {session?.sha256 && <p className="text-xs leading-relaxed text-text-muted">{t('pdfOldKept')}</p>}
                <details className="text-xs">
                  <summary className="cursor-pointer text-text-muted hover:text-text">{t('pdfSaveOtherWays')}</summary>
                  <div className="space-y-2 pt-2">
                    <label className="block space-y-1"><span>{t('pdfSaveMode')}</span>
                      <select value={saveMode} onChange={event => setSaveMode(event.target.value as typeof saveMode)} className="block w-full rounded border border-border bg-canvas p-2">
                        <option value="new-work">{t('pdfSaveWork')}</option>
                        {session?.workId && <option value="edition">{t('pdfSaveEdition')}</option>}
                      </select>
                    </label>
                    <label className="block space-y-1"><span>{t('pdfDocumentTitle')}</span>
                      <input dir="auto" value={title} onChange={event => setTitle(event.target.value)} className="block w-full rounded border border-border bg-canvas p-2" />
                    </label>
                    <Button variant="secondary" size="sm" className="w-full" disabled={stagedBusy || !title.trim()} onClick={() => void saveStaged(0, session?.workId ? saveMode : 'new-work')}>{t('save')}</Button>
                  </div>
                </details>
              </> : <div className="max-h-48 space-y-2 overflow-y-auto">{output.outputs.map((item, index) => (
                <Button key={`${item.filename}:${index}`} data-pdf-save-output variant="secondary" className="w-full break-all" disabled={stagedBusy} onClick={() => void saveStaged(index, 'copy')}>{t('pdfSaveOutput', { name: proposedOutputName(output, index) })}</Button>
              ))}</div>}
            </section>
          )}
          </>}
        </aside>}
      </div>

      {/* Standalone Stirling-PDF Tools & Processor Hub Modal */}
      {isToolsHubOpen && (
        <React.Suspense fallback={null}>
          <StirlingToolsHub
            initialView={hubView}
            initialToolId={hubInitialTool}
            initialBookId={workId}
            onOpenInteractiveTool={openInteractiveHubTool}
            actionsPanel={<PdfSavedActions disabled={!session || starting || job?.state === 'running'} available={capabilities.filter(item => item.available).map(item => item.feature)} labels={featureKeys} onRun={action => { setIsToolsHubOpen(false); void start('saved-action', { action }); }} />}
            onClose={() => { setHubView('columns'); setHubInitialTool(undefined); setIsToolsHubOpen(false); }}
          />
        </React.Suspense>
      )}

      {/* Version History Drawer */}
      {!readOnly && isVersionHistoryOpen && (
        <Layer>
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 transition-opacity"
            onClick={() => setIsVersionHistoryOpen(false)}
          />
          <aside
            dir={dir}
            role="dialog"
            aria-label={t('pdfVersionHistory')}
            data-pdf-versions-drawer
            className={`fixed top-0 bottom-0 end-0 z-50 w-80 sm:w-96 shadow-2xl border-s flex flex-col ${
              workstationTheme === 'dark'
                ? 'bg-canvas border-border text-text'
                : 'bg-white border-border text-text'
            }`}
          >
            {/* Drawer Header */}
            <div className={`p-4 border-b ${workstationTheme === 'dark' ? 'border-border' : 'border-border'} flex items-center justify-between`}>
              <div className="flex items-center gap-2">
                <History className="size-5 text-primary-text" />
                <div>
                  <h3 className="text-sm font-bold">{t('pdfVersionHistory')}</h3>
                  <p className={`text-[10px] ${workstationTheme === 'dark' ? 'text-text' : 'text-text'}`}>
                    {session?.filename || t('uiPdfDocument')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsVersionHistoryOpen(false)}
                className={`p-1.5 rounded-lg ${workstationTheme === 'dark' ? 'hover:bg-canvas text-text' : 'hover:bg-canvas text-text'} transition-colors cursor-pointer`}
               aria-label={t('close')}>
                <X size={16} />
              </button>
            </div>

            {/* Notification Banner */}
            {versionActionMessage && (
              <div className="mx-4 mt-3 p-2.5 rounded-xl bg-primary/15 border border-border/30 text-primary-text dark:text-primary-text text-xs font-semibold flex items-center gap-2">
                <Check size={14} />
                <span>{versionActionMessage}</span>
              </div>
            )}

            <div className="p-4 text-[11px] text-text-muted space-y-2.5">
              <p>{t('pdfVersionHistoryDesc')}</p>
              {(fileSave?.onUndoMark || fileSave?.onRedoMark) && (
                <div className="flex items-center gap-2">
                  {fileSave?.onUndoMark && (
                    <button
                      type="button"
                      data-history-undo-btn
                      disabled={revertingBatch !== null}
                      onClick={() => void handleUndo()}
                      className="flex-1 py-1.5 px-2.5 rounded-lg border border-border bg-surface hover:bg-primary/10 text-text text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <RotateCcw size={12} />
                      <span>{t('undo')}</span>
                    </button>
                  )}
                  {fileSave?.onRedoMark && (
                    <button
                      type="button"
                      data-history-redo-btn
                      disabled={revertingBatch !== null}
                      onClick={() => void handleRedo()}
                      className="flex-1 py-1.5 px-2.5 rounded-lg border border-border bg-surface hover:bg-primary/10 text-text text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <RotateCw size={12} />
                      <span>{t('pdfPageEditorRedo')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Versions List */}
            <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-4">
              {loadingVersions ? (
                <div className="text-center py-10 text-xs text-text-muted">
                  <div className="inline-block size-5 border-2 border-border border-t-transparent rounded-full animate-spin mb-2" />
                  <p>{t('pdfVersionsLoading')}</p>
                </div>
              ) : markHistory.length === 0 && versions.length === 0 ? (
                <div className="text-center py-12 px-4 rounded-xl border border-dashed border-border space-y-2">
                  <History className="size-8 mx-auto text-text-muted/50" />
                  <p className="text-xs text-text-muted">{t('pdfVersionEmpty')}</p>
                </div>
              ) : (
                <>
                  {markHistory.length > 0 && (() => {
                    const newestActiveBatch = markHistory.find(item => item.status === 'active')?.batch ?? null;
                    const kindKey = { highlight: 'historyKindHighlight', note: 'historyKindNote', question: 'historyKindQuestion', bookmark: 'historyKindBookmark', quote: 'historyKindQuote' } as const;
                    const shapeKey = {
                      text: 'markupToolText', pin: 'markKindNote', highlight: 'historyKindHighlight',
                      underline: 'markupToolUnderline', strike: 'markupToolStrike', rect: 'markupToolRect',
                      oval: 'markupToolOval', arrow: 'markupToolArrow', area: 'markupToolArea',
                      stamp: 'markupToolStamp', measure: 'markupToolMeasure', marker: 'markKindMarker',
                    } as const;
                    const actionKey = { save: 'historyActionSave', trash: 'historyActionTrash', restore: 'historyActionRestore' } as const;
                    return (
                    <section data-mark-history-list className="space-y-2">
                      <h4 className="text-[11px] font-bold uppercase tracking-wide text-text-muted">
                        {t('pdfMarkHistoryHeading')}
                      </h4>
                      {markHistory.map(entry => {
                        const kindLabel = entry.shape && shapeKey[entry.shape as keyof typeof shapeKey]
                          ? t(shapeKey[entry.shape as keyof typeof shapeKey])
                          : t(kindKey[entry.kind as keyof typeof kindKey] || 'historyKindNote');
                        const actionLabel = t(entry.action?.startsWith('comment') ? 'historyActionComment' : actionKey[entry.action as keyof typeof actionKey] || 'historyActionOther');
                        const originLabel = t(entry.origin === 'reader' ? 'historyOriginReader' : 'historyOriginNotes');
                        const isLatestActive = entry.status === 'active' && entry.batch === newestActiveBatch;
                        return (
                          <div
                            key={entry.batch}
                            data-mark-history-entry={entry.batch}
                            data-mark-history-status={entry.status}
                            className="p-3 rounded-xl border bg-canvas border-border space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-xs">{kindLabel} — {actionLabel}</span>
                                  {entry.page !== null && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-surface border border-border text-text-muted text-[9px] font-semibold">
                                      {t('page')} {entry.page}
                                    </span>
                                  )}
                                  {isLatestActive && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-primary/20 text-primary-text text-[9px] font-bold">
                                      {t('uiCurrent')}
                                    </span>
                                  )}
                                  {entry.status === 'undone' && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-subtle/30 text-text-muted text-[9px] font-semibold">
                                      {t('pdfMarkHistoryUndone')}
                                    </span>
                                  )}
                                  {entry.status === 'branch' && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[9px] font-semibold">
                                      {t('pdfMarkHistoryBranch')}
                                    </span>
                                  )}
                                </div>
                                {entry.preview && (
                                  <p dir="auto" className="text-[11px] text-text-muted line-clamp-2 break-words bg-surface/70 rounded px-2 py-1">
                                    {entry.preview}
                                  </p>
                                )}
                                <span className="text-[10px] text-text-muted block">
                                  {originLabel} · {new Date(entry.at).toLocaleString(lang)}
                                </span>
                              </div>
                            </div>
                            <div className="pt-2 border-t border-border/40 flex flex-wrap items-center gap-1.5">
                              {entry.status === 'active' && (
                                <button
                                  type="button"
                                  data-revert-mark-batch={entry.batch}
                                  disabled={revertingBatch !== null}
                                  onClick={() => void handleRevertMarkBatch(entry.batch)}
                                  className="flex-1 py-1.5 px-2 rounded-lg border border-border bg-surface hover:bg-primary/10 text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-40"
                                >
                                  <RotateCcw size={12} />
                                  <span>{t('pdfMarkHistoryRevert')}</span>
                                </button>
                              )}
                              {entry.status === 'undone' && (
                                <button
                                  type="button"
                                  data-redo-mark-batch={entry.batch}
                                  disabled={revertingBatch !== null}
                                  onClick={() => void handleRedoMarkBatch(entry.batch)}
                                  className="flex-1 py-1.5 px-2 rounded-lg bg-primary/15 border border-primary/30 text-primary-text hover:bg-primary/25 text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-40"
                                >
                                  <RotateCw size={12} />
                                  <span>{t('pdfMarkHistoryRedoTo')}</span>
                                </button>
                              )}
                              {(entry.status === 'branch' || (entry.status === 'active' && !isLatestActive && entry.action !== 'trash')) && (
                                <button
                                  type="button"
                                  data-restore-mark-batch={entry.batch}
                                  disabled={revertingBatch !== null}
                                  onClick={() => void handleRestoreMarkBatch(entry.batch)}
                                  className="flex-1 py-1.5 px-2 rounded-lg border border-border bg-surface hover:bg-primary/10 text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-40"
                                >
                                  <History size={12} />
                                  <span>{t('pdfMarkHistoryRestore')}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </section>
                    );
                  })()}

                  {versions.length > 0 && (
                    <section data-file-versions-list className="space-y-2">
                      <h4 className="text-[11px] font-bold uppercase tracking-wide text-text-muted">
                        {t('pdfFileVersionsHeading')}
                      </h4>
                      {versions.map((ver, idx) => {
                        const sizeFormatted = ver.size > 1024 * 1024
                          ? `${(ver.size / (1024 * 1024)).toFixed(2)} MB`
                          : `${Math.round(ver.size / 1024)} KB`;
                        return (
                          <div
                            key={ver.filename}
                            className={`p-3 rounded-xl border transition-all ${
                              workstationTheme === 'dark'
                                ? 'bg-canvas border-border hover:border-border'
                                : 'bg-canvas border-border hover:border-border'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2 mb-2">
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-xs">
                                    {idx === 0 ? t('pdfVersionLatest') : t('pdfVersionNumber', { number: versions.length - idx })}
                                  </span>
                                  {idx === 0 && (
                                    <span className="px-1.5 py-0.2 rounded-full bg-primary/20 text-primary-text text-[9px] font-bold">
                                      {t('uiCurrent')}
                                    </span>
                                  )}
                                </div>
                                <span className={`text-[10px] ${workstationTheme === 'dark' ? 'text-text' : 'text-text'} block font-mono mt-0.5`}>
                                  {ver.dateStr || new Date(ver.timestamp).toLocaleString(lang)}
                                </span>
                              </div>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-subtle/20 text-text-muted">
                                {sizeFormatted}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 pt-2 border-t border-border/40">
                              <button
                                type="button"
                                disabled={starting}
                                onClick={() => void handleRestoreVersion(ver.filename)}
                                className="flex-1 py-1.5 rounded-lg bg-primary hover:bg-primary text-white text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-40"
                              >
                                <RotateCcw size={12} />
                                <span>{t('pdfVersionRestore')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteVersion(ver.filename)}
                                className={`p-1.5 rounded-lg border border-danger/30 text-danger hover:bg-danger/10 transition-colors cursor-pointer`}
                                title={t('pdfVersionDelete')}
                               aria-label={t('pdfVersionDelete')}>
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </section>
                  )}
                </>
              )}
            </div>
          </aside>
        </Layer>
      )}

      {tool === 'accessibility' && (
        <React.Suspense fallback={null}>
          <PdfAccessibilityDrawer
            isOpen={true}
            onClose={() => setTool('inspect')}
            filePath={filePath || session?.filename || fileUrl}
            workId={workId || session?.workId || undefined}
            readingPage={preview?.page || initialPage || 1}
            onOpenReflow={() => setIsReflowModalOpen(true)}
            showReadingOrder={showReadingOrderOverlay}
            onToggleReadingOrder={(show, order, isTagged) => {
              setShowReadingOrderOverlay(show);
              if (order) setReadingOrderItems(order);
              if (isTagged !== undefined) setIsReadingOrderTagged(isTagged);
            }}
            onReportLoaded={(rep) => setA11yReport(rep.base)}
          />
        </React.Suspense>
      )}

      {isReflowModalOpen && (
        <React.Suspense fallback={null}>
          <PdfReflowModal
            isOpen={isReflowModalOpen}
            onClose={() => setIsReflowModalOpen(false)}
            currentPage={preview?.page || initialPage || 1}
            totalPages={totalPages || 1}
            onPageChange={(p) => {
              if (onPageChange) onPageChange(p);
              if (preview) setPreview({ ...preview, page: p });
            }}
            {...reflowPageText(readPageText?.(preview?.page || initialPage || 1), loadPageText ? undefined : {
              text: a11yReport?.pageTexts?.[String(preview?.page || initialPage || 1)] || inspection?.pages.find(p => p.page === (preview?.page || initialPage || 1))?.text,
              unmapped: a11yReport?.pageHasUnmapped?.[String(preview?.page || initialPage || 1)],
            })}
            loadPageText={loadPageText}
            docTitle={session?.filename}
            defaultDirection={lang === 'ar' ? 'rtl' : 'ltr'}
          />
        </React.Suspense>
      )}
    </aside>
  );
}
