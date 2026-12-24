'use client';
import { useUndoFeedback } from '../../hooks/useUndoFeedback';

import { ContextMenu } from '../ui/ContextMenu';
import type { MenuItemProps } from '../ui/Menu';
import { contextActions } from '../actions/context-actions';
import { openExplainBack } from '../ai/ExplainBackModal';
import { requestAssistant } from '../ai/AssistantContext';
import { ScreenSettingsMenu } from '../layout/ScreenSettingsMenu';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  Download,
  Upload,
  Filter,
  FolderPlus,
  LayoutGrid,
  Plus,
  Search,
  Sparkles,
  X,
  BookOpen,
  ArrowUpDown,
  MessageSquare,
  ArrowLeft,
  ChevronRight,
  ListChecks,
} from 'lucide-react';
import { useOptionalTab, useThemeLanguage, useWorkspaceLibrary, useWorkspaceShellFlags } from '../context/WorkspaceContext';
import { useAddonEnabled } from '../features/useAddons';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { useAssistant } from '../ai/AssistantContext';
import { BoardsWorkspace } from './BoardsWorkspace';
import { areStudyBoardsVisible } from '../../../shared/boards';
import { PersonalListsHub } from '../lists/PersonalListsHub';
import { SectionLists } from '../lists/SectionLists';
import { listName } from '../lists/PersonalListControls';
import { usePersonalLists } from '../../libs/personal-lists';
import { NoteEditorPane } from './NoteEditorPane';
import type { LectureSeries } from '../../../shared/lecture-series';
import { NOTE_DRAG_TYPE, NameForm, NotesFolderTree, folderName } from './NotesFolderTree';
import { useNoteFolders } from '../../hooks/useNoteFolders';
import { noteFolderOf, noteFolderPath } from '../../../shared/notes-filing';
import { CanvasExportOption, CanvasPagesNote, NotesExportDialog, NotesImportDialog, savedCanvasChoice, useCanvasNotes, type CanvasPages } from './NotesTransferDialog';
import { folderCounts, folderLabels, noteFolders, notePosition, notesInFolder, childFolders, targetFolder, resolveLectureFolder, NOTES_ROOTS, isSavedAyahNote, sectionListsPath, withSectionLists } from '../../../shared/notes-tree';
import { NoteDetailsPane, NoteDetailsPopover } from './NoteDetailsPane';
import { KnowledgeTools } from './KnowledgeTools';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Skeleton } from '../ui/Skeleton';
import { EmptyState } from '../ui/EmptyState';
import { ReadingLogPanel } from './ReadingLogPanel';
import {
  studyBacklinks,
  studyLinks,
  matchesStudyNoteTokens,
  tokenizeStudyQuery,
  studyNoteExcerpt,
  type StudyNote,
} from '../../../shared/study-notes';
import { SEARCH_DEBOUNCE_MS, useDebouncedSearchQuery } from '../../hooks/useDebouncedValue';
import { extractVoiceIdsFromMarkdown } from '../../../shared/voice-notes';

const noteVoiceIdsCache = new WeakMap<StudyNote, readonly string[]>();
function getCachedNoteVoiceIds(note: StudyNote): readonly string[] {
  let ids = noteVoiceIdsCache.get(note);
  if (!ids) {
    ids = extractVoiceIdsFromMarkdown(note.content);
    noteVoiceIdsCache.set(note, ids);
  }
  return ids;
}
import {
  consumeStudyNote,
  isTabEventTarget,
  STUDY_NOTE_OPEN,
  NOTES_FOLDER_OPEN,
  consumeNotesFolder,
} from '../../utils/study-navigation';
import { useOpenStudyLink, type LinkOpenOptions } from '../../utils/use-study-link';
import { usePoemPoets } from '../../hooks/usePoemPoets';
import { consumeSourceSearch, SOURCE_SEARCH_EVENT } from '../../utils/source-search-handoff';
import {
  DEFAULT_WORD_LAYOUT,
  wordLayout,
  type WordLayout,
} from '../../../shared/word-export';
import {
  computeOffsetForIndex,
  computeWindowRange,
  DEFAULT_NOTE_ROW_GAP,
  DEFAULT_NOTE_ROW_HEIGHT,
  DEFAULT_NOTES_OVERSCAN,
} from '../../libs/notes/notes-windowing';

const WORD_LAYOUT_KEY = 'baglib.wordLayout.v1';
const savedWordLayout = (): WordLayout => {
  try {
    return wordLayout(JSON.parse(localStorage.getItem(WORD_LAYOUT_KEY) || 'null'));
  } catch {
    return DEFAULT_WORD_LAYOUT;
  }
};

export type WorkspaceTab = 'notes' | 'boards' | 'lists';
export type NoteSortOrder = 'recent' | 'title' | 'oldest';
export type NoteFilter = 'all' | 'comments' | 'questions' | 'book';

