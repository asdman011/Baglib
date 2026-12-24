'use client';

import { requestBookRevision } from '../knowledge/BookRevisionHost';
import { requestAssistant } from '../ai/AssistantContext';
import { bookStudyTarget } from '../../../shared/study-notes';
import React, { createElement, useState, useRef, useMemo, useEffect, useLayoutEffect, useCallback } from 'react';
import { ContextMenu } from '../ui/ContextMenu';
import { Menu } from '../ui/Menu';
import { getCardActions, composeBookMenu, type CardActionIcon } from './library-card-actions';
import type { MenuItemProps } from '../ui/Menu';
import { librarySeriesEntries, seriesListRef, type LibraryEntry, type LibrarySeriesEntry } from '../../../shared/library-series';
import { missingParts } from '../../../shared/series-parts';
import { NO_GROUP, groupBooks, isGrouped, pageGroups } from '../../../shared/library-groups';
import { LIBRARY_SERIES_OPEN, consumeLibrarySeries, librarySeries, useLibrarySeries } from '../../libs/library-series';
import { isTabEventTarget } from '../../utils/study-navigation';
import { consumeSourceSearch, SOURCE_SEARCH_EVENT } from '../../utils/source-search-handoff';
import { SEARCH_DEBOUNCE_MS, useDebouncedSearchQuery } from '../../hooks/useDebouncedValue';
import { LibrarySortSelect } from './LibrarySortSelect';
import { wheelDensity, CARD_DENSITIES, ROW_DENSITIES } from '../../../shared/library-density';
import { LibrarySeriesCard } from './LibrarySeriesCard';
import { LibraryBookCard } from './LibraryBookCard';
import {
  BookOpen,
  Search,
  MapPin,
  Info,
  FolderOpen,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  LayoutGrid,
  List,
  Trash2,
  FileText,
  RefreshCw,
  SlidersHorizontal,
  Bookmark,
  BookOpenCheck,
  History,
  FilePenLine,
  FolderTree,
  Download,
  type LucideIcon,
  Layers,
  Sparkles,
  ChevronDown,
  Pencil,
  Plus,
} from 'lucide-react';
import { lastOpened } from '../../../shared/recent-books';
import { isTextEntry } from '../actions/context-actions';
import { shortcutForEvent } from '../actions/shortcuts';
import { libraryNavigationIndex } from './library-keyboard';
import { bookCountLabel } from '../../utils/book-count';
import { BookItem } from '../../types/library';

/** One icon per card action, so the right-click and ⋯ menus are scannable (KEY-308, KEY-744). */
const CARD_ACTION_ICONS: Record<CardActionIcon, LucideIcon> = {
  History, Info, FilePenLine, FolderOpen, Layers, FolderTree, Bookmark, BookOpenCheck, Sparkles, Download, Trash2,
};
import { BookVolumeBadge } from './BookVolumesPanel';
import { PaginationBar } from './PaginationBar';
import { BulkActionsToolbar } from './BulkActionsToolbar';

// KEY-762: heavy Library dialogs load on first open instead of bloating the initial Library bundle.
const LibrarySeriesSheet = React.lazy(() => import('./LibrarySeriesSheet').then(m => ({ default: m.LibrarySeriesSheet })));
const NewSeriesDialog = React.lazy(() => import('./NewSeriesDialog').then(m => ({ default: m.NewSeriesDialog })));
const BookDetailModal = React.lazy(() => import('./BookDetailModal').then(m => ({ default: m.BookDetailModal })));
const StorageManagerModal = React.lazy(() => import('./StorageManagerModal').then(m => ({ default: m.StorageManagerModal })));
const TrashBinModal = React.lazy(() => import('./TrashBinModal').then(m => ({ default: m.TrashBinModal })));
const CloudSyncModal = React.lazy(() => import('../sync/CloudSyncModal').then(m => ({ default: m.CloudSyncModal })));
const OPDSHubModal = React.lazy(() => import('../opds/OPDSHubModal').then(m => ({ default: m.OPDSHubModal })));
const WebClipperModal = React.lazy(() => import('../clipper/WebClipperModal').then(m => ({ default: m.WebClipperModal })));
const BookScannerModal = React.lazy(() => import('./scanner/BookScannerModal').then(m => ({ default: m.BookScannerModal })));
const ReadingStatisticsModal = React.lazy(() => import('../statistics/ReadingStatisticsModal').then(m => ({ default: m.ReadingStatisticsModal })));
const AppLockModal = React.lazy(() => import('../security/AppLockModal').then(m => ({ default: m.AppLockModal })));
const LendBookModal = React.lazy(() => import('./LendBookModal').then(m => ({ default: m.LendBookModal })));
const ReturnBookModal = React.lazy(() => import('./ReturnBookModal').then(m => ({ default: m.ReturnBookModal })));
const StirlingToolsHub = React.lazy(() => import('../pdf-workstation/StirlingToolsHub').then(m => ({ default: m.StirlingToolsHub })));
const MetadataAuditModal = React.lazy(() => import('./MetadataAuditModal').then(m => ({ default: m.MetadataAuditModal })));
import { LibraryBookCover } from './LibraryBookCover';
import { FeaturedBookCard } from './FeaturedBookCard';
import { LibraryShelves } from './LibraryShelves';
import { shelfState } from '../../../shared/library-shelves';
import { LibraryFilterRail } from './LibraryFilterRail';
import { LibraryMoreMenu } from './LibraryMoreMenu';
import { useToast } from '../ui/Toast';
import { Skeleton } from '../ui/Skeleton';
import { EmptyState } from '../ui/EmptyState';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Chip } from '../ui/Chip';
import { Sheet } from '../ui/Sheet';
import {
  getBookSourceBadgeType,
  getFeaturedBook,
  filterAndSortBooks,
  countActiveAdvancedFilters,
  getActiveFilterChipsList,
  type LibraryFilterState,
  type LibrarySortState,
  formatLocalizedNumber,
  booksWithoutTopic,
} from './library-filter-model';
import type { TranslationKey } from '../../translations';
import {
  computeScrollHeaderState,
  type ScrollHeaderState,
} from './library-scroll-header';
import { useOptionalTab, useTabView, useThemeLanguage, useWorkspaceLibrary, useWorkspaceOverlays } from '../context/WorkspaceContext';
import { renderPdfPage } from '../../utils/pdf-page-renderer';
import { resolveDroppedFilePath } from '../../utils/file-path-helper';
import { LectureSeriesPicker } from '../lectures/LectureSeriesPicker';
import { routeBookDrop } from '../../utils/book-drop';
import { usePersonalLists, useListFilter, useListMembership } from '../../libs/personal-lists';
import { ListFilterBar, ListItemControls, listMenuItems } from '../lists/PersonalListControls';
import { bookListRef } from '../../../shared/personal-lists';
import type {
  CardDensity,
  ListDensity,
  ListColumnKey,
  LibrarySortField,
} from '../../../shared/types/library-views';

export type SortField = LibrarySortField;
export type SortDirection = 'asc' | 'desc';

