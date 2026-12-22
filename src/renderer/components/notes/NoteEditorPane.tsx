'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  FileEdit,
  FolderMinus,
  MoreVertical,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Save,
  Sparkles,
  Tag,
  Trash2,
  X,
  Download,
  FileType,
  MessageSquareQuote,
  FileText,
  Frame,
  Copy,
  FileDown,
  Globe,
  KanbanSquare,
  LayoutGrid,
  LayoutTemplate,
  Maximize2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Modal } from '../ui';
import { NOTE_TEMPLATES, noteHtmlDocument, noteTemplateMarkdown } from '../../../shared/note-export-html';
import type { TranslationKey } from '../../translations';
import { openExplainBack } from '../ai/ExplainBackModal';
import { useTabOptional, useWorkspace, type TabSnapshotSaveReason } from '../context/WorkspaceContext';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { Button, IconButton } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { Menu } from '../ui/Menu';
import { StudyNoteEditor, type StudyNoteEditorHandle } from './StudyNoteEditor';
import { quickNoteFrame } from './QuickNoteFrameHost';
import { NoteFramePlace } from './NoteFramePlace';
import { useNoteKeeper } from '../../hooks/useNoteKeeper';
import { MAX_NOTE_LENGTH } from '../../libs/note-keeper';
import { StudyNoteContent } from './StudyNoteContent';
import { NotePictureButton } from './NotePictureButton';
import { useNotePictures } from '../../hooks/useNotePictures';
import { VoiceNoteRecorder } from './VoiceNoteRecorder';
import { VoiceNoteBlockView } from './VoiceNoteBlockView';
import { extractVoiceIdsFromMarkdown } from '../../../shared/voice-notes';
import type { LinkOpenOptions } from '../../utils/use-study-link';
import { ItemListButtons } from '../lists/PersonalListControls';
import { noteListRef } from '../../../shared/personal-lists';
import { detectTextDirection } from '../dashboard/QuickNoteScratchpad';
import { calculateHijriDate } from '../../../shared/athan-calculator';
import { relationLabels } from '../../utils/relation-labels';
import { searchCorpus } from '../../utils/corpus-lookup';
import { collectionKeys } from '../../utils/sunnah-collections';
import type { StudyNote } from '../../../shared/study-notes';
import { cardsFromLine } from '../../../shared/note-cards';
import { useToast } from '../ui/Toast';
import { registerActiveNoteInserter } from '../../utils/active-note-insert';

export interface NoteEditorPaneProps {
  note?: StudyNote | null;
  notes?: StudyNote[];
  initialContent?: string;
  onSaved?: (note?: StudyNote) => void;
  onDelete?: (note: StudyNote) => void;
  /** KEY-776: a copy of the note, as the Editor's Duplicate. */
  onDuplicate?: (note: StudyNote) => void;
  onMemorize?: (note: StudyNote) => void;
  onOpenAssistant?: () => void;
  onExportMarkdown?: () => void;
  onExportWord?: () => void;
  onBack?: () => void;
  showBack?: boolean;
  isPanelOpen?: boolean;
  onTogglePanel?: () => void;
  draftKey?: string;
  /** KEY-320: open study links (note:, book:, quran: ...) through the parent's navigator. */
  onOpenTarget?: (target: string, options?: LinkOpenOptions) => void;
  /** KEY-320: a paragraph to show; switches to preview so the parent can highlight it. */
  focusAnchor?: { anchor: string; at: number } | null;
}

const DRAFT_KEY = 'dashboard.scratchpad.draft.v1';

