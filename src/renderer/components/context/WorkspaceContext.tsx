'use client';

import { editorLeaveGuard } from '../research/editor-leave';
import { registerCloseGuard } from '../../utils/close-guard';
import { MediaCoverBackfill } from '../library/MediaCoverBackfill';
import { ToastProvider } from '../ui/Toast';
import { isLectureFormat } from '../../../shared/lectures';
import { openLecture } from '../../utils/lecture-navigation';
import { openQuickNoteModal } from '../../utils/study-navigation';
import { parseBookTarget } from '../../../shared/study-notes';
import { matchesShortcut } from '../actions/shortcuts';
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { BookItem } from '../../types/library';
import type { TranslationKey } from '../../translations';
import {
  detectInitialLocale,
  isLocaleLoaded,
  loadLocale,
  subscribeLocaleLoaded,
  translateLoaded,
} from '../../locales/loader';
import { openSettingsWindow } from '../../utils/settings-navigation';
import { removeTempSelectionOverlay, clearActiveSelectionHighlight } from '../../libs/reader/highlight-manager';
import {
  activeTab as getActiveTab,
  currentLocation,
  DEFAULT_WORKSPACE_PREFS,
  findTab,
  homeLocation,
  isClosedGroupEntry,
  mergeRestoredTabs,
  newTab,
  parseClosed,
  parsePrefs,
  parseTabs,
  pushClosed,
  sanitizeSnapshot,
  serializeTabs,
  startupTabs,
  tabsReducer,
  WORKSPACE_CLOSED_SETTING,
  WORKSPACE_PREFS_SETTING,
  WORKSPACE_TABS_SETTING,
  type ClosedEntry,
  type TabLocation,
  type TabsAction,
  type TabsState,
  type WorkspacePrefs,
  type WorkspaceTab,
  type ViewSnapshot,
  type WorkspaceView,
} from '../../../shared/workspace-tabs';
import { parseTabTransfer, transferToTab } from '../../../shared/workspace-window-transfer';

import type { CategoryNode } from '../../../shared/types/category';
import type { TagWithCount } from '../../../shared/types/tag';

export type LayoutDirection = 'rtl' | 'ltr';
export type ThemeMode = 'dark' | 'light';
export type LanguageMode = 'ar' | 'en';
export type SplitOrientationMode = 'vertical' | 'horizontal' | 'none' | 'full_notes';
export type WorkspaceViewMode = WorkspaceView;

export interface PageNote {
  id: string;
  bookId: string;
  pageNumber: number;
  highlightedText?: string;
  content: string;
  createdAt: string;
}

export interface WorkspaceGlobalState {
  researchEditorAvailable: boolean;
  dir: LayoutDirection;
  theme: ThemeMode;
  lang: LanguageMode;
  localeReady: boolean;
  isCommandPaletteOpen: boolean;
  isSearchHubOpen: boolean;
  isZenMode: boolean;

  // Real Books Library State
  books: BookItem[];
  booksLoading: boolean;
  booksError: boolean;

  // Categories & Tags State (Story 10)
  categoryTree: CategoryNode[];
  allTags: TagWithCount[];

  activeLibraryCategory: string;
  isSupportSheetOpen?: boolean;
}

export interface TabScopeState {
  // Single Book Reading Flow State
  activeBook: BookItem | null;
  readingPage: number;
  totalPages: number;
  splitOrientation: SplitOrientationMode;
  bookNotes: PageNote[];
  highlights: { id: string; pageNumber: number; text: string; color: string }[];

  // App Main View Mode
  viewMode: WorkspaceViewMode;
}

export interface WorkspaceState extends WorkspaceGlobalState, TabScopeState {}

export interface WorkspaceGlobalContextType extends WorkspaceGlobalState {
  toggleDirection: () => void;
  toggleTheme: () => void;
  toggleLanguage: () => void;
  toggleZenMode: () => void;
  isSupportSheetOpen?: boolean;
  setIsSupportSheetOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setSearchHubOpen: (open: boolean) => void;
  isImportWizardOpen: boolean;
  setIsImportWizardOpen: (open: boolean) => void;
  droppedImportPaths: string[];
  setDroppedImportPaths: (paths: string[]) => void;
  setActiveLibraryCategory: (catId: string) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;

  // Book Library Management
  refreshBooks: () => Promise<void>;
  refreshCategoryTree: () => Promise<void>;
  refreshTags: () => Promise<void>;
  addBook: (book: BookItem) => void;
  updateBook: (book: BookItem) => void;
  patchBookInPlace: (bookId: string, patch: Partial<BookItem>) => void;
  relinkBookPath: (bookId: string, newFilePath: string) => void;
  deleteBook: (bookId: string) => Promise<void>;
  updateBookReadingStatus: (bookId: string, status: import('../../types/library').ReadingStatus, progress?: number) => Promise<void>;
}

export interface TabScopeContextType extends TabScopeState {
  setViewMode: (mode: WorkspaceViewMode) => void;

  // Reader Flow
  openBookForReading: (book: BookItem) => void;
  closeReaderToLibrary: () => void;
  setReadingPage: (page: number) => void;
  setSplitOrientation: (mode: SplitOrientationMode) => void;

  // Notes & Highlights
  addPageNote: (note: { pageNumber: number; highlightedText?: string; content: string }) => void;
  deletePageNote: (noteId: string) => void;
  addHighlight: (pageNumber: number, text: string, color?: string) => void;
}

export interface WorkspaceContextType extends WorkspaceGlobalContextType, TabScopeContextType {}

export type TabSnapshotSaveReason = 'periodic' | 'sleep';

export interface TabSnapshotHandlers {
  saveState?: (reason?: TabSnapshotSaveReason) => Promise<ViewSnapshot | undefined> | ViewSnapshot | undefined;
  restoreState?: (snapshot: ViewSnapshot) => void;
}

export interface UseTabResult {
  id: string;
  isFocused: boolean;
  location: TabLocation;
  registerSnapshot: (handlers: TabSnapshotHandlers) => () => void;
}

export interface UseTabsResult {
  state: TabsState;
  prefs: WorkspacePrefs;
  open: (location: TabLocation, options?: { afterId?: string; background?: boolean }) => string;
  close: (id: string, options?: { skipClosed?: boolean }) => void;
  activate: (id: string) => void;
  navigate: (id: string, location: TabLocation) => void;
  /** KEY-419: reorder a tab (drag or Ctrl+Shift+PageUp/PageDown). */
  move: (id: string, toIndex: number) => void;
  /** KEY-420: jump to an entry of a tab's own history (back, forward, or the history list). */
  go: (id: string, index: number) => void;
  duplicate: (id: string) => string;
  /** KEY-419: Ctrl+Shift+T brings back the last closed tab with its history. */
  reopenClosed: () => void;
  /** The last closed tabs/groups, newest first. */
  closedTabs: ClosedEntry[];
  /** KEY-425: any other tab action (side by side: openBeside, closeSplit, setSplitRatio). */
  dispatchTabs: (action: TabsAction) => void;
  /** KEY-424 (WS-8): saves a tab's snapshot (and runs any view save); returns false if save failed. */
  saveTabSnapshot: (id: string, reason?: TabSnapshotSaveReason) => Promise<boolean>;
}

interface BookSyncSubscriber {
  onUpdate: (book: BookItem) => void;
  onDelete: (bookId: string) => void;
}

interface TabsInternalApi {
  subscribeBookSync: (subscriber: BookSyncSubscriber) => () => void;
  notifyBookUpdate: (book: BookItem) => void;
  notifyBookDelete: (bookId: string) => void;
  publishFocusedScope: (tabId: string, scope: TabScopeContextType) => void;
  unpublishFocusedScope: (tabId: string) => void;
  registerTabSnapshot: (tabId: string, handlers: TabSnapshotHandlers | null) => void;
  bookNotes: PageNote[];
  setBookNotes: React.Dispatch<React.SetStateAction<PageNote[]>>;
}

