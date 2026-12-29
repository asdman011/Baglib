'use client';
import { useUndoFeedback } from '../../hooks/useUndoFeedback';

import { Menu, type MenuItemProps } from '../ui/Menu';
import { listsItem, oneMenu } from '../actions/one-menu';
import { openExplainBack } from '../ai/ExplainBackModal';
import { requestAssistant } from '../ai/AssistantContext';
import { openSettingsWindow, SCREEN_SETTINGS_SECTION } from '../../utils/settings-navigation';
import { NoteRow, noteWhen } from './NoteRow';
import { FilterMenu, FilterWord, type FilterChoice } from '../ui/FilterMenu';
import { cite, passageOf, sourceOf } from '../../libs/source-facts';
import { commentSource } from '../../../shared/note-source';
import { readableNote } from '../../../shared/note-source';
import { noteListRef } from '../../../shared/personal-lists';
import type { TranslationKey } from '../../translations';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Copy, CopyPlus, Download, Ellipsis, FilePenLine, FileText, FileType, FolderPlus, Layers, LayoutGrid, ListTree, MessageSquareQuote, PanelLeft, Plus, Search, Settings, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { useOptionalTab, useThemeLanguage, useWorkspaceLibrary, useWorkspaceShellFlags } from '../context/WorkspaceContext';
import { useAddonEnabled } from '../features/useAddons';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { useAssistant } from '../ai/AssistantContext';
import { BoardsWorkspace } from './BoardsWorkspace';
import { areStudyBoardsVisible } from '../../../shared/boards';
import { PersonalListsHub } from '../lists/PersonalListsHub';
import { SectionLists } from '../lists/SectionLists';
import { listName } from '../lists/PersonalListControls';
import { useListMembership, usePersonalLists } from '../../libs/personal-lists';
import { NoteEditorPane, type NoteOwnActions } from './NoteEditorPane';
import type { LectureSeries } from '../../../shared/lecture-series';
import { NotesFolderTree, folderName } from './NotesFolderTree';
import { useNoteFolders } from '../../hooks/useNoteFolders';
import { noteFolderOf, noteFolderPath } from '../../../shared/notes-filing';
import { EditorBringIn, hasOlderWriting } from './EditorBringIn';
import { CanvasExportOption, CanvasPagesNote, NotesExportDialog, NotesImportDialog, savedCanvasChoice, useCanvasNotes, type CanvasPages } from './NotesTransferDialog';
import { folderCounts, folderLabels, noteFolders, notePosition, notesInFolder, resolveLectureFolder, isSavedAyahNote, sectionListsPath, withSectionLists } from '../../../shared/notes-tree';
import { NoteDetailsPane, NoteDetailsPopover } from './NoteDetailsPane';
import { KnowledgeTools } from './KnowledgeTools';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Skeleton } from '../ui/Skeleton';
import { EmptyState } from '../ui/EmptyState';
import { ReadingLogPanel } from './ReadingLogPanel';
import {
  parseNoteTarget,
  studyBacklinks,
  studyNoteExcerpt,
  studyLinks,
  matchesStudyNoteTokens,
  tokenizeStudyQuery,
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
  isMissingTarget,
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
export type NoteFilter = 'all' | 'comments' | 'questions' | 'book' | 'loose' | 'broken' | 'empty';

const NOTES_FOLDER_KEY = 'baglib.notes.folder';
export const NotesOverviewView: React.FC = () => {
  const { dir, t, lang } = useThemeLanguage();
  const { researchEditorAvailable } = useWorkspaceShellFlags();
  const { books } = useWorkspaceLibrary();
  const boardsVisible = areStudyBoardsVisible(researchEditorAvailable);
  const [lectureSeries, setLectureSeries] = useState<LectureSeries[]>([]);

  const { notes: allNotes, refresh, upsertNote, removeNote, error, failedSources, loading, ready } = useStudyNotes();
  // Ayahs saved before the lists held them were kept as notes with only a link; the Lists folder shows them now.
  const notes = useMemo(() => allNotes.filter(note => !isSavedAyahNote(note)), [allNotes]);
  const { lists } = usePersonalLists();
  const removeWithUndo = useUndoFeedback();
  const bookById = useMemo(() => new Map(books.map((book) => [book.id, book])), [books]);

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
  const [foldersOpen, setFoldersOpen] = useState(false);
  // KEY-836: only the note, over the whole window, as the Editor's presentation shows its page.
  const [onlyNote, setOnlyNote] = useState(false);
  /** Notes that were new in the pane they are open in: the pane stays when they are saved. */
  const [born, setBorn] = useState<ReadonlyMap<string, string>>(() => new Map());
  const paneRef = useRef('');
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
  const [transfer, setTransfer] = useState<'export' | 'import' | 'editor' | null>(null);
  // KEY-837: old boards and documents are offered only while there is one that is not a note yet.
  const [olderWriting, setOlderWriting] = useState(false);
  /** Notes that are drawn on: such a note is not an empty one, whatever little text it has. */
  const [drawn, setDrawn] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { if (filterMode === 'empty') void window.electronAPI?.studyNotes?.canvas?.ids?.().then(ids => setDrawn(new Set(ids)), () => {}); }, [filterMode, allNotes]);
  useEffect(() => {
    if (!researchEditorAvailable || loading || transfer === 'editor') return;
    let live = true;
    void hasOlderWriting(new Set(allNotes.map(note => note.id))).then(found => { if (live) setOlderWriting(found); });
    return () => { live = false; };
    // Asked when the screen opens and after something was brought in, not at every change of a note.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [researchEditorAvailable, loading, transfer]);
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
      await openLink(target, options);
    } catch (error) {
      if (!isMissingTarget(error)) setActionError(true);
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
    const noteIds = new Set(filterMode === 'broken' ? notes.map(note => note.id) : []);
    const linkedNotes = new Set(filterMode === 'loose' ? notes.flatMap(note => studyLinks(note.content).map(link => parseNoteTarget(link.target)?.id).filter((id): id is string => !!id)) : []);
    return scoped
      .filter((note) => {
        if (tagFilter && !note.tags.includes(tagFilter)) return false;
        if (subjectFilter && !noteBooks(note).some(book => [...(book.categories ?? []), book.primaryCategory?.nameAr, book.primaryCategory?.nameEn].includes(subjectFilter))) return false;
        if (authorFilter && !noteBooks(note).some(book => book.author === authorFilter)) return false;
        if (filterMode === 'comments' && (openComments[note.id] ?? 0) <= 0) {
          return false;
        }
        if (filterMode === 'loose' && (note.workId || note.tags.length || studyLinks(note.content).length || linkedNotes.has(note.id))) return false;
        if (filterMode === 'broken' && !studyLinks(note.content).some(link => { const target = parseNoteTarget(link.target); return target && !noteIds.has(target.id); })) return false;
        if (filterMode === 'empty' && (drawn.has(note.id) || !(note.content.trim() === note.title.trim() || !studyNoteExcerpt(note.content)))) return false;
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
  }, [notes, drawn, folder, tagFilter, subjectFilter, authorFilter, filterMode, readingWork, anchor, debouncedQuery, bookById, openComments, sortOrder, lang, lectureSeries, filing, transcriptionEnabled, voiceTranscripts]);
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

  const membership = useListMembership('note', useMemo(() => [...new Set([...visibleNotes.map(note => note.id), ...(activeNote ? [activeNote.id] : [])])].map(noteListRef), [visibleNotes, activeNote]));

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

  const folderItem = (noteId: string): MenuItemProps => {
    const filed = new Set(noteFoldersState.mine.notes[noteId] ?? []);
    const all = noteFoldersState.mine.folders.map(item => ({ item, path: noteFolderPath(noteFoldersState.mine, item.id) })).filter((entry): entry is { item: typeof entry.item; path: string } => !!entry.path)
      .map(entry => ({ ...entry, label: entry.path.split('/').slice(1).map((_, index, parts) => filing.labels.get(`my/${parts.slice(0, index + 1).join('/')}`) ?? '').join(' › ') })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    // A note may be in several folders: a ticked one has it, and pressing it takes the note out.
    return { id: 'add-to-folder', label: t('notesFolderAddTo'), icon: <FolderPlus size={15} />, children: [
      ...all.map(({ item, label }) => ({ id: `folder-${item.id}`, label: <bdi>{filed.has(item.id) ? `✓ ${label}` : label}</bdi>, onClick: () => noteFoldersState.file(noteId, item.id, !filed.has(item.id)) })),
      { id: 'folder-new', label: t('notesFolderNew'), separator: all.length > 0, onClick: () => { setNaming({ parent: null }); if (window.innerWidth < 1024) setFoldersOpen(true); } },
    ] };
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
      // KEY-836: and what Markdown cannot hold: its canvas, its cards, its citations.
      const canvas = await window.electronAPI.studyNotes.canvas?.get(note.id).catch(() => null);
      if (canvas) await window.electronAPI.studyNotes.canvas!.save(copy.id, { snapshot: canvas.snapshot, markdownHash: canvas.markdownHash, mode: canvas.mode });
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

  /** The menu of a note, in the list and over the open note (KEY-819). */
  const noteMenu = (note: StudyNote, own?: NoteOwnActions): MenuItemProps[] => {
    const title = note.title || t('dashScratchpadGeneralNote'), target = `note:${note.id}`, source = sourceOf(note.content) ?? commentSource(note), ref = noteListRef(note.id);
    const by = { lang: lang === 'ar' ? 'ar' as const : 'en' as const, t, books };
    const words = () => { const passage = source && !source.passage ? passageOf(source.target) : ''; return [passage, readableNote(note.content, (to, label) => cite(to, label, by))].filter(Boolean).join('\n'); };
    return oneMenu({
      open: [source && { id: 'source', label: t('noteGoToSource'), icon: <ArrowUpRight size={15} />, onClick: () => openTarget(source.target) }],
      keep: [
        listsItem({ kind: 'note', itemRef: ref, label: title }, lists, membership[ref] ?? [], t),
        folderItem(note.id),
        { id: 'srs', label: t('ctxAddSrs'), icon: <Layers size={15} />, onClick: () => handleMemorizeNote(note) },
      ],
      take: [
        { id: 'copy', label: t('sunnahCopy'), icon: <Copy size={15} />, onClick: () => navigator.clipboard.writeText(words()) },
        { id: 'export', label: t('ctxExport'), icon: <Download size={15} />, children: own?.exports ?? [
          { id: 'export-word', label: t('noteExportWord'), icon: <FileType size={15} />, onClick: () => exportNoteWord(note.id) },
          { id: 'export-markdown', label: t('noteExportMarkdown'), icon: <FileText size={15} />, onClick: () => exportMarkdown([note.id]) },
        ] },
      ],
      more: [
        ...(own?.more ?? []),
        { id: 'explainBack', label: t('explainBackAction'), icon: <MessageSquareQuote size={15} />, onClick: () => openExplainBack({ kind: 'note', target, label: title, sourceText: note.content }) },
        { id: 'addToAi', label: t('ctxAddToAiConversation'), icon: <Sparkles size={15} />, onClick: () => own ? openAssistant({ sources: [{ target, label: title }] }) : requestAssistant({ sources: [{ target, label: title }] }) },
        { id: 'duplicate', label: t('noteDuplicate'), icon: <CopyPlus size={15} />, onClick: () => handleDuplicateNote(note) },
      ],
      remove: [{ id: 'delete', label: t('delete'), icon: <Trash2 size={15} />, danger: true, onClick: () => { if (window.confirm(t('notesDeleteConfirm'))) return handleRemoveNote(note); } }],
    }, t);
  };
  const exportNoteWord = (id: string) => { setWordCanvas(savedCanvasChoice()); setWordNoteId(id); setWordOptions(savedWordLayout()); };
  const notePlace = (note: StudyNote) => {
    const paths = noteFolders(note, lectureSeries, filing), path = paths.find(item => folder && (item === folder || item.startsWith(folder + '/'))) ?? paths[0];
    const parts = path.split('/');
    return parts.map((_, index) => folderName(parts.slice(0, index + 1).join('/'), t, lang, folderNames, books)).join(' › ');
  };
  const paneKey = activeNote ? born.get(activeNote.id) ?? activeNote.id : `new-${editorDraft?.key ?? 0}`;
  useEffect(() => { paneRef.current = paneKey; }, [paneKey]);
  const clearFilters = () => { setFilterMode('all'); setReadingWork(''); setTagFilter(''); setSubjectFilter(''); setAuthorFilter(''); };
  const named = (id: string, label: TranslationKey, value: string, values: string[], onChange: (value: string) => void): FilterChoice[] => values.length ? [{ id, label: t(label), value, none: '', onChange, options: [{ value: '', label: t('notesFolderAll') }, ...values.map(item => ({ value: item, label: item }))] }] : [];
  const filterChoices: FilterChoice[] = [
    { id: 'show', label: t('notesShowAs'), value: filterMode, none: 'all', onChange: value => { setFilterMode(value as NoteFilter); if (value !== 'book') setReadingWork(''); }, options: [
      { value: 'all', label: t('notesFilterAll') }, { value: 'comments', label: t('commentsOnlyOpen', { count: Object.values(openComments).reduce((sum, count) => sum + count, 0) }) },
      { value: 'questions', label: t('waveQuestions') }, { value: 'book', label: t('notesFilterBook') },
      // KEY-836: notes that need a hand.
      { value: 'loose', label: t('notesFilterLoose') }, { value: 'broken', label: t('notesFilterBroken') }, { value: 'empty', label: t('notesFilterEmpty') }] },
    { id: 'sort', label: t('notesSortBy'), value: sortOrder, onChange: value => setSortOrder(value as NoteSortOrder), options: [{ value: 'recent', label: t('notesSortRecent') }, { value: 'title', label: t('notesSortTitle') }, { value: 'oldest', label: t('notesSortOldest') }] },
    ...named('tag', 'notesFilterTag', tagFilter, allTags, setTagFilter), ...named('subject', 'notesFilterSubject', subjectFilter, allSubjects, setSubjectFilter), ...named('author', 'notesFilterAuthor', authorFilter, allAuthors, setAuthorFilter),
  ];
  // The whole log: what goes in and out of it, and its settings.
  const screenItems: MenuItemProps[] = [
    { id: 'export', label: t('notesExport'), icon: <Download size={15} />, disabled: !filteredNotes.length, onClick: () => setTransfer('export') },
    { id: 'import', label: t('notesImport'), icon: <Upload size={15} />, onClick: () => setTransfer('import') },
    ...(olderWriting ? [{ id: 'bring-in', label: t('editorBringIn'), icon: <FilePenLine size={15} />, onClick: () => setTransfer('editor') }] : []),
    { id: 'settings', label: t('settingsForThisScreen'), icon: <Settings size={15} />, separator: true, onClick: () => openSettingsWindow({ section: SCREEN_SETTINGS_SECTION.notes }) },
  ];
  const alone = onlyNote && activeTab === 'notes' && !listsFolder && Boolean(activeNote || creatingNew);
  const foldersButton = <button type="button" data-notes-folders-open aria-expanded={foldersOpen} onClick={() => setFoldersOpen(true)} aria-label={t('notesFoldersShow')} title={t('notesFoldersShow')} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-text/6 hover:text-main focus-visible:outline-2 focus-visible:outline-focus"><PanelLeft className="size-[18px] rtl:-scale-x-100" aria-hidden="true" /></button>;

  return (
    <section
      data-notes-overview
      aria-label={t('notesWorkspaceTitle')}
      className="flex-1 min-h-0 flex flex-col bg-canvas select-none overflow-hidden"
      dir={dir}
    >
      <h1 className="sr-only">{t('myNotesTitle')}</h1>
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
      <EditorBringIn open={transfer === 'editor'} onClose={() => setTransfer(null)} onDone={() => void refresh()} folders={noteFoldersState} />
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

      {/* KEY-819: folders, list and note stand side by side under one bar. */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {foldersOpen && <button type="button" aria-label={t('close')} onClick={() => setFoldersOpen(false)} className="absolute inset-0 z-30 bg-black/30 lg:hidden" />}
        {/* KEY-338: the folder tree. In a narrow window it opens over the list. */}
        <aside data-notes-tree-pane className={`w-[232px] shrink-0 flex-col border-e border-subtle bg-surface min-h-0 select-none lg:static ${alone ? 'lg:hidden' : 'lg:flex'} lg:shadow-none ${foldersOpen ? 'absolute inset-y-0 start-0 z-40 flex shadow-2xl' : 'hidden'}`}>
          <div className="flex h-14 shrink-0 items-center gap-0.5 pe-2.5 ps-5">
            <h2 className="min-w-0 flex-1 truncate font-display text-xl font-semibold">{t('notesTabNotes')}</h2>
            <button type="button" data-notes-folder-new onClick={() => setNaming({ parent: noteFolderOf(folder) })} aria-label={t('notesFolderNew')} title={t('notesFolderNew')} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-text/6 hover:text-main focus-visible:outline-2 focus-visible:outline-focus"><FolderPlus className="size-[18px]" aria-hidden="true" /></button>
            <Menu portal align="end" items={screenItems} trigger={({ onClick, ref, ...props }) => (
              <button type="button" ref={ref} onClick={onClick} {...props} data-screen-more-menu="notes" aria-label={t('todayMoreActions')} title={t('todayMoreActions')} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-text/6 hover:text-main focus-visible:outline-2 focus-visible:outline-focus"><Ellipsis className="size-[18px]" aria-hidden="true" /></button>
            )} />
          </div>
          <NotesFolderTree counts={folderNoteCounts} total={notes.length} labels={folderNames} books={books} folder={folder} elsewhere={activeTab !== 'notes'} onSelect={next => { setActiveTab('notes'); setFoldersOpen(false); setMobileScreen('list'); setFolder(next); setTagFilter(''); setSubjectFilter(''); setAuthorFilter(''); }} showEmpty={showEmpty} t={t} lang={lang}
            filing={filing} editing={naming} onEditing={setNaming} onCreate={(name, parent) => { noteFoldersState.create(name, parent); }} onRename={(id, name) => void noteFoldersState.rename(id, name)}
            onPlace={(parent, shown, path, next) => void noteFoldersState.place(parent, shown, path, next)}
            onRemove={(id, name) => { if (window.confirm(t('notesFolderDeleteConfirm', { name }))) void noteFoldersState.remove(id); }} onFile={(note, id) => void noteFoldersState.file(note, id, true)}>
            <div className="mt-3 space-y-0.5">
              {([['lists', 'notesTabLists', ListTree, lists.length], ...(boardsVisible ? [['boards', 'notesTabBoards', LayoutGrid, boardsCount] as const] : [])] as const).map(([id, label, Icon, count]) => (
                <button key={id} type="button" data-notes-tab={id} {...(id === 'boards' ? { 'data-notes-boards': true } : {})} aria-pressed={activeTab === id} onClick={() => { setActiveTab(id); setFoldersOpen(false); }}
                  className={`flex h-9 w-full items-center gap-2 rounded-lg pe-2.5 ps-[22px] text-sm focus-visible:outline-2 focus-visible:outline-focus ${activeTab === id ? 'bg-text/6 font-bold' : 'hover:bg-text/6'}`}>
                  <Icon className="size-4 shrink-0 text-muted" aria-hidden="true" /><span className="flex-1 text-start">{t(label)}</span>{count > 0 && <span className="text-xs font-normal tabular-nums text-muted">{count.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}</span>}
                </button>
              ))}
            </div>
          </NotesFolderTree>
          {noteFoldersState.failed && <p role="alert" className="px-3 pb-2 text-xs text-danger">{t('notesFolderSaveFailed')}</p>}
        </aside>

        {activeTab !== 'notes' && <div className="flex min-w-0 min-h-0 flex-1 flex-col">
          <div className="flex h-12 shrink-0 items-center px-3 lg:hidden">{foldersButton}</div>
          {activeTab === 'lists' ? <PersonalListsHub /> : boardsVisible && <BoardsWorkspace notes={notes} onClose={() => setActiveTab('notes')} />}
        </div>}
        {activeTab === 'notes' && listsFolder && <SectionLists key={folder} root={listsFolder.root} list={listsFolder.list} lists={lists} title={crumbs.map(path => folderName(path, t, lang, folderNames, books)).join(' › ')} onBack={() => setFolder(crumbs.length > 1 ? crumbs[crumbs.length - 2] : null)} />}
        {activeTab === 'notes' && !listsFolder && <>
          <aside
            data-notes-list-pane
            className={`w-full md:w-[300px] lg:w-[344px] shrink-0 border-e border-subtle bg-surface flex flex-col min-h-0 select-none ${
              mobileScreen === 'editor' ? alone ? 'hidden' : 'hidden md:flex' : alone ? 'flex md:hidden' : 'flex'
            }`}
          >
            <div className="flex h-14 shrink-0 items-center gap-0.5 pe-2.5 ps-2.5">
              <span className="lg:hidden">{foldersButton}</span>
              <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-muted hover:bg-text/5 focus-within:bg-text/5">
                <Search className="size-4 shrink-0" aria-hidden="true" />
                <input
                  type="search"
                  data-notes-search
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('notesFolderSearch', { folder: folderTitle })}
                  aria-label={t('studySearchNotes')}
                  className="w-full min-w-0 bg-transparent text-sm text-main outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
                />
                {query && <button type="button" onClick={() => setQuery('')} aria-label={t('searchClearQuery')} className="shrink-0 rounded p-0.5 hover:text-main"><X className="size-3.5" aria-hidden="true" /></button>}
              </label>
              <FilterMenu mark="notes" choices={filterChoices} toggle={{ label: t('notesShowEmpty'), checked: showEmpty, onChange: setShowEmpty }} onClear={clearFilters} />
              <button type="button" data-screen-new data-new-note-button onClick={handleStartNewNote} aria-label={t('studyNewNote')} title={t('studyNewNote')} className="ms-1 grid size-9 shrink-0 place-items-center rounded-[10px] bg-primary text-primary-contrast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"><Plus className="size-[18px]" aria-hidden="true" /></button>
            </div>
            {(folder || filterMode !== 'all' || tagFilter || subjectFilter || authorFilter) && <div data-notes-filter-chips className="flex shrink-0 flex-wrap items-center gap-1.5 px-3 pb-2">
              {folder && <span className="contents lg:hidden"><FilterWord id="folder" onRemove={() => setFolder(null)}>{folderTitle}</FilterWord></span>}
              {filterMode !== 'all' && <FilterWord id="show" onRemove={() => { setFilterMode('all'); setReadingWork(''); }}>{filterChoices[0].options.find(option => option.value === filterMode)?.label}</FilterWord>}
              {tagFilter && <FilterWord id="tag" onRemove={() => setTagFilter('')}>#{tagFilter}</FilterWord>}
              {subjectFilter && <FilterWord id="subject" onRemove={() => setSubjectFilter('')}>{subjectFilter}</FilterWord>}
              {authorFilter && <FilterWord id="author" onRemove={() => setAuthorFilter('')}>{authorFilter}</FilterWord>}
            </div>}
            {filterMode === 'book' && <div className="shrink-0 px-3 pb-2">
              <select data-reading-log-book aria-label={t('waveReadingLog')} value={readingWork} onChange={(e) => setReadingWork(e.target.value)} className="h-9 w-full rounded-lg border border-subtle bg-surface-raised px-2 text-sm outline-none">
                <option value="">{t('noteLinkBook')}</option>
                {books.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
              </select>
            </div>}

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
                className="flex-1 min-h-0 overflow-y-auto px-2 pb-20 outline-none"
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
                    style={{
                      paddingTop: noteWindow.topSpacerPx,
                      paddingBottom: noteWindow.bottomSpacerPx,
                    }}
                  >
                    {visibleNotes.map((note, drawnIndex) => <NoteRow
                      key={note.id}
                      note={note}
                      selected={(!creatingNew && activeNote?.id === note.id) || selectedId === note.id}
                      comments={openComments[note.id] ?? 0}
                      when={noteWhen(note.updatedAt, lang === 'ar' ? 'ar' : 'en')}
                      book={note.workId ? bookById.get(note.workId)?.title : undefined}
                      position={noteWindow.startIndex + drawnIndex + 1}
                      total={filteredNoteIds.length}
                      menu={() => noteMenu(note)}
                      onSelect={() => handleSelectNote(note.id)}
                      measure={measureNoteRow}
                    />)}
                  </div>
                )}
              </div>
            )}
          </aside>

          {/* PANE 2: NOTE EDITOR (Visible if desktop or mobileScreen === 'editor') */}
          <main
            className={`relative flex-1 min-w-0 min-h-0 flex flex-col bg-surface-raised ${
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
                key={paneKey}
                note={activeNote}
                place={activeNote ? notePlace(activeNote) : undefined}
                menu={activeNote ? own => noteMenu(activeNote, own) : undefined}
                notes={notes}
                onOpenTarget={(target, options) => void openTarget(target, options)}
                focusAnchor={activeNote && focusParagraph?.id === activeNote.id ? focusParagraph : null}
                initialContent={editorDraft?.content}
                showBack={mobileScreen === 'editor'}
                onBack={() => setMobileScreen('list')}
                alone={alone}
                onToggleAlone={() => setOnlyNote(!alone)}
                isPanelOpen={isPanelOpen}
                onTogglePanel={() => setIsPanelOpen(!isPanelOpen)}
                onSaved={(saved) => {
                  if (saved) upsertNote(saved);
                  // A new note is in the list from its first pause on; it stays open as it is (KEY-819).
                  if (saved && creatingNew && paneRef.current === paneKey) {
                    setBorn(before => new Map(before).set(saved.id, paneKey));
                    setSelectedId(saved.id);
                    // A note begun in one of the user's folders belongs there.
                    const into = noteFolderOf(folder);
                    if (into) void noteFoldersState.file(saved.id, into, true);
                    setCreatingNew(false);
                  }
                }}
                onExportMarkdown={() => void exportMarkdown(activeNote ? [activeNote.id] : [])}
                onExportWord={() => {
                  setWordCanvas(savedCanvasChoice());
                  if (activeNote) setWordNoteId(activeNote.id);
                  setWordOptions(savedWordLayout());
                }}
              />
            ) : !ready ? (
              <div aria-hidden="true" data-note-waiting className="flex-1 space-y-4 p-8"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-24" /></div>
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
          </main>
        </>}
      </div>
    </section>
  );
};
