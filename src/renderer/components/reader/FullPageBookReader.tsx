'use client';
import { OcrRunCard, pagesToRead, readPages, type OcrRunProgress } from './OcrBookRun';
import { createPortal } from 'react-dom';
import { Layer } from '../ui/Layer';
import { useProgressFeedback } from '../../hooks/useProgressFeedback';
import { PictureActions } from './PictureActions';
import type { SelectedPicture } from '../../../shared/reader-picture';
import type { PictureMenu } from './PdfPictureLayer';
import { clampZoom, zoomNotch } from '../../libs/reader/pdf-zoom';
import { ctrlWheelStep } from '../../hooks/useCtrlWheelZoom';
import { useToast } from '../ui/Toast';
import { STAMPS, measurementLabel } from '../../../shared/pdf-study-tools';
import { loadedTranslations as translations } from '../../locales/loader';
import { openUrlInFeedBrowser } from '../../utils/feed-navigation';

import React, { useState, useLayoutEffect, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  EyeOff,
  BookOpen,
  FileText,
  Plus,
  Trash2,
  X,
  FileCode,
  Eye,
  Loader2,
  Highlighter,
  MessageSquare,
  Columns2,
  Rows2,
  Maximize2,
  ChevronRight,
  ChevronLeft,
  Sparkles,
  AlertCircle,
  Hash,
  ListTree,
  Palette,
  ZoomIn,
  ZoomOut,
  AlignRight,
  AlignLeft,
  ALargeSmall,
  ChevronsDown,
  Ellipsis,
  Gauge,
  ListPlus,
  Layers,
  Image as ImageIcon,
  SlidersHorizontal,
  Glasses,
  Zap,
  BookMarked,
  Scroll,
  ArrowRightLeft,
  Bookmark,
  PenTool,
  Copy,
  Underline,
  Check,
  Search,
  ScanText,
  CheckCircle2,
  BookA,
  Headphones,
  Cloud,
  Puzzle,
  Brain,
  Lightbulb,
  Lock,
  MessageSquareQuote,
} from 'lucide-react';
import { createPdfPasswordHolderId, getPdfPassword, releasePdfPassword } from '../../../shared/pdf-password';
import { highlightItem, oneMenu } from '../actions/one-menu';
import { Menu } from '../ui/Menu';
import type { TranslationKey } from '../../translations';
import { useOptionalTab, useTabKeysActive, useTabReading, useTabView, useThemeLanguage, useWorkspaceLibraryActions } from '../context/WorkspaceContext';
import { useAddonEnabled } from '../features/useAddons';
import { readSnapshot } from '../../../shared/workspace-tabs';
import { DocumentLoader, detectFormat } from '../../libs/reader/document-loader';
import { paginateBookSections, type FormattedPage } from '../../libs/reader/epub-paginator';
import { chaptersFromPages, inlineBlobImages } from '../../libs/reader/book-pdf-export';
import { openKnowledgeCard } from '../../libs/knowledge-card-context';
import type {
  BookDoc,
  BookFormat,
  TOCItem,
  ReaderViewMode,
  ReaderTheme,
  FocusAidMode,
} from '../../libs/reader/types';
import {
  getReaderStyles,
  transformClassicalGlosses,
  getViewportCssVariables,
  getPdfThemeFilter,
} from '../../libs/reader/typography';
import { ReaderHeader } from './ReaderHeader';
import { ReaderSidePanel } from './ReaderSidePanel';
import { PdfMarksList } from './PdfMarksList';
import { ReaderCardsPanel } from './ReaderCardsPanel';
import { useReaderChrome } from './useReaderChrome';
import type { PdfReview } from '../../../shared/types/pdf-collaboration';
import chromeStyles from './reader-chrome.module.css';
import { Chip } from '../ui/Chip';
import { IconButton } from '../ui/Button';
import { getOcrStatusChipInfo, type OcrStatusState } from './pdf-tool-catalogue';
import { ZenCornerHotspots } from './ZenCornerHotspots';
import { StepCircle } from '../steps/StepCircle';
import { useAddToPathway } from '../steps/AddToPathway';
import { ReaderShortcutSheet } from './ReaderMarkupBar';
import { ReaderToolDock, useToolDockPrefs } from './ReaderToolDock';
import { useOpenFiles } from './useOpenFiles';
// KEY-749: reading mode's bar loads the first time reading mode is turned on.
const ReaderReadingPill = React.lazy(() => import('./ReaderReadingPill').then(module => ({ default: module.ReaderReadingPill })));
import { PdfMarkupProvider } from './PdfMarkupLayer';
import { DEFAULT_MARKER, MARKER_STORAGE_KEY, parseMarkerPrefs, wordInkOf, type MarkerPrefs } from '../../../shared/line-marker';
import { PdfMarkPopover } from './PdfMarkPopover';
import { HighlightToCardPopover, type HighlightToCardTarget } from './HighlightToCardPopover';
import { deriveCardMarkIds, detectPassageLocale } from '../../../shared/highlight-to-card';
import { annotationPage } from '../../../shared/annotation-location';
import { COMMENT_DRAFT, ReaderComments, commentColor, type ReaderCommentsHandle } from './ReaderComments';
import { DocumentPropertiesDialog, PagePointerTools, PrintPagesDialog, ReaderPageMenu, type PagePointer } from './ReaderPageMenu';
import { commentPlace, locationColor, patchLocation } from '../../../shared/reader-comments';
import { clearTextMarks, squeeze, wordsOccurrence, wrapWords } from '../../libs/reader/text-marks';
// KEY-762: heavy Reader dialogs load only when opened.
const PdfCompareDialog = React.lazy(() => import('./PdfCompareDialog').then(m => ({ default: m.PdfCompareDialog })));
const RSVPOverlay = React.lazy(() => import('./RSVPOverlay').then(m => ({ default: m.RSVPOverlay })));
const SplitPaneReader = React.lazy(() => import('./SplitPaneReader').then(m => ({ default: m.SplitPaneReader })));
const DictionaryLookupModal = React.lazy(() => import('./DictionaryLookupModal').then(m => ({ default: m.DictionaryLookupModal })));
const AISettingsModal = React.lazy(() => import('../ai/AISettingsModal').then(m => ({ default: m.AISettingsModal })));
const TTSLyricsView = React.lazy(() => import('../tts/TTSLyricsView').then(m => ({ default: m.TTSLyricsView })));
const AudiobookPairingDialog = React.lazy(() => import('../audiobook/AudiobookPairingDialog').then(m => ({ default: m.AudiobookPairingDialog })));
const CloudSyncModal = React.lazy(() => import('../sync/CloudSyncModal').then(m => ({ default: m.CloudSyncModal })));
const ReaderPluginsModal = React.lazy(() => import('../plugins/ReaderPluginsModal').then(m => ({ default: m.ReaderPluginsModal })));
const PdfWorkstationPanel = React.lazy(() => import('./PdfWorkstationPanel').then(m => ({ default: m.PdfWorkstationPanel })));
const OcrInspectorDrawer = React.lazy(() => import('./OcrInspectorDrawer').then(m => ({ default: m.OcrInspectorDrawer })));
const PdfAccessibilityDrawer = React.lazy(() => import('./PdfAccessibilityDrawer').then(m => ({ default: m.PdfAccessibilityDrawer })));
const PdfReflowModal = React.lazy(() => import('./PdfReflowModal').then(m => ({ default: m.PdfReflowModal })));
import { isTextTool, markKind, markPage, shapeLocation, textStyleOf, type MarkKind, type MarkupTool, type ShapeMark, type TextStyle } from '../../../shared/pdf-markup';
import {
  buildEpubCfi,
  serializeEpubLocation,
  parseEpubLocation,
  extractMarkPage,
  isEpubLocation,
} from '../../../shared/epub-marks';
import { QuestionCardEditor } from '../knowledge/QuestionCardEditor';
import { useAssistant, type AssistantReader } from '../ai/AssistantContext';
import { readerSelectionCard, type ReaderStudySource } from '../../../shared/reader-study-selection';
import type { KnowledgeCard, SaveCardInput } from '../../../shared/types/knowledge-cards';
import { KNOWLEDGE_CARD_SAVED } from '../../libs/knowledge-card-context';
import { selectionStudyLocation, resolveStudyCfi, revealStudyRange } from '../../libs/reader/epub-study-location';
import { bookCfiTarget, bookStudyTarget } from '../../../shared/study-notes';
import { consumePendingPage, consumePendingCfi, STUDY_BOOK_LOCATION } from '../../utils/study-navigation';
import { markHistoryShortcut, readerShortcut } from '../../libs/reader/reader-shortcuts';
import { colorKeys } from './ReaderMarkupBar';
import { matchesShortcut } from '../actions/shortcuts';
import { openExplainBack } from '../ai/ExplainBackModal';
import { isTextEntry } from '../actions/context-actions';
import { ZenSelectionMenu } from './ZenSelectionMenu';
import { ZenTocDrawer } from './ZenTocDrawer';
import { ZenFootnotePopover } from './ZenFootnotePopover';
import type { KnowledgeItemDTO, KnowledgeType } from '../../../shared/types/knowledge';
import { ReadingRuler } from './ReadingRuler';
import { ParagraphOverlay } from './ParagraphOverlay';
import { AnnotationsDrawer } from './AnnotationsDrawer';
import { InkCanvasOverlay } from './InkCanvasOverlay';
import { InBookSearchDrawer } from './InBookSearchDrawer';
import { AUTO_SCROLL_PAGE_SECONDS, autoScroller } from '../../libs/reader/auto-scroll';
import { useTTSAudio, type TTSProviderNoticeKind } from '../../hooks/useTTSAudio';
import { TTSMiniPlayer } from '../tts/TTSMiniPlayer';
import type { AudiobookPairingData } from '../../../shared/types/audio';
import type { OcrPageResult, OcrDocumentResult, OcrLanguage } from '../../../shared/types/ocr';
import type { SearchableSection } from '../../libs/search/in-book-search';
import type { AnnotationDTO, AnnotationPayload, InkStroke } from '../../../shared/types/annotation';
import type { BookBibliographicInfo, BookWithAnnotations } from '../../../shared/types/export';
import {
  clearCssCustomHighlights,
  setActiveSelectionHighlight,
  clearActiveSelectionHighlight,
  renderTempSelectionOverlay,
  removeTempSelectionOverlay,
  injectHighlightStyles,
  findRangesForText,
  findSentenceRanges,
  setActiveTtsHighlight,
  clearActiveTtsHighlight,
  HIGHLIGHT_COLORS,
} from '../../libs/reader/highlight-manager';
import { useReaderPanels } from './useReaderPanels';
import { ComicSpread } from './ComicSpread';
import { ReflowableSpread } from './ReflowableSpread';
import { PdfReadingOrderOverlay } from './PdfReadingOrderOverlay';
import type {
  PdfAccessibilityReadingOrderItem,
  PdfAccessibilityBaseReport,
} from '../../../shared/types/pdf-accessibility';
import {
  applyWordCorrection,
  applyStoredCorrections,
  resolveAndMigratePageCorrections,
} from '../../../shared/ocr-suspects';
import {
  loadPersistedOcrPages,
  ocrPageScopeKey,
  savePersistedOcrPage,
} from '../../../shared/utils/ocr-overlay-layout';
import { ocrEngineName, ocrFallbackMessage } from './ocr-status';
import { useOcrEngines } from './useOcrEngines';
import { blockOf, sentenceBeside, sentenceKept } from '../../utils/sentence-beside';
import { PdfNativeViewer, type PdfSelectionInfo, type NormalizedRect } from './PdfNativeViewer';
import { BookFileMissingScreen, BookLoadErrorScreen } from './BookFileMissingScreen';
import { useReadingSessions } from '../../hooks/useReadingSessions';
import { reflowPageText } from '../../../shared/pdf-accessibility-utils';
import { pageContentText } from '../../../shared/utils/pdf-page-text';
import { SPEECH_SETTINGS_URL, segmentTextIntoSentences, sentenceOfSelection } from '../../../shared/utils/tts-text';
import { readerAssetUrl } from '../../../shared/utils/reader-asset-url';
import { addPlaceToList } from '../lists/PersonalListControls';
import { useMaterialSave } from '../../hooks/useMaterialSave';
import { EMBED_OCR_ON_SAVE_KEY } from '../../../shared/material-save';
import { splitExtractedPdfPages } from '../../../shared/utils/pdf-page-split';
import { saveReaderKnowledge } from '../../libs/reader/save-reader-knowledge';
import { registerCloseGuard } from '../../utils/close-guard';
import { ExportPdfDialog, SaveCloseDialog } from './FileSaveUi';
import { ModestyBookContext } from './PdfModestyLayer';
import { useBookModesty } from './book-modesty';
import { PdfModestyNoticeModal } from './PdfModestyNoticeModal';
import { Modal } from '../ui/Modal';
import { createBookQuotePayload, requestSendToManuscript } from '../../../shared/manuscript-transfer';
import { formatPassageWithAnnotations } from '../../utils/share-with-annotations';
import { onFullScreenExit, setWindowFullScreen } from '../../libs/reader/window-full-screen';

const PDF_TEXT_DELAY_MS = 2500;

/** Text size of a reflowing book, in pixels: from a page of text to one word filling the view (KEY-508). */
const clampFontSize = (size: number): number => Math.min(216, Math.max(6, Math.round(size)));

export const FullPageBookReader: React.FC = () => {
  const { activeBook } = useTabView();
  return <SourceBookReader key={`${activeBook?.id}:${activeBook?.sourceId ?? ''}:${activeBook?.filePath ?? ''}`} />;
};

// Reader state, including OCR results and pending corrections, belongs to the open source.
/** KEY-419: where the reader starts: below the titlebar, the tab row and the back/forward strip (0 when absent). */
const readerTopOffset = (): number => (typeof document === 'undefined' ? 0 : Math.max(0, ...['[data-workspace-tab-row]', '[data-workspace-history-row]'].map(selector => document.querySelector(selector)?.getBoundingClientRect().bottom ?? 0)));