type WorkspaceContextsStore = {
  WorkspaceGlobalContext: React.Context<WorkspaceGlobalContextType | undefined>;
  TabScopeContext: React.Context<TabScopeContextType | undefined>;
  FocusedTabScopeContext: React.Context<TabScopeContextType | undefined>;
  TabContext: React.Context<UseTabResult | undefined>;
  TabsContext: React.Context<UseTabsResult | undefined>;
  TabsInternalContext: React.Context<TabsInternalApi | undefined>;
};

const WORKSPACE_CONTEXTS_KEY = '__baglib_workspace_contexts__';
const workspaceContextsStore: WorkspaceContextsStore = (() => {
  const g = globalThis as unknown as Record<string, WorkspaceContextsStore | undefined>;
  if (!g[WORKSPACE_CONTEXTS_KEY]) {
    g[WORKSPACE_CONTEXTS_KEY] = {
      WorkspaceGlobalContext: createContext<WorkspaceGlobalContextType | undefined>(undefined),
      TabScopeContext: createContext<TabScopeContextType | undefined>(undefined),
      FocusedTabScopeContext: createContext<TabScopeContextType | undefined>(undefined),
      TabContext: createContext<UseTabResult | undefined>(undefined),
      TabsContext: createContext<UseTabsResult | undefined>(undefined),
      TabsInternalContext: createContext<TabsInternalApi | undefined>(undefined),
    };
  }
  return g[WORKSPACE_CONTEXTS_KEY];
})();

const {
  WorkspaceGlobalContext,
  TabScopeContext,
  FocusedTabScopeContext,
  TabContext,
  TabsContext,
  TabsInternalContext,
} = workspaceContextsStore;

const GlobalImportWizard = React.lazy(() => import('../library/ImportWizardModal').then(module => ({ default: module.ImportWizardModal })));

function createInitialTabsState(): TabsState {
  return {
    tabs: [newTab('tab-1', homeLocation(), 0)],
    activeId: 'tab-1',
  };
}

function clearReaderSelection() {
  try {
    removeTempSelectionOverlay();
    clearActiveSelectionHighlight();
    if (typeof window !== 'undefined') {
      window.getSelection()?.removeAllRanges();
    }
  } catch {}
}