export const NoteEditorPane: React.FC<NoteEditorPaneProps> = ({
  note,
  notes: propNotes,
  initialContent,
  onSaved,
  onDelete,
  onDuplicate,
  onMemorize,
  onOpenAssistant,
  onExportMarkdown,
  onExportWord,
  onBack,
  showBack = false,
  isPanelOpen = true,
  onTogglePanel,
  draftKey: ownDraftKey,
  onOpenTarget,
  focusAnchor,
}) => {
  const { books, dir, t, lang, openBookForReading, refreshTags, researchEditorAvailable, theme } = useWorkspace();
  // KEY-484: notes open in BagLib's AFFINE block editor (the shared quick-note frame) whenever it is available; the
  // CodeMirror markdown editor stays only as the fallback. Notes are still stored as markdown.
  const [asMarkdown, setAsMarkdown] = useState(false);
  const useBlockSuite = !!researchEditorAvailable && !asMarkdown;
  const pictures = useNotePictures();
  const addPictures = async (files: File[]) => {
    if (useBlockSuite && quickNoteFrame.isReady(slotRef.current)) {
      const kept = pictures.sift(files);
      if (kept.length && !await quickNoteFrame.insertPictures(slotRef.current, kept).catch(() => false)) pictures.failed();
      return;
    }
    const text = await pictures.asMarkdown(files);
    if (!text) return;
    if (!useBlockSuite && editorRef.current) { editorRef.current.insert(`\n${text}\n`, '', { spaced: true }); return; }
    const next = [contentRef.current, text].filter(Boolean).join('\n\n');
    contentRef.current = next;
    setContent(next);
    setIsDirty(true);
    if (slotRef.current) void quickNoteFrame.loadMarkdown(slotRef.current, next);
  };
  const [frameHere, setFrameHere] = useState(true);
  // KEY-715: the note shows its page or its canvas; the canvas is kept beside the note once it has been used.
  const [noteMode, setNoteMode] = useState<'page' | 'edgeless'>('page');
  const hasCanvasRef = useRef(false);
  const canvasTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepCanvas = () => {
    if (canvasTimerRef.current) { clearTimeout(canvasTimerRef.current); canvasTimerRef.current = null; }
    const id = note?.id;
    const api = window.electronAPI?.studyNotes?.canvas;
    if (!id || !api || !hasCanvasRef.current) return;
    void quickNoteFrame.noteSnapshot(slotRef.current)
      .then(value => value ? api.save(id, value) : undefined)
      .catch(error => console.error('[baglib/note-canvas]', error));
  };
  const switchNoteMode = async (mode: 'page' | 'edgeless') => {
    if (!note?.id || mode === noteMode) return;
    hasCanvasRef.current = true;
    await quickNoteFrame.setMode(mode);
    setNoteMode(mode);
    keepCanvas();
  };
  const slotRef = useRef<HTMLDivElement>(null);
  // KEY-776: the Editor's canvas tools, its PDF and web-page export and its templates, for notes in the notes log.
  const [arranged, setArranged] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const frameLang: 'ar' | 'en' = lang === 'ar' ? 'ar' : 'en';
  const canvasTool = (tool: 'fit' | 'zoomIn' | 'zoomOut') => { quickNoteFrame.canvasTool(slotRef.current, tool); };
  const arrangeSources = async () => {
    const result = await quickNoteFrame.arrangeSources(slotRef.current, frameLang).catch(() => null);
    if (!result) { showToast({ message: t('studyActionFailed'), type: 'danger' }); return; }
    if (!result.arranged) { showToast({ message: t('noteArrangeNoSources') }); return; }
    setArranged(true);
    keepCanvas();
    showToast({ message: t('editorArrangeSuccess'), type: 'success' });
  };
  const undoArrange = async () => {
    if (await quickNoteFrame.undoArrange(slotRef.current).catch(() => false)) { setArranged(false); keepCanvas(); }
  };
  const insertTaskBoard = async () => {
    if (await quickNoteFrame.insertTaskBoard(slotRef.current, t('plannerTasks'), frameLang).catch(() => false)) keepCanvas();
    else showToast({ message: t('studyActionFailed'), type: 'danger' });
  };
  const exportHtml = async () => {
    const html = await quickNoteFrame.exportHtml(slotRef.current).catch(() => null);
    if (html === null) { showToast({ message: t('noteExportFailed'), type: 'danger' }); return; }
    const url = URL.createObjectURL(new Blob([noteHtmlDocument(title, html, frameLang)], { type: 'text/html;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(title.trim() || t('dashScratchpadGeneralNote')).replace(/[\\/:*?"<>|]+/gu, ' ').slice(0, 120)}.html`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const exportPdf = async () => {
    const html = await quickNoteFrame.exportHtml(slotRef.current).catch(() => null);
    const api = window.electronAPI?.studyNotes?.exportPdf;
    if (html === null || !api) { showToast({ message: t('noteExportFailed'), type: 'danger' }); return; }
    try {
      const done = await api(title, html, frameLang);
      if (done) showToast({ message: t('noteExportPdfDone'), type: 'success' });
    } catch { showToast({ message: t('noteExportFailed'), type: 'danger' }); }
  };
  const applyTemplate = async (index: number) => {
    const template = NOTE_TEMPLATES[index];
    setTemplatesOpen(false);
    if (!template) return;
    const outline = noteTemplateMarkdown(template, frameLang);
    const current = useBlockSuite ? ((await quickNoteFrame.getMarkdown(slotRef.current).catch(() => null)) ?? content) : content;
    const next = current.trim() ? `${current.trimEnd()}\n\n${outline}` : outline;
    setContent(next);
    contentRef.current = next;
    setIsDirty(true);
    if (useBlockSuite && slotRef.current) void quickNoteFrame.loadMarkdown(slotRef.current, next);
    if (!title.trim()) setTitle(template.defaultTitle[frameLang]);
    showToast({ message: t('noteTemplateApplied'), type: 'success' });
  };
  const { notes: hookNotes } = useStudyNotes({ enabled: !propNotes });
  const notes = propNotes || hookNotes;

  const draftKey = ownDraftKey ?? (initialContent !== undefined ? 'study.capture.draft.v1' : DRAFT_KEY);

  const [title, setTitle] = useState(note?.title || '');
  const [content, setContent] = useState(note?.content || initialContent || '');
  const [tagsInput, setTagsInput] = useState(note?.tags.join(', ') || '');
  const [aliasesInput, setAliasesInput] = useState(note?.aliases.join(', ') || '');
  const [workId, setWorkId] = useState(note?.workId || '');
  const [preview, setPreview] = useState(!!focusAnchor);
  // KEY-320: a link to one paragraph opens the rendered note, where the paragraph can be found.
  const [shownAnchor, setShownAnchor] = useState(focusAnchor);
  if (focusAnchor !== shownAnchor) {
    setShownAnchor(focusAnchor);
    if (focusAnchor) setPreview(true);
  }
  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [addingTag, setAddingTag] = useState(false);
  const [newTagVal, setNewTagVal] = useState('');

  const editorRef = useRef<StudyNoteEditorHandle>(null);
  const { showToast } = useToast();
  // KEY-321: /card in the Notes editor makes memorization cards, as it does in the dashboard scratchpad.
  const makeCards = async (line: string, nextLine: string | null): Promise<boolean> => {
    const cards = cardsFromLine(line, nextLine);
    if (!cards.length) { showToast({ message: t('cardNeedsFormat') }); return false; }
    try {
      for (const card of cards) {
        const saved = await window.electronAPI.knowledgeCards.save({ ...card, sourceKind: 'note', sourceRef: note?.id ? `note:${note.id}` : undefined, sourceLabel: title.trim() || undefined, workId: workId || undefined });
        await window.electronAPI.knowledgeCards.setMemorizing(saved.id, true);
      }
      window.dispatchEvent(new CustomEvent('baglib:knowledge-card-saved'));
      const form = new Intl.PluralRules(lang).select(cards.length);
      showToast({ message: t(form === 'one' ? 'cardsCreatedOne' : form === 'two' ? 'cardsCreatedTwo' : form === 'few' ? 'cardsCreatedFew' : 'cardsCreatedOther', { count: cards.length }) });
      return true;
    } catch {
      showToast({ message: t('studySaveFailed'), type: 'danger' });
      return false;
    }
  };
  const contentRef = useRef(content);
  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  // Load draft if starting fresh without a saved note
  useEffect(() => {
    let alive = true;
    if (note) return;
    void (async () => {
      const saved = await window.electronAPI?.settings?.get(draftKey);
      if (!alive) return;
      if (saved && typeof saved === 'object') {
        const draft = saved as {
          title?: string;
          content?: string;
          tagsInput?: string;
          aliasesInput?: string;
          workId?: string;
        };
        setTitle(draft.title || '');
        const draftContent = initialContent && !draft.content?.includes(initialContent.trim())
          ? [draft.content, initialContent].filter(Boolean).join('\n\n')
          : draft.content || initialContent || '';
        contentRef.current = draftContent;
        setContent(draftContent);
        if (slotRef.current) void quickNoteFrame.loadMarkdown(slotRef.current, draftContent, true);
        setTagsInput(draft.tagsInput || '');
        setAliasesInput(draft.aliasesInput || '');
        setWorkId(draft.workId || '');
      }
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [note, initialContent, draftKey]);

  const split = (value: string) => [...new Set(value.split(',').map(part => part.trim()).filter(Boolean))];
  const fieldsRef = useRef({ title, tagsInput, aliasesInput, workId });
  useEffect(() => { fieldsRef.current = { title, tagsInput, aliasesInput, workId }; });
  const currentValue = () => {
    const fields = fieldsRef.current;
    return { title: fields.title.trim(), content: contentRef.current, tags: split(fields.tagsInput), aliases: split(fields.aliasesInput), workId: fields.workId };
  };
  const showText = (text: string) => {
    contentRef.current = text;
    setContent(text);
    if (slotRef.current) void quickNoteFrame.loadMarkdown(slotRef.current, text);
  };
  // KEY-505: an existing note is kept while it is written: a draft at once, the note itself at a pause or on leaving.
  const keeper = useNoteKeeper(note ?? null, {
    value: currentValue,
    dirty: isDirty,
    onSaved: (saved) => {
      refreshTags();
      const savedNote = saved && typeof (saved as StudyNote).content === 'string' ? (saved as StudyNote) : undefined;
      window.dispatchEvent(new CustomEvent('baglib:notes-changed', savedNote ? { detail: { action: 'save', note: savedNote } } : undefined));
      if (savedNote) onSaved?.(savedNote);
    },
    onClean: () => setIsDirty(false),
    onShow: shown => { setTitle(shown.title); setTagsInput(shown.tags.join(', ')); setAliasesInput(shown.aliases.join(', ')); setWorkId(shown.workId); showText(shown.content); },
  });
  const keeperRef = useRef(keeper);
  useEffect(() => { keeperRef.current = keeper; });
  const inputsChange = [title, content, tagsInput, aliasesInput, workId].join('\u0000');
  useEffect(() => { if (note && isDirty) keeperRef.current.change(currentValue()); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [inputsChange, isDirty]);

  // A new note is a draft until it is saved: kept at once, so that closing BagLib loses nothing.
  useEffect(() => {
    if (note || !isDirty) return;
    const draft = { title, content, tagsInput, aliasesInput, workId, updatedAt: Date.now() };
    const keep = () => { void window.electronAPI?.settings?.set(draftKey, draft).catch(() => {}); };
    const timer = setTimeout(keep, 400);
    return () => { clearTimeout(timer); };
  }, [note, isDirty, title, content, tagsInput, aliasesInput, workId, draftKey]);
  const savedNewRef = useRef(false);
  const newDraftRef = useRef<{ note: boolean; dirty: boolean }>({ note: Boolean(note), dirty: false });
  useEffect(() => { newDraftRef.current = { note: Boolean(note), dirty: isDirty }; });
  useEffect(() => () => {
    if (newDraftRef.current.note || !newDraftRef.current.dirty || savedNewRef.current) return;
    const fields = fieldsRef.current;
    void window.electronAPI?.settings?.set(draftKey, { ...fields, content: contentRef.current, updatedAt: Date.now() }).catch(() => {});
  }, [draftKey]);

  const handleSave = async (): Promise<boolean> => {
    if (useBlockSuite) await quickNoteFrame.getMarkdown(slotRef.current);
    const value = currentValue();
    if (!value.title && !value.content.trim()) return true;
    if (note) {
      keeper.change(value);
      const ok = await keeper.flush();
      if (ok) { setIsDirty(false); onSaved?.(); }
      else if (keeper.state() === 'failed') showToast({ message: t('studySaveFailed'), type: 'danger' });
      return ok;
    }
    if (value.content.length > MAX_NOTE_LENGTH) { showToast({ message: t('noteTooLong'), type: 'danger' }); return false; }
    setSaving(true);
    try {
      // KEY-324: studyNotes.save already stores book-attached notes (workId) and keeps a reader note's
      // location. A separate knowledge.save here wrote a malformed payload and reset that location.
      const savedNote = await window.electronAPI.studyNotes.save({ ...value, id: crypto.randomUUID(), content: value.content.trim() ? value.content : value.title, workId: value.workId || undefined });
      savedNewRef.current = true;
      await window.electronAPI?.settings?.set(draftKey, null).catch(() => {});
      setIsDirty(false);
      refreshTags();
      window.dispatchEvent(new CustomEvent('baglib:notes-changed', { detail: { action: 'save', note: savedNote } }));
      onSaved?.(savedNote);
      return true;
    } catch (e) {
      console.error('Failed to save study note:', e);
      showToast({ message: t('studySaveFailed'), type: 'danger' });
      return false;
    } finally {
      setSaving(false);
    }
  };

  // KEY-424 (WS-8): save dirty note before sleeping; a failed save keeps the tab awake.
  const tab = useTabOptional();
  const registerSnapshot = tab?.registerSnapshot;
  const noteSnapshotRef = useRef({ isDirty, handleSave, noteId: note?.id });
  useEffect(() => { noteSnapshotRef.current = { isDirty, handleSave, noteId: note?.id }; });
  useEffect(() => {
    if (!registerSnapshot) return;
    return registerSnapshot({
      saveState: async (reason?: TabSnapshotSaveReason) => {
        const s = noteSnapshotRef.current;
        if (reason === 'sleep' && s.isDirty) {
          const ok = await s.handleSave();
          if (!ok) throw new Error('Note save failed');
        }
        return { version: 1, data: { noteId: s.noteId } };
      },
    });
  }, [registerSnapshot]);

  const saveRef = useRef(handleSave);
  saveRef.current = handleSave;
  useEffect(() => {
    return registerActiveNoteInserter({
      id: `note-editor-pane:${note?.id || 'draft'}`,
      title: note?.title || undefined,
      insert: async (text: string) => {
        if (!text) return;
        const appendNext = (base: string) => {
          const trimmedBase = base.trimEnd();
          return `${trimmedBase}${trimmedBase ? '\n\n' : ''}${text.trim()}\n`;
        };
        if (useBlockSuite && quickNoteFrame.isReady(slotRef.current)) {
          const current = (await quickNoteFrame.getMarkdown(slotRef.current)) ?? contentRef.current;
          const next = appendNext(current);
          contentRef.current = next;
          setContent(next);
          setIsDirty(true);
          if (note) {
            keeperRef.current.change(currentValue());
            void keeperRef.current.flush();
          }
          if (slotRef.current) await quickNoteFrame.loadMarkdown(slotRef.current, next);
          return;
        }
        if (!useBlockSuite && editorRef.current) {
          editorRef.current.insert(text, '', { spaced: true });
          setIsDirty(true);
          return;
        }
        const next = appendNext(contentRef.current);
        contentRef.current = next;
        setContent(next);
        setIsDirty(true);
        if (note) {
          keeperRef.current.change(currentValue());
          void keeperRef.current.flush();
        }
        if (useBlockSuite && slotRef.current) void quickNoteFrame.loadMarkdown(slotRef.current, next);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.id, note?.title, useBlockSuite]);
  const keepCanvasRef = useRef(keepCanvas);
  keepCanvasRef.current = keepCanvas;
  const noteIdRef = useRef(note?.id);
  noteIdRef.current = note?.id;
  const effectiveFrameDir = detectTextDirection(content, dir);
  useEffect(() => {
    if (!useBlockSuite || preview || !slotRef.current) return;
    const slot = slotRef.current;
    quickNoteFrame.setAppearance({ theme, lang, dir: effectiveFrameDir, fontScale: 1 });
    quickNoteFrame.acquire(slot, {
      initialMarkdown: contentRef.current,
      autoFocus: !note,
      onChange: markdown => {
        if (markdown === contentRef.current) return;
        contentRef.current = markdown;
        setContent(markdown);
        setIsDirty(true);
        // Told here too: the last words come when the pane is already gone.
        if (note) keeperRef.current.change(currentValue());
      },
      onHashQuery: () => {},
      onSaveShortcut: () => void saveRef.current(),
      content: () => contentRef.current,
      onActive: setFrameHere,
      onUnsafe: () => setAsMarkdown(true),
      onReleased: () => keeperRef.current.released(),
      loadCanvas: async () => {
        const id = noteIdRef.current;
        const row = id ? await window.electronAPI?.studyNotes?.canvas?.get(id) ?? null : null;
        hasCanvasRef.current = Boolean(row);
        setNoteMode(row?.mode ?? 'page');
        return row;
      },
      onDocChange: () => {
        if (!hasCanvasRef.current) return;
        if (canvasTimerRef.current) clearTimeout(canvasTimerRef.current);
        canvasTimerRef.current = setTimeout(() => keepCanvasRef.current(), 800);
      },
    });
    return () => {
      // The last canvas change is kept before the editor leaves this note.
      if (canvasTimerRef.current) keepCanvasRef.current();
      quickNoteFrame.release(slot);
    };
    // The pane is remounted per note, so the note's markdown is loaded once per mount (and again after preview).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useBlockSuite, preview]);
  useEffect(() => { if (useBlockSuite && !preview) quickNoteFrame.setAppearance({ theme, lang, dir: effectiveFrameDir, fontScale: 1 }); }, [useBlockSuite, preview, theme, lang, effectiveFrameDir]);

  // A notice above the note moves it; the editor frame is laid over it and follows.
  useLayoutEffect(() => { quickNoteFrame.syncGeometry(); });

  const handleAddTag = () => {
    const trimmed = newTagVal.trim().replace(/^#/u, '');
    if (!trimmed) {
      setAddingTag(false);
      return;
    }
    const current = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    if (!current.includes(trimmed)) {
      const next = [...current, trimmed].join(', ');
      setTagsInput(next);
      setIsDirty(true);
    }
    setNewTagVal('');
    setAddingTag(false);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    const current = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const next = current.filter((t) => t !== tagToRemove).join(', ');
    setTagsInput(next);
    setIsDirty(true);
  };

  const currentBook = books.find((b) => b.id === workId);
  const tagsList = tagsInput
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const effectiveDir = detectTextDirection(content, dir);
  const isRtl = dir === 'rtl';
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const PanelToggleIcon = isPanelOpen ? PanelRightClose : PanelRightOpen;

  const slashLabels = {
    link: t('slashLink'),
    card: t('slashCard'),
    quran: t('slashQuran'),
    hadith: t('slashHadith'),
    poem: t('slashPoem'),
    heading: t('studyHeading'),
    quote: t('studyQuote'),
    list: t('studyList'),
    table: t('slashTable'),
    calloutNote: t('slashCalloutNote'),
    calloutTip: t('slashCalloutTip'),
    calloutWarning: t('slashCalloutWarning'),
    date: t('slashDate'),
    salla: t('slashSalla'),
    azza: t('slashAzza'),
    subhanahu: t('slashSubhanahu'),
    radiyaHu: t('slashRadiyaHu'),
    radiyaHa: t('slashRadiyaHa'),
    rahimahu: t('slashRahimahu'),
  };

  const kindLabels = {
    note: t('studyLinkKindNote'),
    book: t('studyLinkKindBook'),
    quran: t('studyLinkKindAyah'),
    hadith: t('studyLinkKindHadith'),
    poem: t('studyLinkKindPoem'),
    paragraph: t('studyLinkKindParagraph'),
  };

  const menuItems = [
    // Details and references open as a small window from this menu, not as a side panel (2026-12-03).
    ...(note && onTogglePanel
      ? [
          {
            label: t('notesPanelDetails'),
            icon: <PanelToggleIcon className="size-4" />,
            onClick: onTogglePanel,
          },
        ]
      : []),
    ...(onOpenAssistant
      ? [
          {
            label: t('assistantOpen'),
            icon: <Sparkles className="size-4 text-amber-500" />,
            onClick: onOpenAssistant,
          },
        ]
      : []),
    ...(note && onMemorize
      ? [
          {
            label: t('srsFromNote'),
            icon: <BookOpen className="size-4 text-emerald-600" />,
            onClick: () => onMemorize(note),
          },
        ]
      : []),
    ...(content.trim()
      ? [
          {
            label: t('explainBackAction'),
            icon: <MessageSquareQuote className="size-4 text-primary-text" />,
            onClick: () => openExplainBack({
              kind: 'note',
              target: note?.id ? `note:${note.id}` : 'note:draft',
              label: title.trim() || t('dashScratchpadGeneralNote'),
              sourceText: content,
            }),
          },
        ]
      : []),
    ...(useBlockSuite && !preview
      ? [
          {
            id: 'templates',
            label: t('researchTemplates'),
            icon: <LayoutTemplate className="size-4" />,
            onClick: () => setTemplatesOpen(true),
          },
        ]
      : []),
    ...(note && onDuplicate
      ? [
          {
            id: 'duplicate',
            label: t('noteDuplicate'),
            icon: <Copy className="size-4" />,
            onClick: () => onDuplicate({ ...note, title, content }),
          },
        ]
      : []),
    ...(note && useBlockSuite && !preview
      ? [
          {
            id: 'export-pdf',
            label: t('researchExportPdf'),
            icon: <FileDown className="size-4" />,
            onClick: () => void exportPdf(),
          },
          {
            id: 'export-html',
            label: t('researchExportHtml'),
            icon: <Globe className="size-4" />,
            onClick: () => void exportHtml(),
          },
        ]
      : []),
    ...(note && onExportMarkdown
      ? [
          {
            label: t('noteExportMarkdown'),
            icon: <Download className="size-4" />,
            onClick: onExportMarkdown,
          },
        ]
      : []),
    ...(note && onExportWord
      ? [
          {
            label: t('noteExportWord'),
            icon: <FileType className="size-4" />,
            onClick: onExportWord,
          },
        ]
      : []),
    ...(note && onDelete
      ? [
          {
            label: t('deleteNote'),
            icon: <Trash2 className="size-4 text-danger" />,
            onClick: () => {
              if (window.confirm(t('notesDeleteConfirm'))) {
                onDelete(note);
              }
            },
            danger: true,
          },
        ]
      : []),
  ];

  return (
    <div
      data-note-editor-pane
      className="flex-1 min-w-0 min-h-0 flex flex-col bg-surface border-subtle select-text overflow-hidden"
      dir={dir}
    >
      {/* Editor Header Bar */}
      <header className="shrink-0 flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 border-b border-subtle bg-surface" data-note-editor-header>
        {/* Phones: the title takes its own full-width row; the actions wrap to the row below. */}
        <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto sm:flex-1">
          {showBack && onBack && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onBack}
              icon={<BackIcon className="size-4" />}
              data-notes-back-button
              className="shrink-0 md:hidden"
             aria-label={t('notesBackToList')}>
              <span className="hidden sm:inline">{t('notesBackToList')}</span>
            </Button>
          )}

          <input
            type="text"
            value={title}
            dir="auto"
            placeholder={t('dashScratchpadGeneralNote')}
            onChange={(e) => {
              setTitle(e.target.value);
              setIsDirty(true);
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                e.preventDefault();
                void handleSave();
              }
            }}
            data-note-editor-title
            className="flex-1 min-w-0 font-display font-bold text-base sm:text-lg text-main bg-transparent outline-none truncate placeholder:text-muted"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0 ms-auto" data-note-editor-actions>
          {/* KEY-715: the same note as a page or as a canvas, as in the Editor. */}
          {useBlockSuite && !preview && (
            <div role="group" aria-label={t('researchPageMode')} data-note-mode-switch={noteMode} className="inline-flex items-center rounded-lg border border-subtle bg-canvas p-0.5">
              {([['page', FileText, 'researchPageMode'], ['edgeless', Frame, 'researchEdgelessMode']] as const).map(([mode, Icon, label]) => (
                <button
                  key={mode}
                  type="button"
                  data-note-mode={mode}
                  aria-pressed={noteMode === mode}
                  disabled={!note}
                  title={note ? t(label) : t('noteCanvasSaveFirst')}
                  aria-label={t(label)}
                  onClick={() => void switchNoteMode(mode)}
                  className={`rounded-md p-1.5 transition-colors disabled:opacity-40 ${noteMode === mode ? 'bg-surface text-main shadow-xs' : 'text-muted hover:text-main'}`}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
          {useBlockSuite && !preview && noteMode === 'edgeless' && (
            <div role="toolbar" aria-label={t('noteCanvasTools')} data-note-canvas-tools className="inline-flex items-center gap-0.5 rounded-lg border border-subtle bg-canvas p-0.5">
              {([
                { id: 'fit', Icon: Maximize2, label: 'editorFitToScreen', run: () => canvasTool('fit') },
                { id: 'zoom-out', Icon: ZoomOut, label: 'researchZoomOut', run: () => canvasTool('zoomOut') },
                { id: 'zoom-in', Icon: ZoomIn, label: 'researchZoomIn', run: () => canvasTool('zoomIn') },
                arranged
                  ? { id: 'undo-arrange', Icon: Undo2, label: 'editorUndoArrange', run: () => void undoArrange() }
                  : { id: 'arrange', Icon: LayoutGrid, label: 'editorArrangeSources', run: () => void arrangeSources() },
                { id: 'task-board', Icon: KanbanSquare, label: 'editorInsertKanban', run: () => void insertTaskBoard() },
              ] satisfies { id: string; Icon: typeof Maximize2; label: TranslationKey; run: () => void }[]).map(({ id, Icon, label, run }) => (
                <button key={id} type="button" data-note-canvas-tool={id} title={t(label)} aria-label={t(label)} onClick={run}
                  className="rounded-md p-1.5 text-muted transition-colors hover:bg-surface hover:text-main focus-visible:outline-2 focus-visible:outline-primary">
                  <Icon className="size-3.5 rtl:-scale-x-100" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
          {/* Save Status pill */}
          <span className="text-[11px] font-sans px-2 py-0.5 rounded-full bg-canvas border border-subtle text-muted tabular-nums">
            <span data-note-save-state={keeper.state()}>{saving || keeper.state() === 'saving' ? t('notesSaving') : keeper.state() === 'failed' ? t('noteSaveFailedKept') : keeper.state() === 'too-long' ? t('noteTooLong') : keeper.state() === 'conflict' ? t('noteConflictShort') : isDirty ? t('notesUnsaved') : t('notesSaved')}</span>
          </span>

          {/* Quick Save Button */}
          <Button
            variant="primary"
            size="sm"
            disabled={saving || (!title.trim() && !content.trim())}
            loading={saving}
            onClick={() => void handleSave()}
            icon={<Save className="size-3.5" />}
          >
            {t('save')}
          </Button>

          {/* The map of links and the Markdown preview were taken out (2026-12-03): notes are written in the block
              editor. A link to one paragraph still shows the note read-only, and this goes back to editing. */}
          {preview && (
            <IconButton
              size="sm"
              label={t('dashScratchpadEdit')}
              data-note-preview-toggle="preview"
              onClick={() => setPreview(false)}
            >
              <FileEdit className="size-3.5" />
            </IconButton>
          )}

          {/* Editor Header Action Menu */}
          {menuItems.length > 0 && (
            <Menu portal
              align="end"
              trigger={({ onClick, ref, ...props }) => (
                <IconButton
                  ref={ref}
                  size="sm"
                  label={t('noteExportMenu')}
                  data-note-menu
                  onClick={onClick}
                  {...props}
                >
                  <MoreVertical className="size-4" />
                </IconButton>
              )}
              items={menuItems}
            />
          )}
        </div>
      </header>

      {/* Metadata Chips Bar */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 px-4 py-2 border-b border-subtle/80 bg-canvas/50 text-xs">
        {/* KEY-415: star the note or add it to a personal list. */}
        {note && <ItemListButtons item={{ kind: 'note', itemRef: noteListRef(note.id), label: title.trim() || note.title || t('dashScratchpadGeneralNote') }} className="-my-1" />}
        {/* Work / Source Attachment Chip */}
        {currentBook ? (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface border border-subtle text-primary-text shadow-xs">
            <BookOpen className="size-3.5 text-primary-text shrink-0" />
            <button
              type="button"
              onClick={() => openBookForReading(currentBook)}
              dir="auto"
              className="font-medium truncate max-w-[200px] hover:underline cursor-pointer"
            >
              {currentBook.title}
            </button>
            <button
              type="button"
              onClick={() => {
                setWorkId('');
                setIsDirty(true);
              }}
              title={t('notesDetachSource')}
              aria-label={t('notesDetachSource')}
              className="p-0.5 text-muted hover:text-danger rounded hover:bg-canvas transition-colors"
            >
              <FolderMinus className="size-3" />
            </button>
          </div>
        ) : (
          <label className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border border-dashed border-subtle text-muted hover:border-border text-xs cursor-pointer">
            <BookOpen className="size-3 text-muted" />
            <select
              aria-label={t('notesSourceAttached')}
              value={workId}
              onChange={(e) => {
                setWorkId(e.target.value);
                setIsDirty(true);
              }}
              className="bg-transparent text-xs text-muted outline-none cursor-pointer max-w-[140px] truncate"
            >
              <option value="">{t('dashScratchpadAttachBook')}</option>
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          </label>
        )}

        {/* Tags Chips */}
        {tagsList.map((tag) => (
          <Chip
            key={tag}
            label={`#${tag}`}
            removable
            onRemove={() => handleRemoveTag(tag)}
            icon={<Tag className="size-3" />}
          />
        ))}

        {/* Add Tag inline form */}
        {addingTag ? (
          <span className="inline-flex items-center gap-1 bg-surface border border-subtle rounded-lg px-2 py-0.5">
            <input
              type="text"
              autoFocus
              value={newTagVal}
              onChange={(e) => setNewTagVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddTag();
                } else if (e.key === 'Escape') {
                  setAddingTag(false);
                  setNewTagVal('');
                }
              }}
              placeholder={t('addTagPlaceholder')}
              className="w-16 bg-transparent text-xs text-main outline-none"
            />
            <button
              type="button"
              onClick={handleAddTag}
              className="text-xs text-primary-text font-bold"
             aria-label={t('bulkAddTagsBtn')}>
              ✓
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingTag(false);
                setNewTagVal('');
              }}
              className="text-muted"
             aria-label={t('cancel')}>
              <X className="size-3" />
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setAddingTag(true)}
            className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-main px-2 py-1 rounded-lg hover:bg-surface border border-transparent hover:border-subtle transition-colors"
          >
            <Plus className="size-3" />
            <span>{t('tagsTab')}</span>
          </button>
        )}

        {/* Aliases if any */}
        {note?.aliases && note.aliases.length > 0 && (
          <span className="text-[11px] text-muted ms-auto truncate max-w-[180px]" dir="auto">
            {note.aliases.join(' · ')}
          </span>
        )}
      </div>

      {keeper.state() === 'conflict' && (
        <div role="alert" data-note-conflict className="shrink-0 flex flex-wrap items-center gap-2 border-b border-subtle bg-canvas px-4 py-2 text-xs leading-relaxed">
          <span className="min-w-0 flex-1">{t('noteConflict')}</span>
          <Button size="sm" variant="secondary" onClick={() => void keeper.keepMine().then(ok => { if (ok) setIsDirty(false); })}>{t('noteConflictMine')}</Button>
          <Button size="sm" variant="secondary" onClick={() => void keeper.takeOther()}>{t('noteConflictOther')}</Button>
        </div>
      )}
      {keeper.draft && (
        <div role="status" data-note-draft className="shrink-0 flex flex-wrap items-center gap-2 border-b border-subtle bg-canvas px-4 py-2 text-xs leading-relaxed">
          <span className="min-w-0 flex-1">{t('noteDraftFound')}</span>
          <Button size="sm" variant="secondary" onClick={() => { keeper.useDraft(); setIsDirty(true); }}>{t('noteDraftUse')}</Button>
          <Button size="sm" variant="secondary" onClick={() => void keeper.dropDraft()}>{t('noteDraftDrop')}</Button>
        </div>
      )}

      {/* Editor Body */}
      <main className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 bg-surface">
        {preview ? (
          <div className="max-w-3xl mx-auto py-2" data-note-preview={note?.id ?? ''}>
            <StudyNoteContent
              content={content}
              notes={notes}
              onOpen={(target, options) => {
                if (onOpenTarget) { onOpenTarget(target, options); return; }
                const parts = target.split(':');
                if (parts[0] === 'book') {
                  const b = books.find((book) => book.id === parts[1]);
                  if (b) openBookForReading(b);
                }
              }}
              t={t}
            />
          </div>
        ) : (
          <div
            className="max-w-3xl mx-auto min-h-full space-y-3"
            style={{
              fontFamily: "var(--font-amiri, 'Amiri', 'Traditional Arabic', serif)",
            }}
          >
            {/* Voice and picture sit on one quiet row above the text (2026-12-03). */}
            <div className="flex flex-wrap items-start gap-2" data-note-insert-row>
            <VoiceNoteRecorder
              compact
              ownerRef={note?.id ? `note:${note.id}` : undefined}
              onRecorded={async (record) => {
                const token = `![[voice:${record.id}|${t('voiceBlockTitle')}]]`;
                // KEY-757: in the block editor the recording is a playable block with its transcript, not bare text.
                if (useBlockSuite && await quickNoteFrame.insertVoiceNote(slotRef.current, record.id, t('voiceBlockTitle'), record.text)) {
                  // The editor reports the change; the note keeps the recording as its voice text.
                } else if (!useBlockSuite && editorRef.current) {
                  editorRef.current.insert(`\n${token}\n`, '', { spaced: true });
                } else {
                  const next = [contentRef.current, token].filter(Boolean).join('\n\n');
                  contentRef.current = next;
                  setContent(next);
                  if (useBlockSuite && slotRef.current) void quickNoteFrame.loadMarkdown(slotRef.current, next);
                }
                setIsDirty(true);
                showToast({ message: t('voiceSavedNotice') });
                window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
              }}
            />
            <NotePictureButton labelled onFiles={files => void addPictures(files)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-muted hover:text-main hover:bg-canvas" />
            </div>
            {useBlockSuite ? <NoteFramePlace active={frameHere} content={content} onActivate={() => slotRef.current && quickNoteFrame.activate(slotRef.current)}><div ref={slotRef} data-quicknote-editor-slot data-note-editor-kind="affine" aria-label={title || t('dashScratchpadGeneralNote')} dir={effectiveDir} className={`w-full ${noteMode === 'edgeless' ? 'h-[calc(100vh-22rem)] min-h-[20rem]' : 'h-[60vh] min-h-[16rem]'} rounded-lg`} /></NoteFramePlace> : <StudyNoteEditor
              ref={editorRef}
              value={content}
              onChange={(newVal) => {
                contentRef.current = newVal;
                setContent(newVal);
                setIsDirty(true);
              }}
              dir={effectiveDir}
              ariaLabel={title || t('dashScratchpadGeneralNote')}
              placeholder={t('dashScratchpadPlaceholder')}
              notes={notes}
              books={books}
              kindLabels={kindLabels}
              relationLabels={relationLabels(t)}
              currentNoteId={note?.id}
              slashSearchLabels={{
                scopes: { quran: t('navQuran'), sunnah: t('navSunnah'), albayan: t('navBayan'), notes: t('notesTabNotes'), books: t('pdfTypeBook'), lectures: t('notesFolderLectures'), dictionary: t('slashScopeDictionary'), people: t('slashScopePeople'), wikipedia: t('slashScopeWikipedia') },
                loading: t('quranLoading'),
                empty: t('studyNoResults'),
                noDictionaries: t('dictionaryNoneInstalled'),
                label: t('studyLinkSearch'),
                more: t('slashShowMore'),
                insertLink: t('slashInsertLink'),
                searchInside: t('slashSearchInside'),
                noText: t('slashNoText'),
                typeQuery: t('slashTypeQuery'),
                runOcr: t('slashRunOcr'),
                ocrProgress: t('slashOcrProgress'),
                ocrCancel: t('slashOcrCancel'),
                ocrCancelled: t('slashOcrCancelled'),
                ocrSuccess: t('slashOcrSuccess'),
                ocrFailed: t('slashOcrFailed'),
                autoTranscribe: t('slashAutoTranscribe'),
                autoTranscribeSoon: t('slashAutoTranscribeSoon'),
                autoTranscribeTitle: t('slashAutoTranscribeTitle'),
                close: t('slashModalClose'),
                sunnahScopeMatnOnly: t('sunnahScopeMatnOnly'),
                sunnahScopeIsnadAndMatn: t('sunnahScopeIsnadAndMatn'),
                sunnahScopeToggleLabel: t('sunnahScopeToggleLabel'),
                sunnahUnsplitNotice: t('sunnahUnsplitNotice'),
                personScholar: t('slashPersonScholar'),
                personNarrator: t('slashPersonNarrator'),
                wikiLangAr: t('slashWikiLangAr'),
                wikiLangEn: t('slashWikiLangEn'),
                wikiLangToggle: t('slashWikiLangToggle'),
                wikiOffline: t('slashWikiOffline'),
              }} slashLabels={slashLabels}
              calloutLabels={{
                note: t('calloutNote'),
                tip: t('calloutTip'),
                warning: t('calloutWarning'),
                ayah: t('calloutAyah'),
                hadith: t('calloutHadith'),
                poem: t('calloutPoem'),
                question: t('calloutQuestion'),
                summary: t('calloutSummary'),
              }}
              onMakeCards={makeCards}
              autoFocus={!note}
              searchCorpus={(kinds, q, options) => searchCorpus(kinds, q, (id) => t(collectionKeys[id]), options?.limit, 'hafs', { ...options, unsplitNotice: t('sunnahUnsplitNotice') })}
              dateText={() => {
                const today = new Date();
                const hijri = calculateHijriDate(today);
                return `${today.toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
                  dateStyle: 'long',
                })} — ${lang === 'ar' ? hijri.formattedAr : hijri.formattedEn}`;
              }}
              onPictures={pictures.asMarkdown}
              onSave={() => void handleSave()}
            />}
            {/* KEY-757: the block editor shows each recording in the text itself; the list is for the plain editor. */}
            {!useBlockSuite && extractVoiceIdsFromMarkdown(content).map(voiceId => (
              <VoiceNoteBlockView
                key={voiceId}
                voiceId={voiceId}
                onDeleted={(removedId) => {
                  const stripped = contentRef.current
                    .replace(new RegExp(`!?\\[\\[voice:${removedId}(?:\\|[^\\]\\n]*)?\\]\\]\\n?`, 'giu'), '')
                    .trim();
                  contentRef.current = stripped;
                  setContent(stripped);
                  setIsDirty(true);
                  if (useBlockSuite && slotRef.current) void quickNoteFrame.loadMarkdown(slotRef.current, stripped);
                }}
              />
            ))}
          </div>
        )}
      </main>
      <Modal open={templatesOpen} onClose={() => setTemplatesOpen(false)} title={t('researchTemplates')} size="md">
        <div data-note-templates className="space-y-3">
          <p className="text-sm leading-loose text-muted">{t('noteTemplateHint')}</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {NOTE_TEMPLATES.map((template, index) => (
              <li key={template.id}>
                <button type="button" data-note-template={template.id} onClick={() => void applyTemplate(index)}
                  className="h-full w-full rounded-xl border border-subtle bg-surface p-3 text-start hover:border-primary/40 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-primary">
                  <span className="block text-sm font-semibold text-text">{t(template.titleKey as TranslationKey)}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-muted">{t(template.descKey as TranslationKey)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </Modal>
    </div>
  );
};