export const LibraryGridView: React.FC = () => {
  const { t, lang } = useThemeLanguage();
  const { openBookForReading } = useTabView();
  const {
    books,
    booksLoading,
    booksError,
    refreshBooks,
    addBook,
    updateBook,
    deleteBook,
    updateBookReadingStatus,
    activeLibraryCategory,
    setActiveLibraryCategory,
  } = useWorkspaceLibrary();
  const { series: storedSeries, totals: seriesTotals } = useLibrarySeries(books);
  const [openedSeries, setOpenedSeries] = useState<{ id: string; adding?: boolean } | null>(null);
  const [newSeriesFrom, setNewSeriesFrom] = useState<BookItem[] | null>(null);
  const openSeries = (id: string | null, adding = false) => setOpenedSeries(id ? { id, adding } : null);
  const tab = useOptionalTab();
  const tabRef = useRef(tab);
  useEffect(() => { tabRef.current = tab; }, [tab]);
  useEffect(() => {
    const open = (event?: Event) => {
      if (event && !isTabEventTarget(tabRef.current, event)) return;
      const id = consumeLibrarySeries(tabRef.current);
      if (id) setOpenedSeries({ id: 'lecture-series-' + id });
    };
    const timer = setTimeout(open, 0);
    window.addEventListener(LIBRARY_SERIES_OPEN, open);
    return () => { clearTimeout(timer); window.removeEventListener(LIBRARY_SERIES_OPEN, open); };
  }, []);
  const [seriesWorkBook, setSeriesWorkBook] = useState<BookItem | null>(null);
  const [openedAt, setOpenedAt] = useState<ReadonlyMap<string, number>>(new Map());
  useEffect(() => {
    let alive = true;
    void Promise.resolve(window.electronAPI?.reader?.getRecentActivity?.() ?? []).then(activity => { if (alive) setOpenedAt(lastOpened(activity)); }, () => {});
    return () => { alive = false; };
  }, [books]);
  // Lists under headings are open until they are closed here.
  const [closedGroups, setClosedGroups] = useState<ReadonlySet<string>>(new Set());
  const {
    query: searchQuery,
    debouncedQuery: debouncedSearchQuery,
    setQuery: setSearchQuery,
    setQueryImmediate: setSearchQueryImmediate,
  } = useDebouncedSearchQuery(() => consumeSourceSearch('library') ?? '', SEARCH_DEBOUNCE_MS);
  useEffect(() => {
    const onSourceSearch = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string; query?: string }>).detail;
      if (detail?.source === 'library' && typeof detail.query === 'string') {
        setSearchQueryImmediate(detail.query);
      }
    };
    window.addEventListener(SOURCE_SEARCH_EVENT, onSourceSearch);
    return () => window.removeEventListener(SOURCE_SEARCH_EVENT, onSourceSearch);
  }, [setSearchQueryImmediate]);
  const [isStirlingHubOpen, setIsStirlingHubOpen] = useState(false);
  // A book the tools have just added is opened once the library has it.
  const bookToOpen = useRef<string | null>(null);
  useEffect(() => {
    const found = bookToOpen.current ? books.find(book => book.filePath === bookToOpen.current) : undefined;
    if (!found) return;
    bookToOpen.current = null;
    openBookForReading(found);
  }, [books, openBookForReading]);

  // View Mode & Densities (Story 9: 9.4, 9.5)
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [cardDensity, setCardDensity] = useState<CardDensity>('comfortable');
  const [listDensity, setListDensity] = useState<ListDensity>('normal');
  const [visibleColumns, setVisibleColumns] = useState<ListColumnKey[]>([
    'cover',
    'title',
    'category',
    'format',
    'location',
    'status',
    'actions',
  ]);

  // Pagination State (Story 9: 9.1, 9.2)
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(24);

  // Batch Multi-Select State (Story 9: 9.6)
  const [selectedBookIds, setSelectedBookIds] = useState<Set<string>>(new Set());
  const lastSelectedBookIdRef = useRef<string | null>(null);

  // Trash Bin & Undo Deletion State (KEY-45)
  const [isTrashModalOpen, setIsTrashModalOpen] = useState<boolean>(false);
  const [trashCount, setTrashCount] = useState<number>(0);
  const { showToast } = useToast();
  const feedbackError = () => showToast({ message: t('feedbackActionFailed'), type: 'danger' });
  const setUndoToast = (toast: { id: string; message: string; onUndo: () => Promise<void> }) => {
    showToast({ message: toast.message, duration: 8000, action: {
      label: t('undo'),
      onClick: async () => { try { await toast.onUndo(); } catch { feedbackError(); } },
    } });
  };

  // Scalable Filter States
  const [selectedBookType, setSelectedBookType] = useState<string>('ALL');
  const [selectedReadingStatus, setSelectedReadingStatus] = useState<string>('ALL');
  const [selectedFormat, setSelectedFormat] = useState<string>('ALL');
  const [selectedStorageFilter, setSelectedStorageFilter] = useState<'ALL' | 'HEALTHY' | 'ATTENTION' | 'DUPLICATES'>('ALL');
  const [selectedTag, setSelectedTag] = useState<string>('ALL');
  const [lendingStatus, setLendingStatus] = useState<string>('ALL');
  const [selectedLocation, setSelectedLocation] = useState<string>('ALL');
  const [sortField, setSortField] = useState<SortField>('newest');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [selectedAuthors, setSelectedAuthors] = useState<string[]>([]);
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState<boolean>(false);
  const [isAdvancedFiltersOpen, setIsAdvancedFiltersOpen] = useState<boolean>(false);
  const scrollHeaderRef = useRef<ScrollHeaderState>({
    isCollapsed: false,
    lastScrollTop: 0,
  });
  const [isHeaderCollapsed, setIsHeaderCollapsed] = useState(false);
  const expandScrollHeader = useCallback(() => {
    scrollHeaderRef.current = { ...scrollHeaderRef.current, isCollapsed: false };
    setIsHeaderCollapsed(false);
  }, []);
  const handleLibraryScrollTop = useCallback((scrollTop: number) => {
    const next = computeScrollHeaderState(scrollHeaderRef.current, scrollTop);
    scrollHeaderRef.current = next;
    setIsHeaderCollapsed(prev => (prev === next.isCollapsed ? prev : next.isCollapsed));
  }, []);
  const libraryViewRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const headerFocusRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const previous = headerFocusRef.current;
    if (isHeaderCollapsed || !previous) return;
    headerFocusRef.current = null;
    const label = previous.getAttribute('aria-label');
    const replacement = Array.from(document.querySelectorAll<HTMLElement>('[data-library-controls] input, [data-library-controls] button, [data-library-controls] select'))
      .find(control => control.tagName === previous.tagName && control.getAttribute('aria-label') === label);
    replacement?.focus({ preventScroll: true });
  }, [isHeaderCollapsed]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const handleNativeScroll = () => handleLibraryScrollTop(el.scrollTop);
    el.addEventListener('scroll', handleNativeScroll, { passive: true });
    return () => el.removeEventListener('scroll', handleNativeScroll);
  }, [handleLibraryScrollTop]);

  // Load View Preferences from SQLite app_settings on mount (Story 9: 9.7)
  useEffect(() => {
    if (typeof window !== 'undefined' && typeof window.electronAPI?.settings?.getViewPreferences === 'function') {
      (window).electronAPI.settings.getViewPreferences().then((prefs) => {
        if (prefs) {
          if (prefs.viewMode) setViewMode(prefs.viewMode);
          if (prefs.cardDensity) setCardDensity(prefs.cardDensity);
          if (prefs.listDensity) setListDensity(prefs.listDensity);
          if (Array.isArray(prefs.visibleColumns) && prefs.visibleColumns.length > 0) {
            setVisibleColumns(prefs.visibleColumns);
          }
          if (prefs.sortBy) setSortField(prefs.sortBy);
          if (prefs.sortDirection) setSortDirection(prefs.sortDirection);
          if (prefs.pageSize) setPageSize(prefs.pageSize);
        }
      }).catch((e) => console.warn('[LibraryGridView] Failed to load view preferences:', e));
    }
  }, []);

  // Persist View Preferences helper (Story 9: 9.7)
  const persistPreferences = useCallback((updates: Partial<{
    viewMode: 'grid' | 'list';
    cardDensity: CardDensity;
    listDensity: ListDensity;
    visibleColumns: ListColumnKey[];
    sortBy: SortField;
    sortDirection: SortDirection;
    pageSize: number;
  }>) => {
    if (typeof window !== 'undefined' && typeof window.electronAPI?.settings?.saveViewPreferences === 'function') {
      (window).electronAPI.settings.saveViewPreferences(updates).catch((e) =>
        console.warn('[LibraryGridView] Failed to save view preferences:', e)
      );
    }
  }, []);

  useEffect(() => {
    const element = libraryViewRef.current;
    if (!element) return;
    let card = cardDensity;
    let row = listDensity;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      if (viewMode === 'grid') {
        card = wheelDensity(card, CARD_DENSITIES, event.deltaY);
        setCardDensity(card);
        persistPreferences({ cardDensity: card });
      } else {
        row = wheelDensity(row, ROW_DENSITIES, event.deltaY);
        setListDensity(row);
        persistPreferences({ listDensity: row });
      }
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [viewMode, cardDensity, listDensity, persistPreferences]);

  // Reset to first page whenever any filter or search changes
  const [previousResetInputs1, setPreviousResetInputs1] = useState<readonly unknown[] | null>(null);
  const resetInputs1 = [
    debouncedSearchQuery,
    selectedTopics,
    selectedAuthors,
    selectedBookType,
    selectedReadingStatus,
    selectedFormat,
    selectedStorageFilter,
    activeLibraryCategory,
    selectedTag,
    lendingStatus,
    selectedLocation,
    sortField,
    sortDirection,
  ];
  if (previousResetInputs1 === null || resetInputs1.some((value, index) => !Object.is(value, previousResetInputs1[index]))) {
    setPreviousResetInputs1(resetInputs1);

    setCurrentPage(1);

  }

  // Quick Lending / Return modals for cards and table rows
  const [quickLendBook, setQuickLendBook] = useState<BookItem | null>(null);
  const [quickReturnBook, setQuickReturnBook] = useState<BookItem | null>(null);

  // Collect unique rooms and shelves for the location filter
  const availableLocations = useMemo(() => {
    const locSet = new Set<string>();
    for (const b of books) {
      if (b.room && b.room.trim()) locSet.add(b.room.trim());
      if (b.shelf && b.shelf.trim()) locSet.add(b.shelf.trim());
    }
    return Array.from(locSet).sort();
  }, [books]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Modal States
  const [selectedBook, setSelectedBook] = useState<BookItem | null>(null);
  const [detailTab, setDetailTab] = useState<'info' | 'physical' | 'classification' | 'lending'>('info');
  const [detailEditing, setDetailEditing] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isNewBook, setIsNewBook] = useState(false);
  const setSaveToast = (message: string | null) => { if (message) showToast({ message, type: 'success' }); };
  const setDropNotice = (notice: { text: string; error: boolean } | null) => {
    if (notice) showToast({ message: notice.text, type: notice.error ? 'danger' : 'success' });
  };
  const [isImportingBook, setIsImportingBook] = useState(false);
  const dropImporting = useRef(false);
  const [importMessage, setImportMessage] = useState<string>('');
  const [isStorageModalOpen, setIsStorageModalOpen] = useState(false);
  const { isImportWizardOpen, setIsImportWizardOpen, setDroppedImportPaths } = useWorkspaceOverlays();
  const [isCloudSyncModalOpen, setIsCloudSyncModalOpen] = useState(false);
  const [isOpdsHubOpen, setIsOpdsHubOpen] = useState(false);
  const [isWebClipperOpen, setIsWebClipperOpen] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isStatsModalOpen, setIsStatsModalOpen] = useState(false);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const dragCounterRef = useRef(0);

  // Refresh trash count on mount and when books change (KEY-45)
  const refreshTrashCount = useCallback(async () => {
    if (typeof window !== 'undefined' && window.electronAPI?.getTrashCount) {
      try {
        const count = await window.electronAPI.getTrashCount();
        setTrashCount(Number(count) || 0);
      } catch {
        setTrashCount(0);
      }
    }
  }, []);

  useEffect(() => {
    let alive = true;
    if (typeof window !== 'undefined' && window.electronAPI?.getTrashCount) {
      window.electronAPI.getTrashCount().then((count) => {
        if (alive) setTrashCount(Number(count) || 0);
      }).catch(() => {
        if (alive) setTrashCount(0);
      });
    }
    return () => {
      alive = false;
    };
  }, [books]);

  // Compute digital books with storage issues (missing, unmounted, corrupted, duplicate)
  const storageIssueCount = useMemo(() => {
    return books.filter(
      (b) =>
        b.bookType === 'digital' &&
        (b.storageState === 'missing' ||
          b.storageState === 'unmounted' ||
          b.storageState === 'corrupted' ||
          b.storageState === 'duplicate')
    ).length;
  }, [books]);

  // Fetch all categories for filter and modal
  const [allCategories, setAllCategories] = useState<{ id: string, nameAr: string, nameEn: string }[]>([]);
  useEffect(() => {
    async function fetchCats() {
      if (typeof window !== 'undefined' && window.electronAPI) {
        try {
          const tree = await window.electronAPI.getCategoryTree() as import('../../../shared/types/category').CategoryNode[];
          const flat: { id: string, nameAr: string, nameEn: string }[] = [];
          const flatten = (nodes: import('../../../shared/types/category').CategoryNode[]) => {
            for (const n of nodes) {
              flat.push({ id: n.id, nameAr: n.nameAr, nameEn: n.nameEn });
              if (n.children && n.children.length > 0) flatten(n.children);
            }
          };
          flatten(tree);
          setAllCategories(flat);
        } catch (e) {
          console.error(e);
        }
      }
    }
    fetchCats();
  }, []);

  // Handle Interactive Header Sorting
  const handleHeaderSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'newest' || field === 'year' ? 'desc' : 'asc');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField === field) {
      return sortDirection === 'asc' ? (
        <ArrowUp className="w-3.5 h-3.5 text-primary-text shrink-0" />
      ) : (
        <ArrowDown className="w-3.5 h-3.5 text-primary-text shrink-0" />
      );
    }
    return <ArrowUpDown className="w-3 h-3 text-muted/40 group-hover:text-muted shrink-0 transition-colors" />;
  };

  // Scalable Multi-dimensional Filter & Search Engine
  const filterState: LibraryFilterState = useMemo(() => ({
    searchQuery: debouncedSearchQuery,
    selectedTopics,
    selectedAuthors,
    selectedReadingStatus,
    selectedBookType,
    selectedFormat,
    selectedStorageFilter,
    selectedLocation,
    lendingStatus: lendingStatus as 'ALL' | 'AVAILABLE' | 'LENT' | 'OVERDUE',
    activeLibraryCategory,
    selectedTag,
  }), [
    debouncedSearchQuery,
    selectedTopics,
    selectedAuthors,
    selectedReadingStatus,
    selectedBookType,
    selectedFormat,
    selectedStorageFilter,
    selectedLocation,
    lendingStatus,
    activeLibraryCategory,
    selectedTag,
  ]);

  const sortState: LibrarySortState = useMemo(() => ({
    field: sortField,
    direction: sortDirection,
  }), [sortField, sortDirection]);

  // KEY-386: personal lists — star/add-to-list/chips on book cards, and the "in list" filter.
  const { lists: personalListsAll } = usePersonalLists();
  const bookListFilter = useListFilter('book');
  const seriesOfWork = useMemo(() => new Map(storedSeries.flatMap(item => item.workIds.map(id => [id, item.id] as const))), [storedSeries]);
  const filteredAndSortedBooks = useMemo(() => {
    const filtered = filterAndSortBooks(books, filterState, sortState, openedAt);
    const refs = bookListFilter.refs;
    // A list that holds a series holds its parts.
    return refs ? filtered.filter(book => refs.has(bookListRef(book.id)) || (seriesOfWork.has(book.id) && refs.has(seriesListRef(seriesOfWork.get(book.id)!)))) : filtered;
  }, [books, filterState, sortState, openedAt, bookListFilter.refs, seriesOfWork]);
  const booksToAudit = useMemo(() => {
    if (selectedBookIds.size > 0) return books.filter(book => selectedBookIds.has(book.id));
    return books;
  }, [books, selectedBookIds]);

  const featuredBook = useMemo(() => {
    return getFeaturedBook(books, openedAt);
  }, [books, openedAt]);
  const featuredVisible = !!featuredBook && filteredAndSortedBooks.some(book => book.id === featuredBook.id);

  const collectionTitle = useMemo(() => {
    if (activeLibraryCategory && activeLibraryCategory !== 'ALL') {
      const cat = allCategories.find((c) => c.id === activeLibraryCategory);
      if (cat) return lang === 'ar' ? cat.nameAr : cat.nameEn;
    }
    if (selectedTopics.length === 1) {
      const cat = allCategories.find((c) => c.id === selectedTopics[0]);
      if (cat) return lang === 'ar' ? cat.nameAr : cat.nameEn;
      return selectedTopics[0].startsWith('#') ? selectedTopics[0].slice(1) : selectedTopics[0];
    }
    if (selectedTag && selectedTag !== 'ALL') {
      return selectedTag.startsWith('#') ? selectedTag.slice(1) : selectedTag;
    }
    if (debouncedSearchQuery && debouncedSearchQuery.trim()) {
      return `"${debouncedSearchQuery.trim()}"`;
    }
    return t('allBooksTitle') || t('libraryTitle');
  }, [activeLibraryCategory, selectedTopics, selectedTag, debouncedSearchQuery, allCategories, lang, t]);

  const advancedFilterCount = useMemo(() => {
    return countActiveAdvancedFilters(filterState);
  }, [filterState]);

  const activeChips = useMemo(() => {
    return getActiveFilterChipsList(filterState, {
      topicNameResolver: (topicId) => {
        const cat = allCategories.find((c) => c.id === topicId);
        if (cat) return lang === 'ar' ? cat.nameAr : cat.nameEn;
        return topicId;
      },
      labels: {
        physical: t('badgePhysical'),
        digital: t('badgeDigital'),
        readingStatusPrefix: t('colStatus') || 'الحالة',
        locationPrefix: t('sortLocation') || 'الموقع',
        lendingPrefix: t('filterLendingAll') || 'الإعارة',
        storagePrefix: t('storageManagerTitle') || 'التخزين',
        statusUnread: t('statusUnread') || 'لم يُقرأ',
        statusReading: t('statusReading') || 'قيد القراءة',
        statusCompleted: t('statusCompleted') || 'مكتمل',
      },
    });
  }, [filterState, allCategories, lang, t]);

  const handleFilterChange = (updates: Partial<LibraryFilterState>) => {
    if (updates.searchQuery !== undefined) setSearchQuery(updates.searchQuery);
    if (updates.selectedTopics !== undefined) setSelectedTopics(updates.selectedTopics);
    if (updates.selectedAuthors !== undefined) setSelectedAuthors(updates.selectedAuthors);
    if (updates.selectedReadingStatus !== undefined) setSelectedReadingStatus(updates.selectedReadingStatus);
    if (updates.selectedBookType !== undefined) setSelectedBookType(updates.selectedBookType);
    if (updates.selectedFormat !== undefined) setSelectedFormat(updates.selectedFormat);
    if (updates.selectedStorageFilter !== undefined) setSelectedStorageFilter(updates.selectedStorageFilter);
    if (updates.selectedLocation !== undefined) setSelectedLocation(updates.selectedLocation);
    if (updates.lendingStatus !== undefined) setLendingStatus(updates.lendingStatus);
    if (updates.activeLibraryCategory !== undefined) setActiveLibraryCategory(updates.activeLibraryCategory);
    if (updates.selectedTag !== undefined) setSelectedTag(updates.selectedTag);
    setCurrentPage(1);
  };

  const handleSortChange = (newSort: LibrarySortState) => {
    setSortField(newSort.field);
    setSortDirection(newSort.direction);
    persistPreferences({ sortBy: newSort.field, sortDirection: newSort.direction });
  };

  const unclassifiedBooks = useMemo(() => booksWithoutTopic(books), [books]);
  const resetAllFilters = () => {
    setSearchQueryImmediate('');
    setSelectedTopics([]);
    setSelectedAuthors([]);
    setSelectedReadingStatus('ALL');
    setSelectedBookType('ALL');
    setSelectedFormat('ALL');
    setSelectedStorageFilter('ALL');
    setActiveLibraryCategory('ALL');
    setSelectedTag('ALL');
    setLendingStatus('ALL');
    setSelectedLocation('ALL');
    setCurrentPage(1);
  };

  const searching = !!debouncedSearchQuery.trim();
  const narrowed = searching || countActiveAdvancedFilters(filterState) > 0 || bookListFilter.refs !== null;
  const grouped = isGrouped(sortField);
  const libraryEntries = useMemo(() => librarySeriesEntries(filteredAndSortedBooks, storedSeries, books, searching, { empty: !narrowed }), [filteredAndSortedBooks, storedSeries, books, searching, narrowed]);
  const openedEntry = useMemo(() => openedSeries ? librarySeriesEntries(books, storedSeries, books, false, { empty: true }).find(entry => entry.series?.id === openedSeries.id)?.series : undefined, [openedSeries, books, storedSeries]);
  const openLibraryEntry = (entry: LibraryEntry) => {
    if (entry.series) openSeries(entry.series.id);
    else void handleSafeOpenBook(entry.book);
  };
  const groupLabel = (key: string, label: string): string => {
    if (key === NO_GROUP) return t('groupNone');
    if (sortField === 'status') return t(({ unread: 'statusUnread', reading: 'statusReading', completed: 'statusCompleted', paused: 'bulkStatusPaused', abandoned: 'bulkStatusAbandoned' } as const)[key as 'unread'] ?? 'groupNone');
    if (sortField === 'format' && key === 'paper') return t('badgePhysical');
    return label;
  };
  const entryGroups = useMemo(() => {
    if (!grouped) return [{ key: '*', label: '', entries: libraryEntries }];
    const empty = narrowed ? [] : librarySeriesEntries([], storedSeries, books, false, { empty: true });
    const groups = groupBooks(filteredAndSortedBooks, sortField, sortDirection, lang, allCategories)
      .map(group => ({ key: sortField + ':' + group.key, label: group.label, entries: librarySeriesEntries(group.books, storedSeries, books, searching) }));
    return empty.length ? [{ key: sortField + ':*', label: t('seriesEmpty'), entries: empty }, ...groups] : groups;
  }, [grouped, libraryEntries, narrowed, storedSeries, books, filteredAndSortedBooks, sortField, sortDirection, lang, allCategories, searching, t]);
  const paged = useMemo(() => pageGroups(entryGroups, closedGroups, currentPage, pageSize), [entryGroups, closedGroups, currentPage, pageSize]);
  const toggleGroup = (key: string) => setClosedGroups(current => { const next = new Set(current); if (!next.delete(key)) next.add(key); return next; });

  // Pagination Calculations (Story 9: 9.1, 9.2)
  const totalCount = entryGroups.reduce((sum, group) => sum + (closedGroups.has(group.key) ? 0 : group.entries.length), 0);
  const totalPages = paged.pages;
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedEntries = useMemo(() => paged.groups.flatMap(group => group.entries), [paged]);
  const paginatedBooks = useMemo(() => [...new Map(paginatedEntries.flatMap(entry => entry.series ? [] : [[entry.book.id, entry.book] as const])).values()], [paginatedEntries]);
  const bookMembership = useListMembership('book', [...paginatedBooks.map(book => bookListRef(book.id)), ...storedSeries.map(item => seriesListRef(item.id))]);
  const seriesListItem = (id: string, title: string) => ({ kind: 'book' as const, itemRef: seriesListRef(id), label: title });
  /** A series that is only in the books' details is stored before anything is kept about it. */
  const storeSeries = async (entry: LibrarySeriesEntry): Promise<string> => entry.seriesId ?? (await librarySeries.create(entry.title, entry.items.map(item => item.id))).id;
  const seriesControls = (entry: LibrarySeriesEntry) => {
    if (!entry.seriesId) return <button type="button" data-series-store title={t('seriesStoreHint')} onClick={event => { event.stopPropagation(); void storeSeries(entry).catch(feedbackError); }} className="rounded-lg p-1.5 text-xs text-muted hover:bg-canvas hover:text-main">{t('seriesStore')}</button>;
    const ref = seriesListRef(entry.seriesId);
    return <ListItemControls item={seriesListItem(entry.seriesId, entry.title)} heldBy={bookMembership[ref] ?? []} lists={personalListsAll} onFilter={bookListFilter.only} />;
  };
  const removeSeries = async (entry: LibrarySeriesEntry) => {
    const id = entry.seriesId;
    if (!id) return;
    const ids = entry.items.map(item => item.id);
    try { await librarySeries.remove(id); } catch { feedbackError(); return; }
    openSeries(null);
    setUndoToast({ id, message: t('seriesRemoved', { name: entry.title }), onUndo: async () => { await librarySeries.create(entry.title, ids, id); } });
  };
  const seriesMenu = (entry: LibrarySeriesEntry): MenuItemProps[] => [
    { id: 'series-edit', label: t('seriesEdit'), icon: createElement(Pencil, { size: 14 }), onClick: () => openSeries(entry.id) },
    { id: 'series-add', label: t('seriesAddParts'), icon: createElement(Plus, { size: 14 }), onClick: () => openSeries(entry.id, true) },
    ...(entry.seriesId ? listMenuItems(seriesListItem(entry.seriesId, entry.title), personalListsAll, bookMembership[seriesListRef(entry.seriesId)] ?? [], t) : [{ id: 'series-store', label: t('seriesStore'), icon: createElement(Layers, { size: 14 }), onClick: () => void storeSeries(entry).catch(feedbackError) }]),
    ...(entry.seriesId ? [{ id: 'series-remove', label: t('seriesDelete'), icon: createElement(Trash2, { size: 14 }), danger: true, onClick: () => void removeSeries(entry) }] : []),
  ];
  const missingOf = (entry: LibrarySeriesEntry) => missingParts(entry.items, entry.seriesId ? seriesTotals[entry.seriesId] : undefined).length;
  const seriesCard = (entry: LibrarySeriesEntry, key: string, row = false) => <LibrarySeriesCard key={key} series={entry} row={row} missing={missingOf(entry)} menu={() => seriesMenu(entry)} listControls={seriesControls(entry)} onOpen={() => openSeries(entry.id)} />;
  const groupsButton = grouped && <button type="button" data-groups-all onClick={() => setClosedGroups(current => entryGroups.some(group => !current.has(group.key)) ? new Set(entryGroups.map(group => group.key)) : new Set())} className="text-xs text-primary-text hover:underline">{t(entryGroups.some(group => !closedGroups.has(group.key)) ? 'groupsClose' : 'groupsOpen')}</button>;
  const groupHeading = (group: (typeof paged.groups)[number]) => <button type="button" data-group-toggle={group.key} aria-expanded={group.open} onClick={() => toggleGroup(group.key)} className="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-start text-sm font-bold leading-relaxed text-text hover:bg-surface">
    <ChevronDown className={'size-4 shrink-0 text-text-muted transition-transform motion-reduce:transition-none ' + (group.open ? '' : '-rotate-90 rtl:rotate-90')} aria-hidden="true" />
    <bdi className="min-w-0 break-words">{group.key === sortField + ':*' ? group.label : groupLabel(group.key.slice(sortField.length + 1), group.label)}</bdi>
    <span data-group-count className="rounded-full bg-canvas px-2 py-0.5 text-xs font-normal tabular-nums text-text-muted">{formatLocalizedNumber(group.total, lang)}</span>
  </button>;
  const bookListItem = (book: BookItem) => ({ kind: 'book' as const, itemRef: bookListRef(book.id), label: [book.title, book.author].filter(Boolean).join(' — ') });

  // Batch Selection Helpers with Shift-Click Range Support (Story 9: 9.6 / KEY-44)
  const handleToggleSelectBook = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const isShift = e?.shiftKey;

    setSelectedBookIds((prev) => {
      const next = new Set(prev);

      if (isShift && lastSelectedBookIdRef.current && lastSelectedBookIdRef.current !== id) {
        const ids = paginatedBooks.map((b) => b.id);
        const startIdx = ids.indexOf(lastSelectedBookIdRef.current);
        const endIdx = ids.indexOf(id);

        if (startIdx !== -1 && endIdx !== -1) {
          const [low, high] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          for (let i = low; i <= high; i++) {
            next.add(ids[i]);
          }
          lastSelectedBookIdRef.current = id;
          return next;
        }
      }

      if (next.has(id)) {
        next.delete(id);
        lastSelectedBookIdRef.current = null;
      } else {
        next.add(id);
        lastSelectedBookIdRef.current = id;
      }
      return next;
    });
  };

  const isAllPageSelected = useMemo(() => {
    if (paginatedBooks.length === 0) return false;
    return paginatedBooks.every((b) => selectedBookIds.has(b.id));
  }, [paginatedBooks, selectedBookIds]);

  const handleToggleSelectAllOnPage = () => {
    setSelectedBookIds((prev) => {
      const next = new Set(prev);
      if (isAllPageSelected) {
        paginatedBooks.forEach((b) => next.delete(b.id));
      } else {
        paginatedBooks.forEach((b) => next.add(b.id));
      }
      return next;
    });
  };

  const handleClearSelection = () => {
    setSelectedBookIds(new Set());
  };

  // Safe book opener that intercepts missing, unmounted, or corrupted files
  const handleSafeOpenBook = (book: BookItem) => {
    if (
      book.bookType === 'digital' &&
      (book.storageState === 'missing' ||
        book.storageState === 'unmounted' ||
        book.storageState === 'corrupted')
    ) {
      setSelectedBook(book);
      setIsStorageModalOpen(true);
      setSaveToast(
        book.storageState === 'corrupted'
          ? t('storageCorruptedWarning')
          : t('storageMissingWarning')
      );

      return;
    }
    openBookForReading(book);
  };

  const handleSaveBook = (updatedBook: BookItem) => {
    if (isNewBook) {
      addBook(updatedBook);
    } else {
      updateBook(updatedBook);
    }
    setSaveToast(t('feedbackSaved'));

  };

  const handleDeleteBook = async (id: string) => {
    try { await deleteBook(id); } catch { feedbackError(); return; }
    setIsDetailModalOpen(false);
    setIsNewBook(false);
    void refreshTrashCount();

    // Floating Interactive Undo Prompt (KEY-45)
    setUndoToast({
      id,
      message: t('bookMovedToTrash'),
      onUndo: async () => {
        if (typeof window !== 'undefined' && window.electronAPI?.restoreBook) {
          await window.electronAPI.restoreBook(id);
          await refreshBooks();
          void refreshTrashCount();
          setSaveToast(t('bookRestored'));

        }
      },
    });
  };

  const handleAddNewBook = useCallback(() => {
    const newBook: BookItem = {
      id: `work-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      title: t('newPhysicalBookDefaultTitle'),
      author: t('newMaterialDefaultAuthor'),
      language: t('newMaterialDefaultLanguage'),
      categories: [],
      tags: ['#جديد'],
      workType: 'book',
      workTypeId: 'wt-book',
      bookType: 'physical',
      readingStatus: 'unread',
      lendingHistory: [],
      shelf: '',
      room: '',
    };
    setSelectedBook(newBook);
    setIsNewBook(true);
    setIsDetailModalOpen(true);
  }, [t, setSelectedBook, setIsNewBook, setIsDetailModalOpen]);

  useEffect(() => {
    const handler = () => {
      handleAddNewBook();
    };
    window.addEventListener('baglib:add-physical-book', handler);
    return () => window.removeEventListener('baglib:add-physical-book', handler);
  }, [handleAddNewBook]);

  // Reusable Digital File Ingestion with Offline Metadata Discovery
  const importDigitalBookFromFile = async (fullPath: string, fileNameWithExt: string, fileSize?: number): Promise<BookItem | null> => {
    const ext = fileNameWithExt.split('.').pop()?.toUpperCase() || 'PDF';
    const fileName = fileNameWithExt.replace(/\.[^/.]+$/, "");

    let discoveredTitle = fileName;
    let discoveredAuthor = t('noAuthor');
    let discoveredPublisher: string | undefined;
    let discoveredYear: number | string | undefined;
    let discoveredIsbn: string | undefined;
    let discoveredCover: string | undefined;
    let discoveredEdition: string | undefined;
    let discoveredPagesCount: number | undefined;
    let discoveredDescription: string | undefined;
    let discoveredLanguage: string | undefined;

    setIsImportingBook(true);
    setImportMessage(t('libraryOfflineImportProgress'));

    let discoveryResult: Awaited<ReturnType<typeof window.electronAPI.discoverMetadata>> | null = null;

    try {
      const windowAPI = (window).electronAPI;
      const extractor = windowAPI?.extractOfflineMetadata || windowAPI?.discoverMetadata;
      if (extractor) {
        try {
          const discovery = await extractor({
            filePath: fullPath,
            filename: fileNameWithExt,
            offlineOnly: true,
          });
          if (discovery) {
            discoveryResult = discovery;
            if (discovery.title) discoveredTitle = discovery.title;
            if (discovery.authors && discovery.authors.length > 0) {
              discoveredAuthor = discovery.authors.join('، ');
            } else {
              const isArabic =
                discovery.language?.toLowerCase().startsWith('ar') ||
                discovery.language === 'العربية' ||
                /[\u0600-\u06FF]/.test(discoveredTitle) ||
                lang === 'ar';
              discoveredAuthor = isArabic ? 'غير معروف' : 'Unknown Author';
            }
            if (discovery.publisher) discoveredPublisher = discovery.publisher;
            if (discovery.publicationYear) discoveredYear = discovery.publicationYear;
            if (discovery.isbn) discoveredIsbn = discovery.isbn;
            if (discovery.coverUrl) discoveredCover = discovery.coverUrl;
            if (discovery.edition) discoveredEdition = discovery.edition;
            if (discovery.pagesCount) discoveredPagesCount = discovery.pagesCount;
            if (discovery.description) discoveredDescription = discovery.description;
            if (discovery.language) discoveredLanguage = discovery.language;
          }
        } catch (err) {
          console.warn('[LibraryGridView] Offline metadata extraction failed:', err);
        }
      }

      // Automatically extract cover from PDF or DOCX if not already discovered
      if (ext === 'PDF' || ext === 'DOCX') {
        try {
          if (windowAPI?.extractPdfCover) {
            const extRes = await windowAPI.extractPdfCover(fullPath, 1);
            if (extRes?.success && extRes.coverUrl) {
              discoveredCover = extRes.coverUrl;
            }
          }
          if (!discoveredCover) {
            const pdfCoverRes = await renderPdfPage(fullPath, 1);
            if (pdfCoverRes?.success && pdfCoverRes.coverUrl) {
              discoveredCover = pdfCoverRes.coverUrl;
            }
          }
        } catch (err) {
          console.warn('[LibraryGridView] Automatic PDF cover extraction error:', err);
        }
      }

      const formattedSize = fileSize ? `${(fileSize / (1024 * 1024)).toFixed(1)} MB` : '1.5 MB';

      const offlineProvenance: import('../../../shared/types/work').MetadataProvenance = {
        primaryProvider: discoveryResult?.provenance?.providerUsed || (discoveryResult?.provenance?.embeddedFound ? 'Embedded Container' : 'Local Filename Parser'),
        discoveredAt: new Date().toISOString(),
        method: discoveryResult?.provenance?.embeddedFound ? 'offline_embedded' : 'offline_filename',
        confidence: discoveryResult?.confidence || 0.85,
        fieldSources: {
          title: { source: discoveryResult?.provenance?.embeddedFound ? 'Container Metadata' : 'Filename Parser', status: 'extracted', value: discoveredTitle, confidence: 0.9 },
          author: { source: discoveryResult?.provenance?.embeddedFound ? 'Container Metadata' : 'Filename Parser', status: 'extracted', value: discoveredAuthor, confidence: 0.9 },
          isbn: { source: discoveredIsbn ? 'Container Stream' : 'none', status: discoveredIsbn ? 'verified' : 'fallback', value: discoveredIsbn, confidence: 1.0 },
          pagesCount: { source: discoveredPagesCount ? 'Page Counter Stream' : 'none', status: 'calculated', value: discoveredPagesCount, confidence: 1.0 },
          coverImage: { source: discoveredCover ? 'Raster Extraction Stream' : 'none', status: 'extracted', value: discoveredCover ? 'Extracted Cover' : undefined, confidence: 0.9 },
          publisher: { source: discoveredPublisher ? 'Container Metadata' : 'none', status: 'extracted', value: discoveredPublisher, confidence: 0.85 },
          publicationYear: { source: discoveredYear ? 'Container Metadata' : 'none', status: 'extracted', value: discoveredYear, confidence: 0.85 },
        },
        auditTrace: [
          `[Digital Ingestion] Processed local file: ${fileNameWithExt} (${formattedSize})`,
          discoveryResult?.provenance?.embeddedFound
            ? `[Extractor] Successfully extracted embedded ${ext} headers and metadata tags`
            : `[Extractor] Analyzed filename patterns and tokens`,
          discoveredPagesCount
            ? `[Page Counter] Detected ${discoveredPagesCount} pages`
            : `[Page Counter] Page count deferred or not available in headers`,
          discoveredCover
            ? `[Raster Cover Engine] Generated first-page raster thumbnail`
            : `[Raster Cover Engine] Cover image extraction deferred`,
        ],
        rawBibliographic: discoveryResult || { fileName: fileNameWithExt, path: fullPath, ext, size: formattedSize },
      };

      const newDigitalBook: BookItem = {
        id: `book-local-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        title: discoveredTitle,
        author: discoveredAuthor,
        publisher: discoveredPublisher,
        publicationYear: discoveredYear,
        isbn: discoveredIsbn,
        coverImage: discoveredCover,
        edition: discoveredEdition,
        pagesCount: discoveredPagesCount,
        abstract: discoveredDescription,
        digitalFormat: ext as BookItem['digitalFormat'],
        bookType: 'digital',
        readingStatus: 'reading',
        readingProgress: 0,
        filePath: fullPath,
        fileSize: formattedSize,
        language: discoveredLanguage,
        categories: ['ملفات رقمية محددة'],
        tags: [`#${ext}`],
        lendingHistory: [],
        metadataProvenance: offlineProvenance,
      };

      addBook(newDigitalBook);
      setSaveToast(t('bookAddedFromDrop', { title: newDigitalBook.title }));

      return newDigitalBook;
    } finally {
      setIsImportingBook(false);
    }
  };

  // Handle HTML fallback selection with Progressive Metadata Discovery
  const handleFileSelectFallback = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    const fullPath = await resolveDroppedFilePath(file);
    const importedBook = await importDigitalBookFromFile(fullPath, file.name, file.size);
    if (importedBook) {
      openBookForReading(importedBook);
    }
  };

  // Drag & Drop Handlers for Library View
  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    if (isImportWizardOpen) return;
    dragCounterRef.current += 1;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragActive(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current -= 1;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setIsDragActive(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragActive(false);

    if (isImportWizardOpen || isImportingBook || dropImporting.current) return;
    const files = Array.from(e.dataTransfer.files);
    if (!files || files.length === 0) return;

    dropImporting.current = true;
    setDropNotice(null);
    setSaveToast(null);
    setIsImportingBook(true);
    setImportMessage(t('singleDropImporting'));
    try {
      const paths: string[] = [];
      for (const file of files) paths.push(await resolveDroppedFilePath(file));
      const outcome = await routeBookDrop(paths, window.electronAPI);
      if (outcome.kind === 'media') {
        await refreshBooks();
        setDropNotice({ text: t('lectureDropAdded', { count: outcome.count }), error: false });
      } else if (outcome.kind === 'batch') {
        setDroppedImportPaths(outcome.paths);
        setIsImportWizardOpen(true);
      } else if (!outcome.result.success) {
        setDropNotice({ text: t('singleDropFailed'), error: true });
      } else if (outcome.result.skipped) {
        setDropNotice({ text: t('singleDropAlreadyImported'), error: false });
      } else {
        await refreshBooks();
        setDropNotice({ text: t('bookAddedFromDrop', { title: outcome.result.extractedMetadata?.title || outcome.result.fileName }), error: false });
      }
    } catch (error) {
      setDropNotice({ text: t(error instanceof Error && error.message.includes('unsupported-media') ? 'lectureUnsupportedDrop' : 'singleDropFailed'), error: true });
    } finally {
      dropImporting.current = false;
      setIsImportingBook(false);
    }
  };

  const bookMenu = (book: BookItem): MenuItemProps[] => {
    if (selectedBookIds.size > 1 && selectedBookIds.has(book.id)) {
      return [
        { id: 'bulk-category', label: t('ctxBulk') + ' · ' + t('bulkAssignCategory'), onClick: () => window.dispatchEvent(new CustomEvent('baglib:bulk-menu', { detail: 'category' })) },
        { id: 'bulk-series', label: t('seriesFromSelection'), onClick: () => setNewSeriesFrom(books.filter(item => selectedBookIds.has(item.id))) },
        { id: 'bulk-tags', label: t('ctxTags'), onClick: () => window.dispatchEvent(new CustomEvent('baglib:bulk-menu', { detail: 'tags' })) },
        { id: 'bulk-status', label: t('readingStatus'), onClick: () => window.dispatchEvent(new CustomEvent('baglib:bulk-menu', { detail: 'status' })) },
        { id: 'bulk-export', label: t('ctxExportBooks'), onClick: () => exportBooks(books.filter(item => selectedBookIds.has(item.id))) },
        { id: 'bulk-delete', label: t('delete'), danger: true, onClick: () => window.dispatchEvent(new CustomEvent('baglib:bulk-menu', { detail: 'delete' })) },
      ];
    }
    const actions = getCardActions(book, {
      onContinueLastPage: handleSafeOpenBook,
      onOpenDetails: item => { setDetailTab('info'); setDetailEditing(false); setSelectedBook(item); setIsNewBook(false); setIsDetailModalOpen(true); },
      onEditMetadata: item => { setDetailTab('info'); setDetailEditing(true); setSelectedBook(item); setIsNewBook(false); setIsDetailModalOpen(true); },
      onShowInFolder: async item => { if (item.filePath) await window.electronAPI.showItemInFolder(item.filePath); },
      onAddToSeries: item => {
        if (storedSeries.length > 0) setSeriesWorkBook(item);
        else setNewSeriesFrom([item]);
      },
      onOpenClassification: item => { setDetailTab('classification'); setDetailEditing(true); setSelectedBook(item); setIsNewBook(false); setIsDetailModalOpen(true); },
      onUpdateReadingStatus: updateBookReadingStatus,
      onMakeRevisionDeck: item => requestBookRevision({ mode: 'deck', workId: item.id }),
      onAddToAi: item => requestAssistant({ sources: [{ target: bookStudyTarget({ id: item.id, sourceId: item.sourceId }), label: item.title }] }),
      onExport: item => exportBooks([item]),
      onDelete: handleDeleteBook,
    }, t);
    const listItems = listMenuItems(bookListItem(book), personalListsAll, bookMembership[bookListRef(book.id)] ?? [], t);
    return composeBookMenu(actions, listItems, icon => createElement(CARD_ACTION_ICONS[icon] ?? Info, { size: 14 }));
  };
  const exportBooks = (items: BookItem[]) => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'baglib-books.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const handleLibraryEscape = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return;
    if (event.nativeEvent.isComposing) return;
    const searching = target.matches('[data-simple-search-input], [data-library-filter-search]');
    if (isTextEntry(target) && !searching) return;
    if (shortcutForEvent({ ...event, target: undefined }, 'library')?.id !== 'library-clear') return;
    if (searching && searchQuery) setSearchQuery('');
    else if (selectedBookIds.size > 0) handleClearSelection();
    else if (isAdvancedFiltersOpen) setIsAdvancedFiltersOpen(false);
    else if (searchQuery) setSearchQuery('');
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const handleBookNavigation = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const surface = target.closest<HTMLElement>('[data-library-book-card], [data-library-book-row]');
    if (!surface || target !== surface) return;
    const shortcut = shortcutForEvent(event, 'library');
    if (!shortcut?.id.startsWith('library-') || shortcut.id === 'library-clear') return;
    const surfaces = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-library-book-card], [data-library-book-row]'));
    const index = surfaces.indexOf(surface);
    if (shortcut.id === 'library-open') {
      event.preventDefault();
      if (paginatedEntries[index]) openLibraryEntry(paginatedEntries[index]);
      return;
    }
    const firstTop = surfaces[0]?.getBoundingClientRect().top;
    const columns = surfaces.filter(node => Math.abs(node.getBoundingClientRect().top - firstTop) < 2).length;
    const next = libraryNavigationIndex({ key: event.key, index, count: surfaces.length, columns, dir: lang === 'ar' ? 'rtl' : 'ltr' });
    if (next === null) return;
    event.preventDefault();
    surfaces[next].focus();
    surfaces[next].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  return (
    <div
      ref={libraryViewRef}
      data-library-view
      data-card-density={cardDensity}
      data-list-density={listDensity}
      onKeyDown={handleLibraryEscape}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className="flex-1 flex flex-col h-full bg-canvas overflow-hidden font-sans select-none relative"
    >
      {openedEntry && (
        <React.Suspense fallback={null}>
          <LibrarySeriesSheet key={openedEntry.id} entry={openedEntry} total={openedEntry.seriesId ? seriesTotals[openedEntry.seriesId] : undefined} series={storedSeries} books={books} startAdding={openedSeries?.adding}
            listControls={seriesControls(openedEntry)} onClose={() => openSeries(null)} onOpenBook={book => { openSeries(null); void handleSafeOpenBook(book); }}
            onStored={id => openSeries('lecture-series-' + id)} onRemoved={() => void removeSeries(openedEntry)} />
        </React.Suspense>
      )}
      {newSeriesFrom && (
        <React.Suspense fallback={null}>
          <NewSeriesDialog from={newSeriesFrom} books={books} series={storedSeries} onClose={() => setNewSeriesFrom(null)} onMade={id => { setNewSeriesFrom(null); handleClearSelection(); openSeries('lecture-series-' + id); }} />
        </React.Suspense>
      )}
      <LectureSeriesPicker
        workId={seriesWorkBook?.id ?? null}
        onClose={() => { setSeriesWorkBook(null); void refreshBooks(); }}
        onNewSeries={() => {
          const item = seriesWorkBook;
          setSeriesWorkBook(null);
          if (item) setNewSeriesFrom([item]);
        }}
      />
      {/* Drag & Drop Visual Overlay */}
      {isDragActive && (
        <div className="absolute inset-0 z-50 bg-canvas/85 backdrop-blur-md flex flex-col items-center justify-center p-8 border-2 border-dashed border-primary rounded-2xl animate-in fade-in duration-200 pointer-events-none">
          <div className="w-20 h-20 rounded-2xl bg-primary/10 border border-primary/30 flex items-center justify-center mb-4 text-primary-text shadow-xl shadow-primary/10">
            <BookOpen className="w-10 h-10 animate-bounce" />
          </div>
          <h3 className="text-xl font-bold font-display text-text mb-2 text-center">
            {t('dropBookHere')}
          </h3>
          <p className="text-sm text-text-muted mb-4 text-center max-w-md">
            {t('dropBookSubtitle')}
          </p>
          <div className="flex flex-wrap gap-2 justify-center">
            {['PDF', 'EPUB', 'MOBI', 'AZW3', 'TXT', 'HTML'].map((fmt) => (
              <span key={fmt} className="px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-surface border border-subtle text-primary-text shadow-sm">
                .{fmt.toLowerCase()}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Hidden Native Fallback File Input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileSelectFallback}
        accept=".pdf,.epub,.mobi,.azw3,.txt,.html,.djvu,.docx"
        className="hidden"
      />

      {/* Top Header & Actions: Auto-hiding Decluttered Library Header (KEY-310) */}
      <div
        data-library-controls
        onFocus={event => {
          if (isHeaderCollapsed) {
            headerFocusRef.current = event.target as HTMLElement;
            expandScrollHeader();
          }
        }}
        className="sticky top-0 z-20 border-b border-border/70 bg-surface/95 backdrop-blur-md shrink-0 transition-all duration-300 ease-in-out motion-reduce:transition-none"
      >
        {isHeaderCollapsed ? (
          /* SLIM STICKY BAR: Visible when scrolled down (Collection title + search field + essential tools) */
          <div
            data-library-sticky-header
            className="px-3 sm:px-6 py-2 flex items-center justify-between gap-3 min-w-0"
          >
            {/* Title & Volume Count */}
            <div
              className="flex items-center gap-2 min-w-0 shrink max-w-[35%] sm:max-w-xs cursor-pointer select-none"
              onClick={expandScrollHeader}
              title={collectionTitle}
            >
              <h2 className="font-display font-bold text-sm sm:text-base text-text truncate">
                {collectionTitle}
              </h2>
              <span className="hidden sm:inline-block text-[11px] px-1.5 py-0.5 rounded-full bg-canvas border border-border text-text-muted font-mono shrink-0">
                {bookCountLabel(filteredAndSortedBooks.length, lang, t)}
              </span>
            </div>

            {/* Compact Actions: Search, Sort, Grid/List, Advanced filters */}
            <div className="flex items-center gap-2 shrink-0 flex-1 justify-end max-w-xl">
              {/* Compact Search Field */}
              <div className="relative flex-1 min-w-[140px] max-w-xs">
                <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 size-3.5 text-text-muted pointer-events-none" aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => handleFilterChange({ searchQuery: e.target.value })}
                  placeholder={t('simpleSearchPlaceholder')}
                  aria-label={t('simpleSearchPlaceholder')}
                  data-simple-search-input
                  className="w-full bg-canvas border border-border rounded-lg ps-8 pe-7 py-1 text-xs text-text placeholder:text-text-muted outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => handleFilterChange({ searchQuery: '' })}
                    aria-label={t('searchClearQuery')}
                    className="absolute end-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-text-muted hover:text-text cursor-pointer"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              <LibrarySortSelect sort={sortState} onChange={handleSortChange} className="max-w-[11rem]" />

              {/* Grid / List View Toggle */}
              <div className="flex items-center bg-canvas border border-border rounded-lg p-0.5" data-view-mode-toggle>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('grid');
                    persistPreferences({ viewMode: 'grid' });
                  }}
                  title={t('viewGrid') || 'عرض الشبكة'}
                  className={`p-1 rounded transition-all cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-primary text-primary-contrast shadow-xs'
                      : 'text-text-muted hover:text-text'
                  }`}
                 aria-label={t('viewGrid')}>
                  <LayoutGrid className="size-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('list');
                    persistPreferences({ viewMode: 'list' });
                  }}
                  title={t('viewList') || 'عرض القائمة'}
                  className={`p-1 rounded transition-all cursor-pointer ${
                    viewMode === 'list'
                      ? 'bg-primary text-primary-contrast shadow-xs'
                      : 'text-text-muted hover:text-text'
                  }`}
                 aria-label={t('viewList')}>
                  <List className="size-3.5" aria-hidden="true" />
                </button>
              </div>

              {/* Advanced Filters Button */}
              <Button
                variant={isAdvancedFiltersOpen ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => {
                  if (typeof window !== 'undefined' && window.innerWidth < 768) {
                    setIsFilterSheetOpen(true);
                  } else {
                    setIsAdvancedFiltersOpen((prev) => !prev);
                  }
                }}
                icon={<SlidersHorizontal className="size-3 text-primary-text" />}
                data-advanced-filter-button
                title={t('advancedFiltersToggle')}
               aria-label={t('advancedFiltersToggle')}>
                <span className="hidden sm:inline">{t('advancedFiltersToggle')}</span>
                {advancedFilterCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold font-mono bg-accent text-accent-contrast">
                    {advancedFilterCount}
                  </span>
                )}
              </Button>
            </div>
          </div>
        ) : (
          /* FULL HEADER: One calm row per KEY-310 (Title + Count + Search + Sort + Grid/List + Advanced + ⋯ More) */
          <div className="px-3 sm:px-6 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-3 min-w-0 flex-wrap sm:flex-nowrap">
              {/* Title + Count (Reem Kufi font-display at moderate size) */}
              <div className="flex items-center gap-2 min-w-0 shrink max-w-[40%] sm:max-w-xs select-none" data-collection-header>
                <h2 className="font-display font-bold text-base sm:text-lg text-text truncate">
                  {collectionTitle}
                </h2>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-canvas border border-border text-text-muted font-mono shrink-0">
                  {bookCountLabel(filteredAndSortedBooks.length, lang, t)}
                </span>
              </div>

              {/* Action Controls: Search, Sort, View, Advanced Filters, More Menu */}
              <div className="flex items-center gap-2 shrink-0 flex-1 justify-end max-w-4xl flex-wrap sm:flex-nowrap [&_button]:whitespace-nowrap">
                {/* One Search Field at the Top of the Library (KEY-310) */}
                <div className="relative flex-1 min-w-[140px] max-w-xs">
                  <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 size-3.5 text-text-muted pointer-events-none" aria-hidden="true" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => handleFilterChange({ searchQuery: e.target.value })}
                    placeholder={t('simpleSearchPlaceholder')}
                    aria-label={t('simpleSearchPlaceholder')}
                    data-simple-search-input
                    className="w-full bg-canvas border border-border rounded-xl ps-8 pe-7 py-1.5 text-xs text-text placeholder:text-text-muted outline-none transition-all shadow-xs"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => handleFilterChange({ searchQuery: '' })}
                      aria-label={t('searchClearQuery')}
                      className="absolute end-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-text-muted hover:text-text cursor-pointer"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <LibrarySortSelect sort={sortState} onChange={handleSortChange} />

                {/* Grid / List View Toggle */}
                <div className="flex items-center bg-canvas border border-border rounded-xl p-0.5 shadow-xs" data-view-mode-toggle>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('grid');
                      persistPreferences({ viewMode: 'grid' });
                    }}
                    title={t('viewGrid') || 'عرض الشبكة'}
                    className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                      viewMode === 'grid'
                        ? 'bg-primary text-primary-contrast shadow-xs'
                        : 'text-text-muted hover:text-text'
                    }`}
                   aria-label={t('viewGrid')}>
                    <LayoutGrid className="size-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('list');
                      persistPreferences({ viewMode: 'list' });
                    }}
                    title={t('viewList') || 'عرض القائمة'}
                    className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                      viewMode === 'list'
                        ? 'bg-primary text-primary-contrast shadow-xs'
                        : 'text-text-muted hover:text-text'
                    }`}
                   aria-label={t('viewList')}>
                    <List className="size-3.5" aria-hidden="true" />
                  </button>
                </div>

                {/* Advanced Filters Button */}
                <Button
                  variant={isAdvancedFiltersOpen ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => {
                    if (typeof window !== 'undefined' && window.innerWidth < 768) {
                      setIsFilterSheetOpen(true);
                    } else {
                      setIsAdvancedFiltersOpen((prev) => !prev);
                    }
                  }}
                  icon={<SlidersHorizontal className="size-3.5 text-primary-text" />}
                  data-advanced-filter-button
                  title={t('advancedFiltersToggle')}
                 aria-label={t('advancedFiltersToggle')}>
                  <span className="hidden sm:inline">{t('advancedFiltersToggle')}</span>
                  {advancedFilterCount > 0 && (
                    <span className="ms-1 px-1.5 py-0.2 rounded-full text-[10px] font-bold font-mono bg-accent text-accent-contrast">
                      {advancedFilterCount}
                    </span>
                  )}
                </Button>

                <Button size="sm" data-library-add-books onClick={() => setIsImportWizardOpen(true)} icon={<Plus className="size-3.5" />}>{t('addBooks')}</Button>

                {/* ⋯ More Actions Menu */}
                <LibraryMoreMenu
                  onAddNewBook={handleAddNewBook}
                  onNewSeries={() => setNewSeriesFrom([])}
                  onImportFolder={async () => {
                    try {
                      const folder = await window.electronAPI?.openDirectoryDialog?.();
                      if (folder) {
                        setDroppedImportPaths([folder]);
                        setIsImportWizardOpen(true);
                      }
                    } catch (err) {
                      console.error('Failed to open directory dialog:', err);
                    }
                  }}
                  onOpenScanner={() => setIsScannerOpen(true)}
                  onOpenWebClipper={() => setIsWebClipperOpen(true)}
                  onOpenPdfTools={() => setIsStirlingHubOpen(true)}
                  onOpenStorageManager={() => setIsStorageModalOpen(true)}
                  onOpenAudit={() => setIsAuditModalOpen(true)}
                  onOpenTrash={() => setIsTrashModalOpen(true)}
                  onOpenStats={() => setIsStatsModalOpen(true)}
                  onOpenSecurity={() => setIsSecurityModalOpen(true)}
                  onOpenCloudSync={() => setIsCloudSyncModalOpen(true)}
                  onOpenOpds={() => setIsOpdsHubOpen(true)}
                  storageIssueCount={storageIssueCount}
                  trashCount={trashCount}
                  selectedBooksCount={selectedBookIds.size}
                />
              </div>
            </div>

            {/* Active Filter Chips Row (KEY-310: Chips under search with Clear all) */}
            {activeChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5" data-active-filter-chips>
                {activeChips.map((chip) => (
                  <Chip
                    key={chip.id}
                    label={chip.label}
                    selected
                    removable
                    onRemove={() => handleFilterChange(chip.onClear)}
                  />
                ))}
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="text-[11px] font-medium text-accent hover:underline cursor-pointer ms-1.5"
                  title={t('clearAllFilters')}
                 aria-label={t('clearAllFilters')}>
                  {t('clearAllFilters')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="px-3 sm:px-6 [&:not(:empty)]:border-b border-border [&:not(:empty)]:py-2" data-library-shelf-row>
        <LibraryShelves books={books} filters={filterState} sort={sortState} onClear={resetAllFilters}
          onApply={shelf => { handleFilterChange(shelfState(shelf.filters)); if (shelf.sort) handleSortChange(shelf.sort); }} />
      </div>

      {/* Main Workspace Layout: Filter Rail + Main Content Area */}
      <div className="flex-1 flex overflow-hidden">
        {/* Desktop Side Filter Rail (shown when isAdvancedFiltersOpen on desktop) */}
        {books.length > 0 && isAdvancedFiltersOpen && (
          <div data-library-filters-pane className="hidden md:block w-64 lg:w-72 shrink-0 border-e border-border/70 bg-surface/30 p-4 overflow-y-auto overscroll-contain animate-in fade-in duration-200">
            <LibraryFilterRail
              filterState={filterState}
              onFilterChange={handleFilterChange}
              onClearFilters={resetAllFilters}
              allCategories={allCategories}
              books={books}
              availableLocations={availableLocations}
              sortState={sortState}
              onSortChange={handleSortChange}
              cardDensity={cardDensity}
              onCardDensityChange={(d) => {
                setCardDensity(d);
                persistPreferences({ cardDensity: d });
              }}
              listDensity={listDensity}
              onListDensityChange={(d) => {
                setListDensity(d);
                persistPreferences({ listDensity: d });
              }}
              viewMode={viewMode}
              visibleColumns={visibleColumns}
              onToggleColumn={(col) => {
                setVisibleColumns((prev) => {
                  const next = prev.includes(col) ? prev.filter((k) => k !== col) : [...prev, col];
                  persistPreferences({ visibleColumns: next });
                  return next;
                });
              }}
              onResetColumns={() => {
                const defaults: ListColumnKey[] = ['cover', 'title', 'category', 'format', 'location', 'status', 'actions'];
                setVisibleColumns(defaults);
                persistPreferences({ visibleColumns: defaults });
              }}
            />
          </div>
        )}

        {/* Mobile 480px Filter Sheet */}
        <Sheet
          open={isFilterSheetOpen}
          onClose={() => setIsFilterSheetOpen(false)}
          title={t('advancedFiltersToggle')}
          side="start"
        >
          <LibraryFilterRail
            filterState={filterState}
            onFilterChange={handleFilterChange}
            onClearFilters={resetAllFilters}
            allCategories={allCategories}
            books={books}
            availableLocations={availableLocations}
            sortState={sortState}
            onSortChange={handleSortChange}
            isSheet
            onCloseSheet={() => setIsFilterSheetOpen(false)}
            cardDensity={cardDensity}
            onCardDensityChange={(d) => {
              setCardDensity(d);
              persistPreferences({ cardDensity: d });
            }}
            listDensity={listDensity}
            onListDensityChange={(d) => {
              setListDensity(d);
              persistPreferences({ listDensity: d });
            }}
            viewMode={viewMode}
            visibleColumns={visibleColumns}
            onToggleColumn={(col) => {
              setVisibleColumns((prev) => {
                const next = prev.includes(col) ? prev.filter((k) => k !== col) : [...prev, col];
                persistPreferences({ visibleColumns: next });
                return next;
              });
            }}
            onResetColumns={() => {
              const defaults: ListColumnKey[] = ['cover', 'title', 'category', 'format', 'location', 'status', 'actions'];
              setVisibleColumns(defaults);
              persistPreferences({ visibleColumns: defaults });
            }}
          />
        </Sheet>

        {/* Main Books Display: Empty States, Featured Card, Grid View, or List View */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6"
          data-library-scroll-container
          onKeyDown={handleBookNavigation}
        >
          <ListFilterBar kind="book" lists={personalListsAll} filter={bookListFilter} />
          {/* Featured Card (Shown on page 1 in Grid mode when not actively searching) */}
          {/* The featured card only shows a book the active filters include (KEY-309: it showed above an empty result). */}
          {!grouped && featuredBook && !filterState.searchQuery && currentPage === 1 && viewMode === 'grid' && featuredVisible && !libraryEntries.some(entry => entry.series?.items.some(item => item.id === featuredBook.id)) && (
            <ContextMenu onOpenMenu={() => bookMenu(featuredBook)}><FeaturedBookCard
              book={featuredBook}
              onOpenBook={handleSafeOpenBook}
              onOpenDetails={(b) => {
                setDetailTab('info');
                setDetailEditing(false);
                setSelectedBook(b);
                setIsNewBook(false);
                setIsDetailModalOpen(true);
              }}
            /></ContextMenu>
          )}

          {booksLoading ? (
            <div role="status" aria-label={t('loading')} className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map(id => <Skeleton key={id} className="h-64" />)}
            </div>
          ) : booksError ? (
            <EmptyState title={t('feedbackDatabaseUnavailable')} action={<Button onClick={() => void refreshBooks()}>{t('lookupRetry')}</Button>} />
          ) : books.length === 0 && !storedSeries.length ? (
            <div data-library-empty className="mx-auto w-fit"><EmptyState title={t('emptyLibraryDesc')} icon={<FolderOpen className="size-6" />}
              action={<div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => setIsImportWizardOpen(true)}>{t('addBooks')}</Button>
                <Button variant="secondary" data-library-first-book onClick={() => window.dispatchEvent(new Event('baglib:replay-tour'))}>{t('welcomeStart')}</Button>
              </div>} /></div>
          ) : filteredAndSortedBooks.length > 0 || libraryEntries.length > 0 ? (
            viewMode === 'grid' ? (
            /* STATE B1: Books matching filter — CALM CARDS (KEY-310) */
            <div className="space-y-4">
              {groupsButton}
              {paged.groups.map(group => <section key={group.key} data-library-group={grouped ? group.key : undefined} className="space-y-2">
              {grouped && groupHeading(group)}
              {group.open && <div
                className={
                  cardDensity === 'compact'
                    ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-3'
                    : cardDensity === 'spacious'
                    ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5'
                    : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4'
                }
              >
                {group.entries.map(({book, series}) => series ? seriesCard(series, series.id) : (
                  <LibraryBookCard
                    key={book.id}
                    book={book}
                    onOpenMenu={() => bookMenu(book)}
                    listControls={<ListItemControls item={bookListItem(book)} heldBy={bookMembership[bookListRef(book.id)] ?? []} lists={personalListsAll} onFilter={bookListFilter.only} />}
                    isSelected={selectedBookIds.has(book.id)}
                    onToggleSelect={handleToggleSelectBook}
                    onOpenBook={handleSafeOpenBook}
                    onOpenDetails={(b) => {
                      setDetailTab('info');
                      setDetailEditing(false);
                      setSelectedBook(b);
                      setIsNewBook(false);
                      setIsDetailModalOpen(true);
                    }}
                    onUpdateReadingStatus={(bookId, status) => {
                      void updateBookReadingStatus(bookId, status);
                    }}
                    onLend={(b) => {
                      setQuickLendBook(b);
                    }}
                    onDelete={(bookId) => {
                      void handleDeleteBook(bookId);
                    }}
                    cardDensity={cardDensity}
                  />
                ))}
              </div>}
              </section>)}

              {/* Pagination Bar for Grid View (Story 9: 9.2) */}
              <PaginationBar
                currentPage={safeCurrentPage}
                totalPages={totalPages}
                totalCount={totalCount}
                pageSize={pageSize}
                pageSizeOptions={[12, 24, 48, 96]}
                onPageChange={(p) => {
                  setCurrentPage(p);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onPageSizeChange={(sz) => {
                  setPageSize(sz);
                  setCurrentPage(1);
                  persistPreferences({ pageSize: sz });
                }}
              />
            </div>
          ) : (
            /* STATE B2: Books matching filter — ENHANCED LIST VIEW (Story 9: 9.5) */
            <div className="space-y-4">
              {groupsButton}
              <div className="bg-surface border border-subtle rounded-2xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-subtle bg-canvas/60 text-muted font-bold text-[11px]">
                        {/* Checkbox column */}
                        <th className="w-10 py-3 px-3 text-start">
                          <input
                            type="checkbox"
                            checked={isAllPageSelected}
                            onChange={handleToggleSelectAllOnPage}
                            className="w-3.5 h-3.5 accent-primary rounded cursor-pointer"
                            aria-label={isAllPageSelected ? t('batchDeselectAll') : t('batchSelectAllPage')}
                            title={isAllPageSelected ? t('batchDeselectAll') : t('batchSelectAllPage')}
                          />
                        </th>

                        {/* Optional Cover Column */}
                        {visibleColumns.includes('cover') && (
                          <th className="w-12 py-3 px-2 text-start">{t('columnCover')}</th>
                        )}

                        {/* Title Column (Mandatory, Sortable) */}
                        <th
                          onClick={() => handleHeaderSort('title')}
                          className="py-3 px-4 text-start cursor-pointer hover:bg-canvas transition-colors select-none group"
                          title={t('librarySortByColumn', { column: t('colCoverTitle') })}
                        >
                          <div className="flex items-center gap-1.5">
                            <span>{t('colCoverTitle') || 'الكتاب والمؤلف'}</span>
                            {renderSortIcon('title')}
                          </div>
                        </th>

                        {/* Category Column */}
                        {visibleColumns.includes('category') && (
                          <th
                            onClick={() => handleHeaderSort('category')}
                            className="py-3 px-4 text-start hidden sm:table-cell cursor-pointer hover:bg-canvas transition-colors select-none group"
                            title={t('librarySortByColumn', { column: t('colCategory') })}
                          >
                            <div className="flex items-center gap-1.5">
                              <span>{t('colCategory') || 'التصنيف'}</span>
                              {renderSortIcon('category')}
                            </div>
                          </th>
                        )}

                        {/* Format Column */}
                        {visibleColumns.includes('format') && (
                          <th
                            onClick={() => handleHeaderSort('format')}
                            className="py-3 px-4 text-start hidden md:table-cell cursor-pointer hover:bg-canvas transition-colors select-none group"
                            title={t('librarySortByColumn', { column: t('colFormat') })}
                          >
                            <div className="flex items-center gap-1.5">
                              <span>{t('colFormat') || 'الصيغة والنوع'}</span>
                              {renderSortIcon('format')}
                            </div>
                          </th>
                        )}

                        {/* Status Column */}
                        {visibleColumns.includes('status') && (
                          <th
                            onClick={() => handleHeaderSort('status')}
                            className="py-3 px-4 text-start max-sm:hidden cursor-pointer hover:bg-canvas transition-colors select-none group"
                            title={t('librarySortByColumn', { column: t('colStatus') })}
                          >
                            <div className="flex items-center gap-1.5">
                              <span>{t('colStatus') || 'حالة القراءة'}</span>
                              {renderSortIcon('status')}
                            </div>
                          </th>
                        )}

                        {/* Location Column */}
                        {visibleColumns.includes('location') && (
                          <th
                            onClick={() => handleHeaderSort('location')}
                            className="py-3 px-4 text-start hidden lg:table-cell cursor-pointer hover:bg-canvas transition-colors select-none group"
                            title={t('librarySortByColumn', { column: t('colLocation') })}
                          >
                            <div className="flex items-center gap-1.5">
                              <span>{t('colLocation') || 'الرف / المسار'}</span>
                              {renderSortIcon('location')}
                            </div>
                          </th>
                        )}

                        {/* Publication Year Column */}
                        {visibleColumns.includes('year') && (
                          <th
                            onClick={() => handleHeaderSort('year')}
                            className="py-3 px-4 text-start max-sm:hidden cursor-pointer hover:bg-canvas transition-colors select-none group"
                            title={t('librarySortByColumn', { column: t('columnYear') })}
                          >
                            <div className="flex items-center gap-1.5">
                              <span>{t('columnYear')}</span>
                              {renderSortIcon('year')}
                            </div>
                          </th>
                        )}

                        {/* Publisher Column */}
                        {visibleColumns.includes('publisher') && (
                          <th className="py-3 px-4 text-start max-sm:hidden">{t('columnPublisher')}</th>
                        )}

                        {/* ISBN Column */}
                        {visibleColumns.includes('isbn') && (
                          <th className="py-3 px-4 text-start max-sm:hidden font-mono text-[10px]">{t('columnIsbn')}</th>
                        )}

                        {/* Tags Column */}
                        {visibleColumns.includes('tags') && (
                          <th className="py-3 px-4 text-start max-sm:hidden">{t('columnTags')}</th>
                        )}

                        {/* Actions Column */}
                        {visibleColumns.includes('actions') && (
                          <th className="py-3 px-4 text-end">{t('colActions') || 'الإجراءات'}</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-subtle/60">
                      {paged.groups.map(group => <React.Fragment key={group.key}>
                      {grouped && <tr data-library-group={group.key}><td colSpan={visibleColumns.length + 2} className="bg-canvas/40 px-2">{groupHeading(group)}</td></tr>}
                      {group.entries.map(({book, series}, idx) => {
                        if (series) return (
                          <tr
                            key={series.id}
                            data-library-series-row
                            data-library-book-row
                            tabIndex={0}
                            aria-label={series.title}
                            onKeyDown={event => {
                              if (event.key === 'Enter' && event.target === event.currentTarget) {
                                event.preventDefault();
                                openSeries(series.id);
                              }
                            }}
                          >
                            <td colSpan={visibleColumns.length + 1} className={listDensity === 'compact' ? 'p-1.5' : 'p-3'}>
                              {seriesCard(series, series.id, true)}
                            </td>
                          </tr>
                        );
                        const readingStatus = book.readingStatus || 'unread';
                        const isSelected = selectedBookIds.has(book.id);
                        const cellPad = `${listDensity === 'compact' ? 'py-1.5 px-3' : 'py-3 px-4'} max-sm:px-2`;
                        // Phones show the reading state under the author instead of in its own column.
                        const statusControl = (
                          <div className="space-y-1 max-w-[140px]">
                            <select
                              value={readingStatus}
                              onChange={(e) => updateBookReadingStatus(book.id, e.target.value as NonNullable<BookItem['readingStatus']>)}
                              className={`text-[10px] font-bold rounded-full px-2 py-0.5 border cursor-pointer outline-none transition-all ${
                                readingStatus === 'completed'
                                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                  : readingStatus === 'reading'
                                  ? 'bg-primary/10 text-primary-text border-primary/30'
                                  : 'bg-canvas text-muted border-subtle'
                              }`}
                            >
                              <option value="unread">{t('statusUnread') || 'لم يُقرأ'}</option>
                              <option value="reading">{t('statusReading') || 'قيد القراءة'}</option>
                              <option value="completed">{t('statusCompleted') || 'مكتمل'}</option>
                            </select>
                            {readingStatus === 'reading' && typeof book.readingProgress === 'number' && (
                              <div className="w-full bg-canvas rounded-full h-1 overflow-hidden border border-subtle" role="progressbar" aria-label={book.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, book.readingProgress))}>
                                <div
                                  className="bg-primary h-full rounded-full transition-all duration-300"
                                  style={{ width: `${Math.min(100, Math.max(0, book.readingProgress))}%` }}
                                />
                              </div>
                            )}
                          </div>
                        );

                        return (
                          <ContextMenu as="tr" onOpenMenu={()=>bookMenu(book)}
                            data-library-book-row
                            aria-label={book.title}
                            key={`${book.id || 'book'}-${idx}`}
                            className={`transition-colors group focus-visible:bg-primary/15 [&:focus-visible>td]:shadow-[inset_0_2px_0_var(--color-focus),inset_0_-2px_0_var(--color-focus)] ${
                              isSelected ? 'bg-primary/5' : 'hover:bg-canvas/40'
                            }`}
                          >
                            {/* Checkbox cell */}
                            <td className="w-10 px-3 py-2 text-start">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => {}}
                                onClick={(event) => handleToggleSelectBook(book.id, event)}
                                aria-checked={isSelected}
                                aria-label={t(isSelected ? 'deselectBook' : 'selectBook', { title: book.title })}
                                className="w-3.5 h-3.5 accent-primary rounded cursor-pointer"
                              />
                            </td>

                            {/* Cover Cell */}
                            {visibleColumns.includes('cover') && (
                              <td className="w-12 py-2 px-2">
                                <div className={listDensity === 'compact' ? 'w-8' : 'w-10'}>
                                  <LibraryBookCover url={book.coverImage} title={book.title} />
                                </div>
                              </td>
                            )}

                            {/* Title & Author (phones: a narrower cell so long titles truncate instead of scrolling) */}
                            <td className={`${cellPad} max-sm:max-w-[10rem]`} data-library-row-title>
                              <div className="min-w-0">
                                <div
                                  onClick={() => handleSafeOpenBook(book)}
                                  className="font-display font-bold text-text hover:text-primary-text cursor-pointer truncate text-sm"
                                  title={book.title}
                                >
                                  <bdi>{book.title}</bdi>
                                </div>
                                <BookVolumeBadge book={book} t={t} />
                                <div className="text-text-muted text-[11px] truncate font-serif"><bdi>{book.author}</bdi></div>
                                {visibleColumns.includes('status') && <div className="sm:hidden mt-1" data-library-row-status>{statusControl}</div>}
                              </div>
                            </td>

                            {/* Category */}
                            {visibleColumns.includes('category') && (
                              <td className={`${cellPad} hidden sm:table-cell`}>
                                <div className="space-y-1">
                                  {book.primaryCategory && (
                                    <span className="inline-block text-[10px] px-2 py-0.5 rounded-full bg-canvas border border-subtle text-text-muted">
                                      {lang === 'ar' ? book.primaryCategory.nameAr : book.primaryCategory.nameEn}
                                    </span>
                                  )}
                                </div>
                              </td>
                            )}

                            {/* Format & Type */}
                            {visibleColumns.includes('format') && (
                              <td className={`${cellPad} hidden md:table-cell`}>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {(() => {
                                    const type = getBookSourceBadgeType(book);
                                    if (type === 'wishlist') {
                                      return (
                                        <Badge variant="outline" className="text-[10px] px-2 py-0.5">
                                          {t('badgeWishlist')}
                                        </Badge>
                                      );
                                    }
                                    if (type === 'physical') {
                                      return (
                                        <Badge variant="default" className="text-[10px] px-2 py-0.5">
                                          {t('badgePhysical')}
                                        </Badge>
                                      );
                                    }
                                    return (
                                      <Badge variant="primary" className="text-[10px] px-2 py-0.5">
                                        {t('badgeDigital')}
                                      </Badge>
                                    );
                                  })()}
                                  {book.digitalFormat && (
                                    <span className="font-mono text-text-muted text-[10px]">
                                      {book.digitalFormat}
                                    </span>
                                  )}
                                </div>
                              </td>
                            )}

                            {/* Reading Status Selector & Progress */}
                            {visibleColumns.includes('status') && (
                              <td className={`${cellPad} max-sm:hidden`}>
                                {statusControl}
                              </td>
                            )}

                            {/* Location / Shelf */}
                            {visibleColumns.includes('location') && (
                              <td className={`${cellPad} hidden lg:table-cell text-muted text-[11px]`}>
                                {book.room || book.shelf ? (
                                  <div
                                    className="flex items-center gap-1 font-mono text-[10px]"
                                    title={[book.room, book.bookcase, book.shelf, book.shelfSection].filter(Boolean).join(' › ')}
                                  >
                                    <MapPin className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                    <span className="truncate max-w-[140px]">
                                      {[book.room, book.shelf].filter(Boolean).join(' › ')}
                                    </span>
                                  </div>
                                ) : book.filePath ? (
                                  <div className="flex items-center gap-1">
                                    <FileText className="w-3.5 h-3.5 text-primary-text shrink-0" />
                                    <span className="truncate max-w-[140px] font-mono text-[10px]">{book.fileSize || t('badgeDigital')}</span>
                                  </div>
                                ) : (
                                  <span>—</span>
                                )}
                              </td>
                            )}

                            {/* Year */}
                            {visibleColumns.includes('year') && (
                              <td className={`${cellPad} max-sm:hidden text-muted text-[11px]`}>
                                {book.publicationYear || '—'}
                              </td>
                            )}

                            {/* Publisher */}
                            {visibleColumns.includes('publisher') && (
                              <td className={`${cellPad} max-sm:hidden text-muted text-[11px] truncate max-w-[120px]`}>
                                {book.publisher || '—'}
                              </td>
                            )}

                            {/* ISBN */}
                            {visibleColumns.includes('isbn') && (
                              <td className={`${cellPad} max-sm:hidden text-muted font-mono text-[10px] truncate max-w-[110px]`}>
                                {book.isbn || '—'}
                              </td>
                            )}

                            {/* Tags */}
                            {visibleColumns.includes('tags') && (
                              <td className={`${cellPad} max-sm:hidden text-[10px]`}>
                                <div className="flex flex-wrap gap-1 max-w-[150px]">
                                  {book.tags.slice(0, 2).map((tg, tIdx) => (
                                    <span key={`${tg}-${tIdx}`} className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 font-mono">
                                      {tg}
                                    </span>
                                  ))}
                                </div>
                              </td>
                            )}

                            {/* Actions */}
                            {visibleColumns.includes('actions') && (
                              <td className={`${cellPad} text-end`}>
                                <div className="flex items-center justify-end gap-1.5">
                                  {(() => {
                                    const activeLoan = (book.lendingHistory || []).find((l) => !l.isReturned);
                                    if (activeLoan) {
                                      return (
                                        <button
                                          type="button"
                                          onClick={() => setQuickReturnBook(book)}
                                          title={t('returnBookBtn')}
                                          className="max-sm:hidden px-2 py-1 rounded-xl bg-evergreen-500/15 text-evergreen-600 dark:text-evergreen-400 text-[10px] font-bold hover:bg-evergreen-500/25 transition-colors cursor-pointer"
                                         aria-label={t('returnBookBtn')}>
                                          {t('returnBookBtn')}
                                        </button>
                                      );
                                    } else if (book.bookType === 'physical' || book.shelf || book.room) {
                                      return (
                                        <button
                                          type="button"
                                          onClick={() => setQuickLendBook(book)}
                                          title={t('lendBookBtn')}
                                          className="max-sm:hidden px-2 py-1 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] font-bold hover:bg-amber-500/20 transition-colors cursor-pointer"
                                         aria-label={t('lendBookBtn')}>
                                          {t('lendBookBtn')}
                                        </button>
                                      );
                                    }
                                    return null;
                                  })()}

                                  <button
                                    onClick={() => handleSafeOpenBook(book)}
                                    title={t('readBook')}
                                    className="px-2.5 py-1 rounded-xl bg-primary text-primary-contrast font-bold text-xs hover:opacity-90 transition-all flex items-center gap-1 cursor-pointer"
                                   aria-label={t('readBook')}>
                                    <BookOpen className="w-3.5 h-3.5" />
                                    <span className="max-sm:hidden">{t('readBook')}</span>
                                  </button>

                                  <Menu portal items={[]} onOpenMenu={() => bookMenu(book)} trigger={properties => <button {...properties} type="button" data-row-menu-button aria-label={t('ribbonMoreActions')} title={t('ribbonMoreActions')} className="rounded-lg border border-border bg-surface px-2 py-1 text-primary-text">⋯</button>} />
                                </div>
                              </td>
                            )}
                          </ContextMenu>
                        );
                      })}
                      </React.Fragment>)}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Pagination Bar for List View (Story 9: 9.2) */}
              <PaginationBar
                currentPage={safeCurrentPage}
                totalPages={totalPages}
                totalCount={totalCount}
                pageSize={pageSize}
                pageSizeOptions={[25, 50, 100]}
                onPageChange={(p) => {
                  setCurrentPage(p);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onPageSizeChange={(sz) => {
                  setPageSize(sz);
                  setCurrentPage(1);
                  persistPreferences({ pageSize: sz });
                }}
              />
            </div>
          )
        ) : (
          /* STATE C: Books exist in library, but active filters returned 0 matches */
          <div className="h-full flex flex-col items-center justify-center text-center p-12 space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-canvas border border-subtle flex items-center justify-center text-muted">
              <Search className="w-8 h-8 opacity-40" />
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-base text-main font-display">{t('emptySearchTitle')}</h3>
              <p className="text-xs text-muted">{t('emptySearchDesc')}</p>
            </div>
            {selectedTopics.length > 0 && unclassifiedBooks.length > 0 && (
              <div className="space-y-2 max-w-sm" data-library-topic-hint>
                <p className="text-xs text-main leading-relaxed">{t(`libraryTopicEmptyHint_${new Intl.PluralRules(lang).select(unclassifiedBooks.length)}` as TranslationKey, { count: formatLocalizedNumber(unclassifiedBooks.length, lang) })}</p>
                <button
                  type="button"
                  data-library-select-unclassified
                  onClick={() => { resetAllFilters(); setSelectedBookIds(new Set(unclassifiedBooks.map(book => book.id))); }}
                  className="px-4 py-2 rounded-xl bg-primary text-primary-contrast font-bold text-xs hover:opacity-90 transition-all cursor-pointer"
                >
                  {t('librarySelectUnclassified')}
                </button>
              </div>
            )}
            <button
              onClick={resetAllFilters}
              className="px-4 py-2 rounded-xl bg-primary/10 border border-primary/20 text-primary-text font-bold text-xs hover:bg-primary/20 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('clearAllFilters')}</span>
            </button>
          </div>
        )}
      </div>
    </div>

      {/* Floating Bulk Actions Toolbar (Story 9: 9.6) */}
      <BulkActionsToolbar
        selectedBookIds={Array.from(selectedBookIds)}
        selectedBooks={books.filter((b) => selectedBookIds.has(b.id))}
        allCategories={allCategories}
        onClearSelection={handleClearSelection}
        onOpenAudit={() => setIsAuditModalOpen(true)}
        onMakeSeries={() => setNewSeriesFrom(books.filter(item => selectedBookIds.has(item.id)))}
        onOperationComplete={(msg) => {
          setSaveToast(msg);

          refreshBooks();
        }}
        onUndoToast={(toast) => {
          setUndoToast({
            id: toast.message,
            message: toast.message,
            onUndo: async () => {
              await toast.onUndo();
              void refreshTrashCount();
              setSaveToast(t('booksRestored'));

            },
          });
        }}
      />

      {/* Book Detail & Edit Modal */}
      {isDetailModalOpen && (
        <React.Suspense fallback={null}>
          <BookDetailModal
            initialTab={detailTab}
            initialEditing={detailEditing}
            book={selectedBook}
            isOpen={isDetailModalOpen}
            isNew={isNewBook}
            allCategories={allCategories}
            onClose={() => {
              setIsDetailModalOpen(false);
              setIsNewBook(false);
              setDetailEditing(false);
              setDetailTab('info');
            }}
            onSave={handleSaveBook}
            onDelete={handleDeleteBook}
            onOpenVolume={(volume, create) => { setSelectedBook(volume); setIsNewBook(create); }}
          />
        </React.Suspense>
      )}

      {/* Trash Bin Modal (KEY-45) */}
      {isTrashModalOpen && (
        <React.Suspense fallback={null}>
          <TrashBinModal
            isOpen={isTrashModalOpen}
            onClose={() => {
              setIsTrashModalOpen(false);
              void refreshTrashCount();
            }}
            onRestored={() => {
              void refreshBooks();
              void refreshTrashCount();
            }}
          />
        </React.Suspense>
      )}

      {/* Storage Cleaner Modal */}
      {isStorageModalOpen && (
        <React.Suspense fallback={null}>
          <StorageManagerModal
            isOpen={isStorageModalOpen}
            onClose={() => setIsStorageModalOpen(false)}
            books={books}
            onRemoveDuplicate={deleteBook}
          />
        </React.Suspense>
      )}

      {/* Cloud Backup Modal (KEY-147) */}
      {isCloudSyncModalOpen && (
        <React.Suspense fallback={null}>
          <CloudSyncModal
            isOpen={isCloudSyncModalOpen}
            onClose={() => setIsCloudSyncModalOpen(false)}
          />
        </React.Suspense>
      )}

      {/* OPDS Hub & Wireless Feed Server Modal (KEY-148) */}
      {isOpdsHubOpen && (
        <React.Suspense fallback={null}>
          <OPDSHubModal
            isOpen={isOpdsHubOpen}
            onClose={() => setIsOpdsHubOpen(false)}
            onBookImported={() => refreshBooks()}
          />
        </React.Suspense>
      )}

      {/* Web Clipper & Serialized Novel Ingestion Modal (KEY-148) */}
      {isWebClipperOpen && (
        <React.Suspense fallback={null}>
          <WebClipperModal
            isOpen={isWebClipperOpen}
            onClose={() => setIsWebClipperOpen(false)}
            onBookClipped={() => refreshBooks()}
          />
        </React.Suspense>
      )}

      {/* Physical library scanner (KEY-626..KEY-633) */}
      {isScannerOpen && (
        <React.Suspense fallback={null}>
          <BookScannerModal isOpen={isScannerOpen} onClose={() => setIsScannerOpen(false)} onLibraryChanged={() => refreshBooks()} />
        </React.Suspense>
      )}

      {/* Reading Statistics Dashboard Modal (KEY-149) */}
      {isStatsModalOpen && (
        <React.Suspense fallback={null}>
          <ReadingStatisticsModal
            isOpen={isStatsModalOpen}
            onClose={() => setIsStatsModalOpen(false)}
            lang={lang}
          />
        </React.Suspense>
      )}

      {/* App Lock & Security Settings Modal (KEY-149) */}
      {isSecurityModalOpen && (
        <React.Suspense fallback={null}>
          <AppLockModal
            isOpen={isSecurityModalOpen}
            isLockScreen={false}
            onClose={() => setIsSecurityModalOpen(false)}
            lang={lang}
          />
        </React.Suspense>
      )}

      {/* Quick Lend Book Modal (Story 8) */}
      {!!quickLendBook && (
        <React.Suspense fallback={null}>
          <LendBookModal
            isOpen={!!quickLendBook}
            book={quickLendBook}
            onClose={() => setQuickLendBook(null)}
            onSuccess={() => {
              setSaveToast(t('lendSuccess'));

              refreshBooks();
            }}
          />
        </React.Suspense>
      )}

      {/* Quick Return Book Modal (Story 8) */}
      {!!quickReturnBook && (
        <React.Suspense fallback={null}>
          <ReturnBookModal
            isOpen={!!quickReturnBook}
            book={quickReturnBook}
            onClose={() => setQuickReturnBook(null)}
            onSuccess={() => {
              setSaveToast(t('returnSuccess'));

              refreshBooks();
            }}
          />
        </React.Suspense>
      )}

      {/* Library Metadata Audit & Refresh Modal */}
      {isAuditModalOpen && (
        <React.Suspense fallback={null}>
          <MetadataAuditModal
            isOpen={isAuditModalOpen}
            onClose={() => {
              setIsAuditModalOpen(false);
              refreshBooks();
            }}
            booksToAudit={booksToAudit}
            onUpdateBook={async (b) => {
              await updateBook(b);
            }}
            allCategories={allCategories}
          />
        </React.Suspense>
      )}

      {/* Standalone Stirling-PDF Tools & Processor Hub Modal */}
      {isStirlingHubOpen && (
        <React.Suspense fallback={null}>
          <StirlingToolsHub
            onClose={() => {
              setIsStirlingHubOpen(false);
              void refreshBooks();
            }}
            onOpenInWorkstation={(filePath) => {
              setIsStirlingHubOpen(false);
              bookToOpen.current = filePath;
              void refreshBooks();
            }}
          />
        </React.Suspense>
      )}

      {/* Book Import & Discovery Progress Floating Pill */}
      {isImportingBook && (
        <div className="fixed bottom-6 end-6 z-50 bg-surface/95 dark:bg-canvas/95 border border-primary/40 text-text px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-3 text-xs font-bold backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 duration-200">
          <RefreshCw className="w-4 h-4 text-primary-text animate-spin shrink-0" />
          <span>{importMessage}</span>
        </div>
      )}

      {/* Save Success Toast */}

    </div>
  );
};