export const WorkspaceProvider: React.FC<{ children: React.ReactNode; initialTabs?: TabsState }> = ({ children, initialTabs }) => {
  // Initialize with canonical server defaults to guarantee 100% hydration match with SSR
  const [researchEditorAvailable, setResearchEditorAvailable] = useState(false);
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.researchEditor?.available().then(value => { if (alive) setResearchEditorAvailable(value); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  const [lang, setLang] = useState<LanguageMode>('ar');
  const [dir, setDir] = useState<LayoutDirection>('rtl');
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [localeVersion, setLocaleVersion] = useState(0);
  const [localeReady, setLocaleReady] = useState(() => isLocaleLoaded('ar'));

  // Synchronize client-persisted preferences from localStorage and load ONLY the active language's dictionary.
  useEffect(() => {
    let alive = true;
    const unsubLocale = subscribeLocaleLoaded(() => {
      if (alive) setLocaleVersion((v) => v + 1);
    });
    const initialLang = detectInitialLocale();
    if (initialLang !== 'ar') {
      setLang(initialLang);
      setDir('ltr');
      if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('lang', initialLang);
        document.documentElement.setAttribute('dir', 'ltr');
      }
    }
    if (isLocaleLoaded(initialLang)) {
      setLocaleReady(true);
    } else {
      void loadLocale(initialLang).then(() => {
        if (alive) {
          setLocaleReady(true);
          setLocaleVersion((v) => v + 1);
        }
      });
    }
    void Promise.resolve().then(() => {
      try {
        const savedTheme = localStorage.getItem('baglib-theme');
        if (savedTheme === 'light' || savedTheme === 'dark') {
          setTheme(savedTheme);
          if (typeof document !== 'undefined') {
            document.documentElement.classList.toggle('dark', savedTheme === 'dark');
          }
        }
      } catch {}
    });

    // KEY-679: keep language, direction and theme in sync across windows (main <-> Settings window).
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'baglib-lang' && (event.newValue === 'ar' || event.newValue === 'en')) {
        const nextLang = event.newValue;
        const nextDir = nextLang === 'ar' ? 'rtl' : 'ltr';
        const applyNext = () => {
          if (!alive) return;
          setLang(nextLang);
          setDir(nextDir);
          setLocaleReady(true);
          if (typeof document !== 'undefined') {
            document.documentElement.setAttribute('lang', nextLang);
            document.documentElement.setAttribute('dir', nextDir);
          }
        };
        if (isLocaleLoaded(nextLang)) applyNext();
        else void loadLocale(nextLang).then(applyNext);
      } else if (event.key === 'baglib-theme' && (event.newValue === 'light' || event.newValue === 'dark')) {
        const nextTheme = event.newValue;
        setTheme(nextTheme);
        if (typeof document !== 'undefined') {
          document.documentElement.classList.toggle('dark', nextTheme === 'dark');
        }
      }
    };
    window.addEventListener('storage', onStorage);
    const offSettings = window.electronAPI?.settings?.onChanged?.(payload => {
      if (!payload || typeof payload.key !== 'string') return;
      window.dispatchEvent(new CustomEvent('baglib:settings-changed', { detail: payload }));
      if (payload.key === WORKSPACE_PREFS_SETTING && payload.value && typeof payload.value === 'object') {
        window.dispatchEvent(new CustomEvent('baglib:workspace-prefs-changed', { detail: payload.value }));
      }
    });
    return () => {
      alive = false;
      unsubLocale();
      window.removeEventListener('storage', onStorage);
      offSettings?.();
    };
  }, []);

  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isSearchHubOpen, setIsSearchHubOpen] = useState(false);
  const [isImportWizardOpen, setImportWizardOpen] = useState(false);
  const [droppedImportPaths, setDroppedImportPathsState] = useState<string[]>([]);
  const [importStarted, setImportStarted] = useState(false);
  const [importRequest, setImportRequest] = useState(0);
  const setIsImportWizardOpen = useCallback((open: boolean) => {
    if (open) { setImportStarted(true); setImportRequest(value => value + 1); }
    setImportWizardOpen(open);
  }, []);
  const setDroppedImportPaths = useCallback((paths: string[]) => {
    setImportWizardOpen(open => {
      if (!open) setDroppedImportPathsState(paths);
      return open;
    });
  }, []);

  const [isZenMode, setIsZenMode] = useState(false);
  const [isSupportSheetOpen, setIsSupportSheetOpen] = useState(false);
  const [activeLibraryCategory, setActiveLibraryCategory] = useState<string>('ALL');

  // Pure Real Data (Zero Mock Items)
  const [books, setBooks] = useState<BookItem[]>([]);
  const booksRef = useRef<BookItem[]>(books);
  useEffect(() => { booksRef.current = books; }, [books]);
  const [booksLoading, setBooksLoading] = useState(true);
  const [booksError, setBooksError] = useState(false);
  const [categoryTree, setCategoryTree] = useState<CategoryNode[]>([]);
  const [allTags, setAllTags] = useState<TagWithCount[]>([]);

  // Book sync subscribers for mounted TabScopes
  const bookSubscribersRef = useRef<Set<BookSyncSubscriber>>(new Set());
  const subscribeBookSync = useCallback((subscriber: BookSyncSubscriber) => {
    bookSubscribersRef.current.add(subscriber);
    return () => {
      bookSubscribersRef.current.delete(subscriber);
    };
  }, []);
  const notifyBookUpdate = useCallback((book: BookItem) => {
    for (const sub of bookSubscribersRef.current) sub.onUpdate(book);
  }, []);
  const notifyBookDelete = useCallback((bookId: string) => {
    for (const sub of bookSubscribersRef.current) sub.onDelete(bookId);
  }, []);

  const toggleLanguage = useCallback(() => {
    setLang((prev) => {
      const nextLang: LanguageMode = prev === 'ar' ? 'en' : 'ar';
      const nextDir: LayoutDirection = nextLang === 'ar' ? 'rtl' : 'ltr';
      const applySideEffects = () => {
        setDir(nextDir);
        if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
          try { localStorage.setItem('baglib-lang', nextLang); } catch {}
        }
        if (typeof document !== 'undefined') {
          document.documentElement.setAttribute('lang', nextLang);
          document.documentElement.setAttribute('dir', nextDir);
        }
      };
      if (isLocaleLoaded(nextLang)) {
        applySideEffects();
        return nextLang;
      }
      void loadLocale(nextLang).then(() => {
        applySideEffects();
        setLang(nextLang);
        setLocaleReady(true);
      });
      return prev;
    });
  }, []);

  const t = useCallback((key: TranslationKey, params?: Record<string, string | number>): string => {
    void localeVersion;
    return translateLoaded(lang, key, params);
  }, [lang, localeVersion]);

  const toggleDirection = useCallback(() => setDir((prev) => (prev === 'rtl' ? 'ltr' : 'rtl')), []);
  const toggleZenMode = useCallback(() => setIsZenMode((prev) => !prev), []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
        try { localStorage.setItem('baglib-theme', next); } catch {}
      }
      if (typeof document !== 'undefined') {
        if (next === 'dark') {
          document.documentElement.classList.add('dark');
        } else {
          document.documentElement.classList.remove('dark');
        }
      }
      return next;
    });
  }, []);

  // Refresh books from SQLite database
  const refreshBooks = useCallback(async () => {
    if (typeof window !== 'undefined' && window.electronAPI?.getAllBooks) {
      try {
        setBooksLoading(true);
        const fetchedBooks: BookItem[] = await window.electronAPI.getAllBooks();
        setBooksError(false);
        if (Array.isArray(fetchedBooks)) {
          const seenIds = new Set<string>();
          const seenPaths = new Set<string>();
          const uniqueBooks: BookItem[] = [];
          for (const book of fetchedBooks) {
            if (!book || !book.id || seenIds.has(book.id)) continue;
            if (book.filePath && seenPaths.has(book.filePath)) continue;
            seenIds.add(book.id);
            if (book.filePath) seenPaths.add(book.filePath);
            uniqueBooks.push(book);
          }
          setBooks(uniqueBooks);
        }
      } catch (err: unknown) {
        setBooksError(true);
        console.error('[baglib/ui] Failed to refresh books from database:', err);
      } finally {
        setBooksLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const handleRefresh = () => {
      void refreshBooks();
    };
    window.addEventListener('baglib:refresh-books', handleRefresh);
    return () => window.removeEventListener('baglib:refresh-books', handleRefresh);
  }, [refreshBooks]);

  const refreshCategoryTree = useCallback(async () => {
    if (typeof window !== 'undefined') {
      try {
        const api = window.electronAPI;
        if (api?.categories?.getTree) {
          const tree = await api.categories.getTree({ includeCounts: true });
          setCategoryTree(tree || []);
        } else if (api?.getCategoryTree) {
          const tree = await api.getCategoryTree({ includeCounts: true });
          setCategoryTree(tree || []);
        }
      } catch (err: unknown) {
        console.error('[baglib/ui] Failed to refresh category tree:', err);
      }
    }
  }, []);

  const refreshTags = useCallback(async () => {
    if (typeof window !== 'undefined' && window.electronAPI?.tags) {
      try {
        const tags = await window.electronAPI.tags.getAll();
        setAllTags(tags || []);
      } catch (err: unknown) {
        console.error('[baglib/ui] Failed to refresh tags:', err);
      }
    }
  }, []);

  // Load books, categories, tags from SQLite database on mount
  useEffect(() => {
    const api = window.electronAPI;
    let alive = true;
    if (typeof api?.getAllBooks === 'function') {
      void api.getAllBooks().then((fetchedBooks: BookItem[]) => {
        if (!alive || !Array.isArray(fetchedBooks)) return;
        const seenIds = new Set<string>(), seenPaths = new Set<string>();
        setBooksError(false);
        setBooks(fetchedBooks.filter(book => {
          if (!book?.id || seenIds.has(book.id) || book.filePath && seenPaths.has(book.filePath)) return false;
          seenIds.add(book.id); if (book.filePath) seenPaths.add(book.filePath); return true;
        }));
      }).catch(() => { if (alive) setBooksError(true); }).finally(() => { if (alive) setBooksLoading(false); });
    } else { queueMicrotask(() => { if (alive) setBooksLoading(false); }); }
    const categoriesRequest = api?.categories?.getTree?.({ includeCounts: true }) ?? api?.getCategoryTree?.({ includeCounts: true });
    void categoriesRequest?.then(tree => { if (alive) setCategoryTree(tree || []); }).catch(console.warn);
    void api?.tags?.getAll?.().then(tags => { if (alive) setAllTags(tags || []); }).catch(console.warn);
    return () => { alive = false; };
  }, []);

  // Add or Update book in library with SQLite persistence
  const addBook = useCallback(async (newBook: BookItem) => {
    setBooks((prev) => {
      const existingIdx = prev.findIndex(
        (b) => (b.id && b.id === newBook.id) || (newBook.filePath && b.filePath === newBook.filePath)
      );
      if (existingIdx >= 0) {
        const updated = [...prev];
        updated[existingIdx] = { ...updated[existingIdx], ...newBook };
        return updated.filter(
          (b, i) => i === existingIdx || (b.id !== newBook.id && (!newBook.filePath || b.filePath !== newBook.filePath))
        );
      }
      const filtered = prev.filter(
        (b) => b.id !== newBook.id && (!newBook.filePath || b.filePath !== newBook.filePath)
      );
      return [newBook, ...filtered];
    });

    notifyBookUpdate(newBook);

    if (typeof window !== 'undefined' && window.electronAPI?.addBook) {
      try {
        const savedBook = await window.electronAPI.addBook(newBook);
        if (savedBook && savedBook.id) {
          setBooks((prev) => {
            const idx = prev.findIndex((b) => b.id === savedBook.id || (newBook.id && b.id === newBook.id));
            if (idx >= 0) {
              const updated = [...prev];
              updated[idx] = { ...newBook, ...savedBook };
              return updated.filter((b, i) => i === idx || b.id !== savedBook.id);
            }
            const filtered = prev.filter((b) => b.id !== savedBook.id);
            return [{ ...newBook, ...savedBook }, ...filtered];
          });
          notifyBookUpdate(savedBook);
        }
      } catch (err) {
        console.error('[baglib/ui] Failed to persist book to SQLite:', err);
      }
    }
  }, [notifyBookUpdate]);

  const updateBook = useCallback(async (updatedBook: BookItem) => {
    setBooks((prev) => {
      const existingIdx = prev.findIndex(
        (b) => (b.id && b.id === updatedBook.id) || (updatedBook.filePath && b.filePath === updatedBook.filePath)
      );
      if (existingIdx >= 0) {
        const updated = [...prev];
        updated[existingIdx] = { ...updated[existingIdx], ...updatedBook };
        return updated.filter(
          (b, i) => i === existingIdx || (b.id !== updatedBook.id && (!updatedBook.filePath || b.filePath !== updatedBook.filePath))
        );
      }
      const filtered = prev.filter(
        (b) => b.id !== updatedBook.id && (!updatedBook.filePath || b.filePath !== updatedBook.filePath)
      );
      return [updatedBook, ...filtered];
    });

    notifyBookUpdate(updatedBook);

    if (typeof window !== 'undefined') {
      const api = window.electronAPI;
      try {
        if (api?.updateBook) {
          const res = await api.updateBook(updatedBook);
          if (res && res.id) {
            setBooks((prev) => {
              const idx = prev.findIndex((b) => b.id === res.id || (updatedBook.id && b.id === updatedBook.id));
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = { ...updatedBook, ...res };
                return next.filter((b, i) => i === idx || b.id !== res.id);
              }
              return prev;
            });
            notifyBookUpdate(res);
          }
        } else if (api?.addBook) {
          const savedBook = await api.addBook(updatedBook);
          if (savedBook && savedBook.id) {
            setBooks((prev) => {
              const idx = prev.findIndex((b) => b.id === savedBook.id || (updatedBook.id && b.id === savedBook.id));
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = { ...updatedBook, ...savedBook };
                return next.filter((b, i) => i === idx || b.id !== savedBook.id);
              }
              return prev;
            });
            notifyBookUpdate(savedBook);
          }
        }
      } catch (err) {
        console.error('[baglib/ui] Failed to update book in SQLite:', err);
      }
    }
  }, [notifyBookUpdate]);

  const updateBookReadingStatus = useCallback(async (
    bookId: string,
    status: import('../../types/library').ReadingStatus,
    progress?: number
  ) => {
    const calcProgress = typeof progress === 'number'
      ? progress
      : (status === 'completed' ? 100 : (status === 'unread' ? 0 : undefined));

    setBooks((prev) =>
      prev.map((b) => {
        if (b.id !== bookId) return b;
        return {
          ...b,
          readingStatus: status,
          readingProgress: calcProgress !== undefined ? calcProgress : (b.readingProgress || 0),
        };
      })
    );

    if (typeof window !== 'undefined') {
      const api = window.electronAPI;
      if (api?.updateReadingStatus) {
        try {
          await api.updateReadingStatus(bookId, status, calcProgress);
        } catch (err) {
          console.error('[baglib/ui] Failed to update reading status in SQLite:', err);
        }
      } else if (api?.addBook) {
        const current = booksRef.current.find((b) => b.id === bookId);
        if (current) {
          api.addBook({
            ...current,
            readingStatus: status,
            readingProgress: calcProgress !== undefined ? calcProgress : (current.readingProgress || 0),
          }).catch(console.error);
        }
      }
    }
  }, []);

  const patchBookInPlace = useCallback((bookId: string, patch: Partial<BookItem>) => {
    const existing = booksRef.current.find((b) => b.id === bookId);
    if (!existing) return;
    let changed = false;
    for (const key of Object.keys(patch) as (keyof BookItem)[]) {
      if (existing[key] !== patch[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    const merged = { ...existing, ...patch };
    setBooks((prev) => {
      const idx = prev.findIndex((b) => b.id === bookId);
      if (idx < 0) return prev;
      const current = prev[idx];
      let stillChanged = false;
      for (const key of Object.keys(patch) as (keyof BookItem)[]) {
        if (current[key] !== patch[key]) {
          stillChanged = true;
          break;
        }
      }
      if (!stillChanged) return prev;
      const next = [...prev];
      next[idx] = { ...current, ...patch };
      return next;
    });
    notifyBookUpdate(merged);
  }, [notifyBookUpdate]);

  const relinkBookPath = useCallback((bookId: string, newFilePath: string) => {
    setBooks((prev) =>
      prev.map((b) => (b.id === bookId ? { ...b, filePath: newFilePath, storageState: 'available' } : b))
    );
    const existing = booksRef.current.find((b) => b.id === bookId);
    notifyBookUpdate(
      existing
        ? { ...existing, filePath: newFilePath, storageState: 'available' }
        : ({ id: bookId, filePath: newFilePath, storageState: 'available' } as BookItem)
    );
    void refreshBooks();
  }, [notifyBookUpdate, refreshBooks]);

  const deleteBook = useCallback(async (bookId: string) => {
    if (typeof window !== 'undefined' && window.electronAPI?.deleteBook) {
      try {
        await window.electronAPI.deleteBook(bookId);
      } catch (err) {
        console.error('[baglib/ui] Failed to delete book from SQLite:', err);
        throw err;
      }
    }

    setBooks((prev) => prev.filter((b) => b.id !== bookId));
    notifyBookDelete(bookId);
  }, [notifyBookDelete]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+Shift+N anywhere: a new empty quick note modal, without leaving the current view.
      if (matchesShortcut(e, 'new-note')) {
        e.preventDefault();
        openQuickNoteModal();
        return;
      }
      if (matchesShortcut(e, 'search-window')) {
        e.preventDefault();
        void window.electronAPI?.searchWindow?.toggle?.();
        return;
      }
      if (matchesShortcut(e, 'palette')) {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dir = dir;
      document.documentElement.lang = dir === 'rtl' ? 'ar' : 'en';
    }
  }, [dir]);

  const globalValue = useMemo<WorkspaceGlobalContextType>(() => ({
    researchEditorAvailable,
    dir,
    theme,
    lang,
    localeReady,
    isCommandPaletteOpen,
    isSearchHubOpen,
    isZenMode,
    isSupportSheetOpen,
    setIsSupportSheetOpen,
    books,
    booksLoading,
    booksError,
    categoryTree,
    allTags,
    toggleDirection,
    toggleTheme,
    toggleLanguage,
    t,
    toggleZenMode,
    setCommandPaletteOpen: setIsCommandPaletteOpen,
    setSearchHubOpen: setIsSearchHubOpen,
    isImportWizardOpen,
    setIsImportWizardOpen,
    droppedImportPaths,
    setDroppedImportPaths,
    activeLibraryCategory,
    setActiveLibraryCategory,
    refreshBooks,
    refreshCategoryTree,
    refreshTags,
    addBook,
    updateBook,
    patchBookInPlace,
    relinkBookPath,
    deleteBook,
    updateBookReadingStatus,
  }), [
    researchEditorAvailable,
    dir,
    theme,
    lang,
    localeReady,
    isCommandPaletteOpen,
    isSearchHubOpen,
    isZenMode,
    isSupportSheetOpen,
    books,
    booksLoading,
    booksError,
    categoryTree,
    allTags,
    toggleDirection,
    toggleTheme,
    toggleLanguage,
    t,
    toggleZenMode,
    isImportWizardOpen,
    setIsImportWizardOpen,
    droppedImportPaths,
    setDroppedImportPaths,
    activeLibraryCategory,
    refreshBooks,
    refreshCategoryTree,
    refreshTags,
    addBook,
    updateBook,
    patchBookInPlace,
    relinkBookPath,
    deleteBook,
    updateBookReadingStatus,
  ]);

  return (
    <WorkspaceGlobalContext.Provider value={globalValue}>
      <TabsProvider
        initialTabs={initialTabs}
        subscribeBookSync={subscribeBookSync}
        notifyBookUpdate={notifyBookUpdate}
        notifyBookDelete={notifyBookDelete}
      >
        <ToastProvider>
          <MediaCoverBackfill />
          {children}
          {importStarted && (
            <React.Suspense fallback={null}>
              <GlobalImportWizard
                isOpen={isImportWizardOpen}
                initialPaths={droppedImportPaths}
                requestId={importRequest}
                onClose={() => { setImportWizardOpen(false); setDroppedImportPathsState([]); }}
              />
            </React.Suspense>
          )}
        </ToastProvider>
      </TabsProvider>
    </WorkspaceGlobalContext.Provider>
  );
};

interface TabsProviderProps {
  children: React.ReactNode;
  initialTabs?: TabsState;
  subscribeBookSync: (subscriber: BookSyncSubscriber) => () => void;
  notifyBookUpdate: (book: BookItem) => void;
  notifyBookDelete: (bookId: string) => void;
}

type ProviderTabsAction = TabsAction | { type: '__restore'; state: TabsState };

function providerTabsReducer(state: TabsState, action: ProviderTabsAction): TabsState {
  if (action.type === '__restore') return action.state;
  return tabsReducer(state, action);
}

const TAB_PERSIST_DEBOUNCE_MS = 500;

const TabsProvider: React.FC<TabsProviderProps> = ({
  children,
  initialTabs,
  subscribeBookSync,
  notifyBookUpdate,
  notifyBookDelete,
}) => {
  const [state, dispatch] = useReducer(providerTabsReducer, initialTabs, (init) => init ?? createInitialTabsState());
  const [prefs, setPrefs] = useState<WorkspacePrefs>(DEFAULT_WORKSPACE_PREFS);
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; }, [state]);
  // Ids carry the session start, so they never collide with restored or reopened tabs (WS-7).
  const sessionRef = useRef<string | null>(null);
  const nextIdRef = useRef(2);
  const allocateId = useCallback(() => {
    sessionRef.current ??= Date.now().toString(36);
    return `tab-${sessionRef.current}-${nextIdRef.current++}`;
  }, []);
  const [closedTabs, setClosedTabs] = useState<ClosedEntry[]>([]);
  const closedRef = useRef(closedTabs);
  useEffect(() => { closedRef.current = closedTabs; }, [closedTabs]);

  const restoredRef = useRef(initialTabs !== undefined);
  const skipNextTabsPersistRef = useRef(false);
  const userMutatedRef = useRef(false);
  const tabsDirtyRef = useRef(false);
  const closedDirtyRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushPersist = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!restoredRef.current || initialTabs !== undefined) return;
    if (typeof window !== 'undefined' && (window as unknown as { __baglibDisableTabsPersist?: boolean }).__baglibDisableTabsPersist) return;
    const windowApi = typeof window !== 'undefined' ? window.electronAPI?.workspaceWindow : undefined;
    if (windowApi?.isSecondary) {
      if (tabsDirtyRef.current && windowApi.saveTabs) {
        tabsDirtyRef.current = false;
        try {
          await windowApi.saveTabs(serializeTabs(stateRef.current));
        } catch {
          // Ignore persistence errors so tab operations never break.
        }
      }
      return;
    }
    const api = typeof window !== 'undefined' ? window.electronAPI?.settings : undefined;
    if (!api?.set) return;
    if (tabsDirtyRef.current) {
      tabsDirtyRef.current = false;
      try {
        await api.set(WORKSPACE_TABS_SETTING, serializeTabs(stateRef.current));
      } catch {
        // Ignore persistence errors so tab operations never break.
      }
    }
    if (closedDirtyRef.current) {
      closedDirtyRef.current = false;
      try {
        await api.set(WORKSPACE_CLOSED_SETTING, closedRef.current);
      } catch {
        // Ignore persistence errors so tab operations never break.
      }
    }
  }, [initialTabs]);

  const schedulePersist = useCallback(() => {
    if (!restoredRef.current || initialTabs !== undefined) return;
    if (typeof window !== 'undefined' && (window as unknown as { __baglibDisableTabsPersist?: boolean }).__baglibDisableTabsPersist) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void flushPersist();
    }, TAB_PERSIST_DEBOUNCE_MS);
  }, [initialTabs, flushPersist]);

  // Restore saved tabs, preferences, and closed tabs once on startup after initial hydration.
  useEffect(() => {
    if (initialTabs !== undefined) return;
    let alive = true;
    const windowApi = typeof window !== 'undefined' ? window.electronAPI?.workspaceWindow : undefined;
    const api = typeof window !== 'undefined' ? window.electronAPI?.settings : undefined;
    if (windowApi?.isSecondary) {
      // KEY-427 (WS-12): a secondary window starts from its transferred tab or its saved tabs on restart.
      void Promise.all([
        windowApi.ready(),
        api?.get ? api.get(WORKSPACE_PREFS_SETTING).catch(() => undefined) : Promise.resolve(undefined),
      ]).then(([info, rawPrefs]) => {
        if (!alive) return;
        setPrefs(parsePrefs(rawPrefs));
        if (info.transfer) {
          const tab = transferToTab(info.transfer, allocateId(), Date.now());
          const next: TabsState = { tabs: [tab], activeId: tab.id };
          stateRef.current = next;
          skipNextTabsPersistRef.current = true;
          dispatch({ type: '__restore', state: next });
          restoredRef.current = true;
          void windowApi.saveTabs?.(serializeTabs(next)).catch(() => {});
        } else if (info.savedTabs) {
          const next = parseTabs(info.savedTabs);
          if (next.tabs.length > 0) {
            stateRef.current = next;
            skipNextTabsPersistRef.current = true;
            dispatch({ type: '__restore', state: next });
          }
          restoredRef.current = true;
        } else {
          restoredRef.current = true;
        }
      }).catch(() => {});
      return () => { alive = false; };
    }
    if (!api?.get) {
      restoredRef.current = true;
      return;
    }
    void Promise.all([
      api.get(WORKSPACE_TABS_SETTING).catch(() => undefined),
      api.get(WORKSPACE_PREFS_SETTING).catch(() => undefined),
      api.get(WORKSPACE_CLOSED_SETTING).catch(() => undefined),
    ]).then(([rawTabs, rawPrefs, rawClosed]) => {
      if (!alive) return;
      const closed = parseClosed(rawClosed);
      closedRef.current = closed;
      setClosedTabs(closed);
      const loadedPrefs = parsePrefs(rawPrefs);
      setPrefs(loadedPrefs);
      const saved = parseTabs(rawTabs);
      const next = userMutatedRef.current
        ? mergeRestoredTabs(saved, stateRef.current, loadedPrefs)
        : startupTabs(saved, loadedPrefs, allocateId(), Date.now());
      stateRef.current = next;
      if (!userMutatedRef.current) skipNextTabsPersistRef.current = true;
      else tabsDirtyRef.current = true;
      dispatch({ type: '__restore', state: next });
      restoredRef.current = true;
    });
    return () => { alive = false; };
  }, [initialTabs, allocateId]);

  // KEY-427 (WS-12): receive a tab dragged in from another window (append and focus).
  useEffect(() => {
    if (initialTabs !== undefined) return;
    const windowApi = typeof window !== 'undefined' ? window.electronAPI?.workspaceWindow : undefined;
    if (!windowApi?.onReceiveTab) return;
    return windowApi.onReceiveTab(raw => {
      const payload = parseTabTransfer(raw);
      if (!payload) return;
      const now = Date.now();
      const tab = transferToTab(payload, allocateId(), now);
      userMutatedRef.current = true;
      dispatch({ type: 'reopen', tab, id: tab.id, now, atEnd: true });
    });
  }, [initialTabs, allocateId]);

  // KEY-427 (WS-12): when a secondary window is closed by X, its tabs enter the primary window's closed list.
  useEffect(() => {
    if (initialTabs !== undefined) return;
    const windowApi = typeof window !== 'undefined' ? window.electronAPI?.workspaceWindow : undefined;
    if (!windowApi?.onAppendClosedTabs || windowApi.isSecondary) return;
    return windowApi.onAppendClosedTabs(tabs => {
      if (!Array.isArray(tabs) || tabs.length === 0) return;
      setClosedTabs(previous => {
        const next = [...tabs, ...previous].slice(0, 10);
        closedRef.current = next;
        return next;
      });
    });
  }, [initialTabs]);

  // Keep workspace preferences synchronized when updated in SettingsDirectory.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPrefsChanged = (event: Event) => {
      const detail = (event as CustomEvent<WorkspacePrefs | undefined>).detail;
      if (detail) setPrefs(parsePrefs(detail));
    };
    window.addEventListener('baglib:workspace-prefs-changed', onPrefsChanged);
    return () => window.removeEventListener('baglib:workspace-prefs-changed', onPrefsChanged);
  }, []);

  // Persist tab state on a 500ms debounce after startup restore completes.
  useEffect(() => {
    if (!restoredRef.current || initialTabs !== undefined) return;
    if (typeof window !== 'undefined' && (window as unknown as { __baglibDisableTabsPersist?: boolean }).__baglibDisableTabsPersist) return;
    if (skipNextTabsPersistRef.current) {
      skipNextTabsPersistRef.current = false;
      return;
    }
    tabsDirtyRef.current = true;
    schedulePersist();
  }, [state, initialTabs, schedulePersist]);

  // Persist closed tabs when modified by user actions.
  useEffect(() => {
    if (!restoredRef.current || initialTabs !== undefined || !userMutatedRef.current) return;
    closedDirtyRef.current = true;
    schedulePersist();
  }, [closedTabs, initialTabs, schedulePersist]);

  // Flush pending tab/closed state on window unload or app close.
  useEffect(() => {
    if (initialTabs !== undefined) return;
    const onBeforeUnload = () => {
      void flushPersist();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', onBeforeUnload);
    }
    const removeCloseGuard = registerCloseGuard(async () => {
      await flushPersist();
      return true;
    });
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('beforeunload', onBeforeUnload);
      }
      removeCloseGuard();
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [initialTabs, flushPersist]);

  const open = useCallback((location: TabLocation, options?: { afterId?: string; background?: boolean }) => {
    userMutatedRef.current = true;
    const id = allocateId();
    const action: TabsAction = { type: 'open', id, location, now: Date.now(), afterId: options?.afterId, background: options?.background };
    stateRef.current = providerTabsReducer(stateRef.current, action);
    dispatch(action);
    return id;
  }, [allocateId]);

  const close = useCallback((id: string, options?: { skipClosed?: boolean }) => {
    userMutatedRef.current = true;
    const closing = findTab(stateRef.current, id);
    const windowApi = typeof window !== 'undefined' ? window.electronAPI?.workspaceWindow : undefined;
    if (options?.skipClosed && windowApi?.isSecondary && stateRef.current.tabs.length <= 1) {
      // Last tab moved out of a secondary window: clear its saved tabs and close the window.
      void windowApi.saveTabs?.({ tabs: [], activeId: '' }).catch(() => {});
      window.close();
      return;
    }
    // KEY-471 / KEY-476: remember the tab's group & neighbour order, and collapse into a closed-group entry on the last tab.
    const closingGroup = closing?.groupId ? stateRef.current.groups?.find(group => group.id === closing.groupId) : undefined;
    if (closing && !options?.skipClosed) {
      let closedOptions: { groupComplete?: boolean; afterId?: string; beforeId?: string } | undefined;
      if (closingGroup) {
        const members = stateRef.current.tabs.filter(tab => tab.groupId === closingGroup.id);
        const pos = members.findIndex(tab => tab.id === closing.id);
        closedOptions = {
          groupComplete: members.length === 1,
          afterId: pos > 0 ? members[pos - 1].id : undefined,
          beforeId: pos >= 0 && pos < members.length - 1 ? members[pos + 1].id : undefined,
        };
      }
      const nextClosed = pushClosed(closedRef.current, closing, closingGroup, closedOptions);
      closedRef.current = nextClosed;
      setClosedTabs(nextClosed);
    }
    const homeId = allocateId();
    const action: TabsAction = { type: 'close', id, homeId, now: Date.now() };
    stateRef.current = providerTabsReducer(stateRef.current, action);
    dispatch(action);
  }, [allocateId]);

  const activate = useCallback((id: string) => {
    userMutatedRef.current = true;
    const action: TabsAction = { type: 'activate', id, now: Date.now() };
    stateRef.current = providerTabsReducer(stateRef.current, action);
    dispatch(action);
  }, []);

  const navigate = useCallback((id: string, location: TabLocation) => {
    userMutatedRef.current = true;
    const action: TabsAction = { type: 'navigate', id, location, now: Date.now() };
    stateRef.current = providerTabsReducer(stateRef.current, action);
    dispatch(action);
  }, []);

  const move = useCallback((id: string, toIndex: number) => {
    userMutatedRef.current = true;
    const action: TabsAction = { type: 'move', id, toIndex };
    stateRef.current = providerTabsReducer(stateRef.current, action);
    dispatch(action);
  }, []);

  const go = useCallback((id: string, index: number) => {
    userMutatedRef.current = true;
    const action: TabsAction = { type: 'go', id, index, now: Date.now() };
    stateRef.current = providerTabsReducer(stateRef.current, action);
    dispatch(action);
  }, []);

  const duplicate = useCallback((id: string) => {
    userMutatedRef.current = true;
    const newId = allocateId();
    const action: TabsAction = { type: 'duplicate', id, newId, now: Date.now() };
    stateRef.current = providerTabsReducer(stateRef.current, action);
    dispatch(action);
    return newId;
  }, [allocateId]);

  const reopenClosed = useCallback(() => {
    const [last, ...rest] = closedRef.current;
    if (!last) return;
    userMutatedRef.current = true;
    closedRef.current = rest;
    setClosedTabs(rest);
    if (isClosedGroupEntry(last)) {
      const action: TabsAction = { type: 'reopenGroup', entry: last, ids: last.tabs.map(() => allocateId()), now: Date.now() };
      stateRef.current = providerTabsReducer(stateRef.current, action);
      dispatch(action);
    } else {
      const action: TabsAction = { type: 'reopen', tab: last, id: allocateId(), now: Date.now() };
      stateRef.current = providerTabsReducer(stateRef.current, action);
      dispatch(action);
    }
  }, [allocateId]);

  const snapshotHandlersMapRef = useRef<Map<string, TabSnapshotHandlers>>(new Map());
  const registerTabSnapshot = useCallback((tabId: string, handlers: TabSnapshotHandlers | null) => {
    if (handlers) snapshotHandlersMapRef.current.set(tabId, handlers);
    else snapshotHandlersMapRef.current.delete(tabId);
  }, []);

  const saveTabSnapshot = useCallback(async (id: string, reason: TabSnapshotSaveReason = 'periodic'): Promise<boolean> => {
    const handlers = snapshotHandlersMapRef.current.get(id);
    let scroll: number | undefined;
    if (typeof document !== 'undefined' && typeof CSS !== 'undefined') {
      const panel = document.querySelector<HTMLElement>(`[data-tab-panel="${CSS.escape(id)}"]`);
      if (panel) {
        const scroller = panel.querySelector<HTMLElement>('[data-tab-scroll]') ?? panel;
        if (typeof scroller.scrollTop === 'number') {
          const top = Math.round(scroller.scrollTop);
          if (top > 0) scroll = top;
          else if (findTab(stateRef.current, id)?.history[findTab(stateRef.current, id)?.index ?? 0]?.scroll) {
            scroll = 0;
          }
        }
      }
    }
    try {
      const raw = handlers?.saveState ? await handlers.saveState(reason) : undefined;
      const snapshot = raw ? sanitizeSnapshot(raw) : undefined;

      const currentTab = findTab(stateRef.current, id);
      const currentLoc = currentTab ? currentLocation(currentTab) : undefined;
      const currentSnapshot = currentLoc?.snapshot;
      const currentScroll = currentLoc?.scroll;

      const nextSnapshot = snapshot !== undefined ? snapshot : currentSnapshot;
      const nextScroll = scroll !== undefined ? scroll : currentScroll;

      const snapshotEqual = JSON.stringify(nextSnapshot ?? null) === JSON.stringify(currentSnapshot ?? null);
      const scrollEqual = (nextScroll ?? undefined) === (currentScroll ?? undefined);

      if (!snapshotEqual || !scrollEqual) {
        dispatch({
          type: 'update',
          id,
          patch: {
            ...(snapshot !== undefined ? { snapshot } : {}),
            ...(scroll !== undefined ? { scroll } : {}),
          },
        });
      }
      return true;
    } catch {
      return false;
    }
  }, []);

  // KEY-424 (WS-8): periodic snapshot debounce while a tab is active so crashes lose at most a few seconds.
  useEffect(() => {
    if (initialTabs || !state.activeId) return;
    const activeId = state.activeId;
    const timer = setInterval(() => {
      void saveTabSnapshot(activeId, 'periodic');
    }, 3000);
    (timer as unknown as { unref?: () => void }).unref?.();
    return () => clearInterval(timer);
  }, [initialTabs, state.activeId, saveTabSnapshot]);

  const tabsValue = useMemo<UseTabsResult>(() => ({
    state,
    prefs,
    open,
    close,
    activate,
    navigate,
    move,
    go,
    duplicate,
    reopenClosed,
    closedTabs,
    dispatchTabs: dispatch,
    saveTabSnapshot,
  }), [state, prefs, open, close, activate, navigate, move, go, duplicate, reopenClosed, closedTabs, saveTabSnapshot]);

  // Focused scope registry so `useWorkspace()` outside any `<TabScope>` reads the focused tab's scope.
  const [publishedFocus, setPublishedFocus] = useState<{ tabId: string; scope: TabScopeContextType } | null>(null);
  const publishFocusedScope = useCallback((tabId: string, scope: TabScopeContextType) => {
    setPublishedFocus(prev => (prev && prev.tabId === tabId && prev.scope === scope ? prev : { tabId, scope }));
  }, []);
  const unpublishFocusedScope = useCallback((tabId: string) => {
    setPublishedFocus(prev => (prev && prev.tabId === tabId ? null : prev));
  }, []);

  const [bookNotes, setBookNotes] = useState<PageNote[]>([]);
  useEffect(() => {
    const refresh = () => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (api?.getAllNotes) void api.getAllNotes().then(notes => { if (Array.isArray(notes)) setBookNotes(notes); }).catch(() => {});
    };
    refresh();
    if (typeof window === 'undefined') return;
    window.addEventListener('baglib:notes-changed', refresh);
    return () => window.removeEventListener('baglib:notes-changed', refresh);
  }, []);

  const internalApi = useMemo<TabsInternalApi>(() => ({
    subscribeBookSync,
    notifyBookUpdate,
    notifyBookDelete,
    publishFocusedScope,
    unpublishFocusedScope,
    registerTabSnapshot,
    bookNotes,
    setBookNotes,
  }), [subscribeBookSync, notifyBookUpdate, notifyBookDelete, publishFocusedScope, unpublishFocusedScope, registerTabSnapshot, bookNotes]);

  const focusedTabId = state.activeId ?? state.tabs[0]?.id ?? 'tab-1';

  return (
    <TabsContext.Provider value={tabsValue}>
      <TabsInternalContext.Provider value={internalApi}>
        <FallbackTabScopeBridge tabId={focusedTabId} publishedFocus={publishedFocus}>
          {children}
        </FallbackTabScopeBridge>
      </TabsInternalContext.Provider>
    </TabsContext.Provider>
  );
};