const SourceBookReader: React.FC = () => {
  // KEY-419: a hidden tab (kept alive) ignores keys; its window-level key handlers check this first.
  const keysActive = useTabKeysActive();
  const readerTab = useOptionalTab();
  const { t, lang: workspaceLang, dir: workspaceDir } = useThemeLanguage();
  const { activeBook, closeReaderToLibrary } = useTabView();
  const {
    readingPage,
    setReadingPage,
    splitOrientation,
    setSplitOrientation,
    bookNotes,
    deletePageNote,
  } = useTabReading();
  const { getBooks, deleteBook, relinkBookPath } = useWorkspaceLibraryActions();
  const pdfToolsEnabled = useAddonEnabled('pdfTools');

  const panels = useReaderPanels();
  const chrome = useReaderChrome(activeBook?.id, panels.activePanel, panels.setters);
  // The modesty filter for this book: off by default for Arabic books, switched in the menu (KEY-654).
  const bookModesty = useBookModesty(activeBook);
  const [showPdfModestyNotice, setShowPdfModestyNotice] = useState(false);
  useEffect(() => { setShowPdfModestyNotice(false); }, [activeBook?.id]);
  const [fileMissing, setFileMissing] = useState(false);
  const [documentLoadFailed, setDocumentLoadFailed] = useState(false);
  const [documentReloadTick, setDocumentReloadTick] = useState(0);
  const handleRelinkedBook = useCallback((newFilePath: string) => {
    if (!activeBook?.id) return;
    setFileMissing(false);
    setDocumentLoadFailed(false);
    relinkBookPath(activeBook.id, newFilePath);
  }, [activeBook?.id, relinkBookPath]);
  const handleRemoveMissingBook = useCallback(async () => {
    if (!activeBook?.id) return;
    await deleteBook(activeBook.id);
  }, [activeBook?.id, deleteBook]);
  const readerSnapshotRef = useRef({ workId: activeBook?.id, sourceId: activeBook?.sourceId, readingPage, splitOrientation });
  useEffect(() => { readerSnapshotRef.current = { workId: activeBook?.id, sourceId: activeBook?.sourceId, readingPage, splitOrientation }; });
  const registerSnapshot = readerTab?.registerSnapshot;
  useEffect(() => {
    if (!registerSnapshot) return;
    return registerSnapshot({
      saveState: () => ({
        version: 1,
        data: {
          workId: readerSnapshotRef.current.workId,
          sourceId: readerSnapshotRef.current.sourceId,
          readingPage: readerSnapshotRef.current.readingPage,
          splitOrientation: readerSnapshotRef.current.splitOrientation,
        },
      }),
      restoreState: snapshot => {
        const data = readSnapshot<{ readingPage?: number; splitOrientation?: 'vertical' | 'horizontal' | 'none' | 'full_notes' }>(snapshot, 1, {
          readingPage: v => typeof v === 'number' && Number.isFinite(v) && v >= 1,
          splitOrientation: v => v === 'vertical' || v === 'horizontal' || v === 'none' || v === 'full_notes',
        });
        if (data.readingPage !== undefined) setReadingPage(data.readingPage);
        if (data.splitOrientation !== undefined) setSplitOrientation(data.splitOrientation);
      },
    });
  }, [registerSnapshot, setReadingPage, setSplitOrientation]);
  const [focusMode, setFocusMode] = useState(false);
  // KEY-749: Esc, or the OS, can end true full screen; Full view ends with it. Closing the reader leaves full screen.
  useEffect(() => onFullScreenExit(() => setFocusMode(false)), []);
  useEffect(() => () => { void setWindowFullScreen(false); }, []);
  const [pdfReviews, setPdfReviews] = useState<PdfReview[]>([]);
  const isDocumentPanelOpen = panels.activePanel === 'document';
  const setIsDocumentPanelOpen = panels.setters.document;
  const [selectedText, setSelectedText] = useState('');
  const { openWith: openAssistant, registerReader: registerAssistantReader } = useAssistant();
  const [studyDraft, setStudyDraft] = useState<SaveCardInput | null>(null);
  const reviewSaving = useRef(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [activeRange, setActiveRange] = useState<Range | null>(null);
  const [newNoteText, setNewNoteText] = useState('');
  const [filterMode, setFilterMode] = useState<'current_page' | 'all_pages'>('current_page');
  const [viewType, setViewType] = useState<'text_manuscript' | 'native_pdf'>('native_pdf');
  const [legacyPdfWork, setLegacyPdfWork] = useState<string | null>(null);
  const [assetUrl, setAssetUrl] = useState<string | null>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfSourceRevision, setPdfSourceRevision] = useState(0);
  useEffect(() => {
    if (!pdfToolsEnabled) return;
    return window.electronAPI?.pdfEditor?.onSourceChanged(source => {
      if (source.workId === activeBook?.id) setPdfSourceRevision(previous => previous + 1);
    });
  }, [activeBook?.id, pdfToolsEnabled]);

  const currentSourceId = activeBook?.sourceId ?? null;
  const sourcesCount = activeBook?.sourceCount ?? 0;
  const [pdfTotalPages, setPdfTotalPages] = useState<number>(1);
  const [isLoadingFile, setIsLoadingFile] = useState(false);

  // Multi-Format Reader Engine State
  const [bookDoc, setBookDoc] = useState<BookDoc | null>(null);
  const [detectedFormat, setDetectedFormat] = useState<BookFormat>(() => {
    return activeBook?.filePath ? detectFormat(activeBook.filePath) : 'PDF';
  });
  const effectiveFormat = activeBook?.filePath ? detectFormat(activeBook.filePath) : detectedFormat;
  const isDocx = effectiveFormat === 'DOCX';
  const isPdfWorkstationActive = effectiveFormat === 'PDF' && legacyPdfWork !== activeBook?.id;
  const isPdfLikeReader = (effectiveFormat === 'PDF' || isDocx) && legacyPdfWork !== activeBook?.id;
  const isComic = ['CBZ', 'CBR', 'CBT', 'CB7'].includes(effectiveFormat);
  const isReflowable = [
    'EPUB',
    'MOBI',
    'AZW',
    'AZW3',
    'FB2',
    'FBZ',
    'TXT',
    'MD',
    'HTML',
  ].includes(effectiveFormat);
  const [readerDirection, setReaderDirection] = useState<'rtl' | 'ltr'>('ltr');
  const chosenDirectionRef = useRef(false);
  const isTocOpen = panels.activePanel === 'toc';
  const setIsTocOpen = panels.setters['toc'];
  const [currentSectionHtml, setCurrentSectionHtml] = useState<string>('');
  const [comicPageUrl, setComicPageUrl] = useState<string | null>(null);
  const [secondComicPageUrl, setSecondComicPageUrl] = useState<string | null>(null);
  const [isWideComicPage, setIsWideComicPage] = useState<boolean>(false);

  // Zen Viewport & Edge Sensors State
  const [isTopBarVisible, setIsTopBarVisible] = useState<boolean>(false);
  const [isBottomBarVisible, setIsBottomBarVisible] = useState<boolean>(false);
  const [isIdle, setIsIdle] = useState<boolean>(false);
  const isTocPinned = panels.tocPinned;
  const setIsTocPinned = panels.pinToc;
  const isKnowledgeDrawerOpen = panels.activePanel === 'knowledge';
  const setIsKnowledgeDrawerOpen = panels.setters['knowledge'];
  const [knowledgeItems, setKnowledgeItems] = useState<KnowledgeItemDTO[]>([]);
  const [marksLoading, setMarksLoading] = useState(true);
  const [marksError, setMarksError] = useState(false);
  const [previousJumpPage, setPreviousJumpPage] = useState<number | null>(null);
  const [autoCropMargins, setAutoCropMargins] = useState<boolean>(false);
  const [pdfFitMode, setPdfFitMode] = useState<'Fit' | 'FitH' | 'FitV'>('FitH');
  const [activeFootnote, setActiveFootnote] = useState<{
    index: string | number;
    text: string;
    x: number;
    y: number;
  } | null>(null);

  const [pdfSelectionInfo, setPdfSelectionInfo] = useState<PdfSelectionInfo | null>(null);
  const [pendingSelection, setPendingSelection] = useState<PdfSelectionInfo | null>(null);
  const [pdfToc, setPdfToc] = useState<TOCItem[]>([]);
  const isTopBarHoveredRef = useRef(false);
  const isBottomBarHoveredRef = useRef(false);
  const topHideTimerRef = useRef<NodeJS.Timeout | null>(null);
  const bottomHideTimerRef = useRef<NodeJS.Timeout | null>(null);

  const idleTimerRef = useRef<NodeJS.Timeout | null>(null);
  const topHoverTimerRef = useRef<NodeJS.Timeout | null>(null);
  const bottomHoverTimerRef = useRef<NodeJS.Timeout | null>(null);
  useEffect(() => {
    return () => {
      removeTempSelectionOverlay();
      clearActiveSelectionHighlight();
      clearCssCustomHighlights();
      if (typeof window !== 'undefined') {
        window.getSelection()?.removeAllRanges();
      }
    };
  }, []);
  const readerRootRef = useRef<HTMLDivElement>(null);

  // EPUB & Reflowable Pagination State
  const [paginatedPages, setPaginatedPages] = useState<FormattedPage[]>([]);
  const [tocPageMap, setTocPageMap] = useState<Map<string | number, number>>(new Map());
  const [isPaginating, setIsPaginating] = useState<boolean>(false);
  const [pdfDocProxy, setPdfDocProxy] = useState<import('../../libs/reader/pdf-view-document').PdfViewDocument | null>(null);

  // View Modes & Typography State
  const [viewMode, setViewMode] = useState<ReaderViewMode>('single');
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>('sepia');
  const [fontFamily, setFontFamily] = useState<string>('amiri');
  const [readerFontSize, setReaderFontSize] = useState<number>(18);
  const zoomStepRef = useRef<((step: 1 | -1, event: WheelEvent) => void) | null>(null);
  // KEY-335 follow-up: the selection menu opens where the mouse was released (as in Acrobat), not always at the top.
  const [releaseAnchor, setReleaseAnchor] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const release = (event: PointerEvent) => {
      if (event.button !== 0 || !contentContainerRef.current?.contains(event.target as Node)) return;
      setReleaseAnchor({ x: event.clientX, y: event.clientY });
    };
    const keyboard = (event: KeyboardEvent) => { if (!keysActive.current) return; if (event.shiftKey && event.key.startsWith('Arrow')) setReleaseAnchor(null); };
    document.addEventListener('pointerup', release, true);
    document.addEventListener('keydown', keyboard, true);
    return () => { document.removeEventListener('pointerup', release, true); document.removeEventListener('keydown', keyboard, true); };
  }, [keysActive]);
  const [lineSpacing, setLineSpacing] = useState<number>(1.85);
  const [paragraphSpacing, setParagraphSpacing] = useState<number>(0.8);
  const [margin, setMargin] = useState<number>(28);
  const [brightness, setBrightness] = useState<number>(100);
  const [contrast, setContrast] = useState<number>(100);
  const [wideComicSpread, setWideComicSpread] = useState<boolean>(true);

  // Panels & Focus Aids
  const isSettingsOpen = panels.activePanel === 'settings';
  const setIsSettingsOpen = panels.setters['settings'];
  const [activeFocusAid, setActiveFocusAid] = useState<FocusAidMode>('none');
  const [isParallelReading, setIsParallelReading] = useState<boolean>(false);
  const [parallelOrientation, setParallelOrientation] = useState<'vertical' | 'horizontal'>('vertical');
  const contentContainerRef = useRef<HTMLDivElement>(null);

  // Extracted PDF Text State
  const [extractedFullText, setExtractedFullText] = useState<string>('');
  const [extractedPages, setExtractedPages] = useState<string[]>([]);
  const [nativePdfTextPages, setNativePdfTextPages] = useState<Set<number>>(new Set());
  const [isExtractingText, setIsExtractingText] = useState<boolean>(false);
  const [extractionFailed, setExtractionFailed] = useState<boolean>(false);
  const [scannedInfo, setScannedInfo] = useState<{ numPages: number; totalChars: number } | null>(null);
  const [passwordHolderId] = useState(() => createPdfPasswordHolderId('reader'));
  const [pdfLockedForPath, setPdfLockedForPath] = useState<string | null>(null);
  const pdfPasswordLocked = Boolean(activeBook?.filePath && pdfLockedForPath === activeBook.filePath);
  const [pdfPasswordUnlockTick, setPdfPasswordUnlockTick] = useState<number>(0);

  // Release any in-memory PDF passwords held by this reader tab when the book changes or the tab closes.
  useEffect(() => () => {
    releasePdfPassword(passwordHolderId);
  }, [activeBook?.filePath, passwordHolderId]);

  const handlePdfPasswordRequired = useCallback(() => {
    setPdfLockedForPath(activeBook?.filePath ?? null);
    setIsExtractingText(false);
  }, [activeBook?.filePath]);

  const handlePdfPasswordUnlocked = useCallback(() => {
    setPdfLockedForPath(null);
    setIsExtractingText(true);
    setExtractionFailed(false);
    setPdfPasswordUnlockTick(n => n + 1);
  }, []);

  // Annotations & Freehand Ink State (KEY-137)
  const [annotations, setAnnotations] = useState<AnnotationDTO[]>([]);
  const isAnnotationsDrawerOpen = panels.activePanel === 'annotations';
  const setIsAnnotationsDrawerOpen = panels.setters['annotations'];
  const [isInkModeActive, setIsInkModeActive] = useState<boolean>(false);
  // Markup tools (Wave 8.3): the armed tool, and the lock that keeps it armed after one use. A text tool armed is the
  // old "keep highlighter on": a selection is saved at once in that style.
  const [markupTool, setMarkupTool] = useState<MarkupTool>('select');
  const [markupLocked, setMarkupLocked] = useState(false);
  // KEY-749: the floating tool dock beside the page; its tools, place, fading and hiding are kept across books.
  const [dockPrefs, setDockPrefs] = useToolDockPrefs();
  // KEY-822: the highlighter draws on pages without text; which of the pages on screen those are, the pages say.
  const [markerPrefs, setMarkerPrefs] = useState<MarkerPrefs>(() => { try { return parseMarkerPrefs(localStorage.getItem(MARKER_STORAGE_KEY)); } catch { return DEFAULT_MARKER; } });
  const saveMarkerPrefs = useCallback((next: MarkerPrefs) => { setMarkerPrefs(next); try { localStorage.setItem(MARKER_STORAGE_KEY, JSON.stringify(next)); } catch { /* kept for this session */ } }, []);
  const [wordlessPages, setWordlessPages] = useState<ReadonlySet<number>>(() => new Set());
  const tellPageWords = useCallback((page: number, words: boolean) => setWordlessPages(before => {
    if (before.has(page) === !words) return before;
    const next = new Set(before); if (words) next.delete(page); else next.add(page); return next;
  }), []);
  // KEY-749, layout C: reading mode swaps the top bar and the dock for a small bar at the foot of the page.
  const [readingMode, setReadingMode] = useState(false);
  // KEY-751: in reading mode the bar (and its F11 handler) is gone, so F11 still reaches Full view from here.
  const fullViewFromReadingRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!readingMode) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || !matchesShortcut(event, 'reader-focus', 'reader')) return;
      event.preventDefault();
      fullViewFromReadingRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [readingMode]);
  // KEY-750: Ctrl+O opens files from anywhere in the reader, as the Menu's Open… does.
  const { openFiles, openPaths } = useOpenFiles();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!matchesShortcut(event, 'reader-open', 'reader')) return;
      event.preventDefault();
      void openFiles();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openFiles]);
  const isInstantHighlightMode = isTextTool(markupTool);
  const toggleMarkupLock = useCallback(() => {
    if (markupLocked) { setMarkupLocked(false); setMarkupTool('select'); }
    else { setMarkupLocked(true); setMarkupTool(tool => (tool === 'select' ? 'highlight' : tool)); }
  }, [markupLocked]);
  const chooseMarkupTool = useCallback((tool: MarkupTool) => setMarkupTool(current => (current === tool ? 'select' : tool)), []);
  const stopMarkup = useCallback(() => { setMarkupTool('select'); setMarkupLocked(false); }, []);
  const finishMarkup = useCallback(() => { if (!markupLocked) setMarkupTool('select'); }, [markupLocked]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [openMark, setOpenMark] = useState<{ item: KnowledgeItemDTO; at: { x: number; y: number }; context?: boolean; request?: number } | null>(null);
  const [cardPopoverTarget, setCardPopoverTarget] = useState<HighlightToCardTarget | null>(null);
  // RDR-19: hides the floating selection bar once a card/knowledge window opens while keeping the selection source intact.
  const [selectionBarHidden, setSelectionBarHidden] = useState(false);
  const [bookCards, setBookCards] = useState<KnowledgeCard[]>([]);
  const [extraCardMarkIds, setExtraCardMarkIds] = useState<ReadonlySet<string>>(() => new Set());
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const pdfControlsRef = useRef<Parameters<NonNullable<React.ComponentProps<typeof PdfWorkstationPanel>['renderReaderHeader']>>[0] | null>(null);
  const commentsRef = useRef<ReaderCommentsHandle>(null);
  const [commentDraft, setCommentDraft] = useState<{ item: KnowledgeItemDTO; at: { x: number; y: number } } | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      setOpenMark(null);
      setEditingTextId(null);
      setCommentDraft(null);
      commentsRef.current?.closeAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [readingPage]);
  const [commentOnSelection, setCommentOnSelection] = useState(false);
  const [pageMenu, setPageMenu] = useState<{ x: number; y: number; page: number; pdf: typeof pdfControlsRef.current } | null>(null);
  const [pagePointer, setPagePointer] = useState<PagePointer>('select');
  const [printOpen, setPrintOpen] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [markThreadCounts, setMarkThreadCounts] = useState<Record<string, { open: number; total: number }>>({});
  const refreshMarkCounts = useCallback(() => { void window.electronAPI?.knowledgeHistory?.commentTotals?.().then(setMarkThreadCounts, () => {}); }, []);
  // Pin colours need the thread counts as soon as the book opens.
  useEffect(() => { const timer = setTimeout(refreshMarkCounts, 0); return () => clearTimeout(timer); }, [activeBook?.id, refreshMarkCounts]);
  const [activeHighlightColor, setActiveHighlightColor] = useState<string>('amber');
  const [showReaderShortcuts, setShowReaderShortcuts] = useState(false);
  const { showToast: notify, dismissToast } = useToast();
  const deleteToastIdRef = useRef<string | null>(null);
  const historyToastIdRef = useRef<string | null>(null);
  const lastDeletedKindRef = useRef<MarkKind | null>(null);
  const markBackKey = (kind?: string | null): TranslationKey => {
    if (kind === 'highlight' || kind === 'marker') return 'markBackHighlight';
    if (kind === 'underline') return 'markBackUnderline';
    if (kind === 'note' || kind === 'pin' || kind === 'study_note') return 'markBackNote';
    if (kind === 'bookmark') return 'markBackBookmark';
    if (kind === 'question') return 'markBackQuestion';
    if (kind === 'quote') return 'markBackQuote';
    return 'markBackOther';
  };
  const pathwayItem = useAddToPathway(activeBook?.id ? { reference: `book:${activeBook.id}`, title: activeBook.title, by: 'pages' } : null);
  const setShowToast = useCallback((message: string | null) => { if (message) notify({ message }); }, [notify]);
  const [isSavingPdf, setIsSavingPdf] = useState(false);
  const setShowCopiedToast = () => notify({ message: t('textCopiedToast') });

  // Hands-Free Auto-Scrolling / Auto-Reader Mode State
  const [isAutoScrolling, setIsAutoScrolling] = useState<boolean>(false);
  useEffect(() => {
    const pause = () => setIsAutoScrolling(false);
    window.addEventListener('baglib:study-pause', pause);
    return () => window.removeEventListener('baglib:study-pause', pause);
  }, []);
  const [autoScrollSpeed, setAutoScrollSpeed] = useState<number>(1);
  const lastWheelTimeRef = useRef<number>(0);
  const isPositioningEpubScrollRef = useRef<boolean>(false);
  const lastReportedEpubPageRef = useRef<number>(1);

  // In-Book Full-Text Search State (KEY-140)
  const isSearchDrawerOpen = panels.activePanel === 'search';
  const setIsSearchDrawerOpen = panels.setters['search'];

  // Local OCR Engine State (Story 3.2 / KEY-141)
  const [ocrPages, setOcrPages] = useState<Map<number, OcrPageResult>>(new Map());
  const [isOcrRunning, setIsOcrRunning] = useState<boolean>(false);
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguage>('auto');
  const { engines: ocrEngines, selectedEngine: ocrEngine, selectEngine: selectOcrEngine, refreshEngines: refreshOcrEngines } = useOcrEngines();
  const [showOcrDebug, setShowOcrDebug] = useState<boolean>(false);
  const isOcrMenuOpen = panels.activePanel === 'ocr';
  const setIsOcrMenuOpen = panels.setters['ocr'];

  // Open existing OCR panel when launched from the KEY-582 unsearched-books list
  useEffect(() => {
    const bookId = activeBook?.id;
    if (!bookId) return;
    try {
      if (sessionStorage.getItem('baglib:pending-reader-ocr') === bookId) {
        sessionStorage.removeItem('baglib:pending-reader-ocr');
        setIsOcrMenuOpen(true);
      }
    } catch { /* ignore storage errors */ }
    const onOpenReaderOcr = (event: Event) => {
      const targetId = (event as CustomEvent<string>).detail;
      if (targetId === bookId) {
        try { sessionStorage.removeItem('baglib:pending-reader-ocr'); } catch { /* ignore */ }
        setIsOcrMenuOpen(true);
      }
    };
    window.addEventListener('baglib:open-reader-ocr', onOpenReaderOcr);
    return () => window.removeEventListener('baglib:open-reader-ocr', onOpenReaderOcr);
  }, [activeBook?.id, setIsOcrMenuOpen]);
  const isAccessibilityDrawerOpen = panels.activePanel === 'accessibility';
  const setIsAccessibilityDrawerOpen = panels.setters['accessibility'];
  const [isReflowModalOpen, setIsReflowModalOpen] = useState<boolean>(false);
  const [showReadingOrderOverlay, setShowReadingOrderOverlay] = useState<boolean>(false);
  const [readingOrderItems, setReadingOrderItems] = useState<PdfAccessibilityReadingOrderItem[]>([]);
  const [isReadingOrderTagged, setIsReadingOrderTagged] = useState<boolean>(false);
  const [a11yReport, setA11yReport] = useState<PdfAccessibilityBaseReport | null>(null);
  const loadPageText = useMemo(() => pdfDocProxy ? (page: number) => pdfDocProxy.textContent(page).then(pageContentText) : undefined, [pdfDocProxy]);
  const [ocrProgress, setOcrProgress] = useState<OcrRunProgress | null>(null);
  // A whole book shows its own card with "Stop"; one page only says that it is being read.
  useProgressFeedback(isOcrRunning && !ocrProgress, t('ocrRunningText'));
  const [activeOcrWordIndex, setActiveOcrWordIndex] = useState<number | null>(null);

  // Pluggable Offline Dictionary & Encyclopedia State (Story 3.3 / KEY-142)
  const isDictionaryModalOpen = panels.activePanel === 'dictionary';
  const setIsDictionaryModalOpen = panels.setters['dictionary'];
  const [dictionaryLookupWord, setDictionaryLookupWord] = useState<string>('');

  // BYOK AI Research Assistant & Translation State (KEY-143)
  const isAISettingsOpen = panels.activePanel === 'ai-settings';
  const setIsAISettingsOpen = panels.setters['ai-settings'];

  // Text-to-Speech (TTS), Audiobook & SMIL Read-Along State (KEY-145)
  const [isTTSPlayerActive, setIsTTSPlayerActive] = useState<boolean>(false);
  const isTTSLyricsOpen = panels.activePanel === 'lyrics';
  const setIsTTSLyricsOpen = panels.setters['lyrics'];
  const isPairingDialogOpen = panels.activePanel === 'pairing';
  const setIsPairingDialogOpen = panels.setters['pairing'];
  const isCloudSyncModalOpen = panels.activePanel === 'cloud';
  const setIsCloudSyncModalOpen = panels.setters['cloud'];
  const isPluginsModalOpen = panels.activePanel === 'plugins';
  const setIsPluginsModalOpen = panels.setters['plugins'];
  const [pluginStyles, setPluginStyles] = useState<string>('');

  // Editable Page Target for Notes
  const [noteTargetPage, setNoteTargetPage] = useState<number>(readingPage);

  // Exclusive Panel Switching: Opening any panel automatically closes previously open panels
  const closeAllPanelsExcept = panels.close;
  const handleToggleSearch = useCallback(() => setIsSearchDrawerOpen(previous => !previous), [setIsSearchDrawerOpen]);
  // KEY-516: the one assistant of the app; its window opens at the bottom with the reading tools.
  const handleToggleAIDrawer = () => openAssistant({ selectedText: selectedText || '' });
  const handleToggleSettings = () => setIsSettingsOpen(previous => !previous);

  // Maximum valid pages calculation
  const maxBookPages = Math.max(
    1,
    detectedFormat === 'PDF'
      ? (pdfTotalPages || scannedInfo?.numPages || 1)
      : ['CBZ', 'CBR', 'CBT', 'CB7'].includes(detectedFormat)
      ? (bookDoc?.sections?.length || 1)
      : (paginatedPages.length > 0 ? paginatedPages.length : bookDoc?.sections?.length || 1)
  );

  // Sync noteTargetPage with readingPage when user navigates
  const [previousReaderPage, setPreviousReaderPage] = useState<readonly unknown[] | null>(null);
  const inputsReaderPage = [readingPage, maxBookPages];
  if (previousReaderPage === null || inputsReaderPage.some((value, index) => !Object.is(value, previousReaderPage[index]))) {
    setPreviousReaderPage(inputsReaderPage);
    setNoteTargetPage(Math.min(maxBookPages, Math.max(1, readingPage)));
    setSelectedText('');
    setPdfSelectionInfo(null);
    setActiveRange(null);
    setActiveOcrWordIndex(null);
  }
  useEffect(() => {
    clearActiveSelectionHighlight();
    removeTempSelectionOverlay();
  }, [readingPage, maxBookPages]);

  // Load custom plugin CSS styles dynamically
  useEffect(() => {
    if (typeof window !== 'undefined' && window.electronAPI?.plugins) {
      (window).electronAPI.plugins.getStyles().then((styles: string) => {
        if (styles) setPluginStyles(styles);
      }).catch((e) => console.warn('[FullPageBookReader] Plugin styles error:', e));
    }
  }, [isPluginsModalOpen]);

  // Reading Statistics Tracking Lifecycle (KEY-149)
  useEffect(() => {
    if (activeBook?.id && typeof window !== 'undefined' && (window).electronAPI?.statistics) {
      (window).electronAPI.statistics.startSession({
        bookId: activeBook.id,
        title: activeBook.title,
        authors: activeBook.author,
        page: readingPage,
        totalPages: maxBookPages,
        subject: activeBook.categories?.[0] || 'General',
      });
    }
    return () => {
      if (typeof window !== 'undefined' && (window).electronAPI?.statistics) {
        (window).electronAPI.statistics.endSession();
      }
    };
  }, [activeBook?.id]);

  useEffect(() => {
    if (activeBook?.id && typeof window !== 'undefined' && (window).electronAPI?.statistics) {
      (window).electronAPI.statistics.turnPage(readingPage, maxBookPages);
    }
  }, [readingPage, maxBookPages, activeBook?.id]);

  useEffect(() => {
    const heartbeatTimer = setInterval(() => {
      if (typeof window !== 'undefined' && (window).electronAPI?.statistics) {
        (window).electronAPI.statistics.heartbeat();
      }
    }, 10000);
    return () => clearInterval(heartbeatTimer);
  }, []);

  const handleNextPage = useCallback(() => {
    setReadingPage(Math.min(maxBookPages, readingPage + (viewMode === 'two-column' ? 2 : 1)));
  }, [maxBookPages, readingPage, viewMode, setReadingPage]);

  const handlePrevPage = useCallback(() => {
    setReadingPage(Math.max(1, readingPage - (viewMode === 'two-column' ? 2 : 1)));
  }, [readingPage, viewMode, setReadingPage]);

  const handleCycleAutoScrollSpeed = useCallback(() => {
    const speeds: number[] = [0.5, 1, 1.5, 2];
    const nextIdx = (speeds.indexOf(autoScrollSpeed) + 1) % speeds.length;
    setAutoScrollSpeed(speeds[nextIdx]);
  }, [autoScrollSpeed]);

  const handleToggleAutoScroll = useCallback(() => {
    if (!isAutoScrolling) {
      // KEY-886: a PDF keeps a view of its own; changing only the reader's left it on one page, and every frame turned it.
      const pdf = isPdfLikeReader ? pdfControlsRef.current : null;
      if (pdf) {
        if (pdf.viewMode !== 'scrolled') pdf.onViewMode('scrolled');
      } else if (viewMode !== 'scrolled') {
        isPositioningEpubScrollRef.current = isReflowable;
        setViewMode('scrolled');
      }
    }
    setIsAutoScrolling(!isAutoScrolling);
  }, [isAutoScrolling, isPdfLikeReader, isReflowable, viewMode]);

  // Helper to discover true scrollable node in EPUB / reflowable reader
  const getEpubScrollElement = useCallback((mountEl: HTMLElement | null): HTMLElement | null => {
    if (!mountEl) return null;
    const candidates = [
      mountEl.querySelector('.epub-container') as HTMLElement,
      mountEl.querySelector('.epub-stream-container') as HTMLElement,
      mountEl,
      ...Array.from(mountEl.querySelectorAll<HTMLElement>('.select-text, .epub-stream-page, div')),
    ].filter(Boolean);

    for (const el of candidates) {
      if (el.scrollHeight > el.clientHeight + 4) {
        return el;
      }
    }
    const iframe = mountEl.querySelector('iframe');
    const docScroll = iframe?.contentDocument?.scrollingElement as HTMLElement | null;
    if (docScroll && docScroll.scrollHeight > docScroll.clientHeight + 4) {
      return docScroll;
    }
    return (mountEl.querySelector('.epub-stream-container') as HTMLElement) || (mountEl.querySelector('.epub-container') as HTMLElement) || mountEl;
  }, []);

  // KEY-508: a PDF does not say which way its pages go. Its own words do, and the title when it has none (a scan).
  useEffect(() => {
    if (!pdfDocProxy || (effectiveFormat !== 'PDF' && !isDocx) || chosenDirectionRef.current) return;
    let alive = true;
    void (async () => {
      let arabic = 0, latin = 0;
      const count = (text: string) => { arabic += text.match(/\p{Script=Arabic}/gu)?.length ?? 0; latin += text.match(/\p{Script=Latin}/gu)?.length ?? 0; };
      for (let page = 1; page <= Math.min(8, pdfDocProxy.numPages) && arabic + latin < 400 && alive; page++) {
        const content = await pdfDocProxy.textContent(page).catch(() => null);
        for (const item of content?.items ?? []) if ('str' in item) count(item.str);
      }
      if (arabic + latin < 40) count(activeBook?.title ?? '');
      if (alive && !chosenDirectionRef.current) setReaderDirection(arabic > latin ? 'rtl' : 'ltr');
    })();
    return () => { alive = false; };
  }, [pdfDocProxy, effectiveFormat, activeBook?.title]);

  // KEY-508: the menu of a picture of the book.
  const [pictureMenu, setPictureMenu] = useState<{ selected: SelectedPicture; at: { x: number; y: number } } | null>(null);
  const openPictureMenu = useCallback<PictureMenu>((selected, at) => setPictureMenu({ selected, at }), []);

  // A page turned to by the wheel starts where reading goes on: at its top, or at its end going back (KEY-508).
  const pageTurnRef = useRef<'top' | 'bottom' | null>(null);
  useLayoutEffect(() => {
    const container = contentContainerRef.current;
    const to = pageTurnRef.current;
    pageTurnRef.current = null;
    if (!container || viewMode === 'scrolled' || container.classList.contains('pdf-native-viewer-container')) return;
    container.scrollTop = to === 'bottom' ? container.scrollHeight : 0;
  }, [readingPage, viewMode]);

  // EPUB & Reader Mouse Wheel Scrolling Interceptor
  useEffect(() => {
    const container = contentContainerRef.current;
    if (!container) return;
    const zoomCarry = { value: 0 };

    const handleWheel = (e: WheelEvent) => {
      // KEY-339: Ctrl/⌘ + wheel zooms the reader (PDF zoom or EPUB/text size) and never the whole app.
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const step = ctrlWheelStep(e, zoomCarry);
        if (step) zoomStepRef.current?.(step, e);
        return;
      }
      // 1. Do not intercept if user is scrolling inside modals, dialogs, aside, or inputs
      const target = e.target as HTMLElement | null;
      if (
        target?.closest('[role="dialog"]') ||
        target?.closest('[role="toolbar"]') ||
        target?.closest('[role="complementary"]') ||
        target?.closest('aside') ||
        target?.closest('select') ||
        target?.closest('input') ||
        target?.closest('textarea')
      ) {
        return;
      }

      // A PDF page scrolls and turns by itself (KEY-508); a second scroll here made it jump.
      if (target?.closest?.('.pdf-native-viewer-container')) return;

      // 2. In continuous scroll mode, ensure standard vertical scrolling functions smoothly
      if (viewMode === 'scrolled') {
        const scrollEl =
          detectedFormat === 'PDF' && viewType === 'native_pdf'
            ? (container.querySelector('.pdf-native-viewer-container') as HTMLElement) || container
            : getEpubScrollElement(container) || container;

        if (scrollEl) {
          // The browser scrolls the page itself; only a frame's wheel has to be passed on.
          if (target && target.ownerDocument !== document) {
            scrollEl.scrollTop += e.deltaY;
            e.preventDefault();
          }
          if (e.deltaY > 0 && scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 5) {
            if (typeof (bookDoc)?.rendition?.next === 'function') {
              (bookDoc).rendition.next();
            }
            if (readingPage < maxBookPages) {
              handleNextPage();
            }
          } else if (e.deltaY < 0 && scrollEl.scrollTop <= 2) {
            if (typeof (bookDoc)?.rendition?.prev === 'function') {
              (bookDoc).rendition.prev();
            }
            if (readingPage > 1) {
              handlePrevPage();
            }
          }
        }
        return;
      }

      // 3. In pagination / column mode:
      // If a nested child element has active scroll headroom, let it scroll locally first
      if (target) {
        let parent: HTMLElement | null = target.ownerDocument === document ? target : null;
        let hasLocalScroll = false;
        while (parent && container.contains(parent)) {
          const style = window.getComputedStyle(parent);
          if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
            const canScrollDown = e.deltaY > 0 && parent.scrollTop + parent.clientHeight < parent.scrollHeight - 1;
            const canScrollUp = e.deltaY < 0 && parent.scrollTop > 1;
            if (canScrollDown || canScrollUp) {
              hasLocalScroll = true;
              break;
            }
          }
          if (parent === container) break;
          parent = parent.parentElement;
        }
        if (hasLocalScroll) { lastWheelTimeRef.current = performance.now(); return; }
      }

      // Ignore micro-jitter below threshold
      if (Math.abs(e.deltaY) < 15 && Math.abs(e.deltaX) < 15) {
        return;
      }

      // Prevent native viewport bounce or default page scroll
      e.preventDefault();

      // Debounce wheel events (~200ms threshold) so a single flick doesn't flip 10 pages
      const now = performance.now();
      if (now - lastWheelTimeRef.current < 200) {
        return;
      }
      lastWheelTimeRef.current = now;

      // Determine next vs. prev based on deltaY (vertical) or deltaX (horizontal swipe)
      let isNext = false;
      let isPrev = false;

      if (Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        if (e.deltaY > 0) isNext = true;
        else if (e.deltaY < 0) isPrev = true;
      } else {
        const isRtl = readerDirection === 'rtl';
        if (isRtl) {
          if (e.deltaX < 0) isNext = true;
          else if (e.deltaX > 0) isPrev = true;
        } else {
          if (e.deltaX > 0) isNext = true;
          else if (e.deltaX < 0) isPrev = true;
        }
      }

      if (isNext) {
        if (typeof (bookDoc)?.rendition?.next === 'function') {
          (bookDoc).rendition.next();
        }
        pageTurnRef.current = 'top';
        handleNextPage();
      } else if (isPrev) {
        if (typeof (bookDoc)?.rendition?.prev === 'function') {
          (bookDoc).rendition.prev();
        }
        pageTurnRef.current = 'bottom';
        handlePrevPage();
      }
    };

    container.addEventListener('wheel', handleWheel, { passive: false });

    const attachIframeWheel = () => {
      const iframes = container.querySelectorAll('iframe');
      iframes.forEach((iframe) => {
        try {
          iframe.contentDocument?.removeEventListener('wheel', handleWheel);
          iframe.contentDocument?.addEventListener('wheel', handleWheel, { passive: false });
          iframe.contentWindow?.removeEventListener('wheel', handleWheel);
          iframe.contentWindow?.addEventListener('wheel', handleWheel, { passive: false });
        } catch {}
      });
    };

    attachIframeWheel();
    const wheelInterval = setInterval(attachIframeWheel, 1000);

    return () => {
      clearInterval(wheelInterval);
      container.removeEventListener('wheel', handleWheel);
      const iframes = container.querySelectorAll('iframe');
      iframes.forEach((iframe) => {
        try {
          iframe.contentDocument?.removeEventListener('wheel', handleWheel);
          iframe.contentWindow?.removeEventListener('wheel', handleWheel);
        } catch {}
      });
    };
  }, [
    viewMode,
    readerDirection,
    detectedFormat,
    viewType,
    readingPage,
    maxBookPages,
    bookDoc,
    handleNextPage,
    handlePrevPage,
    paginatedPages.length,
    getEpubScrollElement,
  ]);

  // Hands-free reading in a view that scrolls: every PDF view, and the continuous view of the other books.
  useEffect(() => {
    if (!isAutoScrolling || (!isPdfLikeReader && viewMode !== 'scrolled')) return;

    let animId: number;
    let lastTime = performance.now();
    const next = autoScroller();

    const step = (now: number) => {
      const seconds = (now - lastTime) / 1000;
      lastTime = now;
      const root = contentContainerRef.current;
      if (root) {
        const pdf = root.classList.contains('pdf-native-viewer-container') ? root : root.querySelector<HTMLElement>('.pdf-native-viewer-container');
        const el = pdf ?? getEpubScrollElement(root) ?? root;
        const view = (isPdfLikeReader ? pdfControlsRef.current?.viewMode : undefined) ?? viewMode;
        const pages = view === 'two-column' ? 2 : 1;
        const move = next({
          seconds, speed: autoScrollSpeed,
          room: el.scrollHeight - el.clientHeight - el.scrollTop,
          continuous: view === 'scrolled' && (!!pdf || !!root.querySelector('.epub-stream-page')),
          last: readingPage + pages > maxBookPages,
        });
        if (move === 'end') { setIsAutoScrolling(false); return; }
        if (move === 'turn') setReadingPage(readingPage + pages);
        else if (move !== 'hold' && move.scroll) el.scrollTop += move.scroll;
      }
      animId = requestAnimationFrame(step);
    };

    animId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(animId);
    };
  }, [
    isAutoScrolling,
    isPdfLikeReader,
    viewMode,
    autoScrollSpeed,
    viewType,
    readingPage,
    maxBookPages,
    setReadingPage,
    getEpubScrollElement,
  ]);

  // Hands-free reading page by page in the other books: a timed page turn.
  useEffect(() => {
    if (!isAutoScrolling || isPdfLikeReader || viewMode === 'scrolled') return;

    const timer = setInterval(() => {
      if (readingPage < maxBookPages) {
        handleNextPage();
      } else {
        // Reached end of book
        setIsAutoScrolling(false);
      }
    }, Math.round((AUTO_SCROLL_PAGE_SECONDS / autoScrollSpeed) * 1000));

    return () => {
      clearInterval(timer);
    };
  }, [isAutoScrolling, isPdfLikeReader, viewMode, autoScrollSpeed, readingPage, maxBookPages, handleNextPage]);

  // Full Screen-Reader Accessible Keyboard Navigation & Physics
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => { if (!keysActive.current) return;
      // Keep text selection and focused study controls under native keyboard handling.
      if (e.defaultPrevented || e.shiftKey) return;
      // The key may come from the document itself (not an element), which has no closest().
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.closest('button, select, [role="dialog"]') ||
          target.isContentEditable)
      ) {
        return;
      }

      // 1. Continuous Scroll Mode Keyboard Navigation
      if (viewMode === 'scrolled') {
        const container = contentContainerRef.current;
        const scrollEl = container
          ? (detectedFormat === 'PDF' && viewType === 'native_pdf'
              ? (container.querySelector('.pdf-native-viewer-container') as HTMLElement) || container
              : getEpubScrollElement(container) || container)
          : null;

        if (scrollEl) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            scrollEl.scrollTop += 60;
            if (scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 5) {
              if (typeof (bookDoc)?.rendition?.next === 'function') {
                (bookDoc).rendition.next();
              }
              if (readingPage < maxBookPages) {
                handleNextPage();
              }
            }
            return;
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            scrollEl.scrollTop -= 60;
            if (scrollEl.scrollTop <= 2) {
              if (typeof (bookDoc)?.rendition?.prev === 'function') {
                (bookDoc).rendition.prev();
              }
              if (readingPage > 1) {
                handlePrevPage();
              }
            }
            return;
          }
          if (e.key === 'PageDown' || e.key === ' ') {
            e.preventDefault();
            const pageStep = Math.round(scrollEl.clientHeight * 0.85);
            scrollEl.scrollTop += pageStep;
            if (scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 5) {
              if (typeof (bookDoc)?.rendition?.next === 'function') {
                (bookDoc).rendition.next();
              }
              if (readingPage < maxBookPages) {
                handleNextPage();
              }
            }
            return;
          }
          if (e.key === 'PageUp') {
            e.preventDefault();
            const pageStep = Math.round(scrollEl.clientHeight * 0.85);
            scrollEl.scrollTop -= pageStep;
            if (scrollEl.scrollTop <= 2) {
              if (typeof (bookDoc)?.rendition?.prev === 'function') {
                (bookDoc).rendition.prev();
              }
              if (readingPage > 1) {
                handlePrevPage();
              }
            }
            return;
          }
        }
      }

      // 2. Paginated Mode Keyboard Navigation
      const isRtl = readerDirection === 'rtl';
      const isNext =
        (isRtl && e.key === 'ArrowLeft') ||
        (!isRtl && e.key === 'ArrowRight') ||
        e.key === 'ArrowDown' ||
        e.key === 'PageDown' ||
        e.key === ' ';

      const isPrev =
        (isRtl && e.key === 'ArrowRight') ||
        (!isRtl && e.key === 'ArrowLeft') ||
        e.key === 'ArrowUp' ||
        e.key === 'PageUp';

      if (isNext) {
        e.preventDefault();
        if (typeof (bookDoc)?.rendition?.next === 'function') {
          (bookDoc).rendition.next();
        }
        handleNextPage();
      } else if (isPrev) {
        e.preventDefault();
        if (typeof (bookDoc)?.rendition?.prev === 'function') {
          (bookDoc).rendition.prev();
        }
        handlePrevPage();
      } else if (e.key === 'Home') {
        e.preventDefault();
        setReadingPage(1);
      } else if (e.key === 'End') {
        e.preventDefault();
        setReadingPage(maxBookPages);
      } else if (e.key === 'Escape') {
        if (isDocumentPanelOpen) setIsDocumentPanelOpen(false);
        else if (isSearchDrawerOpen) setIsSearchDrawerOpen(false);
        else if (isKnowledgeDrawerOpen) setIsKnowledgeDrawerOpen(false);
        else if (isAnnotationsDrawerOpen) setIsAnnotationsDrawerOpen(false);
        else if (isTocOpen) setIsTocOpen(false);
        else if (isSettingsOpen) setIsSettingsOpen(false);
        else if (isPluginsModalOpen) setIsPluginsModalOpen(false);
        else if (selectedText) {
          setSelectedText('');
          setPendingSelection(null);
          setPdfSelectionInfo(null);
          window.getSelection()?.removeAllRanges();
          clearActiveSelectionHighlight();
          setActiveRange(null);
        }
        else if (activeFootnote) setActiveFootnote(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    const container = contentContainerRef.current;
    if (container) {
      container.addEventListener('keydown', handleKeyDown);
    }

    const attachIframeKeydown = () => {
      if (!contentContainerRef.current) return;
      const iframes = contentContainerRef.current.querySelectorAll('iframe');
      iframes.forEach((iframe) => {
        try {
          iframe.contentDocument?.removeEventListener('keydown', handleKeyDown);
          iframe.contentDocument?.addEventListener('keydown', handleKeyDown);
          iframe.contentWindow?.removeEventListener('keydown', handleKeyDown);
          iframe.contentWindow?.addEventListener('keydown', handleKeyDown);
        } catch {}
      });
    };

    attachIframeKeydown();
    const keyInterval = setInterval(attachIframeKeydown, 1000);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (container) {
        container.removeEventListener('keydown', handleKeyDown);
      }
      clearInterval(keyInterval);
      if (contentContainerRef.current) {
        const iframes = contentContainerRef.current.querySelectorAll('iframe');
        iframes.forEach((iframe) => {
          try {
            iframe.contentDocument?.removeEventListener('keydown', handleKeyDown);
            iframe.contentWindow?.removeEventListener('keydown', handleKeyDown);
          } catch {}
        });
      }
    };
  }, [
    keysActive,
    readingPage,
    readerDirection,
    maxBookPages,
    viewMode,
    detectedFormat,
    viewType,
    bookDoc,
    handleNextPage,
    handlePrevPage,
    getEpubScrollElement,
    isDocumentPanelOpen,
    setIsDocumentPanelOpen,
    isSearchDrawerOpen,
    isKnowledgeDrawerOpen,
    isAnnotationsDrawerOpen,
    isTocOpen,
    isSettingsOpen,
    isPluginsModalOpen,
    selectedText,
    activeFootnote,
  ]);

  // Global Mouse Coordinate Tracking & Edge Hover Physics (Natural, Zero-Jitter Reveal)
  useEffect(() => {
    let lastMove = 0;
    const handleGlobalMouseMove = (e: MouseEvent) => {
      setIsIdle(false);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        setIsIdle(true);
      }, 2500);

      const now = performance.now();
      if (now - lastMove < 25) return; // throttle ~40fps
      lastMove = now;

      const y = e.clientY;
      // KEY-419: the reader sits under the titlebar and the tab row, so its top bar triggers from its own top edge.
      const yTop = y - readerTopOffset();
      const windowHeight = window.innerHeight;

      // 1. Top Bar Trigger (clientY <= 44px). Keep open while <= 88px or hovering directly inside.
      if (yTop <= 44) {
        if (topHideTimerRef.current) {
          clearTimeout(topHideTimerRef.current);
          topHideTimerRef.current = null;
        }
        setIsTopBarVisible(true);
      } else if (yTop > 88) {
        isTopBarHoveredRef.current = false;
        if (!topHideTimerRef.current) {
          topHideTimerRef.current = setTimeout(() => {
            setIsTopBarVisible(false);
            topHideTimerRef.current = null;
          }, 250);
        }
      } else {
        if (topHideTimerRef.current) {
          clearTimeout(topHideTimerRef.current);
          topHideTimerRef.current = null;
        }
      }

      // 2. Bottom Scrubber Trigger (dist <= 44px). Keep open while <= 88px or hovering inside.
      const distFromBottom = windowHeight - y;
      if (distFromBottom <= 44) {
        if (bottomHideTimerRef.current) {
          clearTimeout(bottomHideTimerRef.current);
          bottomHideTimerRef.current = null;
        }
        setIsBottomBarVisible(true);
      } else if (distFromBottom > 88 && !isBottomBarHoveredRef.current) {
        if (!bottomHideTimerRef.current) {
          bottomHideTimerRef.current = setTimeout(() => {
            setIsBottomBarVisible(false);
            bottomHideTimerRef.current = null;
          }, 250);
        }
      } else {
        if (bottomHideTimerRef.current) {
          clearTimeout(bottomHideTimerRef.current);
          bottomHideTimerRef.current = null;
        }
      }
    };

    window.addEventListener('mousemove', handleGlobalMouseMove, { passive: true });
    idleTimerRef.current = setTimeout(() => {
      setIsIdle(true);
    }, 2500);

    return () => {
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (topHideTimerRef.current) clearTimeout(topHideTimerRef.current);
      if (bottomHideTimerRef.current) clearTimeout(bottomHideTimerRef.current);
    };
  }, []);

  // Viewport Click / Tap Toggle (when clicking empty book canvas)
  const handleViewportClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('input') ||
      target.closest('select') ||
      target.closest('textarea') ||
      target.closest('a') ||
      target.closest('[role="toolbar"]') ||
      target.closest('[role="dialog"]') ||
      target.closest('[role="complementary"]') ||
      target.closest('[role="tooltip"]') ||
      window.getSelection()?.toString().trim()
    ) {
      return;
    }
    // Dismiss active selection if clicking empty viewport canvas
    if (selectedText) {
      setSelectedText('');
      setPdfSelectionInfo(null);
      window.getSelection()?.removeAllRanges();
      clearActiveSelectionHighlight();
      setActiveRange(null);
      return;
    }
    setIsTopBarVisible((prev) => !prev);
    setIsBottomBarVisible((prev) => !prev);
  };

  // Resolves and navigates internal EPUB anchors, chapters, and footnotes without browser URL reloads
  const navigateToInternalEpubHref = useCallback(
    (rawHref: string, anchorEl?: HTMLElement, clickEvent?: MouseEvent | React.MouseEvent) => {
      if (!rawHref) return;

      // 1. Direct page references e.g. #page=12
      if (rawHref.includes('#page=')) {
        const match = rawHref.match(/#page=(\d+)/);
        if (match) {
          const target = parseInt(match[1], 10);
          if (!isNaN(target)) {
            setPreviousJumpPage(readingPage);
            setReadingPage(Math.min(maxBookPages, Math.max(1, target)));
            return;
          }
        }
      }

      // 2. Pure anchor fragment e.g. #fn1, #footnote-1, #ref1
      if (rawHref.startsWith('#')) {
        const targetId = rawHref.replace(/^#/, '');
        if (!targetId) return;

        // Check if target element exists on current rendered page
        if (contentContainerRef.current) {
          try {
            const targetEl = contentContainerRef.current.querySelector(
              `#${CSS.escape(targetId)}, [name="${CSS.escape(targetId)}"]`
            ) as HTMLElement | null;

            if (targetEl) {
              const isFootnote =
                anchorEl?.matches('a[href^="#fn"], a[href^="#note"], a.footnote-ref, sup a, a[data-footnote]') ||
                anchorEl?.hasAttribute('data-footnote') ||
                rawHref.startsWith('#fn') ||
                rawHref.startsWith('#note');

              if (isFootnote && clickEvent) {
                const noteText =
                  targetEl.textContent?.trim() ||
                  anchorEl?.getAttribute('title') ||
                  anchorEl?.textContent?.trim() ||
                  '';
                if (noteText) {
                  setActiveFootnote({
                    index: anchorEl?.textContent?.trim() || '1',
                    text: noteText,
                    x: clickEvent.clientX,
                    y: clickEvent.clientY,
                  });
                }
              }

              targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
              return;
            }
          } catch {
            // ignore selector error
          }
        }

        // If not on current page, search in paginatedPages
        const targetPageObj = paginatedPages.find(
          (p) =>
            p.html.includes(`id="${targetId}"`) ||
            p.html.includes(`id='${targetId}'`) ||
            p.html.includes(`name="${targetId}"`) ||
            p.html.includes(`name='${targetId}'`)
        );

        if (targetPageObj) {
          setPreviousJumpPage(readingPage);
          setReadingPage(targetPageObj.pageNumber);
          setTimeout(() => {
            try {
              const el = contentContainerRef.current?.querySelector(
                `#${CSS.escape(targetId)}, [name="${CSS.escape(targetId)}"]`
              );
              el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            } catch {}
          }, 120);
          return;
        }

        // Check tocPageMap
        const mappedPage = tocPageMap.get(rawHref) || tocPageMap.get(targetId);
        if (mappedPage) {
          setPreviousJumpPage(readingPage);
          setReadingPage(mappedPage);
          return;
        }

        return;
      }

      // 3. Cross-file / Chapter link e.g. chapter2.xhtml#fn1, ../Text/ch01.xhtml
      const [filePart, hashPart] = rawHref.split('#');
      const cleanFileName = filePart.split('/').pop() || filePart;

      let targetPage =
        tocPageMap.get(rawHref) ||
        tocPageMap.get(filePart) ||
        tocPageMap.get(cleanFileName);

      if (!targetPage && hashPart) {
        const targetWithHash = paginatedPages.find(
          (p) =>
            (p.sectionId.includes(cleanFileName) || cleanFileName === '') &&
            (p.html.includes(`id="${hashPart}"`) ||
              p.html.includes(`id='${hashPart}'`) ||
              p.html.includes(`name="${hashPart}"`) ||
              p.html.includes(`name='${hashPart}'`))
        );
        if (targetWithHash) {
          targetPage = targetWithHash.pageNumber;
        }
      }

      if (!targetPage) {
        const targetSection = paginatedPages.find(
          (p) =>
            p.sectionId.includes(cleanFileName) ||
            cleanFileName.includes(p.sectionId) ||
            p.sectionId.endsWith(cleanFileName)
        );
        if (targetSection) {
          targetPage = targetSection.pageNumber;
        }
      }

      if (!targetPage && bookDoc?.resolveHref) {
        try {
          const resolved = bookDoc.resolveHref(rawHref);
          if (resolved && typeof resolved.index === 'number') {
            const pageForIndex = paginatedPages.find(
              (p) => p.sectionIndex === resolved.index
            );
            if (pageForIndex) {
              targetPage = pageForIndex.pageNumber;
            }
          }
        } catch {}
      }

      if (targetPage) {
        setPreviousJumpPage(readingPage);
        setReadingPage(Math.min(maxBookPages, Math.max(1, targetPage)));

        if (hashPart) {
          setTimeout(() => {
            try {
              const el = contentContainerRef.current?.querySelector(
                `#${CSS.escape(hashPart)}, [name="${CSS.escape(hashPart)}"]`
              );
              el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            } catch {}
          }, 120);
        }
      }
    },
    [readingPage, maxBookPages, paginatedPages, tocPageMap, bookDoc]
  );

  // Content Click Interceptor for Footnotes & Links (React synthetic event fallback)
  const handleContentClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const anchor = target.closest('a[href], [xlink\\:href], a[data-footnote]') as HTMLElement | null;
    if (!anchor) return;

    e.preventDefault();
    e.stopPropagation();

    const rawHref = anchor.getAttribute('href') || anchor.getAttribute('xlink:href') || '';
    if (!rawHref) return;

    if (/^https?:/i.test(rawHref)) {
      openUrlInFeedBrowser(rawHref);
      return;
    }

    if (/^(mailto:|tel:)/i.test(rawHref)) {
      const winAPI = (window).electronAPI;
      if (winAPI?.openExternal) {
        winAPI.openExternal(rawHref);
      } else {
        window.open(rawHref, '_blank', 'noopener,noreferrer');
      }
      return;
    }

    navigateToInternalEpubHref(rawHref, anchor, e);
  };

  // Capture-phase native click and auxclick listener attached to EPUB container
  // Guarantees zero 404 navigations against http://localhost:3000/... across all internal links
  useEffect(() => {
    const container = contentContainerRef.current;
    if (!container) return;

    const handleCaptureClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;

      const anchor = target.closest('a[href], [xlink\\:href], a[data-footnote]') as HTMLElement | null;
      if (!anchor) return;

      event.preventDefault();
      event.stopPropagation();

      const rawHref = anchor.getAttribute('href') || anchor.getAttribute('xlink:href') || '';
      if (!rawHref) return;

      if (/^https?:/i.test(rawHref)) {
        openUrlInFeedBrowser(rawHref);
        return;
      }

      if (/^(mailto:|tel:)/i.test(rawHref)) {
        const winAPI = (window).electronAPI;
        if (winAPI?.openExternal) {
          winAPI.openExternal(rawHref);
        } else {
          window.open(rawHref, '_blank', 'noopener,noreferrer');
        }
        return;
      }

      navigateToInternalEpubHref(rawHref, anchor, event);
    };

    const handleCaptureAuxClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('a[href], [xlink\\:href]')) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    container.addEventListener('click', handleCaptureClick, true);
    container.addEventListener('auxclick', handleCaptureAuxClick, true);

    return () => {
      container.removeEventListener('click', handleCaptureClick, true);
      container.removeEventListener('auxclick', handleCaptureAuxClick, true);
    };
  }, [navigateToInternalEpubHref]);

  // Aggregate searchable text sections for in-book search engine
  const searchableSections: SearchableSection[] = useMemo(() => {
    if (paginatedPages.length > 0) {
      return paginatedPages.map((p) => ({
        pageNumber: p.pageNumber,
        locationCfiOrPage: String(p.pageNumber),
        chapterTitle: p.chapterLabel,
        text: p.text,
      }));
    }
    const combinedPages: string[] = [...extractedPages];
    ocrPages.forEach((ocrRes, pageNum) => {
      while (combinedPages.length < pageNum) combinedPages.push('');
      if (!combinedPages[pageNum - 1] && ocrRes.text) {
        combinedPages[pageNum - 1] = ocrRes.text;
      }
    });

    if (combinedPages.length > 0) {
      return combinedPages.map((txt, idx) => ({
        pageNumber: idx + 1,
        locationCfiOrPage: String(idx + 1),
        text: txt,
      }));
    }
    return [];
  }, [paginatedPages, extractedPages, ocrPages]);

  // Load persisted OCR pages when opening a book/source
  useEffect(() => {
    setOcrPages(new Map());
    const scopeKey = ocrPageScopeKey(currentSourceId, activeBook?.id);
    if (!scopeKey || !window.electronAPI?.settings?.get) return;
    let mounted = true;
    (async () => {
      try {
        const loaded = await loadPersistedOcrPages(scopeKey, window.electronAPI.settings.get);
        if (!mounted || loaded.size === 0) return;
        setOcrPages(loaded);
        setExtractedPages((prev) => {
          const next = [...prev];
          loaded.forEach((ocrRes, pageNum) => {
            while (next.length < pageNum) next.push('');
            if (!next[pageNum - 1] && ocrRes.text) {
              next[pageNum - 1] = ocrRes.text;
            }
          });
          return next;
        });
      } catch (err) {
        console.warn('Failed to load persisted OCR pages:', err);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [activeBook?.id, currentSourceId]);

  // Load persistent OCR word corrections for the current page and source
  useEffect(() => {
    const currentPageResult = ocrPages.get(readingPage);
    if (!currentPageResult || !activeBook?.id || !window.electronAPI?.settings?.get) return;

    let mounted = true;
    (async () => {
      try {
        const effectiveKey = currentSourceId;
        if (!effectiveKey) return;

        const { corrections } = await resolveAndMigratePageCorrections({
          sourceId: effectiveKey,
          bookId: activeBook.id,
          sourcesCount,
          page: readingPage,
          getSetting: window.electronAPI.settings.get,
          setSetting: window.electronAPI.settings.set,
        });

        if (!mounted || Object.keys(corrections).length === 0) return;

        const { patchedResult, appliedCount } = applyStoredCorrections(currentPageResult, corrections, ocrEngine);
        if (appliedCount > 0 && mounted) {
          if (patchedResult.text !== currentPageResult.text) {
            setOcrPages((prev) => new Map(prev).set(readingPage, patchedResult));
            setExtractedPages((prev) => {
              const next = [...prev];
              while (next.length < readingPage) next.push('');
              next[readingPage - 1] = patchedResult.text;
              return next;
            });
          }
        }
      } catch (err) {
        console.warn('Failed to load persistent OCR corrections:', err);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [activeBook?.id, currentSourceId, sourcesCount, readingPage, ocrPages, ocrEngine]);

  // Single-key markup shortcuts for the PDF workstation and EPUB reflowable reader: H keeps highlighter on, 1-5 pick a colour, ? lists shortcuts.
  useEffect(() => {
    if (!isPdfLikeReader && !isReflowable) return;
    const handleKeyDown = (e: KeyboardEvent) => { if (!keysActive.current) return;
      const action = readerShortcut(e, markupTool !== 'select');
      if (!action) return;
      if (action.kind === 'toggle-highlighter') toggleMarkupLock();
      else if (action.kind === 'stop-highlighter') stopMarkup();
      else if (action.kind === 'tool') {
        if ((!isReflowable && !isDocx) || action.tool === 'select' || action.tool === 'highlight' || action.tool === 'underline' || action.tool === 'strike' || action.tool === 'comment') {
          chooseMarkupTool(action.tool);
        }
      }
      else if (action.kind === 'color') setActiveHighlightColor(action.color);
      else setShowReaderShortcuts(true);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPdfLikeReader, isReflowable, isDocx, markupTool, toggleMarkupLock, stopMarkup, chooseMarkupTool, keysActive]);

  // Global Ctrl+F / Cmd+F shortcut to open in-book search drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => { if (!keysActive.current) return;
      if (matchesShortcut(e, 'reader-find', 'reader')) {
        e.preventDefault();
        handleToggleSearch();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleToggleSearch, keysActive]);

  // Background SQLite FTS5 Indexing on Book Load (KEY-140)
  useEffect(() => {
    if (!activeBook?.id || searchableSections.length === 0) return;
    const windowAPI = typeof window !== 'undefined' ? (window).electronAPI : null;
    if (!windowAPI?.indexBookContent || !windowAPI?.isBookIndexed) return;

    let isSubscribed = true;
    (async () => {
      try {
        // A PDF is read whole by the main process; here only the pages read so far would be known.
        // KEY-898: the words of a PDF that needs a password never go into the index on disk; search inside the open book still finds them.
        if (effectiveFormat.toUpperCase() === 'PDF') {
          if (!getPdfPassword(activeBook.filePath)) await windowAPI.searchIndex?.request(activeBook.id);
          return;
        }
        const isIndexed = await windowAPI.isBookIndexed(activeBook.id);
        if (!isIndexed && isSubscribed) {
          const indexedPages = searchableSections.map((s) => ({
            pageNumber: s.pageNumber,
            locationCfiOrPage: s.locationCfiOrPage || String(s.pageNumber),
            chapterTitle: s.chapterTitle,
            content: s.text,
          }));
          await windowAPI.indexBookContent(activeBook.id, indexedPages);
        }
      } catch (err) {
        console.warn('[baglib:reader] Background FTS indexing error:', err);
      }
    })();

    return () => {
      isSubscribed = false;
    };
  }, [activeBook?.id, searchableSections, effectiveFormat]);

  // Load Document & Initialize Unified Reader Pipeline
  useEffect(() => {
    let isCancelled = false;
    let loadedBook: BookDoc | null = null;
    const fetchController = new AbortController();

    const loadDocumentPipeline = async () => {
      if (!activeBook?.filePath) {
        setAssetUrl(null);
        setPdfBlobUrl(null);
        setBookDoc(null);
        setExtractedFullText('');
        setExtractedPages([]);
        setNativePdfTextPages(new Set());
        setExtractionFailed(false);
        setScannedInfo(null);
        return;
      }

      setPdfBlobUrl(null);
      setBookDoc(null);
      setExtractedFullText('');
      setExtractedPages([]);
      setNativePdfTextPages(new Set());
      setPaginatedPages([]);
      setPdfTotalPages(1);
      setPdfToc([]);
      setPdfDocProxy(null);
      setIsLoadingFile(true);
      setIsExtractingText(true);
      setExtractionFailed(false);
      setFileMissing(false);
      setDocumentLoadFailed(false);
      setScannedInfo(null);

      const filePath = activeBook.filePath;
      const format = detectFormat(filePath);
      setDetectedFormat(format);

      const windowAPI = (window).electronAPI;

      // Pre-check file existence asynchronously in main process before pdf.js or EPUB loader starts.
      if (windowAPI?.fileExists) {
        try {
          const exists = await windowAPI.fileExists(filePath);
          if (isCancelled) return;
          if (!exists) {
            setFileMissing(true);
            setIsLoadingFile(false);
            setIsExtractingText(false);
            return;
          }
        } catch {
          // If the pre-check itself fails unexpectedly, continue to the viewer pipeline.
        }
      }

      // Construct privileged streaming URL
      const streamUrl = `${readerAssetUrl(filePath)}?revision=${pdfSourceRevision}`;
      setAssetUrl(streamUrl);

      let pdfTextSourcePath: string | null = format === 'PDF' ? filePath : null;

      if (format === 'PDF') {
        setPdfBlobUrl(streamUrl);
        setViewType('native_pdf');
        setIsLoadingFile(false);
      } else if (format === 'DOCX') {
        try {
          const rendered = await windowAPI?.renderDocxViewPdf?.(filePath);
          if (isCancelled) return;
          if (rendered?.pdfPath) {
            pdfTextSourcePath = rendered.pdfPath;
            setPdfBlobUrl(`${readerAssetUrl(rendered.pdfPath)}?revision=${pdfSourceRevision}`);
            setViewType('native_pdf');
          } else {
            setExtractionFailed(true);
          }
        } catch (err) {
          if (!isCancelled) {
            console.warn('[baglib:reader] DOCX view render failed:', err);
            setExtractionFailed(true);
          }
        } finally {
          if (!isCancelled) setIsLoadingFile(false);
        }
      } else try {
        // Fetch raw bytes for parser engine
        let bytes: Uint8Array | null = null;
        let fetchNotFound = false;
        try {
          const res = await fetch(streamUrl, { signal: fetchController.signal });
          if (res.ok) {
            bytes = new Uint8Array(await res.arrayBuffer());
          } else if (res.status === 404) {
            fetchNotFound = true;
          }
        } catch (e) {
          if (isCancelled) return;
          console.warn('[baglib:reader] Stream fetch failed:', e);
        }

        // Fallback to IPC base64 if fetch fails or is rejected
        if (!bytes && !fetchNotFound && windowAPI?.readPdfBase64) {
          try {
            const b64 = await windowAPI.readPdfBase64(filePath);
            if (b64) {
              const bin = atob(b64);
              bytes = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            }
          } catch (e) {
            console.warn('[baglib:reader] readPdfBase64 fallback failed:', e);
          }
        }

        if (!bytes && !isCancelled) {
          if (fetchNotFound) {
            setFileMissing(true);
          } else {
            setDocumentLoadFailed(true);
          }
          setIsLoadingFile(false);
          setIsExtractingText(false);
          return;
        }

        if (bytes && !isCancelled) {
          // Open via DocumentLoader
          const loader = new DocumentLoader(bytes, filePath, {
            theme: readerTheme,
            languageHint: activeBook.language,
          });
          const { book } = await loader.open();
          loadedBook = book;
          if (isCancelled) {
            book.destroy?.();
            return;
          }

          if (!isCancelled) {
            setBookDoc(book);
            setReaderDirection(book.dir || 'ltr');

            // If comic/archive, load initial page
            if (['CBZ', 'CBR', 'CBT', 'CB7'].includes(format)) {
              const firstSec = book.sections[0];
              if (firstSec?.load) {
                const imgUrl = await firstSec.load();
                setComicPageUrl(imgUrl);
              }
            } else {
              // Paginate reflowable EPUB/MOBI/FB2/HTML/TXT sections into screen-sized pages
              setIsPaginating(true);
              try {
                const { pages, tocMap } = await paginateBookSections(book.sections, book.toc, 1500, book.resolveHref);
                if (!isCancelled) {
                  setPaginatedPages(pages);
                  setTocPageMap(tocMap);
                }
              } catch (e) {
                console.warn('[baglib:reader] Pagination error:', e);
              } finally {
                if (!isCancelled) setIsPaginating(false);
              }
            }
          }
        }
      } catch (err) {
        if (!isCancelled) {
          console.warn('[baglib:reader] DocumentLoader parsing fallback:', err);
          setDocumentLoadFailed(true);
        }
      }

      // If PDF (or DOCX rendered to view-only PDF), run native text extraction for search and read-aloud
      if (isCancelled) return;
      if (pdfTextSourcePath && windowAPI?.extractPdfText) {
        try {
          // Search and read-aloud use this text; the page itself never waits for it.
          await new Promise(resolve => setTimeout(resolve, PDF_TEXT_DELAY_MS));
          if (isCancelled) return;
          const result = await windowAPI.extractPdfText(pdfTextSourcePath, getPdfPassword(pdfTextSourcePath));
          if (!isCancelled) {
            if (result && result.numpages) {
              setPdfTotalPages(result.numpages);
            }
            if (result && result.isScannedImagePdf) {
              setExtractionFailed(true);
              setScannedInfo({ numPages: result.numpages || 1, totalChars: result.totalChars || 0 });
              setViewType('native_pdf');
            } else if (result && result.text && result.text.trim().length > 20) {
              const fullText = result.text;
              setExtractedFullText(fullText);

              const normalizedPages = splitExtractedPdfPages(fullText);
              setNativePdfTextPages(new Set(normalizedPages.map((txt: string, idx: number) => (txt.length > 0 ? idx + 1 : 0)).filter(Boolean)));
              let rawPages = normalizedPages.some((p: string) => p.length > 0) ? normalizedPages : [];

              if (rawPages.length === 0) {
                const chunkSize = 1500;
                rawPages = [];
                for (let i = 0; i < fullText.length; i += chunkSize) {
                  rawPages.push(fullText.substring(i, i + chunkSize));
                }
              }
              setExtractedPages(rawPages);
              if (result.numpages) {
                setScannedInfo({ numPages: result.numpages, totalChars: fullText.length });
              }
            } else {
              setExtractionFailed(true);
              if (result && result.numpages) {
                setScannedInfo({ numPages: result.numpages, totalChars: 0 });
              }
            }
          }
        } catch {
          if (!isCancelled) setExtractionFailed(true);
        } finally {
          if (!isCancelled) {
            setIsExtractingText(false);
            setIsLoadingFile(false);
          }
        }
      } else {
        if (!isCancelled) {
          setIsExtractingText(false);
          setIsLoadingFile(false);
        }
      }
    };

    loadDocumentPipeline();

    return () => {
      isCancelled = true;
      fetchController.abort();
      loadedBook?.destroy?.();
    };
  }, [activeBook?.filePath, pdfSourceRevision, documentReloadTick]);

  // Re-run PDF text extraction immediately once a locked PDF is unlocked in memory (KEY-898).
  useEffect(() => {
    if (pdfPasswordUnlockTick === 0 || effectiveFormat !== 'PDF' || !activeBook?.filePath) return;
    const windowAPI = typeof window !== 'undefined' ? window.electronAPI : null;
    if (!windowAPI?.extractPdfText) return;
    const password = getPdfPassword(activeBook.filePath);
    if (!password) return;
    let isCancelled = false;
    void (async () => {
      try {
        const result = await windowAPI.extractPdfText(activeBook.filePath!, password);
        if (isCancelled) return;
        if (result && result.numpages) {
          setPdfTotalPages(result.numpages);
        }
        if (result && result.isScannedImagePdf) {
          setExtractionFailed(true);
          setScannedInfo({ numPages: result.numpages || 1, totalChars: result.totalChars || 0 });
          setViewType('native_pdf');
        } else if (result && result.text && result.text.trim().length > 20) {
          const fullText = result.text;
          setExtractedFullText(fullText);
          const normalizedPages = splitExtractedPdfPages(fullText);
          setNativePdfTextPages(new Set(normalizedPages.map((txt: string, idx: number) => (txt.length > 0 ? idx + 1 : 0)).filter(Boolean)));
          let rawPages = normalizedPages.some((p: string) => p.length > 0) ? normalizedPages : [];
          if (rawPages.length === 0) {
            const chunkSize = 1500;
            rawPages = [];
            for (let i = 0; i < fullText.length; i += chunkSize) {
              rawPages.push(fullText.substring(i, i + chunkSize));
            }
          }
          setExtractedPages(rawPages);
          if (result.numpages) {
            setScannedInfo({ numPages: result.numpages, totalChars: fullText.length });
          }
        } else {
          setExtractionFailed(true);
          if (result && result.numpages) {
            setScannedInfo({ numPages: result.numpages, totalChars: 0 });
          }
        }
      } catch {
        if (!isCancelled) setExtractionFailed(true);
      } finally {
        if (!isCancelled) setIsExtractingText(false);
      }
    })();
    return () => { isCancelled = true; };
  }, [pdfPasswordUnlockTick, activeBook?.filePath, effectiveFormat]);

  // Update Section Content when readingPage changes in reflowable / archive mode
  useEffect(() => {
    let isCancelled = false;

    const updateActiveSection = async () => {
      if (!bookDoc || !bookDoc.sections.length) return;
      const sectionIdx = Math.min(bookDoc.sections.length - 1, Math.max(0, readingPage - 1));
      const section = bookDoc.sections[sectionIdx];
      if (!section) return;

      // Comic / Archive format page loading
      if (['CBZ', 'CBR', 'CBT', 'CB7'].includes(detectedFormat)) {
        if (section.load) {
          const imgUrl = await section.load();
          if (!isCancelled) setComicPageUrl(imgUrl);
        }
        // If two-column mode, load adjacent page if available
        if (viewMode === 'two-column' && sectionIdx + 1 < bookDoc.sections.length) {
          const nextSec = bookDoc.sections[sectionIdx + 1];
          if (nextSec?.load) {
            const nextUrl = await nextSec.load();
            if (!isCancelled) setSecondComicPageUrl(nextUrl);
          }
        } else {
          setSecondComicPageUrl(null);
        }
        return;
      }

      // Reflowable format section loading
      if (section.createDocument) {
        try {
          const doc = await section.createDocument();
          if (!isCancelled && doc?.body) {
            setCurrentSectionHtml(doc.body.innerHTML);
          }
        } catch (err) {
          console.warn('[baglib:reader] Section createDocument error:', err);
        }
      } else if (section.loadText) {
        const text = await section.loadText();
        if (!isCancelled && text) {
          setCurrentSectionHtml(transformClassicalGlosses(text));
        }
      }
    };

    updateActiveSection();

    return () => {
      isCancelled = true;
    };
  }, [readingPage, bookDoc, detectedFormat, viewMode]);

  // Synchronize readingPage as user scrolls down the continuous EPUB vertical stream
  useEffect(() => {
    if (viewMode !== 'scrolled' || !isReflowable) return;

    const pageElements = document.querySelectorAll('.epub-stream-page');
    if (pageElements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (isPositioningEpubScrollRef.current) return;

        let bestPage = -1;
        let maxRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > maxRatio) {
            maxRatio = entry.intersectionRatio;
            const p = parseInt(entry.target.getAttribute('data-page-number') || '0', 10);
            if (p > 0) bestPage = p;
          }
        }
        if (
          !isPositioningEpubScrollRef.current &&
          bestPage > 0 &&
          bestPage !== lastReportedEpubPageRef.current
        ) {
          lastReportedEpubPageRef.current = bestPage;
          setReadingPage(bestPage);
        }
      },
      {
        threshold: [0.1, 0.4, 0.7],
      }
    );

    pageElements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [viewMode, isReflowable, paginatedPages.length]);

  // When switching into scrolled mode, scroll directly to current readingPage and preserve position
  useEffect(() => {
    if (viewMode === 'scrolled' && isReflowable) {
      isPositioningEpubScrollRef.current = true;
      const targetPage = readingPage;
      lastReportedEpubPageRef.current = targetPage;

      const scrollToTargetPage = () => {
        const scrollEl = getEpubScrollElement(contentContainerRef.current) || contentContainerRef.current;
        const pageEl =
          document.getElementById(`epub-page-${targetPage}`) ||
          (contentContainerRef.current?.querySelector(
            `.epub-stream-page[data-page-number="${targetPage}"]`
          ) as HTMLElement | null);

        if (scrollEl && pageEl) {
          const scrollRect = scrollEl.getBoundingClientRect();
          const pageRect = pageEl.getBoundingClientRect();
          scrollEl.scrollBy({ top: pageRect.top - scrollRect.top });
          setTimeout(() => {
            isPositioningEpubScrollRef.current = false;
          }, 350);
        } else if (pageEl) {
          pageEl.scrollIntoView({ behavior: 'auto', block: 'start' });
          setTimeout(() => {
            isPositioningEpubScrollRef.current = false;
          }, 350);
        } else {
          requestAnimationFrame(() => {
            const retryPageEl = document.getElementById(`epub-page-${targetPage}`);
            if (scrollEl && retryPageEl) {
              const sRect = scrollEl.getBoundingClientRect();
              const pRect = retryPageEl.getBoundingClientRect();
              scrollEl.scrollTop += (pRect.top - sRect.top);
            }
            setTimeout(() => {
              isPositioningEpubScrollRef.current = false;
            }, 350);
          });
        }
      };

      requestAnimationFrame(scrollToTargetPage);
    }
  }, [viewMode, isReflowable, getEpubScrollElement]);

  // When readingPage changes externally while in EPUB scrolled mode (TOC, scrubber)
  useEffect(() => {
    if (viewMode === 'scrolled' && isReflowable && !isPositioningEpubScrollRef.current) {
      if (readingPage !== lastReportedEpubPageRef.current) {
        lastReportedEpubPageRef.current = readingPage;
        const scrollEl = getEpubScrollElement(contentContainerRef.current) || contentContainerRef.current;
        const pageEl = document.getElementById(`epub-page-${readingPage}`);
        if (scrollEl && pageEl) {
          const scrollRect = scrollEl.getBoundingClientRect();
          const pageRect = pageEl.getBoundingClientRect();
          scrollEl.scrollBy({ top: pageRect.top - scrollRect.top });
        }
      }
    }
  }, [readingPage, viewMode, isReflowable, getEpubScrollElement]);

  // Handle Comic Image Loaded to determine aspect ratio for wide spread
  const handleComicImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth, naturalHeight } = e.currentTarget;
    if (naturalWidth && naturalHeight) {
      const ratio = naturalWidth / naturalHeight;
      setIsWideComicPage(ratio > 1.25);
    }
  };

  // Active Formatted Page & Text Content
  const activeFormattedPage = paginatedPages[readingPage - 1];
  const secondFormattedPage =
    viewMode === 'two-column' && readingPage < paginatedPages.length
      ? paginatedPages[readingPage]
      : null;

  const activePageText =
    activeFormattedPage?.text ||
    extractedPages[readingPage - 1] ||
    ocrPages.get(readingPage)?.text ||
    extractedFullText;

  const narrationPageTexts = useMemo(() => {
    if ((effectiveFormat === 'PDF' || isDocx) && extractedPages.length > 0) return extractedPages;
    if (paginatedPages.length > 0) return paginatedPages.map((page) => page.text);
    return activePageText ? [activePageText] : [];
  }, [activePageText, effectiveFormat, isDocx, extractedPages, paginatedPages]);

  // What the assistant's reading tools work on (KEY-516).
  const assistantBookRef = useRef<() => AssistantReader | null>(() => null);
  useEffect(() => { assistantBookRef.current = () => activeBook && keysActive.current ? { bookId: activeBook.id, bookTitle: activeBook.title, authorName: activeBook.author, page: Math.max(1, readingPage), selectedText, surroundingContext: activeFormattedPage?.text || activePageText || undefined } : null; });
  useEffect(() => registerAssistantReader(() => assistantBookRef.current()), [registerAssistantReader]);

  const narrationPages = useMemo(
    () => narrationPageTexts.flatMap((text, pageIndex) => segmentTextIntoSentences(text).map((sentence) => ({ text: sentence.text, pageIndex }))),
    [narrationPageTexts]
  );
  const narrationSentences = useMemo(() => narrationPages.map((sentence) => sentence.text), [narrationPages]);
  const narrationSentencePages = useMemo(() => narrationPages.map((sentence) => sentence.pageIndex), [narrationPages]);

  // Two sentences can follow each other before the page is drawn, so the page asked for last is what counts.
  const askedPageRef = useRef(readingPage);
  useEffect(() => { askedPageRef.current = readingPage; }, [readingPage]);
  const handleTtsSentenceChange = useCallback(
    (sentenceIndex: number) => {
      const targetPage = narrationSentencePages[sentenceIndex];
      if (typeof targetPage === 'number' && targetPage + 1 !== askedPageRef.current) {
        askedPageRef.current = targetPage + 1;
        setReadingPage(targetPage + 1);
      }
    },
    [narrationSentencePages, setReadingPage]
  );

  const handleTtsProviderNotice = useCallback((message: string, kind: TTSProviderNoticeKind = 'unavailable') => {
    console.warn('[baglib:tts]', message);
    const notices = {
      unavailable: t('ttsProviderUnavailable'),
      arabicUnsupported: t('ttsArabicFallback'),
      arabicVoiceMissing: t('ttsArabicVoiceMissing'),
      playbackFallback: t('ttsPlaybackFallback'),
      speechFailed: t('ttsSpeechFailed'),
    };
    if (kind !== 'arabicVoiceMissing' && kind !== 'speechFailed') { setShowToast(notices[kind]); return; }
    notify({ message: notices[kind], type: 'warning', duration: 10000, action: { label: t('ttsOpenSpeechSettings'), onClick: () => window.electronAPI?.openExternal?.(SPEECH_SETTINGS_URL) } });
  }, [t, notify, setShowToast]);

  // TTS & Audiobook Playback Engine Hook (KEY-145)
  const ttsAudio = useTTSAudio({
    bookId: activeBook?.id,
    sentences: narrationSentences,
    language:
      (typeof activeBook?.language === 'string' ? activeBook.language : undefined) ||
      (typeof bookDoc?.metadata?.language === 'string' ? bookDoc.metadata.language : undefined) ||
      'en',
    onSentenceChange: handleTtsSentenceChange,
    onProviderNotice: handleTtsProviderNotice,
  });

  const startReadAloud = (selection?: string) => {
    ttsAudio.stop();
    closeAllPanelsExcept();
    const sentences = narrationSentences;
    const pageIndex = narrationPageTexts.length > 1 ? readingPage - 1 : 0;
    let startIndex = narrationSentencePages.findIndex((page) => page >= pageIndex);
    if (startIndex < 0) {
      setShowToast(t(isExtractingText ? 'ttsTextLoading' : 'ttsNoText'));
      return;
    }
    if (selection) {
      // Two pages can show at once, so the next page is looked at too.
      const selectedIndex = sentenceOfSelection(sentences.filter((_sentence, index) => index >= startIndex && narrationSentencePages[index] <= pageIndex + 1), selection);
      if (selectedIndex >= 0) startIndex += selectedIndex;
    }
    ttsAudio.setSentences(sentences);
    setIsTTSLyricsOpen(false);
    setIsTTSPlayerActive(true);
    ttsAudio.playSentence(startIndex);
  };

  /** KEY-751: `open` (Convert to PDF) adds the saved PDF to the Library with this book's details and opens it, so the PDF tools work on it. */
  const handleSaveBookAsPdf = async (open = false) => {
    if (!activeBook || isSavingPdf) return;
    setIsSavingPdf(true);
    setShowToast(t('readerSavePdfBusy'));
    try {
      const saved = isDocx && activeBook.filePath
        ? await window.electronAPI?.pdfExport?.saveDocx({ filePath: activeBook.filePath, title: activeBook.title })
        : await window.electronAPI?.pdfExport?.saveBook({
          title: activeBook.title,
          author: activeBook.author,
          language: activeBook.language,
          direction: readerDirection,
          contentsLabel: t('tableOfContents'),
          chapters: await Promise.all(chaptersFromPages(paginatedPages).map(async chapter => ({
            ...chapter,
            contentHtml: await inlineBlobImages(chapter.contentHtml),
          }))),
        });
      if (saved?.ok && open) {
        setShowToast(t('readerConvertPdfDone'));
        await openPaths([saved.filePath], { title: activeBook.title, author: activeBook.author, coverImage: activeBook.coverImage, language: activeBook.language, digitalFormat: 'PDF' });
      }
      else if (saved?.ok) setShowToast(t('readerSavePdfDone'));
      else if (saved?.error === 'cancelled') setShowToast(null);
      else setShowToast(t(saved?.error === 'engine-missing' ? 'clipPdfEngineMissing' : 'readerSavePdfFailed'));
    } catch (error) {
      console.warn('[baglib:reader] PDF export failed:', error);
      setShowToast(t('readerSavePdfFailed'));
    } finally {
      setIsSavingPdf(false);
    }
  };


  // Load existing audiobook pairing when active book changes
  useEffect(() => {
    if (activeBook?.id && window.electronAPI?.audio?.getPairing) {
      window.electronAPI.audio
        .getPairing(activeBook.id)
        .then((pairing) => {
          if (pairing) {
            ttsAudio.loadAudiobook(pairing);
          }
        })
        .catch(console.warn);
    }
  }, [activeBook?.id]);

  // Paragraphs for Focus Mode
  const paragraphList = useMemo(() => {
    if (activeFormattedPage?.text) {
      return activeFormattedPage.text
        .split(/\n\n+/)
        .map((p) => p.trim())
        .filter((p) => p.length > 0);
    }
    if (currentSectionHtml) {
      if (typeof document !== 'undefined') {
        const tmp = document.createElement('div');
        tmp.innerHTML = currentSectionHtml;
        const ps = Array.from(tmp.querySelectorAll('p, blockquote, div.paragraph'))
          .map((el) => el.textContent?.trim() || '')
          .filter((t) => t.length > 0);
        if (ps.length > 0) return ps;
      }
    }
    if (activePageText) {
      return activePageText
        .split(/\n\n+/)
        .map((p) => p.trim())
        .filter((p) => p.length > 0);
    }
    return [];
  }, [activeFormattedPage, currentSectionHtml, activePageText]);

  // Text for RSVP Speed Reading
  const rsvpFullText = useMemo(() => {
    if (activeFormattedPage?.text) return activeFormattedPage.text;
    if (activePageText) return activePageText;
    if (currentSectionHtml) {
      if (typeof document !== 'undefined') {
        const tmp = document.createElement('div');
        tmp.innerHTML = currentSectionHtml;
        return tmp.textContent || '';
      }
    }
    return '';
  }, [activeFormattedPage, activePageText, currentSectionHtml]);

  // Filter Notes
  const currentPageNotes = bookNotes.filter((n) => n.pageNumber === noteTargetPage);
  const displayedNotes = filterMode === 'current_page' ? currentPageNotes : bookNotes;

  // Load annotations from SQLite for this book

  useEffect(() => {
    if (!activeBook?.id || !window.electronAPI?.getAnnotations) return;
    let alive = true;
    void window.electronAPI.getAnnotations(activeBook.id).then(data => { if (alive) setAnnotations(data || []); }).catch(console.warn);
    return () => { alive = false; };
  }, [activeBook?.id]);

  // Bibliographic metadata for Export Engine (KEY-138)
  const activeBookInfo: BookBibliographicInfo = useMemo(() => {
    if (!activeBook) return { title: '' };
    return {
      id: activeBook.id,
      title: activeBook.title,
      author: activeBook.author,
      isbn: activeBook.isbn,
      format: detectedFormat,
      publisher: activeBook.publisher,
      year: activeBook.publicationYear ? String(activeBook.publicationYear) : undefined,
      coverUrl: activeBook.coverImage,
    };
  }, [activeBook, detectedFormat]);

  // Aggregate notes across library for multi-book ZIP export (KEY-138)
  const [allBooksWithNotes, setAllBooksWithNotes] = useState<BookWithAnnotations[]>([]);

  useEffect(() => {
    const fetchAllNotes = async () => {
      try {
        const api = (window).electronAPI;
        if (api?.getAllAnnotations) {
          const allNotes: AnnotationDTO[] = await api.getAllAnnotations();
          const grouped = new Map<string, AnnotationDTO[]>();
          for (const note of allNotes) {
            const list = grouped.get(note.bookId) || [];
            list.push(note);
            grouped.set(note.bookId, list);
          }

          const result: BookWithAnnotations[] = (getBooks() || []).map((b) => ({
            book: {
              id: b.id,
              title: b.title,
              author: b.author,
              isbn: b.isbn,
              publisher: b.publisher,
              year: b.publicationYear ? String(b.publicationYear) : undefined,
              coverUrl: b.coverImage,
            },
            annotations: grouped.get(b.id) || (b.id === activeBook?.id ? annotations : []),
          }));
          setAllBooksWithNotes(result);
        } else if (activeBook) {
          setAllBooksWithNotes([{ book: activeBookInfo, annotations }]);
        }
      } catch (err) {
        console.warn('[FullPageBookReader] Failed to load all annotations:', err);
        if (activeBook) {
          setAllBooksWithNotes([{ book: activeBookInfo, annotations }]);
        }
      }
    };

    if (isAnnotationsDrawerOpen) {
      fetchAllNotes();
    }
  }, [isAnnotationsDrawerOpen, getBooks, activeBook, activeBookInfo, annotations]);

  useEffect(() => {
    const container = contentContainerRef.current;
    const sentence = ttsAudio.sentences[ttsAudio.currentSentenceIndex];
    if (!container || !sentence || !ttsAudio.isPlaying) {
      clearActiveTtsHighlight();
      return;
    }
    // A PDF page draws its text a little after it is turned to, and again when it is resized.
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const mark = () => {
      const root = container.querySelector(`.pdf-page-container[data-page-number="${readingPage}"]`) ?? container;
      const ranges = findSentenceRanges(root, sentence);
      setActiveTtsHighlight(ranges);
      ranges[0]?.startContainer.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (!ranges.length && tries++ < 20) timer = setTimeout(mark, 250);
    };
    mark();
    return () => { clearTimeout(timer); clearActiveTtsHighlight(); };
  }, [activeFormattedPage, activePageText, currentSectionHtml, readingPage, ttsAudio.currentSentenceIndex, ttsAudio.isPlaying, ttsAudio.sentences]);

  // Save annotation to SQLite
  const handleSaveAnnotation = async (payload: AnnotationPayload): Promise<AnnotationDTO | undefined> => {
    if (!activeBook?.id) return;
    try {
      const api = (window).electronAPI;
      if (api?.saveAnnotation) {
        const saved = await api.saveAnnotation(payload);
        setAnnotations((prev) => {
          const idx = prev.findIndex((a) => a.id === saved.id);
          if (idx >= 0) {
            const updated = [...prev];
            updated[idx] = saved;
            return updated;
          }
          return [saved, ...prev];
        });
        return saved;
      }
    } catch (err) {
      console.warn('[FullPageBookReader] Failed to save annotation:', err);
    }
  };

  // Delete annotation from SQLite
  const handleDeleteAnnotation = async (id: string, message = t('feedbackMarkDeleted')) => {
    try {
      const api = (window).electronAPI;
      if (api?.deleteAnnotation) {
        if (knowledgeItems.some(item => item.id === id)) {
          await handleDeleteKnowledgeItem(id, message);
          return;
        } else { await api.deleteAnnotation(id); notify({ message }); }
        setAnnotations((prev) => prev.filter((a) => a.id !== id));
      }
    } catch (err) {
      console.warn('[FullPageBookReader] Failed to delete annotation:', err);
      notify({ message: t('feedbackActionFailed'), type: 'danger' });
    }
  };

  const tab = useOptionalTab();
  // Retain the consumed request across Strict Mode effect replay.
  const requestedLocation = useRef<{ book: typeof activeBook; page: number | null; cfi: string | null }>({ book: null, page: null, cfi: null });
  // Explicit links win over the saved work location, including same-work/source navigation.
  useEffect(() => {
    if (!activeBook?.id) return;
    if (requestedLocation.current.book !== activeBook) {
      requestedLocation.current = { book: activeBook, page: consumePendingPage(activeBook.id, tab), cfi: consumePendingCfi(activeBook.id, tab) };
    }
    if (requestedLocation.current.cfi) return;
    const linkedPage = requestedLocation.current.page;
    if (linkedPage) { setReadingPage(linkedPage); return; }
    let alive = true;
    void window.electronAPI?.reader?.getLastLocation(activeBook.id).then(loc => {
      if (!alive || !loc) return;
      let page = parseInt(loc, 10);
      if (!(page > 0) && loc.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(loc) as { page?: unknown };
          if (typeof parsed.page === 'number' && Number.isFinite(parsed.page)) page = Math.trunc(parsed.page);
        } catch { /* ignore malformed JSON */ }
      }
      if (page > 0) setReadingPage(page);
    }).catch(console.warn);
    return () => { alive = false; };
  }, [activeBook, setReadingPage]);

  // KEY-415 review: a link opened in a new tab can store its page after this reader mounted (the source lookup is
  // async), so a late request for the open book is read here.
  const [lateCfiRequest, setLateCfiRequest] = useState(0);
  useEffect(() => {
    const onLocation = (event: Event) => {
      const detail = (event as CustomEvent<{ workId?: string }>).detail;
      if (!activeBook?.id || detail?.workId !== activeBook.id) return;
      const page = consumePendingPage(activeBook.id, tab);
      const cfi = consumePendingCfi(activeBook.id, tab);
      if (!page && !cfi) return;
      requestedLocation.current = { book: activeBook, page, cfi };
      if (cfi) setLateCfiRequest(count => count + 1);
      else if (page) setReadingPage(page);
    };
    window.addEventListener(STUDY_BOOK_LOCATION, onLocation);
    return () => window.removeEventListener(STUDY_BOOK_LOCATION, onLocation);
  }, [activeBook, tab, setReadingPage]);

  useEffect(() => {
    const cfi = requestedLocation.current.cfi;
    if (!cfi || !paginatedPages.length || isPaginating || isLoadingFile) return;
    const location = resolveStudyCfi(paginatedPages, cfi);
    if (!location) return;
    if (readingPage !== location.page) { setReadingPage(location.page); return; }
    const timer = setTimeout(() => {
      const root = contentContainerRef.current?.querySelector<HTMLElement>(`[data-study-epub-page="${location.page}"]`);
      if (root) { revealStudyRange(root, location.start, location.end); requestedLocation.current.cfi = null; }
    }, 150);
    return () => clearTimeout(timer);
  }, [activeBook, paginatedPages, isPaginating, isLoadingFile, readingPage, setReadingPage, lateCfiRequest]);

  // Debounced continuous tracking of reading location (2000ms debounce)
  useEffect(() => {
    if (!activeBook?.id || fileMissing) return;
    const timer = setTimeout(() => {
      const api = (window).electronAPI;
      if (api?.reader?.updateLastLocation) {
        api.reader.updateLastLocation(activeBook.id, String(readingPage)).catch(console.warn);
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, [readingPage, activeBook?.id, fileMissing]);

  useReadingSessions(activeBook?.id ?? null, readingPage, readerRootRef, ttsAudio.isPlaying || isAutoScrolling);

  /**
   * ADR-012: marks are recorded in BagLib at once; the save policy decides when they are written into the PDF. A
   * completed action shows up as a new list of marks or new comment counts, which is what `changed()` listens to.
   */
  const fileSave = useMaterialSave(activeBook?.id ?? null, isPdfWorkstationActive);
  const initialMarksLoad = useRef(false);
  const seenThreadCounts = useRef<string | null>(null);
  const fileSaveChanged = fileSave.changed;
  useEffect(() => {
    if (initialMarksLoad.current) { initialMarksLoad.current = false; return; }
    fileSaveChanged();
    window.dispatchEvent(new Event('baglib:mark-history-changed'));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new list of marks is the signal; the callback is stable per policy
  }, [knowledgeItems]);
  useEffect(() => {
    const key = JSON.stringify(markThreadCounts);
    if (seenThreadCounts.current !== null && seenThreadCounts.current !== key) fileSaveChanged();
    seenThreadCounts.current = key;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- as above
  }, [markThreadCounts]);
  const markWorkId = activeBook?.id;
  const markWorkRef = useRef(markWorkId);
  useEffect(() => { markWorkRef.current = markWorkId; }, [markWorkId]);
  const reloadMarks = useCallback(async () => {
    if (!markWorkId) return;
    const [items, notes] = await Promise.all([window.electronAPI.knowledge.getByWork(markWorkId), window.electronAPI.getAnnotations?.(markWorkId)]);
    if (markWorkRef.current !== markWorkId) return;
    setMarksError(false);
    if (items) setKnowledgeItems(items);
    if (notes) setAnnotations(notes);
    refreshMarkCounts();
  }, [markWorkId, refreshMarkCounts]);
  // KEY-821: a comment is a note. One that is changed in the Notes screen is changed on the page too; a list that is the same is
  // left as it is, because a new one means that the file has to be written.
  useEffect(() => {
    if (!markWorkId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      const items = await window.electronAPI?.knowledge?.getByWork?.(markWorkId).catch(() => null) as KnowledgeItemDTO[] | null | undefined;
      if (!items || markWorkRef.current !== markWorkId) return;
      const plain = (item: KnowledgeItemDTO) => JSON.stringify([item.location, item.noteContent, item.quotedText, item.color]);
      setKnowledgeItems(previous => {
        const known = new Map(previous.map(item => [item.id, plain(item)]));
        return items.length === previous.length && items.every(item => known.get(item.id) === plain(item)) ? previous : items;
      });
    };
    const changed = () => { clearTimeout(timer); timer = setTimeout(() => void look(), 250); };
    window.addEventListener('baglib:notes-changed', changed);
    return () => { clearTimeout(timer); window.removeEventListener('baglib:notes-changed', changed); };
  }, [markWorkId]);
  // Ctrl+Z / Ctrl+Shift+Z undo and redo marks and notes, also after a restart. Typing fields keep their own undo.
  const historyRequestPending = useRef(false);
  const runMarkHistory = useCallback(async (direction: 'undo' | 'redo', options?: { silentEmpty?: boolean }): Promise<boolean> => {
    if (!activeBook?.id || historyRequestPending.current) return false;
    const workId = activeBook.id;
    historyRequestPending.current = true;
    const redo = direction === 'redo';
    try {
      const result = await (redo ? window.electronAPI.materialSave.redo(workId) : window.electronAPI.materialSave.undo(workId));
      if (result.ok) {
        setOpenMark(null);
        setCommentDraft(null);
        setEditingTextId(null);
        commentsRef.current?.closeAll();
        await reloadMarks();
        fileSaveChanged();
        window.dispatchEvent(new Event('baglib:notes-changed'));
        window.dispatchEvent(new Event('baglib:mark-history-changed'));
        const [kind, operation] = result.data.action.split('|');
        const kindKey = { highlight: 'historyKindHighlight', note: 'historyKindNote', question: 'historyKindQuestion', bookmark: 'historyKindBookmark', quote: 'historyKindQuote' } as const;
        // RDR-16: one plain message after undo, never a second stacked toast beside "Mark deleted. Undo".
        if (deleteToastIdRef.current) {
          dismissToast(deleteToastIdRef.current);
          deleteToastIdRef.current = null;
        }
        if (historyToastIdRef.current) {
          dismissToast(historyToastIdRef.current);
          historyToastIdRef.current = null;
        }
        if (!redo && operation === 'trash') {
          const resolvedKind = kind === 'highlight' && lastDeletedKindRef.current === 'underline' ? 'underline' : kind;
          lastDeletedKindRef.current = null;
          historyToastIdRef.current = notify({ message: t(markBackKey(resolvedKind)), type: 'success' });
        } else {
          lastDeletedKindRef.current = null;
          historyToastIdRef.current = notify({
            message: t(redo ? 'historyRedoneDetail' : 'historyUndoneDetail', {
              kind: t(kindKey[kind as keyof typeof kindKey] || 'historyKindNote'),
            }),
          });
        }
        return true;
      }
      if (!options?.silentEmpty || (result.error !== 'nothing-to-undo' && result.error !== 'nothing-to-redo')) {
        setShowToast(t(result.error === 'nothing-to-redo' ? 'nothingToRedo' : result.error === 'nothing-to-undo' ? 'nothingToUndo' : result.error === 'history-unappliable' ? 'historyUnappliable' : 'studyActionFailed'));
      }
      return false;
    } catch (error) {
      console.warn('[FullPageBookReader] Mark history failed:', error);
      setShowToast(t('feedbackActionFailed'));
      return false;
    } finally {
      historyRequestPending.current = false;
    }
  }, [activeBook?.id, reloadMarks, fileSaveChanged, t]);
  useEffect(() => {
    if (!activeBook?.id) return;
    const key = (event: KeyboardEvent) => {
      if (!keysActive.current) return;
      const action = markHistoryShortcut(event, !!document.querySelector('[role="dialog"][aria-modal="true"],[role="alertdialog"],dialog[open]'));
      if (!action) return;
      event.preventDefault();
      void runMarkHistory(action);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [activeBook?.id, runMarkHistory, keysActive]);
  // Closing with changes not yet written into the file asks first; closing without writing keeps them in BagLib.
  const [closePrompt, setClosePrompt] = useState<((choice: 'save' | 'discard' | 'cancel') => void) | null>(null);
  const [closeSaving, setCloseSaving] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const askBeforeClosing = useCallback(async (): Promise<boolean> => {
    const current = await fileSave.refresh();
    if (!current?.pending || !current.writable || current.signed || current.incident) return true;
    const choice = await new Promise<'save' | 'discard' | 'cancel'>(resolve => setClosePrompt(() => resolve));
    if (choice === 'save') {
      setCloseSaving(true);
      const saved = await fileSave.saveNow();
      setCloseSaving(false);
      setClosePrompt(null);
      return saved;
    }
    setClosePrompt(null);
    return choice === 'discard';
  }, [fileSave]);
  useEffect(() => isPdfWorkstationActive ? registerCloseGuard(askBeforeClosing) : undefined, [askBeforeClosing, isPdfWorkstationActive]);
  const handleCloseReader = () => {
    void askBeforeClosing().then(close => {
      if (!close) return;
      closeReaderToLibrary();
    });
  };

  // Load Knowledge Items from SQLite (KEY-12 / Epic 5)
  useEffect(() => {
    if (!activeBook?.id) return;
    const api = (window).electronAPI;
    let alive = true;
    queueMicrotask(() => { if (alive) setMarksLoading(true); });
    if (api?.knowledge?.getByWork) {
      api.knowledge
        .getByWork(activeBook.id)
        .then((items: KnowledgeItemDTO[]) => {
          if (alive && items) { initialMarksLoad.current = true; setMarksError(false); setKnowledgeItems(items); }
        })
        .catch(() => { if (alive) setMarksError(true); }).finally(() => { if (alive) setMarksLoading(false); });
    }
    return () => { alive = false; };
  }, [activeBook?.id]);

  // Unified SQLite Knowledge Item Persistence (Supports PDF Normalized Rects & EPUB CFIs)
  /** Where the selection is: an EPUB place, the blocks of a PDF page, or the page alone. */
  const placeOf = (safePage: number, words: string, mark: { marked: boolean; color: string; style?: TextStyle; comment?: boolean }): string => {
    const pdfSelection = pendingSelection || pdfSelectionInfo;
    if (isReflowable) {
      // The page the words are on, which is not always the page that is open.
      const root = (activeRange?.startContainer.parentElement)?.closest<HTMLElement>('[data-study-epub-page]') ?? null;
      const page = Number(root?.dataset.studyEpubPage) || safePage;
      const formatted = paginatedPages[page - 1] ?? activeFormattedPage;
      const sectionIdx = typeof formatted?.sectionIndex === 'number' ? formatted.sectionIndex : Math.max(0, page - 1);
      const cfi = buildEpubCfi(sectionIdx, activeRange?.startOffset ?? 0, activeRange?.endOffset, formatted?.sectionId);
      return serializeEpubLocation({
        cfi, chapter: formatted?.chapterLabel, sectionIndex: sectionIdx, sectionId: formatted?.sectionId, page, style: mark.style, color: mark.color, text: words || undefined,
        occurrence: root && activeRange && words ? wordsOccurrence(root, activeRange, words) : undefined, comment: mark.comment,
        ...(mark.marked && root && activeRange && words ? sentenceKept(sentenceBeside(activeRange, blockOf(activeRange, root))) : {}),
      });
    }
    if (mark.marked && pdfSelection && pdfSelection.rects.length > 0) {
      return JSON.stringify({
        page: pdfSelection.pageNumber, rects: pdfSelection.rects, text: words || pdfSelection.text, color: mark.color,
        // Underline and strike-out are highlights drawn differently (Wave 9.1); a plain highlight stores no style.
        ...(mark.style ? { style: mark.style } : {}), ...(mark.comment ? { comment: true } : {}),
        ...(!mark.style && !mark.comment ? wordInkOf(markerPrefs) : {}), ...sentenceKept(pdfSelection.around),
      });
    }
    return String(safePage);
  };

  /** Highlights the selection. Its small bar opens only when the highlight itself is pressed (KEY-827). */
  const highlightSelection = async (color: string, style?: 'underline' | 'strike') => {
    await handleSaveKnowledge('highlight', color, undefined, undefined, undefined, undefined, style);
  };
  useEffect(() => {
    setSelectionBarHidden(false);
  }, [selectedText, pdfSelectionInfo, activeRange]);

  const measureVisiblePageRect = (pageNum?: number | null) => {
    const pageToFind = pageNum && pageNum > 0 ? pageNum : Math.max(1, readingPage);
    const el =
      document.querySelector<HTMLElement>(`.pdf-page-container[data-page-number="${pageToFind}"]`)
      ?? document.querySelector<HTMLElement>(`.epub-stream-page[data-page-number="${pageToFind}"]`)
      ?? document.querySelector<HTMLElement>('.pdf-page-container, .epub-stream-page');
    const r = el?.getBoundingClientRect?.();
    return r && r.width > 0 && r.height > 0 ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null;
  };

  /** KEY-651, RDR-19: a card from selected words that were not highlighted; hides the selection bar while preserving the selected source. */
  const makeCardFromSelection = () => {
    if (!activeBook || !selectedText.trim()) return;
    try {
      const input = selectionCard();
      const targetPage = isReflowable ? null : Math.max(1, pendingSelection?.pageNumber ?? pdfSelectionInfo?.pageNumber ?? readingPage);
      const selection = window.getSelection();
      const rangeRect = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
      const anchor = releaseAnchor ?? (rangeRect && rangeRect.width > 0 ? { x: rangeRect.left + rangeRect.width / 2, y: rangeRect.top } : { x: window.innerWidth / 2, y: window.innerHeight / 3 });
      setSelectionBarHidden(true);
      setCardPopoverTarget({
        highlightId: '', text: selectedText.trim(), bookId: activeBook.id, bookTitle: activeBook.title, sourceRef: input.sourceRef!,
        page: targetPage, chapter: null, anchor, pageRect: measureVisiblePageRect(targetPage),
      });
    } catch {
      setShowToast(t('feedbackActionFailed'));
    }
  };

  const handleSaveKnowledge = async (
    type: KnowledgeType,
    color?: string,
    content?: string,
    contextNote?: string,
    textOverride?: string,
    pageOverride?: number,
    styleOverride?: 'underline' | 'strike',
  ) => {
    if (!activeBook?.id) return false;
    const safePage = Math.min(maxBookPages, Math.max(1, pageOverride ?? readingPage));
    const textToUse = textOverride ?? selectedText ?? '';
    const effectiveStyle = styleOverride || (markupTool === 'underline' || markupTool === 'strike' ? markupTool : undefined);

    const locationToSave = placeOf(safePage, textToUse, {
      marked: type === 'highlight', color: color || activeHighlightColor, style: effectiveStyle,
    });

    try {
      const saved = await saveReaderKnowledge(window.electronAPI?.knowledge, {
        workId: activeBook.id,
        knowledgeType: type,
        location: locationToSave,
        quotedText: textToUse || undefined,
        noteContent: type === 'note' ? content : undefined,
        contextNote: type === 'quote' ? contextNote : undefined,
        questionText: type === 'question' ? content : undefined,
        label: type === 'bookmark' ? content : undefined,
        color: color || activeHighlightColor,
      });
      setKnowledgeItems(previous => [saved.item, ...previous.filter(item => item.id !== saved.item.id)]);
      const annotation = saved.annotation;
      if (annotation) {
        setAnnotations(previous => [annotation, ...previous.filter(item => item.id !== annotation.id)]);
      }
      window.dispatchEvent(new Event('baglib:notes-changed'));
    } catch (error) {
      console.warn('[FullPageBookReader] Save knowledge failed:', error);
      setShowToast(t('feedbackActionFailed'));
      return false;
    }

    setPendingSelection(null);
    setPdfSelectionInfo(null);
    window.getSelection()?.removeAllRanges();
    clearActiveSelectionHighlight();
    removeTempSelectionOverlay();
    setActiveRange(null);
    setSelectedText('');
    setShowToast(t(
      type === 'highlight'
        ? (effectiveStyle === 'underline' ? 'underlineSavedToast' : effectiveStyle === 'strike' ? 'strikeSavedToast' : 'highlightSavedToast')
        : type === 'bookmark' ? 'bookmarkAdded' : 'knowledgeSavedToast',
      { page: safePage },
    ));
    return true;
  };

  const handleDeleteKnowledgeItem = async (id: string, message = t('feedbackMarkDeleted')) => {
    try {
      const api = window.electronAPI;
      const deletedItem = knowledgeItems.find(item => item.id === id);
      const deletedKind = deletedItem ? markKind(deletedItem) : null;
      const previous = await api.knowledgeHistory.versions(id);
      await api.knowledge.delete(id, 'reader');
      setKnowledgeItems(items => items.filter(item => item.id !== id));
      setAnnotations(items => items.filter(item => item.id !== id));
      setOpenMark(current => current?.item.id === id ? null : current);
      const deleted = await api.knowledgeHistory.versions(id);
      const revision = previous[0]?.revision;
      const expected = deleted[0]?.revision;
      lastDeletedKindRef.current = deletedKind;
      if (deleteToastIdRef.current) {
        dismissToast(deleteToastIdRef.current);
        deleteToastIdRef.current = null;
      }
      const toastId = notify({ message, duration: 8000,
        ...(revision && expected ? { action: { label: t('undo'), onClick: async () => {
          try {
            deleteToastIdRef.current = null;
            lastDeletedKindRef.current = null;
            await api.knowledgeHistory.restore(id, revision, expected, true);
            await reloadMarks();
            if (historyToastIdRef.current) {
              dismissToast(historyToastIdRef.current);
              historyToastIdRef.current = null;
            }
            historyToastIdRef.current = notify({ message: t(markBackKey(deletedKind)), type: 'success' });
          } catch { notify({ message: t('feedbackUndoFailed'), type: 'danger' }); }
        } } } : {}),
      });
      deleteToastIdRef.current = toastId;
      return true;
    } catch { notify({ message: t('feedbackActionFailed'), type: 'danger' }); return false; }
  };

  const colorHexMap: Record<string, string> = useMemo(
    () => ({
      yellow: '#FACC15',
      amber: '#F59E0B',
      green: '#4ADE80',
      emerald: '#10B981',
      red: '#F87171',
      rose: '#F43F5E',
      blue: '#60A5FA',
      sky: '#0EA5E9',
      purple: '#C084FC',
      violet: '#8B5CF6',
    }),
    []
  );

  // The comment being written is on the page with the others.
  const itemsOnPage = useMemo(() => commentDraft ? [...knowledgeItems, commentDraft.item] : knowledgeItems, [knowledgeItems, commentDraft]);
  const knowledgeItemsRef = useRef(knowledgeItems);
  useEffect(() => { knowledgeItemsRef.current = knowledgeItems; }, [knowledgeItems]);
  const openAnyMark = useCallback((item: KnowledgeItemDTO, at: { x: number; y: number }) => {
    // Selecting words across a mark ends with a click on it too; only a press on the mark opens it.
    if (item.id === COMMENT_DRAFT || window.getSelection()?.toString().trim()) return;
    if (commentPlace(item) && commentsRef.current) { setOpenMark(null); commentsRef.current.open(item, at); return; }
    setOpenMark(previous => ({ item, at, request: (previous?.request ?? 0) + 1 }));
  }, []);

  /** KEY-830: the comment of a drawn line is its own note, in the same box as every comment. */
  const openLineComment = useCallback((item: KnowledgeItemDTO, at: { x: number; y: number }) => { setOpenMark(null); commentsRef.current?.open(item, at); }, []);

  // KEY-651: Load existing review cards for this book to derive highlight card marks (no schema change).
  useEffect(() => {
    let alive = true;
    const workId = activeBook?.id;
    const title = activeBook?.title;
    const loadCards = () => {
      if (!workId || !window.electronAPI?.knowledgeCards?.forWork) {
        if (alive) setBookCards([]);
        return;
      }
      // KEY-651: every card of this book, not a page of a title search.
      void window.electronAPI.knowledgeCards
        .forWork(workId)
        .then(rows => {
          if (alive) setBookCards(Array.isArray(rows) ? rows : []);
        })
        .catch(() => {});
    };
    loadCards();
    setExtraCardMarkIds(new Set());
    const onSaved = () => loadCards();
    window.addEventListener(KNOWLEDGE_CARD_SAVED, onSaved);
    return () => {
      alive = false;
      window.removeEventListener(KNOWLEDGE_CARD_SAVED, onSaved);
    };
  }, [activeBook?.id, activeBook?.title]);

  const cardMarkIds = useMemo(() => {
    if (!activeBook?.id) return extraCardMarkIds;
    const refs = [
      ...knowledgeItems.map(item => {
        const epubLoc = parseEpubLocation(item.location);
        return {
          id: item.id,
          page: epubLoc?.page ?? markPage(item.location),
          cfi: epubLoc?.cfi ?? null,
          text: item.quotedText || item.noteContent || '',
        };
      }),
      ...annotations.map(ann => ({
        id: ann.id,
        page: annotationPage(ann.locationCfiOrPage),
        cfi: ann.locationCfiOrPage?.startsWith('epubcfi(') ? ann.locationCfiOrPage : null,
        text: ann.selectedText || ann.noteContent || '',
      })),
    ];
    const derived = deriveCardMarkIds(refs, bookCards, activeBook.id);
    for (const id of extraCardMarkIds) derived.add(id);
    return derived;
  }, [activeBook?.id, knowledgeItems, annotations, bookCards, extraCardMarkIds]);

  const openHighlightToCard = useCallback((item: KnowledgeItemDTO, anchor?: { x: number; y: number } | null) => {
    if (!activeBook) return;
    const text = (item.quotedText || item.noteContent || '').trim();
    if (!text) return;
    const epubLoc = parseEpubLocation(item.location);
    const page = epubLoc?.page ?? markPage(item.location) ?? readingPage;
    const sourceRef = epubLoc?.cfi ? bookCfiTarget(activeBook, epubLoc.cfi) : bookStudyTarget(activeBook, Math.max(1, page));
    setOpenMark(null);
    setSelectionBarHidden(true);
    const pageNum = epubLoc?.cfi && !epubLoc.page ? null : Math.max(1, page);
    setCardPopoverTarget({
      highlightId: item.id,
      text,
      bookId: activeBook.id,
      bookTitle: activeBook.title,
      sourceRef,
      page: pageNum,
      chapter: epubLoc?.chapter ?? null,
      anchor: anchor ?? null,
      pageRect: anchor ? measureVisiblePageRect(pageNum) : null,
    });
  }, [activeBook, readingPage]);

  /** KEY-651: the highlights in this book that have no card yet, with the place each card should point back to. */
  const highlightsWithoutCard = useMemo(() => {
    if (!activeBook) return [] as { id: string; text: string; sourceRef: string }[];
    const list: { id: string; text: string; sourceRef: string }[] = [];
    const seen = new Set<string>();
    for (const item of knowledgeItems) {
      if ((item.knowledgeType ?? item.type) !== 'highlight' || cardMarkIds.has(item.id)) continue;
      const text = (item.quotedText || '').trim();
      if (!text) continue;
      const epubLoc = parseEpubLocation(item.location);
      const page = epubLoc?.page ?? markPage(item.location) ?? 1;
      try {
        list.push({ id: item.id, text, sourceRef: epubLoc?.cfi ? bookCfiTarget(activeBook, epubLoc.cfi) : bookStudyTarget(activeBook, Math.max(1, page)) });
        seen.add(item.id);
      } catch { /* a place that cannot be linked is skipped */ }
    }
    for (const ann of annotations) {
      if (ann.type !== 'highlight' || seen.has(ann.id) || cardMarkIds.has(ann.id)) continue;
      const text = (ann.selectedText || '').trim();
      if (!text) continue;
      const isCfi = typeof ann.locationCfiOrPage === 'string' && ann.locationCfiOrPage.startsWith('epubcfi(');
      try {
        list.push({ id: ann.id, text, sourceRef: isCfi ? bookCfiTarget(activeBook, ann.locationCfiOrPage) : bookStudyTarget(activeBook, Math.max(1, annotationPage(ann.locationCfiOrPage) ?? 1)) });
      } catch { /* skipped */ }
    }
    return list;
  }, [activeBook, knowledgeItems, annotations, cardMarkIds]);

  /** Each highlight without a card becomes one: the highlight on the back, the front left for the reader to write. */
  const addHighlightsAsCards = useCallback(async () => {
    if (!activeBook) return 0;
    const api = window.electronAPI.knowledgeCards;
    const made = new Set<string>();
    for (const highlight of highlightsWithoutCard) {
      await api.save({
        front: '', back: highlight.text, sourceKind: 'book', sourceRef: highlight.sourceRef, sourceLabel: activeBook.title.slice(0, 500),
        workId: activeBook.id, language: detectPassageLocale(highlight.text, workspaceLang), noteTypeId: 'stock-basic',
      });
      made.add(highlight.id);
    }
    if (made.size) {
      setExtraCardMarkIds(previous => new Set([...previous, ...made]));
      window.dispatchEvent(new CustomEvent(KNOWLEDGE_CARD_SAVED));
    }
    return made.size;
  }, [activeBook, highlightsWithoutCard, workspaceLang]);

  const openAnnotationToCard = useCallback((ann: AnnotationDTO) => {
    if (!activeBook) return;
    const text = (ann.selectedText || ann.noteContent || '').trim();
    if (!text) return;
    const page = annotationPage(ann.locationCfiOrPage) ?? readingPage;
    const isCfi = typeof ann.locationCfiOrPage === 'string' && ann.locationCfiOrPage.startsWith('epubcfi(');
    const sourceRef = isCfi ? bookCfiTarget(activeBook, ann.locationCfiOrPage) : bookStudyTarget(activeBook, Math.max(1, page));
    setOpenMark(null);
    setCardPopoverTarget({
      highlightId: ann.id,
      text,
      bookId: activeBook.id,
      bookTitle: activeBook.title,
      sourceRef,
      page: Math.max(1, page),
      chapter: null,
      anchor: null,
    });
  }, [activeBook, readingPage]);
  /** The page each mark is on now: the page it was made on, or where its words went when the text was laid out anew. */
  const pageWords = useMemo(() => isReflowable ? paginatedPages.map(page => ({ words: squeeze(page.text ?? ''), section: page.sectionIndex })) : [], [isReflowable, paginatedPages]);
  const markPages = useMemo(() => {
    const places = new Map<string, number | null>();
    if (!pageWords.length) return places;
    const add = (id: string, location: string, quoted: string | null | undefined) => {
      if (places.has(id)) return;
      const place = parseEpubLocation(location);
      const words = squeeze(quoted || place?.text || '');
      if (!words) return;
      const own = place?.page ?? markPage(location) ?? null;
      const holds = (page: number) => pageWords[page - 1]?.words.includes(words);
      if (own && holds(own)) { places.set(id, own); return; }
      let best: number | null = null;
      pageWords.forEach((page, index) => {
        if (!page.words.includes(words) || (place?.sectionIndex !== undefined && page.section !== undefined && page.section !== place.sectionIndex)) return;
        if (best === null || (own !== null && Math.abs(index + 1 - own) < Math.abs(best - own))) best = index + 1;
      });
      // A page whose text is not known keeps its marks.
      places.set(id, best ?? (own && pageWords[own - 1] && !pageWords[own - 1].words ? own : null));
    };
    for (const item of itemsOnPage) add(item.id, item.location, item.quotedText);
    for (const item of annotations) add(item.id, item.locationCfiOrPage, item.selectedText);
    return places;
  }, [pageWords, itemsOnPage, annotations]);

  // Render Saved EPUB & Reflowable Highlights (supports epub.js rendition SVG fill + DOM/iframe marks)
  const renderSavedEpubHighlights = useCallback(() => {
    const container = contentContainerRef.current;
    if (!container) return;

    const known = new Set(itemsOnPage.map(item => item.id));
    const allItems = [
      ...itemsOnPage.map(item => ({ ...item, locationCfiOrPage: item.location, selectedText: item.quotedText })),
      // The same marks are kept in both places; each is drawn once (KEY-513).
      ...annotations.filter(item => !known.has(item.id)).map(item => ({
        id: item.id, workId: item.bookId, knowledgeType: item.type === 'note' ? 'note' as const : 'highlight' as const, type: item.type,
        location: item.locationCfiOrPage, locationCfiOrPage: item.locationCfiOrPage,
        selectedText: item.selectedText || undefined, quotedText: item.selectedText || undefined,
        noteContent: item.noteContent || undefined, color: item.color || undefined, createdAt: item.createdAt, updatedAt: item.updatedAt,
      })),
    ];

    // 1. If using epub.js: apply SVG fill + fill-opacity attributes
    const rendition = (bookDoc)?.rendition;
    if (rendition && typeof rendition.annotations?.highlight === 'function') {
      allItems.forEach((item) => {
        const cfiRange = (item).location || (item).locationCfiOrPage;
        if (cfiRange && (cfiRange.startsWith('epubcfi(') || cfiRange.startsWith('cfi('))) {
          const colorKey = item.color || 'amber';
          const hex = colorHexMap[colorKey] || colorKey || '#FACC15';
          try {
            rendition.annotations?.remove(cfiRange, 'highlight');
          } catch {}
          try {
            rendition.annotations?.highlight(
              cfiRange,
              { id: item.id, color: colorKey },
              (e: MouseEvent) => {
                openAnyMark({ ...item, type: item.knowledgeType }, { x: e.clientX, y: e.clientY });
              },
              `baglib-epub-highlight-${colorKey}`,
              {
                fill: hex,
                'fill-opacity': '0.38',
                'mix-blend-mode': 'multiply',
                'pointer-events': 'all',
                cursor: 'pointer',
              }
            );
          } catch {}
        }
      });
    }

    // 2. Direct DOM range / iframe rendering with <mark class="baglib-highlight ...">
    const rootsToProcess: HTMLElement[] = [container];
    const iframes = container.querySelectorAll('iframe');
    iframes.forEach((iframe) => {
      try {
        const doc = iframe.contentDocument;
        if (doc?.body) {
          injectHighlightStyles(doc);
          rootsToProcess.push(doc.body);
        }
      } catch {}
    });

    injectHighlightStyles(document);

    rootsToProcess.forEach(clearTextMarks);
    // The pages of a PDF draw their own marks.
    if (!isReflowable && viewType !== 'text_manuscript') return;

    const pageRoots = [...container.querySelectorAll<HTMLElement>('[data-study-epub-page]')];
    for (const item of allItems) {
      const isComment = item.type === 'note' || item.knowledgeType === 'note';
      const place = parseEpubLocation(item.location);
      const words = (item.selectedText || item.quotedText || place?.text || '').trim();
      if (words.length < 1 || !(item.type === 'highlight' || item.knowledgeType === 'highlight' || isComment)) continue;
      const color = isComment ? locationColor(item.location) ?? 'violet' : place?.color || item.color || 'amber';
      const hex = colorHexMap[color] || '#FACC15';
      const markStyle = isComment ? 'highlight' : place?.style ?? textStyleOf(item.location);
      const prepare = (mark: HTMLElement, first: boolean) => {
        mark.className = `baglib-highlight baglib-highlight-${color} baglib-mark-${markStyle}${isComment ? ' baglib-comment' : ''}`;
        mark.setAttribute('data-highlight-id', item.id);
        mark.setAttribute('data-mark-id', item.id);
        mark.setAttribute('data-mark-style', markStyle);
        if (first) mark.setAttribute('data-mark-first', '');
        if (cardMarkIds.has(item.id)) {
          mark.setAttribute('data-highlight-card-mark', item.id);
          mark.style.boxShadow = 'inset 0 -2px 0 var(--color-primary, #4f46e5)';
          mark.title = t('highlightHasCard');
        }
        mark.style.color = 'inherit';
        mark.style.cursor = 'pointer';
        if (markStyle === 'underline' || markStyle === 'strike') {
          mark.style.setProperty('background-color', 'transparent', 'important');
          mark.style.textDecoration = `${markStyle === 'underline' ? 'underline' : 'line-through'} 2px solid ${hex}`;
          if (markStyle === 'underline') mark.style.textUnderlineOffset = '3px';
        } else {
          mark.style.backgroundColor = `${hex}66`;
          mark.style.borderRadius = '2px';
          mark.style.padding = '1px 0';
        }
        mark.onclick = event => {
          if (window.getSelection()?.toString().trim()) return;
          event.stopPropagation();
          const saved = knowledgeItemsRef.current.find(entry => entry.id === item.id);
          openAnyMark(saved ?? {
            id: item.id, workId: item.workId, knowledgeType: item.knowledgeType ?? (isComment ? 'note' : 'highlight'), location: item.location,
            quotedText: words, noteContent: item.noteContent, color: item.color, createdAt: item.createdAt, updatedAt: item.updatedAt,
          }, { x: event.clientX, y: event.clientY });
        };
      };
      const occurrence = place?.occurrence ?? 0;
      if (!pageRoots.length) { rootsToProcess.some(root => wrapWords(root, words, occurrence, prepare) > 0); continue; }
      const page = markPages.get(item.id) ?? null;
      const root = page === null ? null : pageRoots.find(entry => Number(entry.dataset.studyEpubPage) === page);
      if (root) wrapWords(root, words, page === (place?.page ?? null) ? occurrence : 0, prepare);
      // Words that run over the end of a page are found in the whole text, when it is all there.
      else if (page === null && viewMode === 'scrolled') wrapWords(container, words, 0, prepare);
    }
  }, [bookDoc, itemsOnPage, annotations, colorHexMap, isReflowable, viewType, viewMode, markPages, openAnyMark, cardMarkIds, t]);

  useEffect(() => {
    renderSavedEpubHighlights();
  }, [
    renderSavedEpubHighlights,
    readingPage,
    activeFormattedPage,
    currentSectionHtml,
    viewMode,
    paginatedPages.length,
    knowledgeItems,
    annotations,
  ]);

  useEffect(() => {
    const rendition = (bookDoc)?.rendition;
    if (rendition && typeof rendition.on === 'function') {
      const onRendered = () => {
        renderSavedEpubHighlights();
      };
      rendition.on('rendered', onRendered);
      return () => {
        try {
          rendition.off?.('rendered', onRendered);
        } catch {}
      };
    }
  }, [bookDoc, renderSavedEpubHighlights]);

  // Bookmark current page status
  const isCurrentPageBookmarked =
    knowledgeItems.some((k) => k.type === 'bookmark' && parseInt(k.location, 10) === readingPage) ||
    annotations.some(
      (a) => a.type === 'bookmark' && parseInt(a.locationCfiOrPage, 10) === readingPage
    );

  const bookmarkedPageNumbers = useMemo(() => {
    const pages = new Set<number>();
    knowledgeItems.forEach((k) => {
      if (k.type === 'bookmark') {
        const p = parseInt(k.location, 10);
        if (!isNaN(p)) pages.add(p);
      }
    });
    annotations.forEach((a) => {
      if (a.type === 'bookmark') {
        const p = parseInt(a.locationCfiOrPage, 10);
        if (!isNaN(p)) pages.add(p);
      }
    });
    return Array.from(pages).sort((a, b) => a - b);
  }, [knowledgeItems, annotations]);

  const handleToggleBookmark = async () => {
    if (!activeBook) return;
    const existingKnowledge = knowledgeItems.find(
      (k) => k.type === 'bookmark' && parseInt(k.location, 10) === readingPage
    );
    if (existingKnowledge) {
      await handleDeleteKnowledgeItem(existingKnowledge.id, t('bookmarkRemoved', { page: readingPage }));
      return;
    }
    const existingAnnotation = annotations.find(
      (a) => a.type === 'bookmark' && parseInt(a.locationCfiOrPage, 10) === readingPage
    );
    if (existingAnnotation) {
      await handleDeleteAnnotation(existingAnnotation.id, t('bookmarkRemoved', { page: readingPage }));
      return;
    }

    await handleSaveKnowledge('bookmark', undefined, `${t('page')} ${readingPage}`);
  };

  // Current page ink annotation & strokes handler
  const currentInkAnnotation = useMemo(() => {
    return annotations.find(
      (a) => a.type === 'ink' && parseInt(a.locationCfiOrPage, 10) === readingPage
    );
  }, [annotations, readingPage]);

  const handleStrokesChange = async (strokes: InkStroke[]) => {
    if (!activeBook?.id) return;
    await handleSaveAnnotation({
      id: currentInkAnnotation?.id,
      bookId: activeBook.id,
      type: 'ink',
      locationCfiOrPage: readingPage.toString(),
      strokeData: strokes,
    });
  };

  // Local OCR Handlers (KEY-141)
  const handleRunOcrPage = async (pageToScan: number = readingPage) => {
    if (!activeBook?.filePath) return;
    const windowAPI = (window).electronAPI;
    if (!windowAPI?.ocrRecognizePage) return;

    setIsOcrRunning(true);
    try {
      const res: OcrPageResult = await windowAPI.ocrRecognizePage({
        filePath: activeBook.filePath,
        pageNumber: pageToScan,
        language: ocrLanguage,
        engine: ocrEngine,
      });

      if (res && res.text) {
        setOcrPages((prev) => new Map(prev).set(pageToScan, res));
        const scopeKey = ocrPageScopeKey(currentSourceId, activeBook?.id);
        if (scopeKey && windowAPI.settings?.get && windowAPI.settings?.set) {
          await savePersistedOcrPage(scopeKey, res, windowAPI.settings.get, windowAPI.settings.set);
          const autoEmbed = await windowAPI.settings.get(EMBED_OCR_ON_SAVE_KEY, false).catch(() => false);
          if (autoEmbed === true && !nativePdfTextPages.has(pageToScan)) {
            fileSave.changed();
          }
        }

        setExtractedPages((prev) => {
          const updated = [...prev];
          while (updated.length < pageToScan) updated.push('');
          updated[pageToScan - 1] = res.text;
          return updated;
        });

        // This page only: the rest of the book stays searchable.
        if (activeBook.id) void windowAPI?.reindexPageContent?.(activeBook.id, { pageNumber: pageToScan, content: res.text });

        setShowToast(
          res.fallbackReason
            ? ocrFallbackMessage(t, res.fallbackReason, res.missingPackages, res.requestedEngine)
            : `${t('ocrSuccessPage', { count: res.words?.length || res.text.split(/\s+/).length })} ${t('ocrRanWithEngine', { engine: ocrEngineName(t, res.engine) })}`
        );
      } else {
        setShowToast(res?.fallbackReason ? ocrFallbackMessage(t, res.fallbackReason, res.missingPackages, res.requestedEngine) : t('ocrFailedText'));
      }
    } catch (err) {
      console.warn('[handleRunOcrPage] Error:', err);
      setShowToast(t('ocrFailedText'));
    } finally {
      setIsOcrRunning(false);
    }
  };

  const embeddableOcrPages = useMemo(
    () => [...ocrPages.keys()].filter(p => !nativePdfTextPages.has(p)).sort((a, b) => a - b),
    [ocrPages, nativePdfTextPages],
  );

  const handleEmbedOcrTextLayer = useCallback(async () => {
    if (!activeBook?.id || !window.electronAPI?.materialSave?.queueOcrEmbed) return;
    if (embeddableOcrPages.length === 0) {
      setShowToast(t('ocrEmbedTextLayerNone'));
      return;
    }
    const res = await window.electronAPI.materialSave.queueOcrEmbed(activeBook.id, embeddableOcrPages);
    if (!res.ok) {
      setShowToast(t('saveFailed'));
      return;
    }
    fileSave.changed();
    setShowToast(t('ocrEmbedTextLayerQueued'));
  }, [activeBook?.id, embeddableOcrPages, fileSave, t]);

  // KEY-956, PDF-20: the whole book, page by page. Each page is kept as soon as it is read; leaving the book stops it.
  const ocrStopRef = useRef(false);
  const activeBookIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeBookIdRef.current = activeBook?.id ?? null;
    return () => { activeBookIdRef.current = null; ocrStopRef.current = true; };
  }, [activeBook?.id]);
  const stopOcrDocument = () => { ocrStopRef.current = true; setOcrProgress(previous => previous && { ...previous, stopping: true }); };
  const handleRunOcrDocument = async () => {
    const book = activeBook, api = window.electronAPI;
    if (!book?.filePath || !api?.ocrRecognizeDocument) return;
    const { filePath } = book;
    const pages = pagesToRead(maxBookPages, ocrPages, ocrEngine);
    const scopeKey = ocrPageScopeKey(currentSourceId, book.id);
    let fallback: OcrPageResult | undefined, fresh = false;
    ocrStopRef.current = false;
    setIsOcrRunning(true);
    setOcrProgress({ current: pages[0] ?? 1, total: maxBookPages, words: 0 });
    try {
      const result = await readPages(pages, async page => {
        const answer: OcrDocumentResult = await api.ocrRecognizeDocument({ filePath, bookId: book.id, startPage: page, endPage: page, bookPages: maxBookPages, language: ocrLanguage, autoIndexFts: true, engine: ocrEngine });
        return answer?.pages?.[0] ?? null;
      }, async page => {
        if (page.fallbackReason) fallback ??= page;
        if (!page.text) return;
        if (scopeKey && api.settings?.get && api.settings?.set) await savePersistedOcrPage(scopeKey, page, api.settings.get, api.settings.set);
        if (!nativePdfTextPages.has(page.pageNumber)) fresh = true;
        if (activeBookIdRef.current !== book.id) return;
        setOcrPages(previous => new Map(previous).set(page.pageNumber, page));
        setExtractedPages(previous => {
          const next = [...previous];
          while (next.length < page.pageNumber) next.push('');
          next[page.pageNumber - 1] = page.text;
          return next;
        });
      }, {
        stopped: () => ocrStopRef.current,
        progress: (index, words, left) => setOcrProgress(previous => ({ current: pages[index], total: maxBookPages, words, left, stopping: previous?.stopping })),
      });
      if (activeBookIdRef.current !== book.id) return;
      if (fresh && await api.settings?.get?.(EMBED_OCR_ON_SAVE_KEY, false).catch(() => false) === true) fileSave.changed();
      setShowToast(result.failed ? t('ocrFailedText')
        : ocrStopRef.current && result.read < pages.length ? t('ocrStopped', { pages: result.read.toLocaleString(workspaceLang === 'ar' ? 'ar-EG' : 'en') })
          : fallback?.fallbackReason ? ocrFallbackMessage(t, fallback.fallbackReason, fallback.missingPackages, fallback.requestedEngine)
            : `${t('ocrSuccessBook', { pages: result.read.toLocaleString(workspaceLang === 'ar' ? 'ar-EG' : 'en'), words: result.words.toLocaleString(workspaceLang === 'ar' ? 'ar-EG' : 'en') })} ${t('ocrRanWithEngine', { engine: ocrEngineName(t, ocrEngine) })}`);
    } catch (err) {
      console.warn('[handleRunOcrDocument] Error:', err);
      setShowToast(t('ocrFailedText'));
    } finally {
      setIsOcrRunning(false);
      setOcrProgress(null);
    }
  };

  // Keep-highlighter-on for PDFs: the viewer reports the selection, then it is saved in the chosen colour without the menu.
  useEffect(() => {
    if (!isInstantHighlightMode || !isPdfLikeReader || !pendingSelection?.rects?.length || !selectedText) return;
    // Saved on the next tick, outside the effect body, so the save's state updates do not cascade renders.
    const timer = setTimeout(() => { void handleSaveKnowledge('highlight', activeHighlightColor).then(saved => { if (saved) finishMarkup(); }); }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isInstantHighlightMode, isPdfLikeReader, pendingSelection, selectedText]);

  // Handle Text Selection in Manuscript / Reflowable View (Supports Instant Mode & Standard Mode)
  const handleMouseUp = () => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    const text = selection.toString().trim();
    if (!text) return;

    // 1. Capture and Lock Selection Range on mouseup
    const range = selection.getRangeAt(0).cloneRange();
    setActiveRange(range);
    setActiveSelectionHighlight(range);
    renderTempSelectionOverlay(range, contentContainerRef.current);

    if (isInstantHighlightMode) {
      void handleApplyHighlight(activeHighlightColor, text).then(() => {
        finishMarkup();
      });
    } else if (markupTool === 'comment') {
      setSelectedText(text);
      setCommentOnSelection(true);
    } else {
      setSelectedText(text);
    }
  };

  // Global mouseup listener to catch selection releases across container margins, padding, and iframes
  useEffect(() => {
    const handleGlobalMouseUp = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.closest('[role="dialog"]') ||
        target?.closest('[role="toolbar"]') ||
        target?.closest('button') ||
        target?.closest('input') ||
        target?.closest('textarea')
      ) {
        return;
      }

      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;

      if (contentContainerRef.current && contentContainerRef.current.contains(selection.anchorNode)) {
        // PDF text layers are handled by PdfNativeViewer's own locked overlay; avoid stacking a second one
        const anchorEl = selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode?.parentElement;
        if (anchorEl?.closest('.textLayer, .ocr-text-overlay')) return;
        const text = selection.toString().trim();
        if (text && text !== selectedText) {
          const range = selection.getRangeAt(0).cloneRange();
          setActiveRange(range);
          setActiveSelectionHighlight(range);
          renderTempSelectionOverlay(range, contentContainerRef.current);
          setSelectedText(text);
        }
      }
    };

    window.addEventListener('mouseup', handleGlobalMouseUp);
    return () => window.removeEventListener('mouseup', handleGlobalMouseUp);
  }, [selectedText]);

  // EPUB / Sub-document iframe text selection listener
  useEffect(() => {
    const container = contentContainerRef.current;
    if (!container) return;

    const handleIframeMouseUp = (e: MouseEvent) => {
      const targetDoc = e.currentTarget as Document;
      const selection = targetDoc.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
      const text = selection.toString().trim();
      if (!text) return;

      const range = selection.getRangeAt(0).cloneRange();
      setActiveRange(range);
      renderTempSelectionOverlay(range, targetDoc);
      setSelectedText(text);
    };

    const attachIframeSelection = () => {
      const iframes = container.querySelectorAll('iframe');
      iframes.forEach((iframe) => {
        try {
          iframe.contentDocument?.removeEventListener('mouseup', handleIframeMouseUp);
          iframe.contentDocument?.addEventListener('mouseup', handleIframeMouseUp);
        } catch {}
      });
    };

    attachIframeSelection();
    const interval = setInterval(attachIframeSelection, 1000);
    return () => {
      clearInterval(interval);
      const iframes = container.querySelectorAll('iframe');
      iframes.forEach((iframe) => {
        try {
          iframe.contentDocument?.removeEventListener('mouseup', handleIframeMouseUp);
        } catch {}
      });
    };
  }, []);

  const handleApplyHighlight = async (color = 'amber', customText?: string) => {
    const textToUse = customText || selectedText;
    if (!textToUse || !activeBook) return;
    const safePage = Math.min(maxBookPages, Math.max(1, noteTargetPage));

    if (!await handleSaveKnowledge('highlight', color, undefined, undefined, textToUse, safePage)) { setSelectedText(textToUse); return; }

    setPendingSelection(null);
    setPdfSelectionInfo(null);
    window.getSelection()?.removeAllRanges();
    clearActiveSelectionHighlight();
    removeTempSelectionOverlay();
    setActiveRange(null);
    setSelectedText('');
  };

  const handleApplyUnderline = async (customText?: string) => {
    const textToUse = customText || selectedText;
    if (!textToUse || !activeBook) return;
    const safePage = Math.min(maxBookPages, Math.max(1, noteTargetPage));

    await handleSaveAnnotation({
      bookId: activeBook.id,
      type: 'underline',
      locationCfiOrPage: safePage.toString(),
      selectedText: textToUse,
      color: 'underline',
    });

    setPdfSelectionInfo(null);
    window.getSelection()?.removeAllRanges();
    clearActiveSelectionHighlight();
    setActiveRange(null);
    setSelectedText('');
  };

  const handleCopySelectedText = async () => {
    if (!selectedText) return;
    try {
      await navigator.clipboard.writeText(selectedText);
      setShowCopiedToast();
    } catch (err) {
      console.warn('Clipboard write failed:', err);
    }
  };

  const handleCreateNoteFromSelection = async () => {
    if (!selectedText || !activeBook) return;
    const safePage = Math.min(maxBookPages, Math.max(1, noteTargetPage));
    if (!await handleSaveKnowledge('note', undefined, t('selectedQuote').replace('"{text}"', `"${selectedText}"`), undefined, selectedText, safePage)) return;
    setPdfSelectionInfo(null);
    window.getSelection()?.removeAllRanges();
    clearActiveSelectionHighlight();
    setActiveRange(null);
    setSelectedText('');
  };

  const handleAddManualNote = async () => {
    if (!newNoteText.trim() || !activeBook) return;
    const safePage = Math.min(maxBookPages, Math.max(1, noteTargetPage));
    const draft = newNoteText;
    if (!await handleSaveKnowledge('note', undefined, draft, undefined, selectedText, safePage)) return;
    setNewNoteText(current => current === draft ? '' : current);
    setPdfSelectionInfo(null);
    window.getSelection()?.removeAllRanges();
    clearActiveSelectionHighlight();
    setActiveRange(null);
    setSelectedText('');
  };

  const selectionCard = () => {
    if (!activeBook || (isReflowable && !activeRange)) throw new Error('invalid-selection');
    const page = pendingSelection?.pageNumber ?? pdfSelectionInfo?.pageNumber ?? readingPage;
    const epub = isReflowable && activeRange ? selectionStudyLocation(paginatedPages, activeRange, readingPage) : null;
    const target = epub ? bookCfiTarget(activeBook, epub.cfi) : bookStudyTarget(activeBook, page);
    const label = epub
      ? `${activeBook.title} — ${epub.chapter}`
      : t('readerStudyPage', { title: activeBook.title, page });
    return readerSelectionCard(selectedText, { target, label, workId: activeBook.id, language: workspaceLang });
  };
  const studySelection = async (action: 'explain' | 'practice' | 'review') => {
    if (reviewSaving.current) return;
    try {
      const input = selectionCard();
      if (action === 'explain') {
        // KEY-384: the app-wide assistant, with this page attached and the prompt ready.
        openAssistant({ sources: [{ target: input.sourceRef!, label: input.sourceLabel! }], prompt: t('readerStudyExplainPrompt') });
        return;
      }
      if (action === 'practice') {
        setStudyDraft(input);
        return;
      }
      reviewSaving.current = true;
      setReviewBusy(true);
      const card = await window.electronAPI.knowledgeCards.save(input);
      if (!await window.electronAPI.knowledgeCards.setMemorizing(card.id, true)) throw new Error('missing-card');
      window.dispatchEvent(new CustomEvent(KNOWLEDGE_CARD_SAVED));
      setShowToast(t('readerStudySaved'));
    } catch {
      setShowToast(t('srsFailed'));
    } finally {
      reviewSaving.current = false;
      setReviewBusy(false);
    }
  };

  useEffect(() => {
    if (!openMark) return;
    const key = (event: KeyboardEvent) => {
      if (!keysActive.current || event.defaultPrevented || event.key !== 'Delete' || isTextEntry(event.target)) return;
      event.preventDefault();
      void handleDeleteKnowledgeItem(openMark.item.id);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const pageContainer = useCallback(() => contentContainerRef.current, []);
  const clearSelection = () => {
    setPendingSelection(null);
    setPdfSelectionInfo(null);
    window.getSelection()?.removeAllRanges();
    clearActiveSelectionHighlight();
    removeTempSelectionOverlay();
    setActiveRange(null);
    setSelectedText('');
  };
  /** Begins a comment (KEY-514): it is on the page at once and is saved when it is posted. */
  const beginComment = (location: string, at: { x: number; y: number }, quotedText?: string) => {
    if (!activeBook) return;
    const now = new Date().toISOString();
    setOpenMark(null);
    setCommentDraft({ at, item: { id: COMMENT_DRAFT, workId: activeBook.id, knowledgeType: 'note', type: 'note', location, quotedText, noteContent: '', color: locationColor(location) ?? undefined, createdAt: now, updatedAt: now } });
  };
  const commentSelection = (at: { x: number; y: number }) => {
    const words = selectedText;
    if (!words) return;
    const location = placeOf(Math.min(maxBookPages, Math.max(1, readingPage)), words, { marked: true, color: commentColor(), comment: true });
    // Words whose place on the page is not known have the page alone.
    beginComment(location.startsWith('{') ? location : JSON.stringify({ page: Number(location) || readingPage, text: words, color: commentColor(), comment: true }), at, words);
    clearSelection();
  };
  useEffect(() => {
    if (!commentOnSelection || !selectedText) return;
    const timer = setTimeout(() => { setCommentOnSelection(false); commentSelection(releaseAnchor ?? { x: window.innerWidth / 2, y: 200 }); finishMarkup(); }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commentOnSelection, selectedText]);
  /** A comment at a place: a sign on a PDF page, or the word under the pointer in a book that flows. */
  const commentAtPoint = (at: { x: number; y: number }) => {
    const page = document.elementsFromPoint(at.x, at.y).map(element => element.closest<HTMLElement>('.pdf-page-container')).find(Boolean);
    if (page) {
      const box = page.getBoundingClientRect();
      const share = (value: number) => Math.min(100, Math.max(0, Math.round(value * 10000) / 100));
      beginComment(shapeLocation({ page: Number(page.dataset.pageNumber) || readingPage, shape: 'pin', color: commentColor(), box: { x: share((at.x - box.left) / box.width), y: share((at.y - box.top) / box.height), width: 0, height: 0 } }), at);
      return;
    }
    const word = wordAtPoint(at);
    if (!word) return;
    setActiveRange(word.range);
    setSelectedText(word.text);
    setCommentOnSelection(true);
  };
  const wordAtPoint = (at: { x: number; y: number }): { range: Range; text: string } | null => {
    const caret = document.caretRangeFromPoint?.(at.x, at.y);
    const node = caret?.startContainer;
    if (!caret || !(node instanceof Text) || !node.parentElement?.closest('[data-reader-text]')) return null;
    const letter = (index: number) => index >= 0 && index < node.length && /[\p{L}\p{M}\p{N}\u0640]/u.test(node.data[index]);
    let start = caret.startOffset, end = caret.startOffset;
    while (letter(start - 1)) start--;
    while (letter(end)) end++;
    if (end <= start) return null;
    const range = document.createRange();
    range.setStart(node, start); range.setEnd(node, end);
    return { range, text: node.data.slice(start, end) };
  };
  const canComment = (at: { x: number; y: number }) => Boolean(document.elementsFromPoint(at.x, at.y).some(element => element.closest('.pdf-page-container'))) || Boolean(wordAtPoint(at));

  // Floating Zen Selection Menu (KEY-137 / KEY-12)
  const [selectionAt, setSelectionAt] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const context = (event: MouseEvent) => {
      if (isTextEntry(event.target)) return;
      // Words lie over the marks of a PDF page, so the mark is asked for by place.
      const inPage = (event.target as Element).closest?.('[data-reader-content],.pdf-native-viewer-container,[data-reader-main],.reader-container,[data-reader-text]');
      const markId = ((event.target as Element).closest?.('[data-mark-id]') ?? (inPage ? document.elementsFromPoint?.(event.clientX, event.clientY).find(element => element.hasAttribute('data-mark-id')) : null))?.getAttribute('data-mark-id');
      const mark = markId && knowledgeItems.find(item => item.id === markId);
      if (mark && commentPlace(mark) && !selectedText) { event.preventDefault(); event.stopPropagation(); commentsRef.current?.menu(mark, { x: event.clientX, y: event.clientY }); return; }
      if (mark && !selectedText) { event.preventDefault(); event.stopPropagation(); setOpenMark(previous => ({ item: mark, at: { x: event.clientX, y: event.clientY }, context: true, request: (previous?.request ?? 0) + 1 })); return; }
      if (!inPage || (event.target as Element).closest('button,a,input,[role="dialog"],[role="toolbar"],aside:not([data-pdf-workstation])')) return;
      if (!selectedText) {
        event.preventDefault(); event.stopPropagation();
        const page = Number((event.target as Element).closest<HTMLElement>('[data-page-number],[data-study-epub-page]')?.dataset.pageNumber) || Math.max(1, readingPage);
        setPageMenu({ x: event.clientX, y: event.clientY, page, pdf: pdfControlsRef.current });
        return;
      }
      event.preventDefault(); event.stopPropagation(); setSelectionAt({ x: event.clientX, y: event.clientY });
    };
    const keyboard = (event: KeyboardEvent) => { if (!keysActive.current) return;
      if (isTextEntry(event.target) || !(event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10')) return;
      const element = event.target as HTMLElement;
      const id = element.closest?.('[data-mark-id]')?.getAttribute('data-mark-id');
      const item = id && knowledgeItems.find(mark => mark.id === id);
      const bounds = element.getBoundingClientRect?.();
      if (item && commentPlace(item)) { event.preventDefault(); event.stopPropagation(); commentsRef.current?.menu(item, { x: bounds?.x ?? 200, y: bounds?.bottom ?? 120 }); return; }
      if (item) { event.preventDefault(); event.stopPropagation(); setOpenMark(previous => ({item,at:{x:bounds?.x??200,y:bounds?.bottom??120},context:true,request:(previous?.request??0)+1})); return; }
      if (!selectedText) return;
      event.preventDefault(); event.stopPropagation(); const selection = window.getSelection();
      const r = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
      setSelectionAt({ x: r?.x ?? 200, y: r?.bottom ?? 120 });
    };
    let touchOpened = false;
    let press: { timer: ReturnType<typeof setTimeout>; x: number; y: number } | null = null;
    const cancel = () => { if (press) clearTimeout(press.timer); press = null; };
    const down = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (event.pointerType !== 'touch' || isTextEntry(target) || !target.closest?.('[data-reader-content]')) return;
      cancel();
      touchOpened = false;
      const x = event.clientX, y = event.clientY;
      press = { x, y, timer: setTimeout(() => { touchOpened = true; target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y })); }, 550) };
    };
    const move = (event: PointerEvent) => { if (event.pointerType === 'touch' && press && Math.hypot(event.clientX-press.x,event.clientY-press.y)>10) cancel(); };
    const touchClick = (event: MouseEvent) => {
      const native = event as MouseEvent & { pointerType?: string; sourceCapabilities?: { firesTouchEvents?: boolean } };
      if (touchOpened && (native.pointerType === 'touch' || native.sourceCapabilities?.firesTouchEvents)) { event.preventDefault(); event.stopImmediatePropagation(); }
      touchOpened = false;
    };
    document.addEventListener('click', touchClick, true);
    document.addEventListener('contextmenu',context); document.addEventListener('keydown',keyboard);
    document.addEventListener('pointerdown',down); document.addEventListener('pointermove',move); document.addEventListener('pointerup',cancel); document.addEventListener('pointercancel',cancel);
    return () => { cancel(); document.removeEventListener('click', touchClick, true); document.removeEventListener('contextmenu',context);document.removeEventListener('keydown',keyboard);document.removeEventListener('pointerdown',down);document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',cancel);document.removeEventListener('pointercancel',cancel); };
  },[selectedText,knowledgeItems,keysActive,readingPage]);
  const selectionHandlers = {
    explain: () => studySelection('explain'),
    explainBack: activeBook && selectedText ? () => {
      const page = pendingSelection?.pageNumber ?? pdfSelectionInfo?.pageNumber ?? readingPage;
      const target = `book:${activeBook.id}#p=${page}`;
      const label = `${activeBook.title} · ${t('page')} ${page}`;
      openExplainBack({ kind: 'passage', target, label, sourceText: selectedText });
    } : undefined,
    addToAi: activeBook && selectedText ? () => {
      const page = pendingSelection?.pageNumber ?? pdfSelectionInfo?.pageNumber ?? readingPage;
      const epub = isReflowable && activeRange ? selectionStudyLocation(paginatedPages, activeRange, readingPage) : null;
      const target = epub ? bookCfiTarget(activeBook, epub.cfi) : bookStudyTarget(activeBook, page);
      const label = epub ? `${activeBook.title} — ${epub.chapter}` : t('readerStudyPage', { title: activeBook.title, page });
      openAssistant({ sources: [{ target, label }] });
    } : undefined,
    practice: () => studySelection('practice'),
    makeCard: activeBook && selectedText ? makeCardFromSelection : undefined,
    note: () => { if (selectionAt) commentSelection(selectionAt); },
    copy: () => {
      const plain = selectedText + '\n[' + (activeBook?.title || '') + ' · ' + t('page') + ' ' + readingPage + ']';
      const target = activeBook ? `book:${activeBook.id}#p=${readingPage}` : '';
      void formatPassageWithAnnotations(plain, { target, workId: activeBook?.id, page: Number(readingPage) || undefined }, workspaceLang, t).then(out => navigator.clipboard.writeText(out));
    },
    search: () => { window.dispatchEvent(new CustomEvent('baglib:search-selection',{detail:selectedText})); },
    dictionary: () => { closeAllPanelsExcept();setDictionaryLookupWord(selectedText);setIsDictionaryModalOpen(true); },
    manuscript: activeBook ? () => { const page = pendingSelection?.pageNumber ?? pdfSelectionInfo?.pageNumber ?? readingPage; const epub = isReflowable && activeRange ? selectionStudyLocation(paginatedPages, activeRange, readingPage) : null; requestSendToManuscript(createBookQuotePayload({ book: { id: activeBook.id, title: activeBook.title }, text: selectedText, page: epub ? undefined : Number(page) || undefined, cfi: epub?.cfi, chapter: epub?.chapter })); } : undefined,
  };
  /** KEY-819: words in a book have the app's one menu. */
  const selectionItems = () => {
    const h = selectionHandlers, of = (id: string, label: TranslationKey, Icon: typeof Copy, onClick: (() => unknown) | undefined) => onClick && { id, label: t(label), icon: <Icon size={15} />, onClick };
    return oneMenu({
      open: [{ id: 'lookup', label: t('menuLookUp'), icon: <BookA size={15} />, children: [{ id: 'dictionary', label: t('ctxDictionary'), onClick: h.dictionary }, { id: 'search', label: t('ctxSearchLibrary'), onClick: h.search }] }, of('explain', 'readerStudyExplain', Lightbulb, h.explain)],
      keep: [highlightItem(t, color => handleSaveKnowledge('highlight', color)), of('note', 'quranMenuComment', MessageSquare, h.note), of('makeCard', 'ctxAddSrs', Layers, h.makeCard)],
      take: [of('copy', 'sunnahCopy', Copy, h.copy)],
      more: [of('practice', 'readerStudyPractice', Brain, h.practice), of('explainBack', 'explainBackAction', MessageSquareQuote, h.explainBack), of('addToAi', 'ctxAddToAiConversation', Sparkles, h.addToAi), of('manuscript', 'ctxSendToManuscript', FileText, h.manuscript)],
    }, t);
  };
  const renderSelectionPopover = () => {
    if (!activeBook || !selectedText || isInstantHighlightMode || cardPopoverTarget || selectionBarHidden) return null;
    return (
      <><Menu portal items={selectionItems()} anchor={selectionAt} onClose={() => setSelectionAt(null)} />{/* KEY-308, RDR-19: one selection surface at a time; the floating toolbar steps aside while the right-click menu or any card window is open. */}{!selectionAt && <ZenSelectionMenu anchor={releaseAnchor}
        selectedText={selectedText}
        readingPage={readingPage}
        bookTitle={activeBook.title}
        bookAuthor={activeBook.author}
        bookPublisher={activeBook.publisher}
        onApplyHighlight={(colorId) => highlightSelection(colorId)}
        onApplyUnderline={() => highlightSelection(activeHighlightColor, 'underline')}
        onApplyStrike={() => highlightSelection(activeHighlightColor, 'strike')}
        onMakeCard={makeCardFromSelection}
        onComment={(at) => { setSelectionBarHidden(true); commentSelection(at); }}
        onSaveQuote={(contextNote) =>
          handleSaveKnowledge('quote', undefined, undefined, contextNote)
        }
        onSaveQuestion={(questionText) =>
          handleSaveKnowledge('question', undefined, questionText)
        }
        onOpenKnowledgeCard={() => {
          const selection = window.getSelection();
          const bounds = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
          setSelectionBarHidden(true);
          openKnowledgeCard({
            text: selectedText,
            context: { kind: 'book', ref: activeBook ? bookStudyTarget(activeBook, Math.max(1, readingPage)) : undefined, label: activeBook?.title, workId: activeBook?.id },
            x: bounds ? bounds.left + bounds.width / 2 : window.innerWidth / 2,
            y: bounds?.bottom ?? window.innerHeight / 3,
          });
        }}
        onOpenDictionary={() => {
          closeAllPanelsExcept();
          setDictionaryLookupWord(selectedText);
          setIsDictionaryModalOpen(true);
        }}
        onOpenAI={() => {
          openAssistant({ selectedText, readerTool: 'contextual_dictionary' });
        }}
        onPlayTTS={() => {
          closeAllPanelsExcept();
          setIsTTSLyricsOpen(false);
          startReadAloud(selectedText);
          setIsTTSPlayerActive(true);
          setPdfSelectionInfo(null);
          window.getSelection()?.removeAllRanges();
          clearActiveSelectionHighlight();
          removeTempSelectionOverlay();
          setActiveRange(null);
          setSelectedText('');
        }}
        onClose={() => {
          setPdfSelectionInfo(null);
          window.getSelection()?.removeAllRanges();
          clearActiveSelectionHighlight();
          removeTempSelectionOverlay();
          setActiveRange(null);
          setSelectedText('');
        }}
        t={t}
      />}</>
    );
  };

  // Jump to TOC chapter using paginator TOC map or explicit #page target
  const handleJumpToTOC = (item: TOCItem) => {
    let target = 1;
    if (item.href && item.href.includes('#page=')) {
      const match = item.href.match(/#page=(\d+)/);
      if (match) target = parseInt(match[1], 10);
    } else {
      target =
        tocPageMap.get(item.id) ||
        tocPageMap.get(item.href) ||
        (item.index >= 0 ? item.index + 1 : 1);
    }
    setPreviousJumpPage(readingPage);
    setReadingPage(Math.min(maxBookPages, Math.max(1, target)));
    if (!isTocPinned) {
      setIsTocOpen(false);
    }
  };

  const getFontFamilyStyle = () => {
    switch (fontFamily) {
      case 'amiri':
        return "'Amiri', 'Traditional Arabic', serif";
      case 'scheherazade':
        return "'Scheherazade New', 'Amiri', serif";
      case 'serif':
        return "Georgia, 'Times New Roman', serif";
      case 'sans':
        return "'Inter', -apple-system, BlinkMacSystemFont, sans-serif";
      case 'mono':
        return "'Consolas', 'Courier New', monospace";
      default:
        return readerDirection === 'rtl' ? "'Amiri', serif" : 'inherit';
    }
  };

  const themeClasses: Record<ReaderTheme, string> = {
    paper: 'bg-[#fcfaf2] text-[#2b2b2b] border-[#e8e4d9]',
    sepia: 'bg-[#fbf0d9] text-[#5f4b32] border-[#e6d5b8]',
    dusk: 'bg-[#2d2a32] text-[#e0dede] border-[#3f3b47]',
    midnight: 'bg-[#0f172a] text-[#e2e8f0] border-[#1e293b]',
    light: 'bg-white text-slate-800 border-slate-200',
    dark: 'bg-[#0f172a] text-slate-100 border-slate-700',
    night: 'bg-[#000000] text-[#999999] border-neutral-800',
    'e-ink': 'bg-[#ffffff] text-[#000000] border-black',
  };

  // Render Split Notes Panel
  const renderNotesPanel = () => (
    <aside
      data-reader-notes-panel={splitOrientation}
      className={`bg-surface border-subtle flex flex-col z-10 shrink-0 font-sans ${
        splitOrientation === 'vertical'
          ? 'w-80 sm:w-96 border-s'
          : splitOrientation === 'horizontal'
          ? 'h-64 sm:h-72 border-t'
          : 'flex-1 border-none'
      }`}
    >
      {/* Notes Header */}
      <div className="p-3.5 border-b border-subtle flex items-center justify-between bg-canvas/40">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-pale-sky-500" />
          <h3 className="font-bold text-main text-xs">
            {t('notesForBook').replace('{title}', activeBook?.title || '')}
          </h3>
        </div>
        <button
          onClick={() => setSplitOrientation('none')}
          className="p-1 rounded-lg hover:bg-canvas text-muted hover:text-main cursor-pointer"
          title={t('closeNotesPanel')}
         aria-label={t('closeNotesPanel')}>
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Filter Selector */}
      <div className="p-2 border-b border-subtle flex items-center gap-1 bg-canvas/20 text-xs">
        <button
          onClick={() => setFilterMode('current_page')}
          className={`flex-1 py-1 rounded-lg font-bold transition-all cursor-pointer ${
            filterMode === 'current_page'
              ? 'bg-pale-sky-500/10 text-pale-sky-600 dark:text-pale-sky-300 border border-pale-sky-500/30'
              : 'text-muted hover:text-main'
          }`}
        >
          {t('pageFilter')
            .replace('{page}', noteTargetPage.toString())
            .replace('{count}', currentPageNotes.length.toString())}
        </button>
        <button
          onClick={() => setFilterMode('all_pages')}
          className={`flex-1 py-1 rounded-lg font-bold transition-all cursor-pointer ${
            filterMode === 'all_pages'
              ? 'bg-pale-sky-500/10 text-pale-sky-600 dark:text-pale-sky-300 border border-pale-sky-500/30'
              : 'text-muted hover:text-main'
          }`}
        >
          {t('allPagesFilter').replace('{count}', bookNotes.length.toString())}
        </button>
      </div>

      {/* Target Page Selector for Quick Tagging */}
      <div className="px-3 py-2 border-b border-subtle flex items-center justify-between text-xs bg-surface/50">
        <span className="text-muted flex items-center gap-1 font-bold">
          <Hash className="w-3.5 h-3.5 text-pale-sky-500" />
          {t('notePageLabel')}:
        </span>
        <div className="flex items-center gap-1">
          <input
            type="number"
            min={1}
            max={maxBookPages}
            value={noteTargetPage}
            onChange={(e) =>
              setNoteTargetPage(Math.min(maxBookPages, Math.max(1, parseInt(e.target.value) || 1)))
            }
            className="w-16 px-2 py-0.5 rounded-lg border border-subtle bg-canvas text-main text-center font-bold font-sans text-xs outline-none"
          />
          <span className="text-muted text-[10px]">/ {maxBookPages}</span>
        </div>
      </div>

      {/* Notes List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {displayedNotes.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-muted space-y-2">
            <FileText className="w-8 h-8 opacity-40" />
            <p className="text-xs">{t('noNotesYet')}</p>
          </div>
        ) : (
          displayedNotes.map((note) => (
            <div
              key={note.id}
              className="p-3 rounded-2xl bg-canvas border border-subtle space-y-2 hover:border-pale-sky-500/30 transition-all text-xs group"
            >
              <div className="flex items-center justify-between text-[10px] text-muted font-bold">
                <span className="px-2 py-0.5 rounded-full bg-surface border border-subtle">
                  {t('page')} {note.pageNumber}
                </span>
                <button
                  onClick={() => deletePageNote(note.id)}
                  className="opacity-0 group-hover:opacity-100 hover:text-rose-500 transition-opacity p-0.5 cursor-pointer"
                  title={t('deleteNote')}
                 aria-label={t('deleteNote')}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {note.highlightedText && (
                <blockquote dir="auto" className="border-s-2 border-pale-sky-500 ps-2 italic text-muted text-[11px] font-serif bg-surface/50 p-1.5 rounded-lg">
                  &quot;{note.highlightedText}&quot;
                </blockquote>
              )}

              <p className="text-main font-medium leading-relaxed select-text">{note.content}</p>
            </div>
          ))
        )}
      </div>

      {/* Add New Note Input */}
      <div className="p-3 border-t border-subtle bg-canvas/40 space-y-2">
        <textarea
          value={newNoteText}
          onChange={(e) => setNewNoteText(e.target.value)}
          placeholder={t('writeNotePlaceholder')}
          rows={2}
          className="w-full p-2.5 rounded-xl border border-subtle bg-surface text-main text-xs outline-none resize-none leading-relaxed"
        />
        <button
          disabled={!newNoteText.trim()}
          onClick={handleAddManualNote}
          className="w-full py-2 rounded-xl bg-primary text-primary-contrast font-bold text-xs hover:opacity-95 disabled:opacity-40 transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{t('saveNoteBtn')}</span>
        </button>
      </div>
    </aside>
  );

  if (isParallelReading && activeBook) {
    return (
      <React.Suspense fallback={null}>
        <SplitPaneReader
          primaryBook={activeBook}
          availableBooks={getBooks()}
          orientation={parallelOrientation}
          onOrientationChange={setParallelOrientation}
          onClose={() => setIsParallelReading(false)}
          t={t}
        />
      </React.Suspense>
    );
  }

  if (!activeBook) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-canvas text-main font-sans text-center space-y-4">
        <div className="w-16 h-16 rounded-3xl bg-surface border border-subtle flex items-center justify-center text-muted">
          <BookOpen className="w-8 h-8 text-pale-sky-500" />
        </div>
        <div className="space-y-1">
          <h2 className="font-bold text-lg text-main font-display">{t('noBookSelected')}</h2>
          <p className="text-xs text-muted max-w-sm">{t('noBookSelectedDesc')}</p>
        </div>
        <button
          onClick={closeReaderToLibrary}
          className="px-4 py-2 rounded-xl bg-primary text-primary-contrast font-bold text-xs hover:opacity-95 shadow-md transition-all cursor-pointer"
        >
          {t('backToLibrary')}
        </button>
      </div>
    );
  }

  const closeChromePanel = () => panels.close();
  const changeFocusMode = (focus: boolean) => {
    setFocusMode(focus);
    setIsTopBarVisible(false);
    setIsBottomBarVisible(false);
    if (focus) panels.close();
    // KEY-749: Full view is the window's true full screen, not only BagLib's bars hidden.
    void setWindowFullScreen(focus);
  };
  fullViewFromReadingRef.current = () => { setReadingMode(false); changeFocusMode(true); };
  const pictureRect = (selected: SelectedPicture): Promise<number[]> | null => {
    const place = selected.picture;
    if (!place || !pdfDocProxy) return null;
    return pdfDocProxy.pageInfo(selected.page).then((info: { width: number; height: number }) => [place.x * info.width / 100, place.y * info.height / 100, (place.x + place.width) * info.width / 100, (place.y + place.height) * info.height / 100]);
  };
  const withRect = (selected: SelectedPicture, run: (rect: number[]) => void) => { void pictureRect(selected)?.then(run, () => setShowToast(t('readerPictureFailed'))); };
  const renderChrome = (pdf?: Parameters<NonNullable<React.ComponentProps<typeof PdfWorkstationPanel>['renderReaderHeader']>>[0]) => {
    pdfControlsRef.current = pdf ?? null;
    // KEY-339: Ctrl+wheel uses the same zoom as the header buttons, keeping the point under the pointer in place.
    zoomStepRef.current = (step, event) => {
      const current = pdf?.zoom ?? Math.round(readerFontSize / 18 * 100);
      void event;
      if (pdf) { const next = zoomNotch(current, step); if (next !== current) pdf.onZoom?.(next); return; }
      setReaderFontSize(size => clampFontSize(size * (step > 0 ? 1.08 : 1 / 1.08) + step * 0.5));
    };
    const currentPageOcr = ocrPages.get(readingPage);
    const hasOcrWords = !!currentPageOcr && ((currentPageOcr.words?.length ?? 0) > 0 || !!currentPageOcr.text);
    const hasText = Boolean(scannedInfo?.totalChars || extractedFullText?.trim());
    const ocrState: OcrStatusState = isOcrRunning ? 'running'
      : pdfPasswordLocked ? 'locked'
      : hasOcrWords ? 'done'
      : hasText ? 'text-layer'
      : scannedInfo || (!isExtractingText && extractionFailed) ? 'no-text-layer' : 'checking';
    const words = currentPageOcr?.words || [];
    const scoredWords = words.filter(word => word.confidence !== undefined);
    const avgConfidence = scoredWords.length
      ? scoredWords.reduce((sum, word) => sum + word.confidence!, 0) / scoredWords.length * 100
      : undefined;
    const ocrChipInfo = getOcrStatusChipInfo(ocrState, {
      confidence: avgConfidence, wordCount: words.length,
      current: ocrProgress?.current, total: ocrProgress?.total,
    }, t);

    const ocrChip = effectiveFormat === 'PDF' ? (
      <span
        title={ocrChipInfo.tooltip}
        className="inline-flex cursor-pointer"
        data-reader-ocr-chip
        data-ocr-state={ocrChipInfo.state}
      >
        <Chip
          onSelect={() => { panels.close(); pdf?.openOcrTool?.(); }}
          label={
            <span className="flex items-center gap-1.5 font-medium text-[11px]">
              {ocrChipInfo.state === 'running' ? (
                <Loader2 className="size-3 animate-spin text-primary-text" />
              ) : ocrChipInfo.state === 'locked' ? (
                <Lock className="size-3 text-text-muted" />
              ) : ocrChipInfo.state === 'done' ? (
                <CheckCircle2 className="size-3 text-success" />
              ) : ocrChipInfo.state === 'no-text-layer' ? (
                <ScanText className="size-3 text-warning" />
              ) : (
                <FileText className="size-3 text-text-muted" />
              )}
              <span className="sr-only @min-[1180px]:not-sr-only">{ocrChipInfo.label}</span>
            </span>
          }
          className="cursor-pointer"
        />
      </span>
    ) : undefined;

    if (readingMode && !focusMode) {
      const pill = <ReaderReadingPill dir={workspaceDir} page={readingPage} total={maxBookPages} onPage={page => setReadingPage(page)}
        zoom={pdf?.zoom ?? Math.round(readerFontSize / 18 * 100)}
        onZoom={pdf?.onZoom ?? (value => setReaderFontSize(clampFontSize(clampZoom(value, 33, 1200) * 18 / 100)))}
        onLibrary={handleCloseReader}
        onTools={pdf?.onOpenTools && !isDocx ? () => { setReadingMode(false); panels.close(); pdf.onOpenTools?.('menu'); } : undefined}
        onFullView={() => { setReadingMode(false); changeFocusMode(true); }}
        onExit={() => setReadingMode(false)} t={t} />;
      const lazyPill = <React.Suspense fallback={null}>{pill}</React.Suspense>;
      return readerRootRef.current ? createPortal(lazyPill, readerRootRef.current) : lazyPill;
    }
    return (
      <ReaderHeader title={activeBook.title} author={activeBook.author} format={effectiveFormat} dir={workspaceDir}
        page={readingPage} total={maxBookPages} onPage={page => setReadingPage(page)}
        stepCircle={activeBook.id ? <StepCircle reference={`book:${activeBook.id}`} place={Math.min(maxBookPages, readingPage + ((pdf?.viewMode ?? viewMode) === 'two-column' ? 1 : 0))} /> : undefined}
        viewMode={pdf?.viewMode ?? viewMode} onViewMode={pdf?.onViewMode ?? setViewMode}
        zoom={pdf?.zoom ?? Math.round(readerFontSize / 18 * 100)}
        onZoom={pdf?.onZoom ?? (value => setReaderFontSize(clampFontSize(clampZoom(value, 33, 1200) * 18 / 100)))}
        zoomRange={pdf ? undefined : [33, 1200]} fitMode={pdf?.fitMode} onFitMode={pdf?.onFitMode}
        onFit={pdf?.onFit ?? (() => { setReaderFontSize(18); setMargin(28); })}
        onReflow={pdf?.onReflow ?? (effectiveFormat === 'PDF' ? () => setIsReflowModalOpen(true) : undefined)}
        onClose={handleCloseReader} onPanel={() => { pdf?.closeTools(); chrome.open ? panels.close() : chrome.select(chrome.tab); }} panelOpen={chrome.open}
        onSearch={() => { pdf?.closeTools(); chrome.select('search'); }}
        onTools={isDocx ? undefined : () => { panels.close(); if (pdf?.onTools) pdf.onTools(); else if (!pdf) setIsSettingsOpen(!isSettingsOpen); }}
        onOpenTools={pdf?.onOpenTools && !isDocx ? section => { panels.close(); pdf.onOpenTools?.(section); } : undefined} toolsSection={pdf?.toolsSection}
        onConvertToPdf={(isDocx && activeBook.filePath) || (!pdf && paginatedPages.length) ? () => { void handleSaveBookAsPdf(true); } : undefined} converting={isSavingPdf}
        dockShown={!dockPrefs.hidden} onToggleDock={() => setDockPrefs({ ...dockPrefs, hidden: !dockPrefs.hidden })}
        onSave={pdf?.onSave} saveState={pdf?.saveState} saveLabel={pdf?.saveLabel} saveDisabled={pdf?.saveDisabled}
        focusMode={focusMode} onFocusMode={changeFocusMode} onReadingMode={() => { panels.close(); pdf?.closeTools(); setReadingMode(true); }} visible={!focusMode || isTopBarVisible || isSettingsOpen}
        onMouseEnter={() => { isTopBarHoveredRef.current = true; }} onMouseLeave={() => { isTopBarHoveredRef.current = false; }}
        ocrChip={ocrChip}
        overflowItems={[
          ...(dockPrefs.hidden ? [{ id: 'reader-show-dock', label: t('readerDockShow'), onClick: () => setDockPrefs({ ...dockPrefs, hidden: false }) }] : []),
          ...(previousJumpPage !== null ? [{
            label: t('jumpToPreviousNotice', { page: previousJumpPage }),
            onClick: () => {
              setReadingPage(previousJumpPage);
              setPreviousJumpPage(null);
            },
          }] : []),
          // RDR-12: reading aids first, then keeping the page, then letters and the file.
          { id: 'reader-read-aloud', label: t('ttsReadAloud'), icon: <Headphones className="size-4" />, onClick: () => startReadAloud() },
          { id: 'reader-auto-scroll', label: t(isAutoScrolling ? 'autoScrollPause' : 'autoScrollPlay'), icon: <ChevronsDown className="size-4" />, onClick: handleToggleAutoScroll },
          ...(!pdf && isAutoScrolling ? [{ label: `${t('autoScrollSpeed')} ${autoScrollSpeed}`, icon: <Gauge className="size-4" />, onClick: handleCycleAutoScrollSpeed }] : []),
          ...(pdf?.onReflow || effectiveFormat === 'PDF' ? [{ id: 'reader-easy', label: t('readerEasyReading'), icon: <AlignLeft className="size-4" />, onClick: () => { if (pdf?.onReflow) pdf.onReflow(); else setIsReflowModalOpen(true); } }] : []),
          { id: 'reader-bookmark', label: t(isCurrentPageBookmarked ? 'readerBookmarkRemove' : 'addBookmarkBtn'), icon: <Bookmark className={`size-4 ${isCurrentPageBookmarked ? 'fill-current' : ''}`} />, separator: true, onClick: () => { void handleToggleBookmark(); } },
          { id: 'reader-add-page-to-list', label: t('listsAddPage'), icon: <ListPlus className="size-4" />, onClick: () => { const page = Math.max(1, readingPage); addPlaceToList({ kind: 'page', itemRef: bookStudyTarget(activeBook, page), label: t('readerStudyPage', { title: activeBook.title, page }) }); } },
          ...(pathwayItem ? [pathwayItem] : []),
          { id: 'reader-overflow-settings', label: t('readerMenuLetters'), icon: <ALargeSmall className="size-4" />, separator: true, onClick: handleToggleSettings },
          ...(bookModesty.filterActive ? [{
            id: 'menu-book-modesty',
            label: t(bookModesty.on ? 'readerModestyBookOff' : 'readerModestyBookOn'),
            icon: <EyeOff className="size-4" />,
            onClick: () => {
              const nextOn = bookModesty.toggle();
              if (nextOn && effectiveFormat === 'PDF') setShowPdfModestyNotice(true);
              else setShowPdfModestyNotice(false);
            },
          }] : []),
          ...(pdf?.overflowItems ?? []),
          {
            id: 'menu-more',
            label: t('readerMenuMore'),
            icon: <Ellipsis className="size-4" />,
            children: [
              { label: t('dictionaryLookupTitle'), onClick: () => { setDictionaryLookupWord(selectedText || ''); setIsDictionaryModalOpen(true); } },
              { label: t('autoCropMargins'), separator: true, onClick: () => setAutoCropMargins(previous => !previous) },
              { label: t(readerDirection === 'rtl' ? 'readingDirectionRtl' : 'readingDirectionLtr'), onClick: () => { chosenDirectionRef.current = true; setReaderDirection(readerDirection === 'rtl' ? 'ltr' : 'rtl'); } },
              { label: t('pluginsTitle'), separator: true, onClick: () => setIsPluginsModalOpen(true) },
              ...(!pdf && paginatedPages.length ? [{ label: t('readerSavePdf'), disabled: isSavingPdf, onClick: () => { void handleSaveBookAsPdf(); } }] : []),
            ],
          },
        ]} t={t} />
    );
  };

  return (
    <ModestyBookContext.Provider value={bookModesty.on}>
    <div
      role="region"
      aria-label={t('a11yReaderLandmark')}
      data-reader-source={currentSourceId ?? undefined}
      ref={readerRootRef}
      data-reader-page={readingPage}
      data-reader-panel-open={chrome.open && !focusMode || undefined}
      data-reader-focus-mode={focusMode || undefined}
      dir={workspaceDir}
      onClick={handleViewportClick}
      className={`${chromeStyles.reader} fixed bottom-0 start-0 top-[var(--workspace-reader-top,0px)] ${focusMode ? 'z-[999]' : 'z-50'} overflow-hidden bg-canvas text-main font-sans select-none flex flex-col ${
        isIdle ? 'cursor-none' : 'cursor-auto'
      }`}
      style={{ ...(getViewportCssVariables({
        theme: readerTheme,
        fontSize: readerFontSize,
        lineSpacing,
        paragraphSpacing,
        margin,
        brightness,
        contrast,
        fontFamily: getFontFamilyStyle(),
      }) as React.CSSProperties), ...({ '--reader-panel-width': `${chrome.width}px` } as React.CSSProperties), insetInlineEnd: 0, ...(focusMode ? { top: 0 } : {}) }}
    >
      {/* Dynamic Screen-Reader Live Region for Page Transitions (KEY-149) */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {(t('a11yPageAnnounce') || 'Current page: {current} of {total}')
          .replace('{current}', String(readingPage))
          .replace('{total}', String(maxBookPages))}
      </div>

      {/* Injected Reader Plugins CSS Styles (KEY-149) */}
      {pluginStyles && (
        <style id="baglib-reader-plugins-styles">{pluginStyles}</style>
      )}

      {/* Floating Zen Top Bar (RDR-18: only a minimal back bar when the file is missing, no marking dock or side panel) */}
      {isDocumentPanelOpen && effectiveFormat === 'PDF' && legacyPdfWork === activeBook.id && !fileMissing && activeBook?.filePath && (
        <React.Suspense fallback={null}>
          <PdfWorkstationPanel key={activeBook.id} workId={activeBook.id} sourceId={currentSourceId ?? undefined} onClose={() => setIsDocumentPanelOpen(false)} />
        </React.Suspense>
      )}
      {fileMissing || !activeBook?.filePath ? (
        <header data-reader-missing-header dir={workspaceDir} className="relative z-40 flex h-11 min-h-11 w-full shrink-0 items-center border-b border-border bg-surface/95 px-3 text-text">
          <IconButton size="sm" label={t('backToLibrary')} onClick={closeReaderToLibrary} className="shrink-0">
            <ArrowLeft className="size-4 rtl:rotate-180" />
          </IconButton>
        </header>
      ) : (
        !isPdfLikeReader && renderChrome()
      )}
      {!focusMode && !readingMode && !fileMissing && activeBook?.filePath && <ReaderToolDock prefs={dockPrefs} onPrefs={setDockPrefs} tool={markupTool} onTool={chooseMarkupTool}
        color={activeHighlightColor} onColor={setActiveHighlightColor} locked={markupLocked} onToggleLock={toggleMarkupLock}
        allowedTools={isReflowable || isDocx ? ['select', 'highlight', 'underline', 'strike', 'comment'] : undefined}
        ink={!isReflowable && !['underline', 'strike'].includes(markupTool) ? { drawn: wordlessPages.has(readingPage) && !isDocx, prefs: markerPrefs, onPrefs: saveMarkerPrefs } : null}
        onShowShortcuts={() => setShowReaderShortcuts(true)} dir={workspaceDir} t={t} />}

      {/* Zen Corner Hotspots */}
      {!isPdfLikeReader && !focusMode && !fileMissing && activeBook?.filePath && (
      <ZenCornerHotspots
        isCurrentPageBookmarked={isCurrentPageBookmarked}
        onToggleBookmark={handleToggleBookmark}
        onPrevPage={handlePrevPage}
        onNextPage={handleNextPage}
        readerDirection={readerDirection}
        canGoPrev={readingPage > 1}
        canGoNext={readingPage < maxBookPages}
        t={t}
      />
      )}

      <ReaderSidePanel open={chrome.open && !focusMode && !fileMissing && Boolean(activeBook?.filePath)} tab={chrome.tab} onTab={chrome.select}
        onClose={closeChromePanel} width={chrome.width} onResize={chrome.resize} dir={workspaceDir} t={t}>
        {chrome.tab === 'toc' && (<ZenTocDrawer
          embedded
          isOpen={isTocOpen}
          isPinned={isTocPinned}
          onTogglePin={() => setIsTocPinned(!isTocPinned)}
          onClose={() => setIsTocOpen(false)}
          onMouseEnter={() => {
            isTopBarHoveredRef.current = true;
          }}
          onMouseLeave={() => {
            isTopBarHoveredRef.current = false;
          }}
          toc={pdfToc.length > 0 ? pdfToc : (bookDoc?.toc || [])}
          tocPageMap={tocPageMap}
          onJumpToTOC={handleJumpToTOC}
          readingPage={readingPage}
          totalPages={maxBookPages}
          bookmarkedPages={bookmarkedPageNumbers}
          onJumpToPage={(p) => {
            setPreviousJumpPage(readingPage);
            setReadingPage(p);
          }}
          t={t}
          pdfDoc={pdfDocProxy}
          paginatedPages={paginatedPages}
        />)}
        {chrome.tab === 'knowledge' && <PdfMarksList error={marksError} onRetry={() => { setMarksLoading(true); void reloadMarks().catch(() => setMarksError(true)).finally(() => setMarksLoading(false)); }} loading={marksLoading} onStartMark={() => { setMarkupTool('highlight'); closeChromePanel(); }} items={knowledgeItems} reviews={pdfReviews} cardMarkIds={cardMarkIds} onMakeCard={(item) => openHighlightToCard(item, null)} isReflowable={isReflowable} t={t}
          onOpenMark={(item, at) => { refreshMarkCounts(); openAnyMark(item, at); }}
          onJump={(page, cfi) => {
            if (cfi && isReflowable) { try { (bookDoc?.rendition as { display?: (target: string) => void } | undefined)?.display?.(cfi); } catch {} }
            setPreviousJumpPage(readingPage); setReadingPage(Math.min(maxBookPages, Math.max(1, page)));
          }} />}
        {chrome.tab === 'cards' && activeBook && <ReaderCardsPanel workId={activeBook.id} t={t} highlightsWithoutCard={highlightsWithoutCard.length} onAddHighlights={addHighlightsAsCards}
          onJump={(page, cfi) => {
            if (cfi && isReflowable) { try { (bookDoc?.rendition as { display?: (target: string) => void } | undefined)?.display?.(cfi); } catch {} return; }
            if (page) { setPreviousJumpPage(readingPage); setReadingPage(Math.min(maxBookPages, Math.max(1, page))); }
          }} />}
        {chrome.tab === 'annotations' && (<AnnotationsDrawer
          embedded
          isOpen={isAnnotationsDrawerOpen}
          onClose={() => setIsAnnotationsDrawerOpen(false)}
          annotations={annotations}
          currentPage={readingPage}
          bookTitle={activeBook.title}
          sourceId={currentSourceId ?? undefined}
          bookAuthor={activeBook.author}
          bookIsbn={activeBook.isbn}
          bookFormat={detectedFormat}
          activeBookInfo={activeBookInfo}
          allBooksWithNotes={allBooksWithNotes}
          onJumpToPage={(p) => setReadingPage(Math.min(maxBookPages, Math.max(1, p)))}
          onDeleteAnnotation={handleDeleteAnnotation}
          cardMarkIds={cardMarkIds}
          onMakeCard={openAnnotationToCard}
          t={t}
          direction={readerDirection}
        />)}
        {chrome.tab === 'search' && (<InBookSearchDrawer
          embedded
          isOpen={isSearchDrawerOpen}
          onClose={() => setIsSearchDrawerOpen(false)}
          sections={searchableSections}
          currentPage={readingPage}
          onJumpToPage={(p) => setReadingPage(Math.min(maxBookPages, Math.max(1, p)))}
          t={t}
          direction={readerDirection}
        />)}
      </ReaderSidePanel>

      {/* Main Content Area */}
      <div
        data-reader-content
        className={`flex-1 flex min-w-0 min-h-0 relative overflow-hidden ${
          splitOrientation === 'horizontal' ? 'flex-col' : 'flex-row'
        }`}
      >
        {/* Slide-out Table of Contents (TOC) & Bookmarks Drawer */}

        {/* Inline Footnote / Classical Gloss Popover */}
        <ZenFootnotePopover
          footnote={activeFootnote}
          onClose={() => setActiveFootnote(null)}
          t={t}
        />

        {/* Slide-out Annotations & Highlights Drawer (KEY-137 / KEY-138) */}

        {/* Slide-out In-Book Full-Text Search Drawer (KEY-140) */}

        {/* Pluggable Offline Dictionary & Encyclopedia Modal (KEY-142) */}
        {isDictionaryModalOpen && (
          <React.Suspense fallback={null}>
            <DictionaryLookupModal
              isOpen={isDictionaryModalOpen}
              onClose={() => setIsDictionaryModalOpen(false)}
              word={dictionaryLookupWord}
              bookLang={activeBook?.language || 'ar'}
              t={t}
            />
          </React.Suspense>
        )}

        {/* AI & Translation BYOK Settings Modal (KEY-143) */}
        {isAISettingsOpen && (
          <React.Suspense fallback={null}>
            <AISettingsModal
              isOpen={isAISettingsOpen}
              onClose={() => setIsAISettingsOpen(false)}
              t={t}
            />
          </React.Suspense>
        )}

        {/* Layout & OCR Inspector Drawer */}
        {isOcrMenuOpen && (
          <React.Suspense fallback={null}>
            <OcrInspectorDrawer
              isOpen={isOcrMenuOpen}
              onClose={() => {
                setIsOcrMenuOpen(false);
                setActiveOcrWordIndex(null);
              }}
              pageResult={ocrPages.get(readingPage) || null}
              readingPage={readingPage}
              sourceId={currentSourceId}
              bookId={currentSourceId ? activeBook?.id : undefined}
              sourcesCount={sourcesCount}
              isOcrRunning={isOcrRunning}
              onRunOcrPage={() => handleRunOcrPage(readingPage)}
              showBoundingBoxes={showOcrDebug}
              onToggleBoundingBoxes={() => setShowOcrDebug(prev => !prev)}
              activeWordIndex={activeOcrWordIndex}
              onSelectWord={(idx) => {
                setActiveOcrWordIndex(idx);
                if (idx !== null && !showOcrDebug) {
                  setShowOcrDebug(true);
                }
              }}
              onUpdatePageResult={(updated) => {
                setOcrPages((prev) => new Map(prev).set(readingPage, updated));
                const scopeKey = ocrPageScopeKey(currentSourceId, activeBook?.id);
                if (scopeKey && window.electronAPI?.settings?.get && window.electronAPI?.settings?.set) {
                  void savePersistedOcrPage(scopeKey, updated, window.electronAPI.settings.get, window.electronAPI.settings.set);
                }
                setExtractedPages((prev) => {
                  const next = [...prev];
                  while (next.length < readingPage) next.push('');
                  next[readingPage - 1] = updated.text;
                  return next;
                });
              }}
              engines={ocrEngines}
              selectedEngine={ocrEngine}
              onSelectEngine={selectOcrEngine}
              onEnginesChanged={refreshOcrEngines}
              canEmbedTextLayer={embeddableOcrPages.length > 0 && isPdfWorkstationActive}
              onEmbedTextLayer={() => void handleEmbedOcrTextLayer()}
            />
          </React.Suspense>
        )}

        {/* PDF Accessibility Drawer */}
        {isAccessibilityDrawerOpen && (
          <React.Suspense fallback={null}>
            <PdfAccessibilityDrawer
              isOpen={isAccessibilityDrawerOpen}
              onClose={() => {
                setIsAccessibilityDrawerOpen(false);
              }}
              filePath={activeBook?.filePath}
              workId={activeBook?.id}
              readingPage={readingPage}
              onOpenOcr={() => {
                setIsAccessibilityDrawerOpen(false);
                setIsOcrMenuOpen(true);
              }}
              onOpenReflow={() => {
                setIsReflowModalOpen(true);
              }}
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

        {/* PDF Reflow & Read-Aloud Modal */}
        {isReflowModalOpen && (
          <React.Suspense fallback={null}>
            <PdfReflowModal
              isOpen={isReflowModalOpen}
              onClose={() => setIsReflowModalOpen(false)}
              currentPage={readingPage}
              totalPages={maxBookPages}
              onPageChange={(p) => setReadingPage(p)}
              {...reflowPageText(extractedPages[readingPage - 1], pdfDocProxy ? undefined : { text: a11yReport?.pageTexts?.[String(readingPage)], unmapped: a11yReport?.pageHasUnmapped?.[String(readingPage)] })}
              loadPageText={loadPageText}
              docTitle={activeBook?.title}
              defaultDirection={readerDirection}
            />
          </React.Suspense>
        )}

        {/* TTS & Audiobook Mini Player (KEY-145) */}
        {isTTSPlayerActive && (
          <TTSMiniPlayer
            aboveWorkstation={isPdfLikeReader}
            bookTitle={activeBook?.title}
            playbackState={ttsAudio.playbackState}
            playbackMode={ttsAudio.playbackMode}
            currentTime={ttsAudio.currentTime}
            duration={ttsAudio.duration}
            currentSentenceIndex={ttsAudio.currentSentenceIndex}
            totalSentences={ttsAudio.sentences.length}
            rate={ttsAudio.config.rate}
            sleepRemainingSeconds={ttsAudio.sleepRemainingSeconds}
            voices={ttsAudio.voices}
            activeVoiceAr={ttsAudio.config.voiceAr}
            activeVoiceEn={ttsAudio.config.voiceEn}
            autoLanguageSwitch={ttsAudio.config.autoLanguageSwitch}
            audiobookPairing={ttsAudio.audiobookPairing}
            isLyricsOpen={isTTSLyricsOpen}
            onTogglePlay={ttsAudio.togglePlay}
            onStop={() => {
              ttsAudio.stop();
              setIsTTSPlayerActive(false);
            }}
            onSkipForward={ttsAudio.skipForward}
            onSkipBackward={ttsAudio.skipBackward}
            onNextSentence={() =>
              ttsAudio.playSentence(
                Math.min(ttsAudio.sentences.length - 1, ttsAudio.currentSentenceIndex + 1)
              )
            }
            onPrevSentence={() =>
              ttsAudio.playSentence(Math.max(0, ttsAudio.currentSentenceIndex - 1))
            }
            onSeek={ttsAudio.seek}
            onRateChange={ttsAudio.setPlaybackRate}
            onSleepTimerChange={ttsAudio.setSleepTimer}
            onVoiceArChange={(voiceId) =>
              ttsAudio.setConfig((prev) => ({ ...prev, voiceAr: voiceId }))
            }
            onVoiceEnChange={(voiceId) =>
              ttsAudio.setConfig((prev) => ({ ...prev, voiceEn: voiceId }))
            }
            onToggleAutoSwitch={(enabled) =>
              ttsAudio.setConfig((prev) => ({ ...prev, autoLanguageSwitch: enabled }))
            }
            onToggleLyrics={() => setIsTTSLyricsOpen((prev) => !prev)}
            onOpenPairingWizard={() => setIsPairingDialogOpen(true)}
          />
        )}

        {/* Synchronized Read-Along Karaoke Lyrics Overlay (KEY-145) */}
        {isTTSLyricsOpen && (
          <React.Suspense fallback={null}>
            <TTSLyricsView
              aboveWorkstation={isPdfLikeReader}
              isOpen={isTTSLyricsOpen}
              onClose={() => setIsTTSLyricsOpen(false)}
              sentences={ttsAudio.sentences}
              currentSentenceIndex={ttsAudio.currentSentenceIndex}
              activeWord={ttsAudio.activeWord}
              onSelectSentence={(idx) => ttsAudio.playSentence(idx)}
              isPlaying={ttsAudio.isPlaying}
            />
          </React.Suspense>
        )}

        {/* 5-Step Audiobook Pairing Wizard (KEY-145) */}
        {isPairingDialogOpen && (
          <React.Suspense fallback={null}>
            <AudiobookPairingDialog
              isOpen={isPairingDialogOpen}
              bookId={activeBook?.id || ''}
              bookTitle={activeBook?.title || ''}
              toc={bookDoc?.toc || []}
              onClose={() => setIsPairingDialogOpen(false)}
              onPairingSaved={(pairing) => {
                ttsAudio.loadAudiobook(pairing);
                setIsTTSPlayerActive(true);
              }}
            />
          </React.Suspense>
        )}

        {/* Cloud Backup Modal (KEY-147) */}
        {isCloudSyncModalOpen && (
          <React.Suspense fallback={null}>
            <CloudSyncModal isOpen={isCloudSyncModalOpen}
              onClose={() => setIsCloudSyncModalOpen(false)}
            />
          </React.Suspense>
        )}

        {/* Reader Plugins & Extensibility Modal (KEY-149) */}
        {isPluginsModalOpen && (
          <React.Suspense fallback={null}>
            <ReaderPluginsModal
              isOpen={isPluginsModalOpen}
              onClose={() => setIsPluginsModalOpen(false)}
              lang={readerDirection === 'rtl' ? 'ar' : 'en'}
            />
          </React.Suspense>
        )}

        {/* Floating Typography Settings Popover */}
        {isSettingsOpen && (
          <div className="absolute top-2 end-4 w-80 max-w-[calc(100%-2rem)] max-h-[calc(100%-1rem)] overflow-y-auto bg-surface/95 backdrop-blur-md border border-subtle rounded-2xl shadow-2xl z-30 p-4 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-subtle/40 pb-2">
              <span className="font-bold text-xs text-main flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-pale-sky-500" />
                {t('typographySettings')}
              </span>
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="p-1 rounded-lg hover:bg-canvas text-muted hover:text-main"
               aria-label={t('close')}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Theme Presets */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-muted">{t('readerTheme')}</span>
              <div className="grid grid-cols-5 gap-1.5">
                {[
                  { id: 'sepia', bg: '#fbf0d9', text: '#5f4b32', label: t('themeSepia') },
                  { id: 'light', bg: '#ffffff', text: '#1e293b', label: t('themeLight') },
                  { id: 'dark', bg: '#0f172a', text: '#f1f5f9', label: t('themeDark') },
                  { id: 'night', bg: '#000000', text: '#999999', label: t('themeNight') },
                  { id: 'e-ink', bg: '#ffffff', text: '#000000', label: t('themeEink') },
                ].map((th) => (
                  <button
                    key={th.id}
                    onClick={() => setReaderTheme(th.id as ReaderTheme)}
                    title={th.label}
                    className={`h-7 rounded-lg border text-xs font-bold flex items-center justify-center transition-all ${
                      readerTheme === th.id
                        ? 'border-pale-sky-500 ring-2 ring-pale-sky-500/30 shadow-sm'
                        : 'border-subtle'
                    }`}
                    style={{ backgroundColor: th.bg, color: th.text }}
                   aria-label={th.label}>
                    A
                  </button>
                ))}
              </div>
            </div>

            {/* Font Family Selection */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-muted">{t('fontFamilyLabel')}</span>
              <select
                value={fontFamily}
                onChange={(e) => setFontFamily(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl border border-subtle bg-canvas text-main text-xs font-medium outline-none"
              >
                <option value="amiri">{t('fontAmiri')}</option>
                <option value="scheherazade">{t('fontScheherazade')}</option>
                <option value="serif">{t('fontSerif')}</option>
                <option value="sans">{t('fontSans')}</option>
                <option value="mono">{t('fontMono')}</option>
              </select>
            </div>

            {/* Font Size & Line Spacing Sliders */}
            <div className="space-y-3">
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted">
                  <span>{t('fontSize')}</span>
                  <span className="font-mono font-bold text-main">{t('uiPixels', { count: readerFontSize })}</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={36}
                  value={readerFontSize}
                  onChange={(e) => setReaderFontSize(Number(e.target.value))}
                  className="w-full accent-pale-sky-500"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted">
                  <span>{t('lineSpacingLabel')}</span>
                  <span className="font-mono font-bold text-main">{lineSpacing}</span>
                </div>
                <input
                  type="range"
                  min={1.2}
                  max={2.4}
                  step={0.05}
                  value={lineSpacing}
                  onChange={(e) => setLineSpacing(Number(e.target.value))}
                  className="w-full accent-pale-sky-500"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted">
                  <span>{t('marginLabel')}</span>
                  <span className="font-mono font-bold text-main">{t('uiPixels', { count: margin })}</span>
                </div>
                <input
                  type="range"
                  min={16}
                  max={80}
                  value={margin}
                  onChange={(e) => setMargin(Number(e.target.value))}
                  className="w-full accent-pale-sky-500"
                />
              </div>
            </div>

            {/* Brightness & Contrast Filters */}
            <div className="space-y-2 pt-2 border-t border-subtle/40">
              <div className="flex justify-between text-[11px] text-muted">
                <span>{t('brightnessLabel')}</span>
                <span className="font-mono font-bold text-main">{brightness}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={150}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="w-full accent-pale-sky-500"
              />
            </div>

            <label className="block space-y-1 text-xs">
              <span>{t('contrast')} · {contrast}%</span>
              <input type="range" min={50} max={150} value={contrast} onChange={event => setContrast(Number(event.target.value))} className="w-full accent-primary" />
            </label>
            <label className="block space-y-1 text-xs">
              <span>{t('paragraphSpacing')} · {paragraphSpacing}</span>
              <input type="range" min={0} max={2} step={0.1} value={paragraphSpacing} onChange={event => setParagraphSpacing(Number(event.target.value))} className="w-full accent-primary" />
            </label>

            {/* Comic Auto-Spread Toggle */}
            {isComic && (
              <label className="flex items-center gap-2 text-xs text-main font-medium cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={wideComicSpread}
                  onChange={(e) => setWideComicSpread(e.target.checked)}
                  className="rounded border-subtle text-pale-sky-500 accent-pale-sky-500"
                />
                <span>{t('wideComicSpreadLabel')}</span>
              </label>
            )}
          </div>
        )}

        {/* Reading Content Viewport */}
        <div
          ref={contentContainerRef}
          onClick={handleContentClick}
          className={`flex-1 flex flex-col items-center justify-start relative w-full h-full min-h-0 select-text ${isPdfLikeReader ? 'p-0 overflow-hidden' : isReflowable ? 'p-0 overflow-y-auto overflow-x-hidden' : 'p-3 sm:p-6 overflow-y-auto'}`}
          // KEY-768: a CSS filter makes this area its own layer, so the side menu inside it could not cover the
          // floating toolbar. Apply it only when the reader actually changed brightness or contrast.
          data-reader-filtered={brightness !== 100 || contrast !== 100 || undefined}
          style={brightness !== 100 || contrast !== 100 ? { filter: `brightness(${brightness}%) contrast(${contrast}%)` } : undefined}
        >
          {/* Visual Focus Aids Overlays */}
          <ReadingRuler
            containerRef={contentContainerRef}
            isActive={activeFocusAid === 'ruler'}
            onClose={() => setActiveFocusAid('none')}
            direction={readerDirection}
          />

          {activeFocusAid === 'paragraph' && (
            <ParagraphOverlay
              paragraphs={paragraphList}
              initialIndex={0}
              direction={readerDirection}
              theme={readerTheme}
              onClose={() => setActiveFocusAid('none')}
            />
          )}

          {activeFocusAid === 'rsvp' && (
            <React.Suspense fallback={null}>
              <RSVPOverlay
                text={rsvpFullText}
                initialWpm={320}
                direction={readerDirection}
                theme={readerTheme}
                onClose={() => setActiveFocusAid('none')}
              />
            </React.Suspense>
          )}

          {/* Freehand Stylus Ink Canvas Overlay (KEY-137) */}
          <InkCanvasOverlay
            isActive={isInkModeActive}
            onClose={() => setIsInkModeActive(false)}
            pageNumber={readingPage}
            initialStrokes={currentInkAnnotation?.strokeData || []}
            onStrokesChange={handleStrokesChange}
            t={t}
          />

          {/* Render Book Content by Format */}
          {fileMissing || (activeBook && !activeBook.filePath) ? (
            <BookFileMissingScreen
              neverHadFile={!activeBook?.filePath}
              bookTitle={activeBook?.title}
              workId={activeBook?.id}
              formatHint={activeBook?.filePath ? detectedFormat || activeBook.digitalFormat || undefined : undefined}
              t={t}
              dir={workspaceDir}
              onRelinked={handleRelinkedBook}
              onRemoveFromLibrary={handleRemoveMissingBook}
              onBackToLibrary={closeReaderToLibrary}
            />
          ) : documentLoadFailed ? (
            <BookLoadErrorScreen
              t={t}
              dir={workspaceDir}
              onRetry={() => {
                setDocumentLoadFailed(false);
                setDocumentReloadTick((n) => n + 1);
              }}
            />
          ) : isComic ? (
            /* COMIC / ARCHIVE IMAGE VIEWER */
            <div
              className={`w-full flex flex-col items-center justify-center min-h-full ${
                viewMode === 'two-column' ? 'max-w-6xl' : 'max-w-4xl'
              }`}
            >
              {isLoadingFile ? (
                <div className="h-64 flex flex-col items-center justify-center text-muted gap-3" role="status">
                  <Loader2 className="w-6 h-6 animate-spin text-pale-sky-500" />
                  <span className="text-xs font-bold font-sans">{t('loadingDocument')}</span>
                </div>
              ) : comicPageUrl ? (
                <div className="flex flex-col items-center space-y-4 w-full">
                  {/* Two-Column Comic Layout or Wide Page Spread */}
                  {viewMode === 'two-column' && !isWideComicPage && secondComicPageUrl ? (
                    <ComicSpread
                      first={{ url: comicPageUrl, label: t('uiPageOf', { page: readingPage }) }}
                      second={{ url: secondComicPageUrl, label: t('uiPageOf', { page: readingPage + 1 }) }}
                      direction={readerDirection}
                      onFirstLoad={handleComicImageLoad}
                    />
                  ) : (
                    /* Single Column or Unified Wide Splash Image */
                    <div className="flex items-center justify-center w-full">
                      <img
                        src={comicPageUrl}
                        alt={t('uiPageOf', { page: readingPage })}
                        onLoad={handleComicImageLoad}
                        className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl border border-subtle"
                      />
                    </div>
                  )}

                  {/* Navigation controls */}
                  <div className="flex items-center gap-4 text-xs font-bold text-muted bg-surface/80 backdrop-blur-md px-4 py-2 rounded-2xl border border-subtle shadow-md">
                    <button
                      disabled={readingPage <= 1}
                      onClick={() =>
                        setReadingPage(
                          Math.max(1, readingPage - (viewMode === 'two-column' && !isWideComicPage ? 2 : 1))
                        )
                      }
                      className="p-1.5 rounded-lg hover:bg-canvas disabled:opacity-30 cursor-pointer"
                     aria-label={t('previousCoverPage')}>
                      <ChevronRight className="w-4 h-4 rtl:rotate-0 ltr:rotate-180" />
                    </button>
                    <span>
                      {readingPage}
                      {viewMode === 'two-column' && !isWideComicPage && secondComicPageUrl
                        ? ` - ${Math.min(maxBookPages, readingPage + 1)}`
                        : ''}{' '}
                      / {maxBookPages}
                    </span>
                    <button
                      disabled={readingPage >= maxBookPages}
                      onClick={() =>
                        setReadingPage(
                          Math.min(
                            maxBookPages,
                            readingPage + (viewMode === 'two-column' && !isWideComicPage ? 2 : 1)
                          )
                        )
                      }
                      className="p-1.5 rounded-lg hover:bg-canvas disabled:opacity-30 cursor-pointer"
                     aria-label={t('nextCoverPage')}>
                      <ChevronLeft className="w-4 h-4 rtl:rotate-0 ltr:rotate-180" />
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : isReflowable ? (
            /* REFLOWABLE FORMAT VIEWER (EPUB, MOBI, FB2, TXT, MD, DOCX, HTML) */
            <div
              onMouseUp={handleMouseUp}
              onKeyUp={event => { if (event.shiftKey) handleMouseUp(); }}
              tabIndex={0}
              data-reader-sheet
              onClick={event => {
                const image = (event.target as HTMLElement).closest('img');
                event.currentTarget.querySelectorAll('img[data-picture-selected]').forEach(item => item.removeAttribute('data-picture-selected'));
                if (image) { event.stopPropagation(); image.setAttribute('data-picture-selected', ''); }
              }}
              onContextMenu={event => {
                const image = (event.target as HTMLElement).closest('img');
                // KEY-515: the left button chooses a picture, the right one opens the menu of the chosen picture.
                if (!image?.currentSrc || !image.hasAttribute('data-picture-selected')) return;
                event.preventDefault();
                event.stopPropagation();
                const page = Number(image.closest<HTMLElement>('[data-study-epub-page]')?.dataset.studyEpubPage) || readingPage;
                openPictureMenu({ page, picture: null, alt: image.alt.trim().slice(0, 200), read: async () => { const response = await fetch(image.currentSrc); const blob = await response.blob(); return blob.type.startsWith('image/') ? blob : new Blob([blob], { type: 'image/png' }); } }, { x: event.clientX, y: event.clientY });
              }}
              className={`w-full flex flex-col min-h-full shrink-0 border-x relative ${
                viewMode === 'two-column' ? 'max-w-7xl' : 'max-w-4xl'
              } ${themeClasses[readerTheme] || themeClasses.sepia}`}
              style={{
                paddingInline: `clamp(1rem, ${margin * 2}px, 14%)`,
              }}
            >
              {/* Rendered HTML Section Content with Discrete Screen-Sized Pagination */}
              <div
                className="flex-1 py-8 space-y-4 select-text leading-relaxed"
                data-reader-text
                dir={readerDirection}
                style={{
                  fontSize: `${readerFontSize}px`,
                  fontFamily: getFontFamilyStyle(),
                  lineHeight: lineSpacing,
                  '--reader-p-spacing': `${paragraphSpacing}em`,
                } as React.CSSProperties}
              >
                {isLoadingFile || isPaginating ? (
                  <div className="h-64 flex flex-col items-center justify-center text-muted gap-3" role="status">
                    <Loader2 className="w-6 h-6 animate-spin text-pale-sky-500" />
                    <span className="text-xs font-bold font-sans">
                      {isPaginating ? t('loadingDocument') : t('loadingDocument')}
                    </span>
                  </div>
                ) : viewMode === 'scrolled' ? (
                  /* Continuous Vertical Stream of Pages / Sections (EPUB & Reflowable) */
                  <div className="epub-stream-container w-full flex flex-col items-center gap-10 py-4">
                    {paginatedPages.length > 0 ? (
                      paginatedPages.map((page, idx) => (
                        <div
                          key={`epub-stream-${idx}`}
                          id={`epub-page-${idx + 1}`}
                          data-page-number={idx + 1}
                          data-study-epub-page={idx + 1}
                          className="epub-stream-page w-full max-w-3xl pb-8 border-b border-subtle/30 prose prose-slate dark:prose-invert max-w-none break-words relative"
                          style={{ lineHeight: lineSpacing }}
                          dangerouslySetInnerHTML={{ __html: page.html }}
                        />
                      ))
                    ) : (
                      <div
                        dangerouslySetInnerHTML={{ __html: currentSectionHtml }}
                        className="prose prose-slate dark:prose-invert max-w-none break-words"
                        style={{ lineHeight: lineSpacing }}
                      />
                    )}
                  </div>
                ) : activeFormattedPage ? (
                  viewMode === 'two-column' && secondFormattedPage ? (
                    <ReflowableSpread first={activeFormattedPage} second={secondFormattedPage} lineHeight={lineSpacing} />
                  ) : (
                    <div
                      data-study-epub-page={activeFormattedPage.pageNumber}
                      dangerouslySetInnerHTML={{ __html: activeFormattedPage.html }}
                      className="prose prose-slate dark:prose-invert max-w-none break-words"
                      style={{ lineHeight: lineSpacing }}
                    />
                  )
                ) : currentSectionHtml ? (
                  <div
                    dangerouslySetInnerHTML={{ __html: currentSectionHtml }}
                    className="prose prose-slate dark:prose-invert max-w-none break-words"
                    style={{
                      lineHeight: lineSpacing,
                    }}
                  />
                ) : (
                  <div className="font-serif text-base sm:text-lg text-main leading-loose space-y-4">
                    {activePageText ? (
                      activePageText.split(/\n\n+/).map((paragraph, idx) => (
                        <p
                          key={idx}
                          className="indent-4 leading-relaxed"
                          style={{ marginBottom: `${paragraphSpacing}em` }}
                        >
                          {paragraph}
                        </p>
                      ))
                    ) : (
                      <div className="h-64 flex flex-col items-center justify-center text-muted gap-2">
                        <BookOpen className="w-8 h-8 opacity-40" />
                        <span className="text-xs">{t('noNotesYet')}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Page Footer Navigation */}
              <div className="py-3 border-t border-current/10 flex items-center justify-between gap-3 text-xs opacity-70 shrink-0">
                <span className="flex items-center gap-1.5 text-[11px] font-sans truncate max-w-[65%]">
                  <Sparkles className="w-3 h-3 shrink-0" />
                  {activeFormattedPage?.chapterLabel || t('highlightHint')}
                  <span data-epub-marks-status className="text-[11px] text-muted ms-2 italic">
                    • {t('epubMarksKeptInBaglib')}
                  </span>
                </span>
                {activeFormattedPage?.printedPage && <bdi data-printed-page-label className="font-bold">{activeFormattedPage.printedPage}</bdi>}
                <span>{t('pageText').replace('{page}', readingPage.toString())}</span>
              </div>
            </div>
          ) : viewType === 'text_manuscript' ? (
            /* PDF TEXT MANUSCRIPT & HIGHLIGHTING READER */
            <div
              onMouseUp={handleMouseUp}
              className={`w-full flex flex-col border rounded-3xl p-6 sm:p-10 shadow-xl relative transition-all overflow-hidden ${
                viewMode === 'two-column' ? 'max-w-6xl' : 'max-w-3xl'
              } ${themeClasses[readerTheme] || themeClasses.light}`}
              style={{
                paddingLeft: `${margin}px`,
                paddingRight: `${margin}px`,
              }}
            >
              {/* Header Page Controls */}
              <div className="flex items-center justify-between text-xs text-muted pb-3 border-b border-subtle/50 font-serif shrink-0">
                <span>
                  {activeBook.title} - {activeBook.author}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    disabled={readingPage <= 1}
                    onClick={() => setReadingPage(Math.max(1, readingPage - 1))}
                    className="p-1 rounded-lg hover:bg-canvas border border-subtle disabled:opacity-40 cursor-pointer"
                   aria-label={t('previousCoverPage')}>
                    <ChevronRight className="w-3.5 h-3.5 rtl:rotate-0 ltr:rotate-180" />
                  </button>
                  <span className="font-bold text-main font-sans">
                    {t('page')} {readingPage} / {maxBookPages}
                  </span>
                  <button
                    disabled={readingPage >= maxBookPages}
                    onClick={() => setReadingPage(Math.min(maxBookPages, readingPage + 1))}
                    className="p-1 rounded-lg hover:bg-canvas border border-subtle disabled:opacity-40 cursor-pointer"
                   aria-label={t('nextCoverPage')}>
                    <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-0 ltr:rotate-180" />
                  </button>
                </div>
              </div>

              {/* Manuscript Content Area with View Modes */}
              <div
                className={`flex-1 py-6 space-y-6 select-text ${
                  viewMode === 'scrolled' ? 'overflow-y-visible' : 'overflow-y-auto'
                } ${
                  viewMode === 'two-column'
                    ? 'columns-1 md:columns-2 gap-10 [column-rule:1px_solid_var(--border-subtle,#cbd5e1)]'
                    : ''
                }`}
                style={{
                  fontSize: `${readerFontSize}px`,
                  fontFamily: getFontFamilyStyle(),
                  lineHeight: lineSpacing,
                }}
              >
                {isExtractingText ? (
                  <div className="h-64 flex flex-col items-center justify-center text-muted gap-3" role="status">
                    <Loader2 className="w-6 h-6 animate-spin text-pale-sky-500" />
                    <span className="text-xs font-bold font-sans">{t('extractingText')}</span>
                  </div>
                ) : extractionFailed && !activePageText ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-4 my-auto">
                    <div className="w-16 h-16 rounded-3xl bg-pale-sky-500/10 border border-pale-sky-500/20 flex items-center justify-center text-pale-sky-500">
                      <ScanText className="w-8 h-8" />
                    </div>
                    <div className="space-y-2 max-w-md">
                      <h3 className="font-bold text-base text-main font-display">
                        {t('scannedPdfDetected')}
                      </h3>
                      <p className="text-xs text-muted leading-relaxed font-sans">
                        {t('ocrScannedNotice')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                      <button
                        disabled={isOcrRunning}
                        onClick={() => handleRunOcrPage(readingPage)}
                        className="px-4 py-2 rounded-xl bg-primary text-primary-contrast font-bold text-xs hover:opacity-95 shadow-md transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        {isOcrRunning ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ScanText className="w-4 h-4" />
                        )}
                        <span>{t('ocrRecognizePageBtn')}</span>
                      </button>
                      <button
                        disabled={isOcrRunning}
                        onClick={handleRunOcrDocument}
                        className="px-4 py-2 rounded-xl bg-surface border border-subtle text-main font-bold text-xs hover:bg-canvas shadow-xs transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <BookOpen className="w-4 h-4 text-pale-sky-500" />
                        <span>{t('ocrRecognizeBookBtn')}</span>
                      </button>
                      <button
                        onClick={() => setViewType('native_pdf')}
                        className="px-4 py-2 rounded-xl bg-surface border border-subtle text-muted hover:text-main font-bold text-xs transition-all flex items-center gap-2 cursor-pointer"
                      >
                        <FileCode className="w-4 h-4" />
                        <span>{t('goToNativePdf')}</span>
                      </button>
                    </div>
                    {ocrProgress && <OcrRunCard progress={ocrProgress} onStop={stopOcrDocument} />}
                  </div>
                ) : (
                  <div className="font-serif text-base sm:text-lg text-main leading-loose space-y-4">
                    {activePageText.split(/\n\n+/).map((paragraph, idx) => (
                      <p
                        key={idx}
                        className="indent-4 leading-relaxed"
                        style={{ marginBottom: `${paragraphSpacing}em` }}
                      >
                        {paragraph}
                      </p>
                    ))}
                  </div>
                )}
              </div>

              {/* Page Footer Navigation */}
              <div className="pt-4 border-t border-subtle/50 flex items-center justify-between text-xs text-muted font-serif shrink-0">
                <span className="flex items-center gap-1 text-[11px] text-pale-sky-600 dark:text-pale-sky-300 font-sans">
                  <Sparkles className="w-3 h-3" />
                  {t('highlightHint')}
                </span>
                <span>{t('pageText').replace('{page}', readingPage.toString())}</span>
              </div>
            </div>
          ) : (
            /* NATIVE PRIVILEGED ASSET STREAMING PDF VIEW VIA PDFJS-DIST */
            <div
              className={`pdf-viewer-workspace w-full h-full relative flex flex-col justify-center items-center overflow-hidden ${isPdfLikeReader ? '' : 'bg-surface border border-subtle rounded-2xl shadow-2xl'}`}
              dir="ltr"
              style={{ direction: 'ltr', unicodeBidi: 'isolate' }}
            >
              {isLoadingFile || (!pdfBlobUrl && (effectiveFormat === 'PDF' || isDocx) && activeBook?.filePath) ? (
                <div className="w-full h-full bg-surface flex flex-col items-center justify-center text-muted gap-2" role="status">
                  <Loader2 className="w-6 h-6 animate-spin text-pale-sky-500" />
                  <span className="text-xs font-bold">{t(isDocx ? 'loadingDocxPreview' : 'loadingNativePdf')}</span>
                </div>
              ) : (effectiveFormat === 'PDF' || isDocx) && legacyPdfWork !== activeBook.id ? (
                <PdfMarkupProvider value={{
                  tool: markupTool,
                  color: activeHighlightColor,
                  marker: markerPrefs,
                  onMarker: saveMarkerPrefs,
                  onPageWords: tellPageWords,
                  threadCounts: markThreadCounts,
                  editingTextId,
                  onStartEditText: setEditingTextId,
                  onSaveTextInline: async (item, nextText) => {
                    if (!activeBook?.id || !window.electronAPI?.knowledge?.save) { setEditingTextId(null); return; }
                    setEditingTextId(null);
                    if (nextText === (item.noteContent ?? '')) return;
                    try {
                      const saved = await window.electronAPI.knowledge.save({
                        actor: 'reader',
                        id: item.id,
                        workId: item.workId,
                        type: 'note',
                        location: item.location,
                        noteContent: nextText,
                      });
                      setKnowledgeItems(previous => previous.map(entry => (entry.id === saved.id ? saved : entry)));
                      fileSaveChanged();
                      window.dispatchEvent(new Event('baglib:notes-changed'));
                      window.dispatchEvent(new Event('baglib:mark-history-changed'));
                    } catch {
                      setShowToast(t('feedbackActionFailed'));
                    }
                  },
                  onAdoptFreeText: async (mark, nextText) => {
                    if (!activeBook?.id || !window.electronAPI?.knowledge?.save) return null;
                    const first = mark.rects[0];
                    const safeBox = {
                      x: typeof first?.x === 'number' ? first.x : 10,
                      y: typeof first?.y === 'number' ? first.y : 10,
                      width: typeof first?.width === 'number' ? Math.max(4, first.width) : 25,
                      height: typeof first?.height === 'number' ? Math.max(4, first.height) : 8,
                    };
                    try {
                      const saved: KnowledgeItemDTO = await window.electronAPI.knowledge.save({
                        actor: 'reader',
                        workId: activeBook.id,
                        type: 'note',
                        location: JSON.stringify({
                          page: mark.page,
                          shape: 'text',
                          color: mark.color,
                          box: safeBox,
                          embeddedId: mark.pdfAnnotationId,
                          replacesPdfAnnotationId: mark.pdfAnnotationId,
                        }),
                        noteContent: nextText,
                        baselineNoteContent: mark.noteContent ?? '',
                        color: mark.color,
                      });
                      setKnowledgeItems(previous => [saved, ...previous.filter(entry => entry.id !== saved.id)]);
                      fileSaveChanged();
                      refreshMarkCounts();
                      window.dispatchEvent(new Event('baglib:notes-changed'));
                      window.dispatchEvent(new Event('baglib:mark-history-changed'));
                      return saved;
                    } catch {
                      setShowToast(t('feedbackActionFailed'));
                      return null;
                    }
                  },
                  labels: { pin: t('markupToolComment'), textBox: t('markupToolText'), drawHint: t(markupTool === 'comment' ? 'markupCommentHint' : 'markupDrawHint'), markerHint: t('markerHint') },
                  onCreate: (mark: ShapeMark) => {
                    if (!activeBook?.id) return;
                    if (mark.shape === 'pin') {
                      const page = document.querySelector(`.pdf-page-container[data-page-number="${mark.page}"]`)?.getBoundingClientRect();
                      beginComment(shapeLocation({ ...mark, color: commentColor() }), page ? { x: page.left + (page.width * mark.box.x) / 100, y: page.top + (page.height * mark.box.y) / 100 } : { x: 200, y: 200 });
                      finishMarkup();
                      return;
                    }
                    let noteContent = '';
                    if (mark.shape === 'stamp') {
                      const stamp = STAMPS.find(entry => entry.id === mark.stampId);
                      if (!stamp || !mark.language) return;
                      noteContent = translations[mark.language][stamp.label];
                    }
                    if (mark.measurement) noteContent = measurementLabel(mark, mark.measurement.language);
                    void window.electronAPI.knowledge.save({ actor: 'reader', workId: activeBook.id, type: 'note', location: shapeLocation(mark), noteContent }).then((saved: KnowledgeItemDTO) => {
                      setKnowledgeItems(previous => [saved, ...previous.filter(item => item.id !== saved.id)]);
                      // A text box enters direct inline editing immediately on the page.
                      if (mark.shape === 'text') {
                        setEditingTextId(saved.id);
                      }
                      window.dispatchEvent(new Event('baglib:mark-history-changed'));
                      // The highlighter stays in the hand on a scan: one passage takes several lines.
                      if (mark.shape !== 'marker') finishMarkup();
                    }, () => { setShowToast(t('feedbackActionFailed')); });
                  },
                  onOpen: (item, at) => { refreshMarkCounts(); openAnyMark(item, at); },
                  onOpenComment: openLineComment,
                }}>
                <React.Suspense fallback={null}>
                <PdfWorkstationPanel
                  key={`embedded-${activeBook.id}`}
                  embedded
                  readOnly={isDocx}
                  renderReaderHeader={renderChrome}
                  focusMode={focusMode}
                  onReviewsChange={isDocx ? undefined : setPdfReviews}
                  workId={activeBook.id}
                  filePath={activeBook.filePath}
                  sourceId={currentSourceId ?? undefined}
                  fileUrl={pdfBlobUrl || undefined}
                  initialPage={readingPage}
                  onPageChange={setReadingPage}
                  readPageText={page => extractedPages[page - 1]}
                  onClose={handleCloseReader}
                  fileSave={isDocx ? undefined : { state: fileSave.state, status: fileSave.status, notice: fileSave.notice, onSave: fileSave.saveNow, onClearNotice: fileSave.clearNotice, onExport: () => setExportOpen(true),
                    onRestore: () => { if (activeBook) void window.electronAPI.materialSave.restoreEmergency(activeBook.id).then(() => fileSave.refresh()); },
                    onKeep: () => { if (activeBook) void window.electronAPI.materialSave.resolveIncident(activeBook.id).then(() => fileSave.refresh()); },
                    onEmbedOcr: () => void handleEmbedOcrTextLayer(),
                    embedOcrDisabled: embeddableOcrPages.length === 0,
                    onUndoMark: options => runMarkHistory('undo', options),
                    onRedoMark: () => runMarkHistory('redo'),
                    onReloadMarks: async () => {
                      setOpenMark(null);
                      setCommentDraft(null);
                      setEditingTextId(null);
                      commentsRef.current?.closeAll();
                      await reloadMarks();
                      fileSaveChanged();
                      window.dispatchEvent(new Event('baglib:notes-changed'));
                    } }}
                  readingActions={{ onReadAloud: () => startReadAloud(), onAutoScroll: handleToggleAutoScroll, autoScrolling: isAutoScrolling, onBookmark: () => { void handleToggleBookmark(); }, bookmarked: isCurrentPageBookmarked, onSearch: () => panels.setters['search'](true), onCompare: () => setCompareOpen(true) }}
                  readerIntegration={{
                    highlights: itemsOnPage,
                    cardMarkIds,
                    onMakeCard: (item) => openHighlightToCard(item, null),
                    activeSelectionInfo: pdfSelectionInfo,
                    onTotalPagesLoaded: setPdfTotalPages,
                    onOutlineLoaded: setPdfToc,
                    onPdfDocLoaded: setPdfDocProxy,
                    contentContainerRef,
                    autoCropMargins,
                    direction: readerDirection,
                    onSelectionChange: info => {
                      if (info) {
                        setPdfSelectionInfo(info);
                        setPendingSelection(info);
                        setSelectedText(info.text);
                        setNoteTargetPage(info.pageNumber);
                      } else if (!selectedText) {
                        setPdfSelectionInfo(null);
                        setPendingSelection(null);
                      }
                    },
                    onPictureMenu: openPictureMenu,
                    onHighlightClick: (highlight, event) => {
                      openAnyMark(highlight, { x: event.clientX, y: event.clientY });
                    },
                    ocrPages,
                    ocrShowDebug: showOcrDebug,
                    activeOcrWordIndex,
                    onOcrWordClick: (pageNum, _word, idx) => {
                      if (pageNum !== readingPage) setReadingPage(pageNum);
                      setActiveOcrWordIndex(idx);
                      if (!isOcrMenuOpen) setIsOcrMenuOpen(true);
                    },
                    bookTitle: activeBook?.title,
                    workId: activeBook?.id,
                    onFileMissing: () => setFileMissing(true),
                    onRelinked: handleRelinkedBook,
                    onRemoveFromLibrary: handleRemoveMissingBook,
                    onBackToLibrary: closeReaderToLibrary,
                    passwordHolderId,
                    onPasswordRequired: handlePdfPasswordRequired,
                    onPasswordUnlocked: handlePdfPasswordUnlocked,
                  }}
                  ocrIntegration={isDocx ? undefined : {
                    pageResult: ocrPages.get(readingPage) || null,
                    readingPage,
                    isOcrRunning,
                    progress: ocrProgress,
                    onRunOcrPage: () => handleRunOcrPage(readingPage),
                    onRunOcrDocument: handleRunOcrDocument,
                    onStopOcrDocument: stopOcrDocument,
                    showBoundingBoxes: showOcrDebug,
                    onToggleBoundingBoxes: () => setShowOcrDebug(prev => !prev),
                    onToggleInspector: () => {
                      setIsInkModeActive(false);
                      setIsOcrMenuOpen(prev => !prev);
                    },
                    engines: ocrEngines,
                    selectedEngine: ocrEngine,
                    onSelectEngine: selectOcrEngine,
                    embeddablePageCount: embeddableOcrPages.length,
                    onEmbedTextLayer: () => void handleEmbedOcrTextLayer(),
                  }}
                />
                </React.Suspense>
                {showReadingOrderOverlay && (
                  <PdfReadingOrderOverlay
                    pageNumber={readingPage}
                    items={readingOrderItems}
                    isTagged={isReadingOrderTagged}
                  />
                )}
                {closePrompt && <SaveCloseDialog title={activeBook.title} busy={closeSaving} t={t} onSave={() => closePrompt('save')} onDiscard={() => closePrompt('discard')} onCancel={() => closePrompt('cancel')} />}
                {exportOpen && <ExportPdfDialog workId={activeBook.id} pages={maxBookPages} t={t} lang={workspaceLang} dir={workspaceDir} onClose={() => setExportOpen(false)} />}
                {compareOpen && (
                  <React.Suspense fallback={null}>
                    <PdfCompareDialog workId={activeBook.id} onClose={() => setCompareOpen(false)} onJump={page => setReadingPage(Math.min(maxBookPages, Math.max(1, page)))} />
                  </React.Suspense>
                )}
                </PdfMarkupProvider>
              ) : pdfBlobUrl ? (
                <div
                  className="pdf-viewport-container relative w-full h-full overflow-hidden flex items-center justify-center"
                  dir="ltr"
                  style={{ direction: 'ltr', unicodeBidi: 'normal' }}
                >
                  <PdfNativeViewer
                    fileUrl={pdfBlobUrl}
                    bookTitle={activeBook?.title}
                    workId={activeBook?.id}
                    onFileMissing={() => setFileMissing(true)}
                    onRelinked={handleRelinkedBook}
                    onRemoveFromLibrary={handleRemoveMissingBook}
                    onBackToLibrary={closeReaderToLibrary}
                    passwordHolderId={passwordHolderId}
                    onPasswordRequired={handlePdfPasswordRequired}
                    onPasswordUnlocked={handlePdfPasswordUnlocked}
                    currentPage={readingPage}
                    totalPages={maxBookPages}
                    onPageChange={(p) => setReadingPage(p)}
                    onTotalPagesLoaded={(total) => {
                      setPdfTotalPages(total);
                    }}
                    onOutlineLoaded={(items) => {
                      setPdfToc(items);
                    }}
                    onPdfDocLoaded={(doc) => {
                      setPdfDocProxy(doc);
                    }}
                    viewMode={viewMode}
                    theme={readerTheme}
                    zoom={pdfFitMode === 'Fit' ? 1.0 : 1.25}
                    autoCropMargins={autoCropMargins}
                    direction={readerDirection}
                    highlights={itemsOnPage}
                    cardMarkIds={cardMarkIds}
                    activeSelectionInfo={pdfSelectionInfo}
                    onSelectionChange={(info) => {
                      if (info) {
                        setPdfSelectionInfo(info);
                        setPendingSelection(info);
                        setSelectedText(info.text);
                        setNoteTargetPage(info.pageNumber);
                      } else {
                        // Crucial: keep selection snapshot so clicking floating color button does not lose anchor
                        if (!selectedText) {
                          setPdfSelectionInfo(null);
                          setPendingSelection(null);
                        }
                      }
                    }}
                    onHighlightClick={(highlight, e) => {
                      openAnyMark(highlight, { x: e.clientX, y: e.clientY });
                    }}
                    contentContainerRef={contentContainerRef}
                    ocrPages={ocrPages}
                    ocrShowDebug={showOcrDebug}
                    activeOcrWordIndex={activeOcrWordIndex}
                    onOcrWordClick={(pageNum, _word, idx) => {
                      if (pageNum !== readingPage) setReadingPage(pageNum);
                      setActiveOcrWordIndex(idx);
                      if (!isOcrMenuOpen) setIsOcrMenuOpen(true);
                    }}
                  />
                </div>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-muted text-xs p-6 space-y-3">
                  <FileText className="w-10 h-10 text-subtle" />
                  <p className="font-bold text-main">{t('noLocalPdf')}</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Optional Split-Screen Notes Panel */}
        {splitOrientation !== 'none' && !isPdfLikeReader && renderNotesPanel()}
      </div>

      <PictureActions open={pictureMenu} onClose={() => setPictureMenu(null)} bookTitle={activeBook.title} totalPages={maxBookPages}
        pageLink={page => `[[${bookStudyTarget(activeBook, page)}|${activeBook.title.replace(/[[\]|]/gu, ' ')} (${page})]]`}
        onBookmark={(page, label) => { void handleSaveKnowledge('bookmark', undefined, label, undefined, '', page); }}
        onComment={pictureMenu && effectiveFormat === 'PDF' ? (_selected, at) => commentAtPoint(at) : undefined}
        onRedact={pictureMenu?.selected.picture && pdfControlsRef.current?.redactPicture ? selected => withRect(selected, rect => pdfControlsRef.current?.redactPicture?.(selected.page, rect)) : undefined}
        onEdit={pictureMenu?.selected.picture && pdfControlsRef.current?.editPicture ? (selected, action) => withRect(selected, rect => pdfControlsRef.current?.editPicture?.(selected.page, rect, { action })) : undefined}
        onLink={effectiveFormat === 'PDF' && pdfControlsRef.current?.editPicture ? (selected, link) => withRect(selected, rect => pdfControlsRef.current?.editPicture?.(selected.page, rect, { action: 'link', ...link })) : undefined} />
      {/* Floating Selection Action Pill */}
      {renderSelectionPopover()}
      {studyDraft && <Layer><div className="fixed inset-0 z-[90] bg-black/40 p-3 flex items-center justify-center" onClick={() => setStudyDraft(null)}>
        <Modal asChild open={true} onClose={() => setStudyDraft(null)} label={t('readerStudyPractice')}><section role="dialog" aria-modal="true" aria-label={t('readerStudyPractice')} dir={workspaceDir} data-reader-study-editor className="w-full max-w-xl max-h-full overflow-y-auto rounded-xl bg-surface text-main p-4" onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setStudyDraft(null); } }}>
          <button autoFocus type="button" className="mb-3 rounded-lg border border-subtle p-2" onClick={() => setStudyDraft(null)}>{t('close')}</button>
          <p dir="auto" className="mb-3 break-words leading-loose">{studyDraft.sourceLabel}</p>
          <QuestionCardEditor initial={studyDraft} onSaved={() => setStudyDraft(null)} />
        </section></Modal>
      </div></Layer>}
      {showReaderShortcuts && <ReaderShortcutSheet onClose={() => setShowReaderShortcuts(false)} t={t} />}

      {/* The mark that is open is seen on the page; a highlight has its bar right under it instead. */}
      {openMark && !['highlight', 'underline', 'strike', 'marker'].includes(markKind(openMark.item)) && <style>{`[data-mark-id="${CSS.escape(openMark.item.id)}"]{outline:2px solid #2563eb;outline-offset:1px}`}</style>}
      <ReaderComments ref={commentsRef} hidden={readerTab ? !readerTab.isFocused : false} items={knowledgeItems} draft={commentDraft?.item ?? null} draftAt={commentDraft?.at ?? null}
        onDraft={item => setCommentDraft(current => item && current ? { ...current, item } : null)}
        onSaved={saved => setKnowledgeItems(previous => previous.some(item => item.id === saved.id) ? previous.map(item => item.id === saved.id ? saved : item) : [saved, ...previous])}
        onDelete={id => handleDeleteKnowledgeItem(id)} onThreadsChanged={refreshMarkCounts}
        onOpenPanel={() => { pdfControlsRef.current?.closeTools(); chrome.select('knowledge'); }} />
      <PagePointerTools pointer={pagePointer} onPointer={setPagePointer} container={pageContainer} document={pdfDocProxy} />
      <ReaderPageMenu open={pageMenu} onClose={() => setPageMenu(null)} totalPages={maxBookPages} pointer={pagePointer} onPointer={setPagePointer}
        pdf={pageMenu?.pdf?.openTool && pageMenu.pdf.pageOperation && effectiveFormat === 'PDF' ? { openTool: pageMenu.pdf.openTool, pageOperation: pageMenu.pdf.pageOperation, pageOperationDisabled: Boolean(pageMenu.pdf.saveDisabled) } : null}
        onComment={pageMenu && canComment(pageMenu) ? () => commentAtPoint(pageMenu) : undefined}
        onBookmark={() => { void handleToggleBookmark(); }} bookmarked={isCurrentPageBookmarked}
        onAddText={() => setMarkupTool('text')}
        onPrint={pdfDocProxy ? () => setPrintOpen(true) : undefined}
        onExport={effectiveFormat === 'PDF' ? () => setExportOpen(true) : paginatedPages.length ? () => { void handleSaveBookAsPdf(); } : undefined}
        onFind={() => { pdfControlsRef.current?.closeTools(); chrome.select('search'); }}
        onTools={effectiveFormat === 'PDF' && pageMenu?.pdf ? () => { panels.close(); pdfControlsRef.current?.onTools?.(); } : undefined}
        onProperties={() => setPropertiesOpen(true)} />
      {printOpen && <PrintPagesDialog document={pdfDocProxy} page={Math.max(1, readingPage)} totalPages={maxBookPages} title={activeBook.title} onClose={() => setPrintOpen(false)} />}
      {propertiesOpen && <DocumentPropertiesDialog onClose={() => setPropertiesOpen(false)} rows={[
        ['pagePropTitle', activeBook.title], ['pagePropAuthor', activeBook.author], ['pagePropPublisher', activeBook.publisher], ['pagePropYear', activeBook.publicationYear ? String(activeBook.publicationYear) : null],
        ['pagePropFormat', effectiveFormat], ['pagePropPages', maxBookPages.toLocaleString(workspaceLang)], ['pagePropFile', activeBook.filePath?.split(/[\\/]/u).pop()], ['pagePropFolder', activeBook.filePath?.replace(/[\\/][^\\/]*$/u, '')],
      ]} />}

      {/* Unified Mark Popover (PDF & EPUB: details, colors, notes, comments, threads, delete) */}
      {openMark && (
        <PdfMarkPopover
          key={openMark.item.id + ':' + (openMark.request ?? 0)}
          item={openMark.item}
          initialContext={openMark.context}
          hasCard={cardMarkIds.has(openMark.item.id)}
          at={openMark.at}
          t={t}
          onMakeCard={(item, at) => openHighlightToCard(item, at)}
          onClose={() => {
            setOpenMark(null);
            refreshMarkCounts();
          }}
          onSaved={(saved) => {
            setKnowledgeItems((previous) => previous.map((item) => (item.id === saved.id ? saved : item)));
            setOpenMark((current) => (current ? { ...current, item: saved } : current));
          }}
          onComment={item => { if (markKind(item) === 'marker') { openLineComment(item, openMark.at); return; } const place = item.location.startsWith('{') ? item.location : JSON.stringify({ page: markPage(item.location) ?? readingPage, text: item.quotedText }); beginComment(patchLocation(place, { comment: true, color: commentColor(), style: undefined, opacity: undefined, thickness: undefined, embedded: undefined, pdfAnnotationId: undefined, author: undefined, colorHex: undefined, text: item.quotedText || undefined }), openMark.at, item.quotedText); }}
          onImportEmbedded={async item => {
            if (!activeBook?.id || !window.electronAPI?.knowledge?.save) return null;
            let parsed: Record<string, unknown> = {};
            try { parsed = JSON.parse(item.location) as Record<string, unknown>; } catch { /* ignore */ }
            const page = typeof parsed.page === 'number' ? parsed.page : readingPage;
            const rects = Array.isArray(parsed.rects) ? parsed.rects as Array<{ x: number; y: number; width: number; height: number }> : [];
            const style = parsed.style === 'underline' || parsed.style === 'strike' ? parsed.style : 'highlight';
            const kind = parsed.kind === 'freetext' || parsed.kind === 'pin' || parsed.kind === 'markup' ? parsed.kind : 'markup';
            const color = typeof parsed.color === 'string' ? parsed.color : item.color || activeHighlightColor;
            const pdfAnnotationId = typeof parsed.pdfAnnotationId === 'string' ? parsed.pdfAnnotationId : undefined;
            const box = (parsed.box && typeof parsed.box === 'object' ? parsed.box : rects[0]) as { x?: number; y?: number; width?: number; height?: number } | undefined;
            const replies = Array.isArray(parsed.replies) ? parsed.replies as Array<{ content?: unknown }> : [];

            let saved: KnowledgeItemDTO;
            if (kind === 'freetext') {
              const safeBox = {
                x: typeof box?.x === 'number' ? box.x : 10,
                y: typeof box?.y === 'number' ? box.y : 10,
                width: typeof box?.width === 'number' ? Math.max(4, box.width) : 25,
                height: typeof box?.height === 'number' ? Math.max(4, box.height) : 8,
              };
              saved = await window.electronAPI.knowledge.save({
                actor: 'reader',
                workId: activeBook.id,
                type: 'note',
                location: JSON.stringify({
                  page,
                  shape: 'text',
                  color,
                  box: safeBox,
                  ...(pdfAnnotationId ? { embeddedId: pdfAnnotationId, replacesPdfAnnotationId: pdfAnnotationId } : {}),
                }),
                noteContent: item.noteContent || '',
                color,
              });
            } else if (kind === 'pin') {
              const safeBox = {
                x: typeof box?.x === 'number' ? box.x : 10,
                y: typeof box?.y === 'number' ? box.y : 10,
                width: 0,
                height: 0,
              };
              saved = await window.electronAPI.knowledge.save({
                actor: 'reader',
                workId: activeBook.id,
                type: 'note',
                location: JSON.stringify({
                  page,
                  shape: 'pin',
                  color,
                  box: safeBox,
                  ...(pdfAnnotationId ? { embeddedId: pdfAnnotationId, replacesPdfAnnotationId: pdfAnnotationId } : {}),
                }),
                noteContent: item.noteContent || '',
                color,
              });
            } else {
              saved = await window.electronAPI.knowledge.save({
                actor: 'reader',
                workId: activeBook.id,
                type: 'highlight',
                location: JSON.stringify({ page, rects, style, color, ...(pdfAnnotationId ? { embeddedId: pdfAnnotationId } : {}) }),
                quotedText: item.quotedText || undefined,
                noteContent: item.noteContent || '',
                color,
              });
            }
            for (const reply of replies) {
              const text = typeof reply?.content === 'string' ? reply.content.trim() : '';
              if (text && window.electronAPI?.knowledgeHistory?.addComment) {
                await window.electronAPI.knowledgeHistory.addComment(saved.id, text, { actor: 'reader' }).catch(() => {});
              }
            }
            setKnowledgeItems(previous => [saved, ...previous.filter(entry => entry.id !== saved.id)]);
            setOpenMark(current => (current ? { ...current, item: saved } : current));
            fileSaveChanged();
            refreshMarkCounts();
            window.dispatchEvent(new Event('baglib:notes-changed'));
            return saved;
          }}
          onDelete={handleDeleteKnowledgeItem}
          onDeleted={(id) => {
            setKnowledgeItems((previous) => previous.filter((item) => item.id !== id));
            setOpenMark(null);
          }}
          onThreadsChanged={refreshMarkCounts}
        />
      )}
      {cardPopoverTarget && (
        <HighlightToCardPopover
          key={cardPopoverTarget.highlightId || cardPopoverTarget.sourceRef + cardPopoverTarget.text.length}
          target={cardPopoverTarget}
          lang={workspaceLang}
          dir={workspaceDir}
          t={t}
          onClose={() => setCardPopoverTarget(null)}
          onSaved={(_card, highlightId) => {
            // The card is made, so the menu it came from has nothing left to do.
            clearSelection();
            if (!highlightId) return;
            setExtraCardMarkIds(prev => {
              const next = new Set(prev);
              next.add(highlightId);
              return next;
            });
          }}
        />
      )}
      <PdfModestyNoticeModal open={showPdfModestyNotice} onClose={() => setShowPdfModestyNotice(false)} />
    </div>
    </ModestyBookContext.Provider>
  );
};