const NOTES_FOLDER_KEY = 'baglib.notes.folder';
export const NotesOverviewView: React.FC = () => {
  const { dir, t, lang } = useThemeLanguage();
  const { researchEditorAvailable } = useWorkspaceShellFlags();
  const { books } = useWorkspaceLibrary();
  const boardsVisible = areStudyBoardsVisible(researchEditorAvailable);
  const [lectureSeries, setLectureSeries] = useState<LectureSeries[]>([]);

  const { notes: allNotes, refresh, upsertNote, removeNote, error, failedSources, loading } = useStudyNotes();
  // Ayahs saved before the lists held them were kept as notes with only a link; the Lists folder shows them now.
  const notes = useMemo(() => allNotes.filter(note => !isSavedAyahNote(note)), [allNotes]);
  const { lists } = usePersonalLists();
  const removeWithUndo = useUndoFeedback();
  const bookById = useMemo(() => new Map(books.map((book) => [book.id, book])), [books]);
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium' }),
    [lang]
  );

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() => {
    try {
      if (boardsVisible && sessionStorage.getItem('baglib:active-board-id')) return 'boards';
    } catch {}
    return 'notes';
  });
  useEffect(() => {
    if (!boardsVisible && activeTab === 'boards') {
      const tmr = window.setTimeout(() => setActiveTab('notes'), 0);
      return () => window.clearTimeout(tmr);
    }
    return undefined;
  }, [boardsVisible, activeTab]);
  const [mobileScreen, setMobileScreen] = useState<'list' | 'editor'>('list');
  // KEY-511: details and links are hidden until they are asked for.
  const [isPanelOpen, setIsPanelOpen] = useState(false);

  const {
    query,
    debouncedQuery,
    setQuery,
    setQueryImmediate,
  } = useDebouncedSearchQuery(() => consumeSourceSearch('notes') ?? '', SEARCH_DEBOUNCE_MS);
  useEffect(() => {
    const onSourceSearch = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string; query?: string }>).detail;
      if (detail?.source === 'notes' && typeof detail.query === 'string') {
        setQueryImmediate(detail.query);
      }
    };
    window.addEventListener(SOURCE_SEARCH_EVENT, onSourceSearch);
    return () => window.removeEventListener(SOURCE_SEARCH_EVENT, onSourceSearch);
  }, [setQueryImmediate]);
  const [sortOrder, setSortOrder] = useState<NoteSortOrder>('recent');
  const [filterMode, setFilterMode] = useState<NoteFilter>('all');
  const [readingWork, setReadingWork] = useState('');
  // KEY-338: folder navigation (the user's mock-up). null = all notes. Remembered between visits.
  const [folder, setFolderState] = useState<string | null>(() => { try { return localStorage.getItem(NOTES_FOLDER_KEY) || null; } catch { return null; } });
  const setFolder = (next: string | null) => { setFolderState(next); try { if (next) localStorage.setItem(NOTES_FOLDER_KEY, next); else localStorage.removeItem(NOTES_FOLDER_KEY); } catch { /* remembered for this session only */ } };
  useEffect(() => {
    let alive = true;
    void window.electronAPI.lectures.series.list().then(rows => {
      if (!alive) return;
      setLectureSeries(rows);
      setFolderState(current => {
        const resolved = resolveLectureFolder(current, rows);
        if (resolved !== current && resolved) {
          try { localStorage.setItem(NOTES_FOLDER_KEY, resolved); } catch { /* The selected folder still works for this session. */ }
        }
        return resolved;
      });
    }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const noteFoldersState = useNoteFolders(notes);
  const baseFiling = noteFoldersState.filing;
  // KEY-703: poetry notes are filed under their poet.
  const poemPoets = usePoemPoets(notes);
  const filing = useMemo(() => (poemPoets.size ? { ...baseFiling, poets: poemPoets } : baseFiling), [baseFiling, poemPoets]);
  const [naming, setNaming] = useState<{ parent: string | null } | { rename: string } | null>(null);
  const foldersKnown = noteFoldersState.ready;
  // A folder that is gone is not kept open.
  if (foldersKnown && folder?.startsWith('my/') && !filing.known.includes(folder)) setFolderState(null);
  const [showEmpty, setShowEmpty] = useState(false);
  const [transfer, setTransfer] = useState<'export' | 'import' | null>(null);
  const [tagFilter, setTagFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [authorFilter, setAuthorFilter] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [editorDraft, setEditorDraft] = useState<{ content?: string; key: number } | null>(null);

  const [boardsCount, setBoardsCount] = useState<number>(0);
  const [openComments, setOpenComments] = useState<Record<string, number>>({});
  const [actionError, setActionError] = useState(false);
  const transcriptionEnabled = useAddonEnabled('transcription');
  const [voiceTranscripts, setVoiceTranscripts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!transcriptionEnabled) return;
    let alive = true;
    const loadVoice = () => {
      void window.electronAPI?.voiceNotes?.listAll?.().then(list => {
        if (!alive || !Array.isArray(list)) return;
        const map: Record<string, string> = {};
        for (const rec of list) {
          if (rec.text) map[rec.id.toLowerCase()] = rec.text;
        }
        setVoiceTranscripts(map);
      }).catch(() => {});
    };
    loadVoice();
    window.addEventListener('baglib:voice-transcript-finalized', loadVoice);
    window.addEventListener('baglib:notes-changed', loadVoice);
    return () => {
      alive = false;
      window.removeEventListener('baglib:voice-transcript-finalized', loadVoice);
      window.removeEventListener('baglib:notes-changed', loadVoice);
    };
  }, [transcriptionEnabled]);

  // Anchor and paragraph focus for deep link scrolling
  const [anchor, setAnchor] = useState<string | null>(null);
  const [focusParagraph, setFocusParagraph] = useState<{ id: string; anchor: string; at: number } | null>(null);

  // Modals & Exports
  const { openWith: openAssistant } = useAssistant();
  const [exported, setExported] = useState<({ folder: string; count: number } & CanvasPages) | null>(null);
  const [wordExported, setWordExported] = useState<({ file: string; count: number } & CanvasPages) | null>(null);
  // KEY-736: whether the canvases go with the Word file or the open-format export.
  const [wordCanvas, setWordCanvas] = useState(false);
  const [openCanvas, setOpenCanvas] = useState(false);
  const [wordOptions, setWordOptions] = useState<WordLayout | null>(null);
  const [wordNoteId, setWordNoteId] = useState<string | null>(null);
  const [openExportIds, setOpenExportIds] = useState<string[] | null>(null);
  const [openFormat, setOpenFormat] = useState<'markdown' | 'csv' | 'latex'>('markdown');
  const [formatBusy, setFormatBusy] = useState(false);
  const [imported, setImported] = useState<number | null>(null);

  // Refresh counts (due cards, boards, comments)
  useEffect(() => {
    let alive = true;
    const loadCounts = async () => {
      try {
        const [counts, boardList] = await Promise.all([
          window.electronAPI?.knowledgeHistory?.commentCounts?.().catch(() => ({})),
          window.electronAPI?.boards?.list?.().catch(() => []),
        ]);
        if (!alive) return;
        if (counts) setOpenComments(counts);
        if (boardList) setBoardsCount(boardList.length);
      } catch {}
    };

    void loadCounts();
    const offStudy = window.electronAPI?.studyNotes?.onChanged?.(() => {
      void loadCounts();
    });
    const offBoards = window.electronAPI?.boards?.onChanged?.(() => {
      void loadCounts();
    });

    const handleSrsReview = () => void loadCounts();
    window.addEventListener('baglib:srs-reviewed', handleSrsReview);
    window.addEventListener('baglib:knowledge-card-saved', handleSrsReview);

    return () => {
      alive = false;
      offStudy?.();
      offBoards?.();
      window.removeEventListener('baglib:srs-reviewed', handleSrsReview);
      window.removeEventListener('baglib:knowledge-card-saved', handleSrsReview);
    };
  }, []);

  const tab = useOptionalTab();
  const tabRef = React.useRef(tab);
  useEffect(() => { tabRef.current = tab; }, [tab]);
  useEffect(() => {
    const show = (event?: Event) => {
      if (event && !isTabEventTarget(tabRef.current, event)) return;
      const path = consumeNotesFolder(tabRef.current);
      if (!path) return;
      setActiveTab('notes'); setMobileScreen('list'); setFolder(path); setQuery(''); setSelectedId(null); setCreatingNew(false); setEditorDraft(null);
      setTagFilter(''); setSubjectFilter(''); setAuthorFilter(''); setFilterMode('all'); setAnchor(null);
    };
    show();
    window.addEventListener(NOTES_FOLDER_OPEN, show);
    return () => window.removeEventListener(NOTES_FOLDER_OPEN, show);
  }, []);

  // Handle cross-workspace events from navigation rail and elsewhere
  useEffect(() => {
    const handleOpenBoards = (e: Event) => {
      if (boardsVisible && isTabEventTarget(tabRef.current, e)) setActiveTab('boards');
    };
    const handleNewNote = (e: Event) => {
      if (!isTabEventTarget(tabRef.current, e)) return;
      setActiveTab('notes');
      setSelectedId(null);
      setCreatingNew(true);
      setEditorDraft({ content: '', key: Date.now() });
      setMobileScreen('editor');
    };
    window.addEventListener('baglib:open-boards', handleOpenBoards);
    window.addEventListener('baglib:new-note', handleNewNote);

    return () => {
      window.removeEventListener('baglib:open-boards', handleOpenBoards);
      window.removeEventListener('baglib:new-note', handleNewNote);
    };
  }, []);

  // Handle deep links and external note targets
  useEffect(() => {
    const consume = (event?: Event) => {
      if (event && !isTabEventTarget(tabRef.current, event)) return;
      const pending = consumeStudyNote(tabRef.current);
      if (!pending) return;
      setActiveTab('notes');
      setMobileScreen('editor');
      if (pending.id) {
        setSelectedId(pending.id);
        setCreatingNew(false);
        setEditorDraft(null);
        setQuery('');
        setFocusParagraph(pending.anchor ? { id: pending.id, anchor: pending.anchor, at: Date.now() } : null);
      } else {
        setSelectedId(null);
        setCreatingNew(true);
        setEditorDraft({ content: pending.content || '', key: Date.now() });
        setAnchor(studyLinks(pending.content || '')[0]?.target || null);
      }
    };
    consume();
    window.addEventListener(STUDY_NOTE_OPEN, consume);
    return () => window.removeEventListener(STUDY_NOTE_OPEN, consume);
  }, []);

  // Paragraph highlight animation
  useEffect(() => {
    if (!focusParagraph) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let element: Element | null = null;
    const clear = () => {
      element?.classList.remove('bg-amber-400/30');
      element?.removeAttribute('data-paragraph-focused');
    };
    // KEY-320: paragraphs render in the editor's preview, which may appear a few frames after the note is selected.
    let frame = 0;
    let tries = 0;
    const find = () => {
      element = document.querySelector(
        `[data-note-preview="${CSS.escape(focusParagraph.id)}"] [data-paragraph="${CSS.escape(focusParagraph.anchor)}"]`
      );
      if (!element) {
        if (++tries < 60) frame = requestAnimationFrame(find);
        return;
      }
      element.scrollIntoView({ block: 'center', behavior: 'smooth' });
      element.classList.add('bg-amber-400/30');
      element.setAttribute('data-paragraph-focused', 'true');
      timer = setTimeout(clear, 2200);
    };
    frame = requestAnimationFrame(find);
    return () => {
      cancelAnimationFrame(frame);
      if (timer) clearTimeout(timer);
      clear();
    };
  }, [focusParagraph, notes]);

  const { openLink } = useOpenStudyLink();

  // Navigate study references
  const openTarget = async (target: string, options?: LinkOpenOptions) => {
    setActionError(false);
    try {
      if (target.startsWith('note:')) {
        const noteId = target.slice(5).split('#')[0];
        if (!notes.some((n) => n.id === noteId)) throw new Error('missing-note');
      }
      await openLink(target, options);
    } catch {
      setActionError(true);
    }
  };

  // Filtered and sorted notes list
  const folderNoteCounts = useMemo(() => withSectionLists(folderCounts(notes, lectureSeries, filing), lists), [notes, lectureSeries, filing, lists]);
  const folderNames = useMemo(() => { const names = folderLabels(notes, lectureSeries, filing); for (const path of folderNoteCounts.keys()) { const place = sectionListsPath(path), list = place?.list && lists.find(item => item.id === place.list); if (list) names.set(path, listName(list, t)); } return names; }, [notes, lectureSeries, filing, folderNoteCounts, lists, t]);
  const listsFolder = sectionListsPath(folder);
  const noteBooks = (note: { id: string; content: string; workId?: string; sourceRef?: string }) => noteFolders(note, lectureSeries, filing).filter(path => path.startsWith('library/')).map(path => bookById.get(path.slice(8))).filter((book): book is NonNullable<typeof book> => !!book);
  const filteredNotes = useMemo(() => {
    const scoped = notesInFolder(notes, folder, lectureSeries, filing);
    const queryTokens = debouncedQuery ? tokenizeStudyQuery(debouncedQuery) : null;
    return scoped
      .filter((note) => {
        if (tagFilter && !note.tags.includes(tagFilter)) return false;
        if (subjectFilter && !noteBooks(note).some(book => [...(book.categories ?? []), book.primaryCategory?.nameAr, book.primaryCategory?.nameEn].includes(subjectFilter))) return false;
        if (authorFilter && !noteBooks(note).some(book => book.author === authorFilter)) return false;
        if (filterMode === 'comments' && (openComments[note.id] ?? 0) <= 0) {
          return false;
        }
        if (filterMode === 'book' && readingWork && note.workId !== readingWork) {
          return false;
        }
        if (anchor && !studyBacklinks([note], anchor).length) {
          return false;
        }
        if (queryTokens && queryTokens.length > 0) {
          const bookTitle = note.workId ? (bookById.get(note.workId)?.title || '') : '';
          let voiceText = '';
          if (transcriptionEnabled) {
            const voiceIds = getCachedNoteVoiceIds(note);
            if (voiceIds.length > 0) {
              voiceText = voiceIds.map(id => voiceTranscripts[id] || '').filter(Boolean).join(' ');
            }
          }
          return matchesStudyNoteTokens(note, queryTokens, { bookTitle, voiceText });
        }
        return true;
      })
      .sort((a, b) => {
        if (sortOrder === 'title') {
          return (a.title || '').localeCompare(b.title || '', lang === 'ar' ? 'ar' : 'en');
        }
        // KEY-338: ids are random UUIDs, so date order uses the edit time. Inside a surah, poem or lecture the
        // default order follows the text (ayah, verse, moment), as in the mock-up.
        if (sortOrder === 'oldest') {
          return a.updatedAt.localeCompare(b.updatedAt);
        }
        if (folder && folder.includes('/')) {
          const position = notePosition(a, folder, lectureSeries, filing) - notePosition(b, folder, lectureSeries, filing);
          if (position) return position;
        }
        return b.updatedAt.localeCompare(a.updatedAt);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, folder, tagFilter, subjectFilter, authorFilter, filterMode, readingWork, anchor, debouncedQuery, bookById, openComments, sortOrder, lang, lectureSeries, filing, transcriptionEnabled, voiceTranscripts]);
  const allTags = useMemo(() => [...new Set(notesInFolder(notes, folder, lectureSeries, filing).flatMap(note => note.tags))].sort(), [notes, folder, lectureSeries, filing]);
  const folderBooks = useMemo(() => [...new Map(notesInFolder(notes, folder, lectureSeries, filing).flatMap(noteBooks).map(book => [book.id, book])).values()],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notes, folder, books, lectureSeries, filing]);
  const allSubjects = useMemo(() => [...new Set(folderBooks.flatMap(book => [...(book.categories ?? []), (lang === 'ar' ? book.primaryCategory?.nameAr : book.primaryCategory?.nameEn) ?? ''].filter(Boolean)))].sort(), [folderBooks, lang]);
  const allAuthors = useMemo(() => [...new Set(folderBooks.map(book => book.author).filter(Boolean))].sort(), [folderBooks]);
  const folderTitle = folder ? folderName(folder, t, lang, folderNames, books) : t('notesFolderAll');
  const crumbs = folder ? folder.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/')) : [];
  // KEY-345: for the folder-tree export, each note's full Notes path (Quran › 2. Al-Baqarah), as display names.
  const exportFolders = useMemo(() => Object.fromEntries(filteredNotes.map(note => {
    const path = noteFolders(note, lectureSeries, filing).find(candidate => !folder || candidate === folder || candidate.startsWith(folder + '/')) ?? 'other';
    const parts = path.split('/');
    return [note.id, parts.map((_, index) => parts.slice(0, index + 1).join('/')).map(segment => folderName(segment, t, lang, folderNames, books))];
  })), [filteredNotes, folder, t, lang, folderNames, books, lectureSeries, filing]);

  // Select first note automatically if none selected on desktop
  const activeNote = useMemo(() => {
    if (creatingNew) return null;
    if (selectedId) {
      return notes.find((n) => n.id === selectedId) || null;
    }
    return filteredNotes[0] || null;
  }, [notes, selectedId, creatingNew, filteredNotes]);

  // Windowing state for the notes list pane so large note collections only render visible rows + overscan.
  const listScrollerRef = useRef<HTMLDivElement>(null);
  const rowHeightsRef = useRef<Map<string, number>>(new Map());
  const scrollRafRef = useRef<number>(0);
  const heightRafRef = useRef<number>(0);
  const [listScrollTop, setListScrollTop] = useState(0);
  const [listViewportHeight, setListViewportHeight] = useState(0);
  const [rowHeightsVersion, setRowHeightsVersion] = useState(0);

  useEffect(() => {
    if (activeTab !== 'notes' || filterMode === 'questions') return;
    const node = listScrollerRef.current;
    if (!node) return;
    const syncHeight = () => {
      const h = node.clientHeight;
      if (h > 0) setListViewportHeight((prev) => (prev === h ? prev : h));
    };
    syncHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncHeight);
    observer.observe(node);
    return () => observer.disconnect();
  }, [activeTab, filterMode]);

  useEffect(() => () => {
    if (typeof cancelAnimationFrame === 'function') {
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
      if (heightRafRef.current) cancelAnimationFrame(heightRafRef.current);
    }
  }, []);

  const handleListScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    const nextTop = event.currentTarget.scrollTop;
    if (typeof requestAnimationFrame === 'function') {
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = 0;
        setListScrollTop(nextTop);
      });
    } else {
      setListScrollTop(nextTop);
    }
  }, []);

  const measureNoteRow = useCallback((noteId: string, node: HTMLElement | null) => {
    if (!node) return;
    const measured = node.offsetHeight;
    if (typeof measured !== 'number' || !Number.isFinite(measured) || measured <= 0) return;
    const prev = rowHeightsRef.current.get(noteId);
    if (prev !== undefined && Math.abs(prev - measured) <= 1) return;
    rowHeightsRef.current.set(noteId, measured);
    if (typeof requestAnimationFrame === 'function') {
      if (!heightRafRef.current) {
        heightRafRef.current = requestAnimationFrame(() => {
          heightRafRef.current = 0;
          setRowHeightsVersion((v) => v + 1);
        });
      }
    } else {
      setRowHeightsVersion((v) => v + 1);
    }
  }, []);

  const filteredNoteIds = useMemo(() => filteredNotes.map((n) => n.id), [filteredNotes]);
  const noteWindow = useMemo(
    () =>
      computeWindowRange(
        filteredNoteIds,
        rowHeightsRef.current,
        listScrollTop,
        listViewportHeight,
        DEFAULT_NOTES_OVERSCAN,
        DEFAULT_NOTE_ROW_HEIGHT,
        DEFAULT_NOTE_ROW_GAP,
      ),
    // rowHeightsVersion intentionally triggers recalculation when measured row heights settle
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredNoteIds, listScrollTop, listViewportHeight, rowHeightsVersion],
  );
  const visibleNotes = useMemo(
    () => filteredNotes.slice(noteWindow.startIndex, noteWindow.endIndex),
    [filteredNotes, noteWindow.startIndex, noteWindow.endIndex],
  );

  const scrollNoteIntoView = useCallback((index: number) => {
    const scroller = listScrollerRef.current;
    if (!scroller || index < 0 || index >= filteredNoteIds.length) return;
    const { top, height } = computeOffsetForIndex(
      filteredNoteIds,
      rowHeightsRef.current,
      index,
      DEFAULT_NOTE_ROW_HEIGHT,
      DEFAULT_NOTE_ROW_GAP,
    );
    const viewTop = scroller.scrollTop;
    const viewHeight = scroller.clientHeight || 640;
    const viewBottom = viewTop + viewHeight;
    if (top < viewTop) {
      scroller.scrollTop = top;
      setListScrollTop(top);
    } else if (top + height > viewBottom) {
      const nextTop = Math.max(0, top + height - viewHeight + 8);
      scroller.scrollTop = nextTop;
      setListScrollTop(nextTop);
    }
  }, [filteredNoteIds]);

  // Keep programmatically selected note scrolled into view across virtualized rows.
  useEffect(() => {
    if (!selectedId || creatingNew) return;
    const idx = filteredNoteIds.indexOf(selectedId);
    if (idx >= 0) scrollNoteIntoView(idx);
  }, [selectedId, creatingNew, filteredNoteIds, scrollNoteIntoView]);

  const handleListKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
      return;
    }
    if (filteredNotes.length === 0) return;
    const currentId = (!creatingNew && activeNote?.id) || selectedId;
    const currentIndex = currentId ? filteredNotes.findIndex((n) => n.id === currentId) : -1;
    let nextIndex = -1;
    if (event.key === 'ArrowDown') {
      nextIndex = currentIndex < 0 ? 0 : Math.min(filteredNotes.length - 1, currentIndex + 1);
    } else if (event.key === 'ArrowUp') {
      nextIndex = currentIndex <= 0 ? 0 : currentIndex - 1;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = filteredNotes.length - 1;
    } else if (event.key === 'Enter' && currentIndex >= 0) {
      event.preventDefault();
      handleSelectNote(filteredNotes[currentIndex].id);
      return;
    } else {
      return;
    }
    event.preventDefault();
    const nextNote = filteredNotes[nextIndex];
    if (!nextNote) return;
    setSelectedId(nextNote.id);
    setCreatingNew(false);
    setEditorDraft(null);
    scrollNoteIntoView(nextIndex);
  }, [filteredNotes, creatingNew, activeNote, selectedId, scrollNoteIntoView]);

  const folderItems = (noteId: string): MenuItemProps[] => {
    const filed = new Set(noteFoldersState.mine.notes[noteId] ?? []);
    const here = noteFolderOf(folder);
    const all = noteFoldersState.mine.folders.map(item => ({ item, path: noteFolderPath(noteFoldersState.mine, item.id) })).filter((entry): entry is { item: typeof entry.item; path: string } => !!entry.path)
      .map(entry => ({ ...entry, label: entry.path.split('/').slice(1).map((_, index, parts) => filing.labels.get(`my/${parts.slice(0, index + 1).join('/')}`) ?? '').join(' › ') })).sort((a, b) => a.label.localeCompare(b.label, lang));
    return [
      { id: 'add-to-folder', label: t('notesFolderAddTo'), icon: <FolderPlus className="size-3.5" />, children: [
        ...all.map(({ item, label }) => ({ id: `folder-${item.id}`, label: <bdi>{filed.has(item.id) ? `✓ ${label}` : label}</bdi>, onClick: () => noteFoldersState.file(noteId, item.id, !filed.has(item.id)) })),
        { id: 'folder-new', label: t('notesFolderNew'), onClick: () => { setNaming({ parent: null }); } },
      ] },
      ...(here && filed.has(here) ? [{ id: 'take-out', label: t('notesFolderTakeOut'), onClick: () => noteFoldersState.file(noteId, here, false) }] : []),
    ];
  };

  const handleSelectNote = (noteId: string) => {
    setSelectedId(noteId);
    setCreatingNew(false);
    setEditorDraft(null);
    setMobileScreen('editor');
  };

  const handleStartNewNote = () => {
    setSelectedId(null);
    setCreatingNew(true);
    setEditorDraft({ content: '', key: Date.now() });
    setMobileScreen('editor');
  };

  const handleRemoveNote = async (note: StudyNote) => {
    try {
      await removeWithUndo(note.knowledgeId || note.id, async () => {
        if (note.workId || note.knowledgeId) await window.electronAPI.knowledge.delete(note.knowledgeId || note.id);
        else await window.electronAPI.studyNotes.remove(note.id);
      }, refresh);
      removeNote(note.id);
      window.dispatchEvent(new CustomEvent('baglib:notes-changed', { detail: { action: 'remove', id: note.id } }));
      if (selectedId === note.id) {
        setSelectedId(null);
        setMobileScreen('list');
      }
    } catch {
      setActionError(true);
    }
  };

  // KEY-776: Duplicate, as in the Editor: a new note with the same text, tags and book, opened at once.
  const handleDuplicateNote = async (note: StudyNote) => {
    try {
      const copy = await window.electronAPI.studyNotes.save({
        id: crypto.randomUUID(),
        title: `${note.title.trim() || t('dashScratchpadGeneralNote')} (${t('noteDuplicateSuffix')})`,
        content: note.content,
        aliases: [],
        tags: note.tags,
        workId: note.workId || undefined,
      });
      upsertNote(copy);
      // The copy goes into the same folders as the note.
      for (const folder of noteFoldersState.mine.notes[note.id] ?? []) void noteFoldersState.file(copy.id, folder, true);
      window.dispatchEvent(new CustomEvent('baglib:notes-changed', { detail: { action: 'save', id: copy.id } }));
      setSelectedId(copy.id);
    } catch {
      setActionError(true);
    }
  };

  const handleMemorizeNote = async (note: StudyNote) => {
    try {
      const card = await window.electronAPI.knowledgeCards.save({
        front: note.title || note.content,
        back: note.content,
        sourceKind: 'note',
        sourceRef: `note:${note.id}`,
        sourceLabel: note.title,
        workId: note.workId,
      });
      await window.electronAPI.knowledgeCards.setMemorizing(card.id, true);
      window.dispatchEvent(new CustomEvent('baglib:knowledge-card-saved'));
      setActionError(false);
    } catch {
      setActionError(true);
    }
  };

  const wordExportIds = useMemo(() => wordOptions ? (wordNoteId ? [wordNoteId] : filteredNotes.map(note => note.id)) : null, [wordOptions, wordNoteId, filteredNotes]);
  const wordCanvasCount = useCanvasNotes(wordExportIds, wordOptions !== null);
  const openCanvasCount = useCanvasNotes(openExportIds, openExportIds !== null);

  const exportMarkdown = (ids = filteredNotes.map((n) => n.id)) => {
    setActionError(false);
    setOpenCanvas(savedCanvasChoice());
    setOpenFormat('markdown');
    setOpenExportIds(ids);
  };

  const exportOpenFormat = async () => {
    if (!openExportIds || formatBusy) return;
    setFormatBusy(true);
    setActionError(false);
    setExported(null);
    setWordExported(null);
    try {
      const result = await window.electronAPI.studyNotes.exportOpenFormat(openExportIds, openFormat, openCanvas && openCanvasCount ? lang : undefined);
      if (result) { setExported(result); setOpenExportIds(null); }
    } catch {
      setActionError(true);
    } finally {
      setFormatBusy(false);
    }
  };

  const exportWord = async (layout: WordLayout) => {
    setActionError(false);
    setWordExported(null);
    setExported(null);
    setWordOptions(null);
    try {
      localStorage.setItem(WORD_LAYOUT_KEY, JSON.stringify(layout));
    } catch {}
    try {
      const ids = wordNoteId ? [wordNoteId] : filteredNotes.map((n) => n.id);
      const result = await window.electronAPI.studyNotes.exportWord(ids, lang, layout, wordCanvas && wordCanvasCount ? lang : undefined);
      if (result) setWordExported(result);
    } catch {
      setActionError(true);
    }
  };

  return (
    <section
      data-notes-overview
      aria-label={t('notesWorkspaceTitle')}
      className="flex-1 min-h-0 flex flex-col bg-canvas select-none overflow-hidden"
      dir={dir}
    >
      {/* Workspace Header Tabs Bar (hidden in focused Review mode) */}
      {(
        <header className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-subtle bg-surface">
          <div className="flex items-center gap-1 sm:gap-2">
            <h1 className="sr-only" title={t('notesWorkspaceTitle')}>
              {t('myNotesTitle')} — {t('myNotesDesc')}
            </h1>
            {/* Notes Tab */}
            <button
              type="button"
              onClick={() => setActiveTab('notes')}
              data-notes-tab="notes"
              className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeTab === 'notes'
                  ? 'bg-primary text-primary-contrast shadow-xs'
                  : 'text-muted hover:text-main hover:bg-canvas'
              }`}
            >
              <FileText className="size-4" />
              <span>{t('notesTabNotes')}</span>
              <span
                className={`text-[11px] px-1.5 py-0.2 rounded-full tabular-nums ${
                  activeTab === 'notes'
                    ? 'bg-white/20 text-white'
                    : 'bg-canvas border border-subtle text-muted'
                }`}
              >
                {notes.length}
              </span>
            </button>

            {/* Boards Tab (visible only when boards are not retired or Research Editor is unavailable) */}
            {boardsVisible && (
              <button
                type="button"
                onClick={() => setActiveTab('boards')}
                data-notes-tab="boards"
                data-notes-boards
                aria-label={t('boardsOpen')}
                title={t('boardsOpen')}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  activeTab === 'boards'
                    ? 'bg-primary text-primary-contrast shadow-xs'
                    : 'text-muted hover:text-main hover:bg-canvas'
                }`}
              >
                <LayoutGrid className="size-4" />
                <span>{t('notesTabBoards')}</span>
                {boardsCount > 0 && (
                  <span
                    className={`text-[11px] px-1.5 py-0.2 rounded-full tabular-nums ${
                      activeTab === 'boards'
                        ? 'bg-white/20 text-white'
                        : 'bg-canvas border border-subtle text-muted'
                    }`}
                  >
                    {boardsCount}
                  </span>
                )}
              </button>
            )}

            {/* Personal lists hub (KEY-386) */}
            <button
              type="button"
              onClick={() => setActiveTab('lists')}
              data-notes-tab="lists"
              className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeTab === 'lists'
                  ? 'bg-primary text-primary-contrast shadow-xs'
                  : 'text-muted hover:text-main hover:bg-canvas'
              }`}
            >
              <ListChecks className="size-4" />
              <span>{t('notesTabLists')}</span>
            </button>
          </div>

          {/* Quick Actions in Workspace Header */}
          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'notes' && (
              <>
                {/* One Export and one Import (KEY-345); Word, Markdown and BagLib Markdown are inside them (2026-12-03). */}
                <Button variant="secondary" size="sm" data-notes-export disabled={!filteredNotes.length} onClick={() => setTransfer('export')} icon={<Download className="size-3.5" />}>{t('notesExport')}</Button>
                <Button variant="secondary" size="sm" data-notes-import onClick={() => setTransfer('import')} icon={<Upload className="size-3.5" />}>{t('notesImport')}</Button>

                <Button
                  variant="ghost"
                  size="sm"
                  data-notes-assistant
                  onClick={() => openAssistant({ sources: (filteredNotes.length <= 10 && filteredNotes.length < notes.length ? filteredNotes : []).map(note => ({ target: `note:${note.id}`, label: note.title || note.content.slice(0, 60) })) })}
                  icon={<Sparkles className="size-3.5 text-amber-500" />}
                 aria-label={t('assistantOpen')}>
                  <span className="hidden sm:inline">{t('assistantOpen')}</span>
                </Button>

                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleStartNewNote}
                  icon={<Plus className="size-3.5" />}
                  data-new-note-button
                >
                  {t('studyNewNote')}
                </Button>
              </>
            )}
            <ScreenSettingsMenu screen="notes" />
          </div>
        </header>
      )}

      {/* Global Modals / Panels */}

      {/* Word Layout Options form */}
      {wordOptions && (
        <form
          data-word-options
          aria-label={t('wordOptionsTitle')}
          data-word-note={wordNoteId || undefined}
          onSubmit={(event) => {
            event.preventDefault();
            void exportWord(wordOptions);
          }}
          className="m-4 flex flex-wrap items-end gap-3 rounded-2xl border border-subtle bg-surface p-4 text-sm shadow-md"
        >
          <strong className="basis-full text-xs font-bold text-main">
            {t('wordOptionsTitle')}
          </strong>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              data-word-contents
              checked={wordOptions.contents}
              onChange={(e) => setWordOptions({ ...wordOptions, contents: e.target.checked })}
            />
            {t('wordContents')}
          </label>
          <CanvasExportOption count={wordCanvasCount} checked={wordCanvas} onChange={setWordCanvas} t={t} />
          <label className="flex flex-col gap-1 text-xs">
            {t('wordPageSize')}
            <select
              data-word-page
              value={wordOptions.pageSize}
              onChange={(e) =>
                setWordOptions(wordLayout({ ...wordOptions, pageSize: e.target.value }))
              }
              className="rounded-lg border border-subtle bg-canvas px-2.5 py-1 text-sm outline-none"
            >
              <option value="a4">A4</option>
              <option value="letter">{t('wordPageLetter')}</option>
              <option value="a5">A5</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            {t('wordMargins')}
            <select
              data-word-margins
              value={wordOptions.margins}
              onChange={(e) =>
                setWordOptions(wordLayout({ ...wordOptions, margins: e.target.value }))
              }
              className="rounded-lg border border-subtle bg-canvas px-2.5 py-1 text-sm outline-none"
            >
              <option value="normal">{t('wordMarginNormal')}</option>
              <option value="narrow">{t('wordMarginNarrow')}</option>
              <option value="wide">{t('wordMarginWide')}</option>
            </select>
          </label>
          <span className="ms-auto flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => setWordOptions(null)}>
              {t('cancel')}
            </Button>
            <Button variant="primary" size="sm" type="submit" data-word-go>
              {t('wordExportGo')}
            </Button>
          </span>
        </form>
      )}

      <NotesExportDialog open={transfer === 'export'} onClose={() => setTransfer(null)} t={t} folderTitle={folderTitle} ids={filteredNotes.map(note => note.id)} folders={exportFolders}
        lang={lang} onDone={result => setExported(result)} onWord={canvas => { setWordNoteId(null); setWordCanvas(canvas); setWordOptions(savedWordLayout()); }} />
      <NotesImportDialog open={transfer === 'import'} onClose={() => setTransfer(null)} t={t} folder={folder} folderTitle={folderTitle} onDone={count => { setImported(count); void refresh(); }} />
      <Modal open={openExportIds !== null} onClose={() => { if (!formatBusy) setOpenExportIds(null); }} title={t('notesOpenFormats')}>
        <div className="space-y-4 p-4 text-sm leading-relaxed" data-notes-format-options>
          <label className="flex flex-col gap-2">
            {t('notesExportFormat')}
            <select data-notes-format value={openFormat} disabled={formatBusy} onChange={event => setOpenFormat(event.target.value as typeof openFormat)} className="rounded-lg border border-subtle bg-surface p-2 text-start">
              <option value="markdown">{t('notesFormatMarkdown')}</option>
              <option value="csv">{t('notesFormatCsv')}</option>
              <option value="latex">{t('notesFormatLatex')}</option>
            </select>
          </label>
          <p data-notes-format-loss>{t(openFormat === 'markdown' ? 'notesMarkdownLoss' : openFormat === 'csv' ? 'notesCsvLoss' : 'notesLatexLoss')}</p>
          <p>{t('notesAllFormatsLoss')}</p>
          <CanvasExportOption count={openCanvasCount} checked={openCanvas} onChange={setOpenCanvas} t={t} />
          {actionError && <p role="alert" className="text-danger">{t('studyActionFailed')}</p>}
          <Button variant="primary" disabled={formatBusy} onClick={() => void exportOpenFormat()} data-notes-format-go>{t('wordExportGo')}</Button>
        </div>
      </Modal>
      {imported !== null && <p role="status" data-notes-imported className="mx-4 mt-2 text-sm leading-relaxed">{t('notesImportDone', { count: imported })}</p>}
      {/* Export Notifications */}
      {wordExported && (
        <p
          role="status"
          data-notes-word-exported
          className="mx-4 mt-2 p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed"
        >
          {t('notesExportWordDone', { count: wordExported.count })}{' '}
          <bdi dir="ltr" className="break-all font-mono">
            {wordExported.file}
          </bdi>
          <CanvasPagesNote result={wordExported} t={t} />
        </p>
      )}

      {exported && (
        <p
          role="status"
          data-notes-exported
          className="mx-4 mt-2 p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed"
        >
          {t('notesExportDone', { count: exported.count })}{' '}
          <bdi dir="ltr" className="break-all font-mono">
            {exported.folder}
          </bdi>
          <CanvasPagesNote result={exported} t={t} />
        </p>
      )}

      {/* Load error banner */}
      {error && (
        <div role="alert" className="mx-4 mt-2 p-3 rounded-xl border border-amber-500/40 text-sm leading-loose space-y-2 bg-amber-500/10">
          <p>{t('studyLoadFailed')}</p>
          <p>{failedSources.map(source => t(source === 'notes' ? 'studyLoadPersonalSource' : 'studyLoadKnowledgeSource')).join(' · ')}</p>
          <button
            type="button"
            disabled={loading}
            onClick={() => void refresh()}
            className="rounded-lg border border-subtle px-3 py-1 hover:bg-surface disabled:opacity-50 text-xs"
          >
            {t('lookupRetry')}
          </button>
        </div>
      )}

      {/* Action error banner */}
      {actionError && (
        <p role="alert" className="mx-4 mt-2 p-2 rounded-lg bg-danger/10 text-danger text-xs">
          {t('studyActionFailed')}
        </p>
      )}

      {/* TAB 1: 3-PART NOTES WORKSPACE */}
      {activeTab === 'notes' && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* KEY-338: folder tree (desktop); on narrow screens the breadcrumb and sub-folder chips drill down instead. */}
          <aside data-notes-tree-pane className="hidden lg:flex w-64 shrink-0 flex-col border-e border-subtle bg-surface min-h-0 select-none">
            <div className="flex items-center justify-between gap-2 border-b border-subtle px-3 py-2.5">
              <h3 className="text-sm font-bold">{t('notesFoldersLabel')}</h3>
              <button type="button" data-notes-folder-new onClick={() => setNaming({ parent: noteFolderOf(folder) })} aria-label={t('notesFolderNew')} title={t('notesFolderNew')} className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main"><FolderPlus className="size-4" /></button>
            </div>
            <NotesFolderTree counts={folderNoteCounts} labels={folderNames} books={books} folder={folder} onSelect={next => { setFolder(next); setTagFilter(''); setSubjectFilter(''); setAuthorFilter(''); }} showEmpty={showEmpty} t={t} lang={lang}
              filing={filing} editing={naming} onEditing={setNaming} onCreate={(name, parent) => { noteFoldersState.create(name, parent); }} onRename={(id, name) => void noteFoldersState.rename(id, name)}
              onRemove={(id, name) => { if (window.confirm(t('notesFolderDeleteConfirm', { name }))) void noteFoldersState.remove(id); }} onFile={(note, id) => void noteFoldersState.file(note, id, true)} />
            {noteFoldersState.failed && <p role="alert" className="px-3 pb-2 text-xs text-danger">{t('notesFolderSaveFailed')}</p>}
          </aside>
          {listsFolder && <SectionLists key={folder} root={listsFolder.root} list={listsFolder.list} lists={lists} title={crumbs.map(path => folderName(path, t, lang, folderNames, books)).join(' › ')} onBack={() => setFolder(crumbs.length > 1 ? crumbs[crumbs.length - 2] : null)} />}
          {/* PANE 1: NOTES LIST (Visible if desktop or mobileScreen === 'list') */}
          {!listsFolder && <><aside
            data-notes-list-pane
            className={`w-full md:w-72 lg:w-80 shrink-0 border-e border-subtle bg-surface flex flex-col min-h-0 select-none ${
              mobileScreen === 'editor' ? 'hidden md:flex' : 'flex'
            }`}
          >
            {/* Search and Filters Header */}
            <div className="p-3 border-b border-subtle space-y-2.5 bg-canvas/40">
              {/* KEY-338: breadcrumb (Notes › Quran › 2. Al-Baqarah) with a back arrow, as in the mock-up. */}
              <nav data-notes-breadcrumb aria-label={t('notesFoldersLabel')} className="flex min-w-0 items-center gap-1 text-xs">
                {folder && <button type="button" data-notes-folder-up onClick={() => setFolder(crumbs.length > 1 ? crumbs[crumbs.length - 2] : null)} aria-label={t('bayanBack')} title={t('bayanBack')} className="shrink-0 rounded p-1 text-amber-700 hover:bg-surface dark:text-amber-300"><ArrowLeft className="size-3.5 rtl:rotate-180" /></button>}
                <button type="button" onClick={() => setFolder(null)} className={`shrink-0 ${folder ? 'text-amber-700 hover:underline dark:text-amber-300' : 'font-bold text-main'}`}>{t('notesFolderAll')}</button>
                {crumbs.map((path, index) => <React.Fragment key={path}><ChevronRight className="size-3 shrink-0 text-muted rtl:rotate-180" aria-hidden="true" />
                  <button type="button" onClick={() => setFolder(path)} dir="auto" className={`min-w-0 truncate ${index === crumbs.length - 1 ? 'font-bold text-main' : 'text-amber-700 hover:underline dark:text-amber-300'}`}>{folderName(path, t, lang, folderNames, books)}</button></React.Fragment>)}
              </nav>
              {/* Narrow screens: the sub-folders of the current folder, so the tree can be walked without the side pane. */}
              {(() => { const kids = folder ? (folder === 'other' ? [] : childFolders(folderNoteCounts, folder, filing)) : NOTES_ROOTS.filter(root => folderNoteCounts.get(root) || folderNoteCounts.has(`${root}/lists`) || (root === 'my' && filing.known.length)); return kids.length ? <div data-notes-subfolders className="flex gap-1.5 overflow-x-auto pb-0.5 lg:hidden">{kids.map(path => <button key={path} type="button" data-notes-folder={path} onClick={() => setFolder(path)} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-subtle bg-surface px-2.5 py-1 text-xs"><span dir="auto" className="max-w-40 truncate">{folderName(path, t, lang, folderNames, books)}</span><span className="text-muted tabular-nums">{(folderNoteCounts.get(path) ?? 0).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}</span></button>)}</div> : null; })()}
              {naming && 'parent' in naming && <div className="lg:hidden"><NameForm depth={1} initial="" action={t('notesFolderCreate')} t={t} onDone={name => { if (name) noteFoldersState.create(name, naming.parent); setNaming(null); }} /></div>}
              <label className="flex items-center gap-2 rounded-xl border border-subtle bg-surface px-3 py-1.5 text-xs">
                <Search className="size-3.5 text-muted shrink-0" />
                <input
                  type="search"
                  data-notes-search
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={folder ? t('notesFolderSearch', { folder: folderTitle }) : t('studySearchNotes')}
                  aria-label={t('studySearchNotes')}
                  className="w-full min-w-0 bg-transparent outline-none text-main placeholder:text-muted"
                />
                {query && (
                  <button type="button" onClick={() => setQuery('')} className="text-muted" aria-label={t('searchClearQuery')}>
                    <X className="size-3" />
                  </button>
                )}
              </label>

              {/* Filters & Sort Controls */}
              <div className="flex items-center justify-between gap-2 text-xs">
                {/* Filter Selector */}
                <div className="flex min-w-0 flex-1 items-center gap-1">
                  <Filter className="size-3 text-muted shrink-0" />
                  <select
                    value={filterMode}
                    onChange={(e) => setFilterMode(e.target.value as NoteFilter)}
                    className="min-w-0 w-full truncate bg-transparent text-xs text-muted outline-none cursor-pointer"
                  >
                    <option value="all">{t('notesFilterAll')}</option>
                    <option value="comments">{t('commentsOnlyOpen', { count: Object.values(openComments).reduce((sum, count) => sum + count, 0) })}</option>
                    <option value="questions">{t('waveQuestions')}</option>
                    <option value="book">{t('notesFilterBook')}</option>
                  </select>
                </div>

                {/* Sort Selector */}
                <div className="flex shrink-0 items-center gap-1">
                  <ArrowUpDown className="size-3 text-muted shrink-0" />
                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value as NoteSortOrder)}
                    className="bg-transparent text-xs text-muted outline-none cursor-pointer"
                  >
                    <option value="recent">{t('notesSortRecent')}</option>
                    <option value="title">{t('notesSortTitle')}</option>
                    <option value="oldest">{t('notesSortOldest')}</option>
                  </select>
                </div>
              </div>

              {/* KEY-338: filter chips (Tag, Subject, Author) for the current folder, and "Show empty folders". */}
              <div data-notes-filter-chips className="flex flex-wrap items-center gap-1.5 text-xs">
                {([['tag', tagFilter, setTagFilter, allTags, 'notesFilterTag'], ['subject', subjectFilter, setSubjectFilter, allSubjects, 'notesFilterSubject'], ['author', authorFilter, setAuthorFilter, allAuthors, 'notesFilterAuthor']] as const).map(([id, value, set, options, label]) => (options.length > 0 || value) && (
                  value ? <span key={id} data-notes-chip={id} className="inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2.5 py-1 font-medium text-emerald-800 dark:text-emerald-200"><bdi>{t(label)}: {value}</bdi><button type="button" onClick={() => set('')} aria-label={t('notesFilterClear')} title={t('notesFilterClear')}><X className="size-3" /></button></span>
                    : <label key={id} data-notes-chip={id} className="inline-flex items-center rounded-full border border-subtle bg-surface px-2.5 py-1 text-muted"><span className="sr-only">{t(label)}</span><select value="" onChange={event => set(event.target.value)} aria-label={t(label)} className="max-w-32 bg-transparent outline-none"><option value="">{t(label)}</option>{options.map(option => <option key={option} value={option}>{option}</option>)}</select></label>
                ))}
                <button type="button" onClick={() => setNaming({ parent: noteFolderOf(folder) })} className="inline-flex items-center gap-1 rounded-full border border-subtle bg-surface px-2.5 py-1 lg:hidden"><FolderPlus className="size-3" />{t('notesFolderNew')}</button>
                <label className="ms-auto inline-flex cursor-pointer items-center gap-1.5 text-muted"><input type="checkbox" data-notes-show-empty checked={showEmpty} onChange={event => setShowEmpty(event.target.checked)} className="accent-amber-600" />{t('notesShowEmpty')}</label>
              </div>

              {/* Work Selector if Filter is 'book' */}
              {filterMode === 'book' && (
                <select
                  data-reading-log-book
                  aria-label={t('waveReadingLog')}
                  value={readingWork}
                  onChange={(e) => setReadingWork(e.target.value)}
                  className="w-full bg-surface border border-subtle rounded-lg px-2 py-1 text-xs outline-none"
                >
                  <option value="">{t('dashScratchpadAttachBook')}</option>
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* KEY-324: a capture with a link narrows the list to notes linking the same target; show it and let it be cleared. */}
            {anchor && (
              <div data-notes-anchor-filter className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-subtle bg-canvas px-2 py-1 text-xs text-muted">
                <span className="min-w-0 flex-1 truncate">{t('studyLinkedNotes')}: <bdi dir="auto" className="text-main">{anchor}</bdi></span>
                <button type="button" data-notes-anchor-clear onClick={() => setAnchor(null)} aria-label={t('searchClearQuery')} title={t('searchClearQuery')} className="shrink-0 rounded p-0.5 hover:bg-surface">
                  <X className="size-3.5" />
                </button>
              </div>
            )}

            {/* Reading Log Panel if book selected */}
            {readingWork && <ReadingLogPanel key={readingWork} workId={readingWork} />}

            {/* Notes List Scroll Area */}
            {filterMode === 'questions' ? (
              <div className="flex-1 min-h-0 overflow-y-auto p-3">
                <KnowledgeTools />
              </div>
            ) : (
              <div
                ref={listScrollerRef}
                data-notes-list-scroller
                role="listbox"
                aria-label={t('notesTabNotes')}
                tabIndex={0}
                onScroll={handleListScroll}
                onKeyDown={handleListKeyDown}
                className="flex-1 min-h-0 overflow-y-auto p-2 outline-none"
              >
                {loading && (
                  <div role="status" aria-label={t('studyLoadingNotes')} className="space-y-3 p-3"><Skeleton className="h-16" /><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
                )}

                {filteredNotes.length === 0 && !error && !loading && (
                  <div className="py-6 text-center space-y-3">
                    <EmptyState
                      icon={<FileText className="size-6 text-muted" />}
                      title={t(notes.length === 0 ? 'notesNoneYetTitle' : 'studyNoResults')}
                      description={t(notes.length === 0 ? 'notesNoneYetDesc' : 'notesEmptyDesc')}
                      action={notes.length === 0 ? undefined :
                        <Button variant="primary" size="sm" onClick={handleStartNewNote}>
                          {t('studyNewNote')}
                        </Button>
                      }
                      className="py-2"
                    />
                  </div>
                )}

                {visibleNotes.length > 0 && (
                  <div
                    className="space-y-1"
                    style={{
                      paddingTop: noteWindow.topSpacerPx,
                      paddingBottom: noteWindow.bottomSpacerPx,
                    }}
                  >
                    {visibleNotes.map((note, drawnIndex) => {
                      const isSelected = (!creatingNew && activeNote?.id === note.id) || selectedId === note.id;
                      const book = note.workId ? bookById.get(note.workId) : undefined;
                      const commentsCount = openComments[note.id] ?? 0;

                      return (
                        <ContextMenu
                          as="article"
                          ref={(el) => measureNoteRow(note.id, el)}
                          role="option"
                          aria-selected={isSelected}
                          // Only some rows are drawn; screen readers still hear "note 40 of 300".
                          aria-setsize={filteredNoteIds.length}
                          aria-posinset={noteWindow.startIndex + drawnIndex + 1}
                          draggable
                          onDragStart={event => { event.dataTransfer.setData(NOTE_DRAG_TYPE, note.id); event.dataTransfer.effectAllowed = 'copy'; }}
                          onOpenMenu={() => [...contextActions('note', {
                            open: () => handleSelectNote(note.id),
                            copy: () => navigator.clipboard.writeText(note.content),
                            export: () => exportMarkdown([note.id]),
                            explainBack: () => openExplainBack({ kind: 'note', target: `note:${note.id}`, label: note.title || t('dashScratchpadGeneralNote'), sourceText: note.content }),
                            addToAi: () => requestAssistant({ sources: [{ target: `note:${note.id}`, label: note.title || t('dashScratchpadGeneralNote') }] }),
                            srs: () => handleMemorizeNote(note),
                            delete: () => { if(window.confirm(t('markDeleteConfirm')))return handleRemoveNote(note); },
                          }, t), ...folderItems(note.id)]}
                          key={note.id}
                          data-study-note={note.id}
                          onClick={() => handleSelectNote(note.id)}
                          className={`p-3 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                            isSelected
                              // Light theme: the chosen note stays white with a clear border, not a grey-green fill (2026-12-03).
                              ? 'bg-surface border-primary-text/60 shadow-sm ring-1 ring-primary-text/30'
                              : 'bg-surface hover:bg-canvas border-subtle/80'
                          }`}
                        >
                          {/* KEY-338: the passage the note is about (e.g. "البقرة ٢٥٥"), as a small badge. */}
                          {(() => { const passage = studyLinks(note.content).find(link => targetFolder(link.target, lectureSeries)); return passage ? <span data-note-reference className="inline-block max-w-full truncate rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200" dir="auto">{passage.label}</span> : null; })()}
                          <div className="flex items-start justify-between gap-2">
                            <h4
                              dir="auto"
                              className={`text-xs sm:text-sm font-bold truncate leading-tight ${
                                isSelected ? 'text-primary-text' : 'text-main'
                              }`}
                            >
                              {note.title || t('dashScratchpadGeneralNote')}
                            </h4>

                            {commentsCount > 0 && (
                              <span
                                data-note-open-comments
                                className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-1.5 py-0.2 text-[10px] text-amber-700 dark:text-amber-300 shrink-0 font-medium"
                              >
                                <MessageSquare className="size-2.5" />
                                <span>{commentsCount}</span>
                              </span>
                            )}
                          </div>

                          <p
                            dir="auto"
                            className="text-[13px] text-main/80 line-clamp-2 leading-relaxed"
                            style={{
                              fontFamily: "var(--font-amiri, 'Amiri', 'Traditional Arabic', serif)",
                            }}
                          >
                            {studyNoteExcerpt(note.content) || '...'}
                          </p>

                          <div className="flex flex-wrap items-center gap-1 pt-1 text-[10px] text-muted">
                            {book && (
                              <span className="inline-flex items-center gap-1 bg-canvas px-1.5 py-0.5 rounded border border-subtle truncate max-w-[140px]">
                                <BookOpen className="size-2.5 text-primary-text" />
                                <span className="truncate">{book.title}</span>
                              </span>
                            )}
                            {note.tags.slice(0, 2).map((tg) => (
                              <span key={tg} className="bg-canvas px-1 py-0.5 rounded text-muted">
                                #{tg}
                              </span>
                            ))}
                            <span data-note-edited className="ms-auto">{t('notesEdited', { date: (() => { try { return dateFormatter.format(new Date(note.updatedAt)); } catch { return ''; } })() })}</span>
                          </div>
                        </ContextMenu>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </aside>

          {/* PANE 2: NOTE EDITOR (Visible if desktop or mobileScreen === 'editor') */}
          <main
            className={`relative flex-1 min-w-0 min-h-0 flex flex-col bg-surface ${
              mobileScreen === 'list' ? 'hidden md:flex' : 'flex'
            }`}
          >
            {/* Details and references: a small window over the note, opened from its ⋯ menu (2026-12-03). */}
            {isPanelOpen && activeNote && (
              <NoteDetailsPopover onClose={() => setIsPanelOpen(false)}>
                <NoteDetailsPane
                  note={activeNote}
                  notes={notes}
                  onOpenTarget={openTarget}
                  onRefresh={() => void refresh()}
                  onClose={() => setIsPanelOpen(false)}
                />
              </NoteDetailsPopover>
            )}
            {activeNote || creatingNew ? (
              <NoteEditorPane
                key={activeNote ? activeNote.id : `new-${editorDraft?.key ?? 0}`}
                note={activeNote}
                notes={notes}
                onOpenTarget={(target, options) => void openTarget(target, options)}
                focusAnchor={activeNote && focusParagraph?.id === activeNote.id ? focusParagraph : null}
                initialContent={editorDraft?.content}
                showBack={mobileScreen === 'editor'}
                onBack={() => setMobileScreen('list')}
                isPanelOpen={isPanelOpen}
                onTogglePanel={() => setIsPanelOpen(!isPanelOpen)}
                onSaved={(saved) => {
                  if (saved) {
                    setSelectedId(saved.id);
                    upsertNote(saved);
                  }
                  // A note begun in one of the user's folders belongs there.
                  const into = noteFolderOf(folder);
                  if (saved && creatingNew && into) void noteFoldersState.file(saved.id, into, true);
                  setCreatingNew(false);
                }}
                onDelete={handleRemoveNote}
                onDuplicate={note => void handleDuplicateNote(note)}
                onMemorize={handleMemorizeNote}
                onOpenAssistant={() => openAssistant(activeNote ? { sources: [{ target: `note:${activeNote.id}`, label: activeNote.title || activeNote.content.slice(0, 60) }] } : undefined)}
                onExportMarkdown={() => void exportMarkdown(activeNote ? [activeNote.id] : [])}
                onExportWord={() => {
                  setWordCanvas(savedCanvasChoice());
                  if (activeNote) setWordNoteId(activeNote.id);
                  setWordOptions(savedWordLayout());
                }}
              />
            ) : (
              <div className="flex-1 flex items-center justify-center p-8">
                <EmptyState
                  icon={<FileText className="size-10 text-muted" />}
                  title={t('notesSelectPrompt')}
                  action={
                    <Button variant="primary" size="md" onClick={handleStartNewNote}>
                      {t('studyNewNote')}
                    </Button>
                  }
                />
              </div>
            )}
          </main></>}

        </div>
      )}

      {/* TAB 4: BOARDS WORKSPACE (First-class view) */}
      {boardsVisible && activeTab === 'boards' && (
        <BoardsWorkspace
          notes={notes}
          onClose={() => setActiveTab('notes')}
        />
      )}

      {/* TAB 5: PERSONAL LISTS HUB (KEY-386) */}
      {activeTab === 'lists' && <PersonalListsHub />}
    </section>
  );
};