/**
 * Provides a working `TabScope` for `FocusedTabScopeContext` even before a child `<TabScope>` mounts
 * (or in tests that mount `<WorkspaceProvider>` directly without `<AppLayout>`).
 * When a child `<TabScope>` for `tabId` is mounted, its published scope takes precedence.
 */
const FallbackTabScopeBridge: React.FC<{
  tabId: string;
  publishedFocus: { tabId: string; scope: TabScopeContextType } | null;
  children: React.ReactNode;
}> = ({ tabId, publishedFocus, children }) => {
  const scope = useTabScopeState(tabId);
  const activeScope = publishedFocus && publishedFocus.tabId === tabId ? publishedFocus.scope : scope;
  return (
    <FocusedTabScopeContext.Provider value={activeScope}>
      {children}
    </FocusedTabScopeContext.Provider>
  );
};

function useTabScopeState(tabId: string): TabScopeContextType {
  const global = useContext(WorkspaceGlobalContext);
  const tabsCtx = useContext(TabsContext);
  const internal = useContext(TabsInternalContext);

  const tab = tabsCtx ? findTab(tabsCtx.state, tabId) : undefined;
  const location = tab ? currentLocation(tab) : homeLocation();
  const viewMode: WorkspaceViewMode = location.view;
  const viewModeRef = useRef<WorkspaceViewMode>(viewMode);
  useEffect(() => { viewModeRef.current = viewMode; }, [viewMode]);

  const [activeBook, setActiveBook] = useState<BookItem | null>(null);
  const activeBookRef = useRef<BookItem | null>(activeBook);
  useEffect(() => { activeBookRef.current = activeBook; }, [activeBook]);

  // KEY-419: a reader entry names its book (`book:<id>`), so a tab that slept, or back/forward to another book's
  // entry, opens that book again. The reader restores the book's last page itself. Adjusted while rendering.
  const wantedBookId = location.view === 'reader' && location.target ? parseBookTarget(location.target)?.id : undefined;
  const [restoredBookFor, setRestoredBookFor] = useState<string | undefined>(undefined);
  if (wantedBookId && wantedBookId !== restoredBookFor && activeBook?.id !== wantedBookId) {
    const book = global?.books.find(item => item.id === wantedBookId);
    if (book) {
      setRestoredBookFor(wantedBookId);
      setActiveBook(book);
    }
  }
  const [readingPage, setReadingPage] = useState<number>(1);
  const [totalPages] = useState<number>(100);
  const [splitOrientation, setSplitOrientation] = useState<SplitOrientationMode>('none');
  const bookNotes = internal?.bookNotes ?? [];
  const setBookNotes = internal?.setBookNotes;
  const [highlights, setHighlights] = useState<{ id: string; pageNumber: number; text: string; color: string }[]>([]);

  const navigateTab = tabsCtx?.navigate;

  const setViewMode = useCallback((mode: WorkspaceViewMode) => {
    if (mode === 'settings') {
      openSettingsWindow();
      return;
    }
    const apply = () => {
      if (viewModeRef.current === 'reader' && mode !== 'reader') {
        clearReaderSelection();
      }
      // The reader's entry names its book and carries its title, so the tab shows the book and can wake into it.
      const book = mode === 'reader' ? activeBookRef.current : null;
      navigateTab?.(tabId, book ? { view: mode, target: `book:${book.id}`, title: book.title ?? '' } : { view: mode, title: '' });
    };
    const guard = mode === 'notes-editor' ? undefined : editorLeaveGuard(tabId);
    if (guard) {
      void guard().then(allowed => {
        if (allowed) apply();
      });
    } else {
      apply();
    }
  }, [tabId, navigateTab]);

  const subscribeBookSync = internal?.subscribeBookSync;
  useEffect(() => {
    if (!subscribeBookSync) return;
    return subscribeBookSync({
      onUpdate: (book) => {
        setActiveBook((prev) => (prev && prev.id === book.id ? { ...prev, ...book } : prev));
      },
      onDelete: (bookId) => {
        if (activeBookRef.current?.id === bookId) {
          setActiveBook(null);
          setViewMode('library');
        }
      },
    });
  }, [subscribeBookSync, setViewMode]);

  const openBookForReading = useCallback((book: BookItem) => {
    if (book.workType === 'lecture' && book.filePath && isLectureFormat(book.digitalFormat)) {
      openLecture({ id: book.id, seconds: 0, tabId });
      setViewMode('lectures');
      return;
    }
    clearReaderSelection();
    setActiveBook(book);
    // Read by setViewMode below, before the state update lands.
    activeBookRef.current = book;
    setViewMode('reader');
    setReadingPage(1);
    setSplitOrientation('none');
  }, [tabId, setViewMode, setActiveBook]);

  const closeReaderToLibrary = useCallback(() => {
    clearReaderSelection();
    setViewMode('library');
  }, [setViewMode]);

  const addPageNote = useCallback(async ({ pageNumber, highlightedText, content }: { pageNumber: number; highlightedText?: string; content: string }) => {
    const book = activeBookRef.current;
    if (!content.trim() || !book) return;
    const newNote: PageNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      bookId: book.id,
      pageNumber,
      highlightedText,
      content,
      createdAt: new Date().toISOString(),
    };

    if (typeof window !== 'undefined' && typeof window.electronAPI?.addNote === 'function') {
      try {
        await window.electronAPI.addNote(newNote);
      } catch (err) {
        console.error('[baglib/ui] Failed to persist note to SQLite:', err);
      }
    }

    setBookNotes?.((prev) => [newNote, ...prev]);
  }, [setBookNotes]);

  const deletePageNote = useCallback(async (noteId: string) => {
    if (typeof window !== 'undefined' && typeof window.electronAPI?.deleteNote === 'function') {
      try {
        await window.electronAPI.deleteNote(noteId);
      } catch (err) {
        console.error('[baglib/ui] Failed to delete note from SQLite:', err);
      }
    }
    setBookNotes?.((prev) => prev.filter((n) => n.id !== noteId));
  }, [setBookNotes]);

  const addHighlight = useCallback((pageNumber: number, text: string, color = 'bg-amber-500/30') => {
    if (!text.trim()) return;
    setHighlights((prev) => [
      ...prev,
      { id: `hl-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`, pageNumber, text, color },
    ]);
  }, []);

  return useMemo<TabScopeContextType>(() => ({
    activeBook,
    readingPage,
    totalPages,
    splitOrientation,
    bookNotes,
    highlights,
    viewMode,
    setViewMode,
    openBookForReading,
    closeReaderToLibrary,
    setReadingPage,
    setSplitOrientation,
    addPageNote,
    deletePageNote,
    addHighlight,
  }), [
    activeBook,
    readingPage,
    totalPages,
    splitOrientation,
    bookNotes,
    highlights,
    viewMode,
    setViewMode,
    openBookForReading,
    closeReaderToLibrary,
    addPageNote,
    deletePageNote,
    addHighlight,
  ]);
}

export const TabScope: React.FC<{ tabId: string; children: React.ReactNode }> = ({ tabId, children }) => {
  const tabsCtx = useContext(TabsContext);
  const internal = useContext(TabsInternalContext);
  const scopeValue = useTabScopeState(tabId);
  const snapshotHandlersRef = useRef<TabSnapshotHandlers | null>(null);

  const tab = tabsCtx ? findTab(tabsCtx.state, tabId) : undefined;
  const activeTab = tabsCtx ? getActiveTab(tabsCtx.state) : undefined;
  const isFocused = tabsCtx ? (activeTab ? activeTab.id === tabId : tabsCtx.state.tabs[0]?.id === tabId) : true;
  const location = tab ? currentLocation(tab) : homeLocation();
  const registerTabSnapshot = internal?.registerTabSnapshot;

  // Restore once per mount/wake from the snapshot captured at wake time; never on periodic saves.
  const initialSnapshotRef = useRef(location.snapshot);
  const hasRestoredRef = useRef(false);

  const registerSnapshot = useCallback((handlers: TabSnapshotHandlers) => {
    snapshotHandlersRef.current = handlers;
    registerTabSnapshot?.(tabId, handlers);
    if (!hasRestoredRef.current) {
      hasRestoredRef.current = true;
      if (initialSnapshotRef.current) {
        handlers.restoreState?.(initialSnapshotRef.current);
      }
    }
    return () => {
      if (snapshotHandlersRef.current === handlers) {
        snapshotHandlersRef.current = null;
        registerTabSnapshot?.(tabId, null);
      }
    };
  }, [tabId, registerTabSnapshot]);

  // Keep location reference stable across snapshot/scroll updates so tabResult memo does not churn.
  const locationRef = useRef(location);
  if (
    location.view !== locationRef.current.view ||
    location.target !== locationRef.current.target ||
    location.title !== locationRef.current.title
  ) {
    locationRef.current = location;
  }

  const tabResult = useMemo<UseTabResult>(() => ({
    id: tabId,
    isFocused,
    location: locationRef.current,
    registerSnapshot,
  }), [tabId, isFocused, locationRef.current, registerSnapshot]);

  const publishFocusedScope = internal?.publishFocusedScope;
  const unpublishFocusedScope = internal?.unpublishFocusedScope;

  useLayoutEffect(() => {
    if (isFocused && publishFocusedScope) {
      publishFocusedScope(tabId, scopeValue);
    }
  }, [isFocused, tabId, scopeValue, publishFocusedScope]);

  useLayoutEffect(() => {
    return () => {
      unpublishFocusedScope?.(tabId);
    };
  }, [tabId, unpublishFocusedScope]);

  return (
    <TabContext.Provider value={tabResult}>
      <TabScopeContext.Provider value={scopeValue}>
        {children}
      </TabScopeContext.Provider>
    </TabContext.Provider>
  );
};

export const useWorkspace = (): WorkspaceContextType => {
  const global = useContext(WorkspaceGlobalContext);
  if (!global) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  const localTab = useContext(TabScopeContext);
  const tab = localTab ?? React.use(FocusedTabScopeContext);
  if (!tab) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return useMemo(() => ({ ...global, ...tab }), [global, tab]);
};

export const useTabOptional = (): UseTabResult | null => useContext(TabContext) ?? null;

export const useTab = (): UseTabResult => {
  const tab = useContext(TabContext);
  if (!tab) {
    throw new Error('useTab must be used within a TabScope');
  }
  return tab;
};

/** Optional `useTab()` for views that may be mounted standalone in unit tests without a `TabScope`. */
export const useOptionalTab = (): UseTabResult | null => useContext(TabContext) ?? null;

/**
 * KEY-419: true while this tab is the focused one (always true outside a `TabScope`). A hidden tab stays mounted
 * (keep-alive), so its window-level key handlers would still fire; views check this ref first so only the focused
 * tab acts on keys.
 */
export const useTabKeysActive = (): React.RefObject<boolean> => {
  const tab = useContext(TabContext);
  const active = useRef(tab?.isFocused ?? true);
  useEffect(() => { active.current = tab?.isFocused ?? true; });
  return active;
};

export const useTabsOptional = (): UseTabsResult | null => useContext(TabsContext) ?? null;

export const useTabs = (): UseTabsResult => {
  const tabs = useContext(TabsContext);
  if (!tabs) {
    throw new Error('useTabs must be used within a WorkspaceProvider');
  }
  return tabs;
};
