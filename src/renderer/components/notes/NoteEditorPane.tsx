'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  FileEdit,
  Ellipsis,
  ImagePlus,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  X,
  Download,
  FileType,
  FileDown,
  Globe,
  KanbanSquare,
  LayoutGrid,
  LayoutTemplate,
  Maximize2,
  Undo2,
  ZoomIn,
  ZoomOut,
  Link2,
  PenLine,
} from 'lucide-react';
import { Modal } from '../ui';
import { NOTE_TEMPLATES, noteHtmlDocument, noteTemplateMarkdown, withPassageHtml } from '../../../shared/note-export-html';
import type { TranslationKey } from '../../translations';
import { useTabOptional, useWorkspace, type TabSnapshotSaveReason } from '../context/WorkspaceContext';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { Button } from '../ui/Button';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { StudyNoteEditor, type StudyNoteEditorHandle } from './StudyNoteEditor';
import { quickNoteFrame } from './QuickNoteFrameHost';
import { NoteFramePlace } from './NoteFramePlace';
import { useNoteKeeper } from '../../hooks/useNoteKeeper';
import { StudyNoteContent } from './StudyNoteContent';
import { PICTURE_TYPES } from '../../../shared/note-pictures';
import { useNotePictures } from '../../hooks/useNotePictures';
import { VoiceNoteRecorder } from './VoiceNoteRecorder';
import { VoiceNoteBlockView } from './VoiceNoteBlockView';
import { extractVoiceIdsFromMarkdown } from '../../../shared/voice-notes';
import type { LinkOpenOptions } from '../../utils/use-study-link';
import { lineSide } from '../../../shared/line-side';
import { noteMedia } from '../../../shared/note-media';
import { ownHeading, titleIsDerived, withSource } from '../../../shared/note-source';
import { cite, sourceOf, readyFacts, useNoteSource } from '../../libs/source-facts';
import { NotePassage } from './NotePassage';
import { NoteOutline } from './NoteOutline';
import { CanvasLinkPicker } from './CanvasLinkPicker';
import type { DocumentHeading } from '../../../shared/manuscript-headings';
import { oneMenu } from '../actions/one-menu';
import { calculateHijriDate } from '../../../shared/athan-calculator';
import { relationLabels } from '../../utils/relation-labels';
import { searchCorpus } from '../../utils/corpus-lookup';
import { collectionKeys } from '../../utils/sunnah-collections';
import { isOnlySlash, studyNoteHeading, type StudyNote } from '../../../shared/study-notes';
import { cardsFromLine } from '../../../shared/note-cards';
import { useToast } from '../ui/Toast';
import type { NoteExporters } from './NotesTransferDialog';
import type { WordLayout } from '../../../shared/word-export';
import { registerActiveNoteInserter } from '../../utils/active-note-insert';
import { useAssistant } from '../context/AssistantContext';

/** What only the open note can do: its document formats, and what goes into its text. */
export interface NoteOwnActions { exports: MenuItemProps[]; more: MenuItemProps[] }

export interface NoteEditorPaneProps {
  note?: StudyNote | null;
  notes?: StudyNote[];
  initialContent?: string;
  onSaved?: (note?: StudyNote) => void;
  /** The notes log takes a note out by its own window (NOT-13); the open editor makes the PDF and the web page. */
  exportersRef?: React.MutableRefObject<NoteExporters | null>;
  onBack?: () => void;
  showBack?: boolean;
  isPanelOpen?: boolean;
  onTogglePanel?: () => void;
  /** Only the note is shown, without the folders and the list. */
  alone?: boolean;
  onToggleAlone?: () => void;
  draftKey?: string;
  /** KEY-320: open study links (note:, book:, quran: ...) through the parent's navigator. */
  onOpenTarget?: (target: string, options?: LinkOpenOptions) => void;
  /** KEY-320: a paragraph to show; switches to preview so the parent can highlight it. */
  focusAnchor?: { anchor: string; at: number } | null;
  /** KEY-819: where the note is filed, as the folders are named. */
  place?: string;
  /** The note's menu, the same as in the list; the pane adds what only an open note has. */
  menu?: (own: NoteOwnActions) => MenuItemProps[];
}

const DRAFT_KEY = 'dashboard.scratchpad.draft.v1';
const BEGINS_WITH_HEADING = /^\s*#{1,6}[ \t]+\S/u;

export const NoteEditorPane: React.FC<NoteEditorPaneProps> = ({
  note,
  notes: propNotes,
  initialContent,
  onSaved,
  exportersRef,
  onBack,
  showBack = false,
  isPanelOpen = true,
  onTogglePanel,
  alone = false,
  onToggleAlone,
  draftKey: ownDraftKey,
  onOpenTarget,
  focusAnchor,
  place,
  menu,
}) => {
  const { books, dir, t, lang, openBookForReading, refreshTags, researchEditorAvailable, theme } = useWorkspace();
  // KEY-484: notes open in BagLib's AFFINE block editor (the shared quick-note frame) whenever it is available; the
  // CodeMirror markdown editor stays only as the fallback. Notes are still stored as markdown.
  const [asMarkdown, setAsMarkdown] = useState(false);
  const useBlockSuite = !!researchEditorAvailable && !asMarkdown;
  const pictures = useNotePictures();
  // KEY-819: the source a note stands under is shown over its text; the editor has the reader's own words.
  const leadRef = useRef<{ lead: string } | null>(null);
  const bodyOf = (text: string) => { const source = sourceOf(text); leadRef.current = source; return source ? source.body : text; };
  const wholeOf = (body: string) => withSource(leadRef.current, body);
  const loadFrame = async (text: string, autoFocus?: boolean) => { await readyFacts(text); if (slotRef.current) await quickNoteFrame.loadMarkdown(slotRef.current, bodyOf(text), autoFocus); };
  const frameText = async () => { const body = await quickNoteFrame.getMarkdown(slotRef.current).catch(() => null); return body === null ? null : wholeOf(body); };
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
    if (slotRef.current) void loadFrame(next);
  };
  const [frameHere, setFrameHere] = useState(true);
  const [ready, setReady] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const headRef = useRef<HTMLElement>(null);
  // A new note has its id from the start, and is saved at the first pause (KEY-819).
  const [freshId] = useState(() => note ? undefined : crypto.randomUUID());
  // KEY-715: the note shows its page or its canvas; the canvas is kept beside the note once it has been used.
  const [noteMode, setNoteMode] = useState<'page' | 'edgeless'>('page');
  const hasCanvasRef = useRef(false);
  const canvasTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // KEY-836: also a note that was never a canvas is kept as the editor has it when Markdown cannot hold all of it.
  const keepCanvas = () => {
    if (canvasTimerRef.current) { clearTimeout(canvasTimerRef.current); canvasTimerRef.current = null; }
    const id = note?.id ?? freshId;
    const api = window.electronAPI?.studyNotes?.canvas;
    if (!id || !api) return;
    void quickNoteFrame.noteSnapshot(slotRef.current, hasCanvasRef.current).then(async value => {
      if (!value) return;
      hasCanvasRef.current = true;
      // A note that has just been begun is saved a moment later than this.
      for (let tries = 0; ; tries++) {
        try { await api.save(id, value); return; }
        catch (error) { if (tries >= 4 || !String(error).includes('invalid-note')) throw error; await new Promise(resolve => setTimeout(resolve, 700)); }
      }
    }).catch(error => console.error('[baglib/note-canvas]', error));
  };
  const switchNoteMode = async (mode: 'page' | 'edgeless') => {
    if (!note?.id || mode === noteMode) return;
    hasCanvasRef.current = true;
    await quickNoteFrame.setMode(mode);
    setNoteMode(mode);
    keepCanvas();
  };
  const slotRef = useRef<HTMLDivElement>(null);
  // KEY-836: the outline of a long note, as beside a chapter in the Editor.
  const [headings, setHeadings] = useState<DocumentHeading[]>([]);
  const [linking, setLinking] = useState(false);
  const readHeadings = () => setHeadings(quickNoteFrame.headings(slotRef.current).map(({ id, title: text, level }) => ({ id, text: text.trim(), level })).filter(heading => heading.text));
  // KEY-776: the Editor's canvas tools, its PDF and web-page export and its templates, for notes in the notes log.
  const [arranged, setArranged] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const pictureInput = useRef<HTMLInputElement>(null);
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
  const exportedHtml = async () => { const html = await quickNoteFrame.exportHtml(slotRef.current).catch(() => null); return html !== null && about ? withPassageHtml(html, passage, cite(about.target, about.label, { lang: frameLang, t, books })) : html; };
  const exportHtml = async () => {
    const html = await exportedHtml();
    if (html === null) { showToast({ message: t('noteExportFailed'), type: 'danger' }); return; }
    const url = URL.createObjectURL(new Blob([noteHtmlDocument(title, html, frameLang)], { type: 'text/html;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(title.trim() || t('dashScratchpadGeneralNote')).replace(/[\\/:*?"<>|]+/gu, ' ').slice(0, 120)}.html`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const exportPdf = async (layout?: WordLayout) => {
    const html = await exportedHtml();
    const api = window.electronAPI?.studyNotes?.exportPdf;
    if (html === null || !api) { showToast({ message: t('noteExportFailed'), type: 'danger' }); return; }
    try {
      const done = await api(title, html, frameLang, layout);
      if (done) showToast({ message: t('noteExportPdfDone'), type: 'success' });
    } catch { showToast({ message: t('noteExportFailed'), type: 'danger' }); }
  };
  useEffect(() => {
    if (!exportersRef || !note || !useBlockSuite || preview) return;
    const mine: NoteExporters = { pdf: layout => exportPdf(layout), html: () => exportHtml() };
    exportersRef.current = mine;
    return () => { if (exportersRef.current === mine) exportersRef.current = null; };
  });
  const applyTemplate = async (index: number) => {
    const template = NOTE_TEMPLATES[index];
    setTemplatesOpen(false);
    if (!template) return;
    const outline = noteTemplateMarkdown(template, frameLang);
    const current = useBlockSuite ? ((await frameText()) ?? content) : content;
    const next = current.trim() ? `${current.trimEnd()}\n\n${outline}` : outline;
    setContent(next);
    contentRef.current = next;
    setIsDirty(true);
    if (useBlockSuite && slotRef.current) void loadFrame(next);
    if (!title.trim() && template.defaultTitle) { setTitle(template.defaultTitle[frameLang]); setTitled(true); }
    showToast({ message: t('noteTemplateApplied'), type: 'success' });
  };
  const { notes: hookNotes } = useStudyNotes({ enabled: !propNotes });
  const notes = propNotes || hookNotes;

  const draftKey = ownDraftKey ?? (initialContent !== undefined ? 'study.capture.draft.v1' : DRAFT_KEY);

  const [title, setTitle] = useState(note?.title || '');
  /** A title that is only the note's first words, or its source, is not one the reader gave: it goes on being those, and is not written over them again. */
  const givenTitle = (value: string, text: string) => { const about = sourceOf(text); return !!value.trim() && !titleIsDerived(value, text, about ? [cite(about.target, about.label, { lang, t, books }), about.label] : [], about); };
  const [retitled, setTitled] = useState(false);
  const [beganWithHeading] = useState(() => !!note && BEGINS_WITH_HEADING.test(note.content));
  // Compared with the note as it is kept, and not with what is being written in it.
  const titled = retitled || (note ? givenTitle(note.title, note.content) : !!title.trim());
  const [content, setContent] = useState(note?.content || initialContent || '');
  const { source, shown: about, passage, marked } = useNoteSource(content, note ?? undefined);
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
  const saving = false;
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
        setTitle(draft.title || ''); setTitled(!!draft.title?.trim());
        const draftContent = initialContent && !draft.content?.includes(initialContent.trim())
          ? [draft.content, initialContent].filter(Boolean).join('\n\n')
          : draft.content || initialContent || '';
        contentRef.current = draftContent;
        setContent(draftContent);
        if (slotRef.current) void loadFrame(draftContent, true);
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
  const savedNewRef = useRef(false);
  const fieldsRef = useRef({ title, titled, tagsInput, aliasesInput, workId });
  useEffect(() => { fieldsRef.current = { title, titled, tagsInput, aliasesInput, workId }; });
  const currentValue = () => {
    const fields = fieldsRef.current;
    const own = fields.title.trim();
    return { title: fields.titled || !own ? own : ownHeading(contentRef.current, sourceOf(contentRef.current)) || own, content: contentRef.current, tags: split(fields.tagsInput), aliases: split(fields.aliasesInput), workId: fields.workId };
  };
  const showText = (text: string) => {
    contentRef.current = text;
    setContent(text);
    if (slotRef.current) void loadFrame(text);
  };
  // KEY-505: an existing note is kept while it is written: a draft at once, the note itself at a pause or on leaving.
  const keeper = useNoteKeeper(note ?? null, {
    value: currentValue,
    dirty: isDirty,
    onSaved: (saved) => {
      refreshTags();
      if (freshId && !savedNewRef.current) { savedNewRef.current = true; void window.electronAPI?.settings?.set(draftKey, null).catch(() => {}); }
      const savedNote = saved && typeof (saved as StudyNote).content === 'string' ? (saved as StudyNote) : undefined;
      window.dispatchEvent(new CustomEvent('baglib:notes-changed', savedNote ? { detail: { action: 'save', note: savedNote } } : undefined));
      if (savedNote) onSaved?.(savedNote);
    },
    onClean: () => setIsDirty(false),
    onShow: (shown, sameText) => { setTitle(shown.title); setTitled(givenTitle(shown.title, shown.content)); setTagsInput(shown.tags.join(', ')); setAliasesInput(shown.aliases.join(', ')); setWorkId(shown.workId); if (!sameText) showText(shown.content); },
  }, freshId);
  const keeperRef = useRef(keeper);
  useEffect(() => { keeperRef.current = keeper; });
  // An empty new note is not a note yet.
  const keepNow = () => { const value = currentValue(); if (note || savedNewRef.current || value.title || value.content.trim() && !isOnlySlash(value.content)) keeperRef.current.change(value); };
  const keepNowRef = useRef(keepNow);
  useEffect(() => { keepNowRef.current = keepNow; });
  const inputsChange = [title, content, tagsInput, aliasesInput, workId].join('\u0000');
  useEffect(() => { if (isDirty) keepNow(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [inputsChange, isDirty]);

  // A new note is a draft until it is saved: kept at once, so that closing BagLib loses nothing.
  useEffect(() => {
    if (note || !isDirty) return;
    const draft = !title.trim() && isOnlySlash(content) ? null : { title, content, tagsInput, aliasesInput, workId, updatedAt: Date.now() };
    const keep = () => { void window.electronAPI?.settings?.set(draftKey, draft).catch(() => {}); };
    const timer = setTimeout(keep, 400);
    return () => { clearTimeout(timer); };
  }, [note, isDirty, title, content, tagsInput, aliasesInput, workId, draftKey]);
  const newDraftRef = useRef<{ note: boolean; dirty: boolean }>({ note: Boolean(note), dirty: false });
  useEffect(() => { newDraftRef.current = { note: Boolean(note), dirty: isDirty }; });
  useEffect(() => () => {
    if (newDraftRef.current.note || !newDraftRef.current.dirty || savedNewRef.current) return;
    const fields = fieldsRef.current;
    void window.electronAPI?.settings?.set(draftKey, !fields.title.trim() && isOnlySlash(contentRef.current) ? null : { ...fields, content: contentRef.current, updatedAt: Date.now() }).catch(() => {});
  }, [draftKey]);

  const handleSave = async (): Promise<boolean> => {
    if (useBlockSuite) await quickNoteFrame.getMarkdown(slotRef.current);
    const value = currentValue();
    if (!value.title && (!value.content.trim() || !note && !savedNewRef.current && isOnlySlash(value.content))) return true;
    keeper.change(value);
    const ok = await keeper.flush();
    if (ok) { setIsDirty(false); if (note) onSaved?.(); }
    else if (keeper.state() === 'failed') showToast({ message: t('studySaveFailed'), type: 'danger' });
    else if (keeper.state() === 'too-long') showToast({ message: t('noteTooLong'), type: 'danger' });
    return ok;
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
  /** Text from elsewhere (an ayah, the assistant's answer) goes at the end of the note. */
  const insertAtEnd = async (text: string) => {
    if (!text) return;
    const appendNext = (base: string) => {
      const trimmedBase = base.trimEnd();
      return `${trimmedBase}${trimmedBase ? '\n\n' : ''}${text.trim()}\n`;
    };
    if (useBlockSuite && quickNoteFrame.isReady(slotRef.current)) {
      const current = (await frameText()) ?? contentRef.current;
      const next = appendNext(current);
      contentRef.current = next;
      setContent(next);
      setIsDirty(true);
      keepNowRef.current();
      void keeperRef.current.flush();
      if (slotRef.current) await loadFrame(next);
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
    keepNowRef.current();
    void keeperRef.current.flush();
    if (useBlockSuite && slotRef.current) void loadFrame(next);
  };
  const insertAtEndRef = useRef(insertAtEnd);
  insertAtEndRef.current = insertAtEnd;
  useEffect(() => registerActiveNoteInserter({
    id: `note-editor-pane:${note?.id || 'draft'}`,
    title: note?.title || undefined,
    insert: text => insertAtEndRef.current(text),
  }), [note?.id, note?.title]);
  // The assistant sees the open note and the words chosen in it, and can put its answer there (KEY-837, as in the Editor).
  const registerPage = useAssistant().registerPage;
  const inFront = tab?.isFocused ?? true;
  const noteName = note ? note.title.trim() || studyNoteHeading(note.content) || t('dashScratchpadGeneralNote') : '';
  useEffect(() => {
    if (!note?.id || !inFront) return;
    return registerPage({
      label: noteName, noteId: note.id,
      selectedText: () => useBlockSuite ? quickNoteFrame.selectedText(slotRef.current) : '',
      insert: text => insertAtEndRef.current(text),
      flush: async () => { await saveRef.current(); },
    });
  }, [note?.id, noteName, inFront, useBlockSuite, registerPage]);
  const keepCanvasRef = useRef(keepCanvas);
  keepCanvasRef.current = keepCanvas;
  const noteIdRef = useRef(note?.id);
  noteIdRef.current = note?.id;
  // The address of a recording is no word: a note with only a voice stands on the interface's side.
  const side = lineSide(noteMedia(content).words);
  const effectiveFrameDir = side === 'auto' ? dir : side;
  useEffect(() => {
    if (!useBlockSuite || preview || !ready || !slotRef.current) return;
    const slot = slotRef.current;
    quickNoteFrame.setAppearance({ theme, lang, dir: effectiveFrameDir, fontScale: 1.125, wide: true });
    quickNoteFrame.acquire(slot, {
      initialMarkdown: bodyOf(contentRef.current),
      autoFocus: !note,
      onChange: body => {
        const markdown = wholeOf(body);
        if (markdown === contentRef.current) return;
        contentRef.current = markdown;
        setContent(markdown);
        setIsDirty(true);
        // Told here too: the last words come when the pane is already gone.
        keepNowRef.current();
      },
      onHashQuery: () => {},
      onSaveShortcut: () => void saveRef.current(),
      content: () => bodyOf(contentRef.current),
      onScroll: (top, room) => setScrolled(now => now ? top > 0 : top > 48 && room > (headRef.current?.offsetHeight ?? 0) + 160),
      onActive: setFrameHere,
      onUnsafe: () => setAsMarkdown(true),
      onReleased: () => keeperRef.current.released(),
      loadCanvas: async () => {
        const id = noteIdRef.current;
        const row = id ? await window.electronAPI?.studyNotes?.canvas?.get(id) ?? null : null;
        hasCanvasRef.current = Boolean(row);
        setNoteMode(row?.mode ?? 'page');
        setTimeout(readHeadings, 600);
        return row;
      },
      onDocChange: () => {
        if (canvasTimerRef.current) clearTimeout(canvasTimerRef.current);
        canvasTimerRef.current = setTimeout(() => { keepCanvasRef.current(); readHeadings(); }, 800);
      },
    });
    return () => {
      // The last canvas change is kept before the editor leaves this note.
      if (canvasTimerRef.current) keepCanvasRef.current();
      quickNoteFrame.release(slot);
    };
    // The pane is remounted per note, so the note's markdown is loaded once per mount (and again after preview).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useBlockSuite, preview, ready]);
  useEffect(() => { let alive = true; void readyFacts(contentRef.current).then(() => { if (alive) setReady(true); }); return () => { alive = false; }; }, []);
  useEffect(() => {
    const record = () => { if (quickNoteFrame.isReady(slotRef.current)) setRecording(true); };
    window.addEventListener('baglib:note-record', record);
    return () => window.removeEventListener('baglib:note-record', record);
  }, []);
  useEffect(() => { if (useBlockSuite && !preview) quickNoteFrame.setAppearance({ theme, lang, dir: effectiveFrameDir, fontScale: 1.125, wide: true }); }, [useBlockSuite, preview, theme, lang, effectiveFrameDir]);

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

  const effectiveDir = effectiveFrameDir;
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

  const detachSource = () => { const kept = sourceOf(contentRef.current); if (!kept) return; const next = kept.body; contentRef.current = next; setContent(next); setIsDirty(true); leadRef.current = null; keepNowRef.current(); };
  const openTarget = (target: string, options?: LinkOpenOptions) => {
    if (onOpenTarget) { onOpenTarget(target, options); return; }
    const book = target.startsWith('book:') ? books.find(item => item.id === target.split(/[:@#]/u)[1]) : undefined;
    if (book) openBookForReading(book);
  };

  // What only an open note can do; the rest of the menu is the note's own, as in the list (KEY-819).
  const own: NoteOwnActions = {
    exports: note ? [
      ...(useBlockSuite && !preview ? [
        { id: 'export-pdf', label: t('researchExportPdf'), icon: <FileDown size={15} />, onClick: () => void exportPdf() },
        { id: 'export-html', label: t('researchExportHtml'), icon: <Globe size={15} />, onClick: () => void exportHtml() },
      ] : []),
    ] : [],
    more: [
      { id: 'picture', label: t('noteAddPicture'), icon: <ImagePlus size={15} />, onClick: () => pictureInput.current?.click() },
      { id: 'record', label: t('voiceRecordStart'), icon: <Mic size={15} />, onClick: () => setRecording(true) },
      ...(useBlockSuite && !preview ? [{ id: 'templates', label: t('researchTemplates'), icon: <LayoutTemplate size={15} />, onClick: () => setTemplatesOpen(true) }] : []),
      ...(!workId ? [{ id: 'book', label: t('noteLinkBook'), icon: <BookOpen size={15} />, onClick: () => setAttaching(true) }] : []),
      ...(note && onTogglePanel ? [{ id: 'details', label: t('notesPanelDetails'), icon: <PanelToggleIcon size={15} />, onClick: onTogglePanel }] : []),
    ],
  };
  const menuItems = menu ? menu(own) : oneMenu({ take: own.exports, more: own.more }, t);
  const status = saving || keeper.state() === 'saving' ? t('notesSaving') : keeper.state() === 'failed' ? t('noteSaveFailedKept') : keeper.state() === 'too-long' ? t('noteTooLong')
    : keeper.state() === 'conflict' ? t('noteConflictShort') : isDirty ? t('notesSaving') : note ? t('notesSaved') : '';
  const small = noteMode === 'edgeless' || scrolled;
  // A note that is only drawn has its name as its text (EditorBringIn): on the canvas that text is not seen, so its name is.
  const named = titled || (noteMode === 'edgeless' && content.trim() === title.trim());
  // The heading a note begins with is its title: no empty line for one stands over it (NOT-20). A note that is being begun keeps its line.
  const headed = beganWithHeading && !named && !about && BEGINS_WITH_HEADING.test(content);
  const titleProps = {
    value: named ? title : headed ? studyNoteHeading(content) : '',
    dir: lineSide(title) === 'auto' ? dir : lineSide(title),
    placeholder: t('noteTitle'), 'aria-label': t('noteTitle'), 'data-note-editor-title': true,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setTitle(e.target.value.replace(/\s*\n\s*/gu, ' ')); setTitled(true); setIsDirty(true); },
    onKeyDown: (e: React.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); void handleSave(); }
      else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (useBlockSuite) quickNoteFrame.focusSlot(slotRef.current); }
    },
  };
  const titleLook = 'min-w-0 bg-transparent font-display font-semibold text-main outline-none placeholder:text-muted/70';
  const quiet = 'rounded-lg px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-focus';

  return (
    <div
      data-note-editor-pane data-note-open={note?.id}
      className="flex-1 min-w-0 min-h-0 flex flex-col bg-surface-raised border-subtle select-text overflow-hidden"
      dir={dir}
    >
      {/* The one bar: where the note is, whether it is saved, its page or its canvas, and its menu. */}
      <header className="shrink-0 flex h-14 items-center gap-1.5 ps-3 pe-3 sm:ps-5" data-note-editor-header>
        {showBack && onBack && (
          <button type="button" onClick={onBack} data-notes-back-button aria-label={t('notesBackToList')} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm hover:bg-text/6 md:hidden">
            <BackIcon className="size-4" aria-hidden="true" /><span>{t('notesTabNotes')}</span>
          </button>
        )}
        {onToggleAlone && <button type="button" data-note-alone={alone} aria-pressed={alone} onClick={onToggleAlone} aria-label={t(alone ? 'noteAloneOff' : 'noteAloneOn')} title={t(alone ? 'noteAloneOff' : 'noteAloneOn')} className="-ms-2 hidden size-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-text/6 hover:text-main focus-visible:outline-2 focus-visible:outline-focus md:grid">
          {alone ? <PanelLeftOpen className="size-[18px] rtl:-scale-x-100" aria-hidden="true" /> : <PanelLeftClose className="size-[18px] rtl:-scale-x-100" aria-hidden="true" />}
        </button>}
        <span dir="auto" data-note-place className="min-w-0 flex-1 truncate text-start text-[13.5px] text-muted">{place}</span>
        <div className="flex shrink-0 items-center gap-1" data-note-editor-actions>
          {useBlockSuite && !preview && noteMode === 'edgeless' && (
            <div role="toolbar" aria-label={t('noteCanvasTools')} data-note-canvas-tools className="inline-flex items-center gap-0.5">
              {([
                { id: 'fit', Icon: Maximize2, label: 'editorFitToScreen', run: () => canvasTool('fit') },
                { id: 'zoom-out', Icon: ZoomOut, label: 'researchZoomOut', run: () => canvasTool('zoomOut') },
                { id: 'zoom-in', Icon: ZoomIn, label: 'researchZoomIn', run: () => canvasTool('zoomIn') },
                arranged
                  ? { id: 'undo-arrange', Icon: Undo2, label: 'editorUndoArrange', run: () => void undoArrange() }
                  : { id: 'arrange', Icon: LayoutGrid, label: 'editorArrangeSources', run: () => void arrangeSources() },
                { id: 'link', Icon: Link2, label: 'researchCanvasLinkTitle', run: () => setLinking(true) },
                { id: 'task-board', Icon: KanbanSquare, label: 'editorInsertKanban', run: () => void insertTaskBoard() },
              ] satisfies { id: string; Icon: typeof Maximize2; label: TranslationKey; run: () => void }[]).map(({ id, Icon, label, run }) => (
                <button key={id} type="button" data-note-canvas-tool={id} title={t(label)} aria-label={t(label)} onClick={run} className="rounded-lg p-2 text-muted transition-colors hover:bg-text/6 hover:text-main focus-visible:outline-2 focus-visible:outline-focus">
                  <Icon className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
          <span role="status" data-note-save-state={keeper.state()} className="px-2 text-[12.5px] text-muted">{status}</span>
          {useBlockSuite && !preview && (
            <div role="group" aria-label={t('researchPageMode')} data-note-mode-switch={noteMode} className="inline-flex items-center gap-0.5">
              {([['page', 'noteViewPage'], ['edgeless', 'noteViewCanvas']] as const).map(([mode, label]) => (
                <button key={mode} type="button" data-note-mode={mode} aria-pressed={noteMode === mode} disabled={!note} title={note ? undefined : t('noteCanvasSaveFirst')} onClick={() => void switchNoteMode(mode)}
                  className={`h-[34px] disabled:opacity-40 ${quiet} ${noteMode === mode ? 'bg-text/6 font-bold' : 'hover:bg-text/6'}`}>{t(label)}</button>
              ))}
            </div>
          )}
          {/* A link to one paragraph shows the note read-only; this goes back to writing. */}
          {preview && <button type="button" data-note-preview-toggle="preview" onClick={() => setPreview(false)} className={`inline-flex h-[34px] items-center gap-1.5 hover:bg-text/6 ${quiet}`}><FileEdit className="size-4" aria-hidden="true" />{t('dashScratchpadEdit')}</button>}
          {menuItems.length > 0 && (
            <Menu portal align="end" items={menuItems} trigger={({ onClick, ref, ...props }) => (
              <button type="button" ref={ref} onClick={onClick} {...props} data-note-menu aria-label={t('quranMenuOthers')} title={t('quranMenuOthers')} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-text/6 hover:text-main focus-visible:outline-2 focus-visible:outline-focus"><Ellipsis className="size-[18px]" aria-hidden="true" /></button>
            )} />
          )}
        </div>
      </header>
      <input ref={pictureInput} type="file" multiple hidden data-note-picture-input accept={Object.keys(PICTURE_TYPES).join(',')} onChange={event => { const files = [...event.target.files ?? []]; event.target.value = ''; if (files.length) void addPictures(files); }} />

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

      <main className={`relative flex-1 min-h-0 bg-surface-raised ${useBlockSuite && !preview ? 'flex flex-col overflow-hidden' : 'overflow-y-auto'}`}>
        {/* What the note is called and what it is about. It is one line over the canvas, and while the text is scrolled. */}
        <section ref={headRef} data-note-head={small ? 'small' : 'full'} className={`mx-auto w-full shrink-0 px-5 sm:px-7 ${noteMode === 'edgeless' ? 'pb-2' : small ? 'max-w-[44rem] pb-2' : 'max-w-[44rem] pb-1 pt-4'}`}>
          <div className={small ? 'flex min-w-0 items-baseline gap-5' : ''}>
            {small ? <input type="text" {...titleProps} className={`${titleLook} text-ellipsis text-lg ${source ? 'w-2/5 shrink-0' : 'w-full'}`} />
              // A long title goes on in the next line (NOT-16).
              : !headed && <textarea rows={1} {...titleProps} className={`${titleLook} block w-full resize-none overflow-hidden [field-sizing:content] ${titled || !about ? 'text-[1.9rem] leading-[1.45]' : 'text-base leading-relaxed'}`} />}
            {small && about && <NotePassage small source={about} passage={passage} marked={marked} onOpen={() => openTarget(about.target)} />}
          </div>
          {!small && <div data-note-tags className="mt-1 flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            {tagsList.map(tag => <span key={tag} className="group inline-flex items-center gap-0.5"><bdi>#{tag}</bdi><button type="button" onClick={() => handleRemoveTag(tag)} aria-label={t('noteTagRemove', { tag })} title={t('noteTagRemove', { tag })} className="rounded p-0.5 opacity-0 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"><X className="size-3" aria-hidden="true" /></button></span>)}
            {addingTag ? <input type="text" autoFocus dir="auto" value={newTagVal} onChange={e => setNewTagVal(e.target.value)} onBlur={handleAddTag} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAddTag(); } else if (e.key === 'Escape') { setNewTagVal(''); setAddingTag(false); } }}
              placeholder={t('notesFilterTag')} aria-label={t('tagsTab')} className="h-7 w-32 rounded-md bg-text/6 px-2 text-sm text-main outline-none" />
              : <button type="button" data-note-tag-add onClick={() => setAddingTag(true)} className={`h-7 rounded-md px-1.5 hover:bg-text/6 hover:text-main ${tagsList.length ? '' : '-ms-1.5'}`}>+ {t('notesFilterTag')}</button>}
            {currentBook && !about?.target.startsWith(`book:${currentBook.id}`) && <span className="group inline-flex min-w-0 items-center gap-1"><BookOpen className="size-3.5 shrink-0" aria-hidden="true" /><button type="button" dir="auto" onClick={() => openBookForReading(currentBook)} className="max-w-60 truncate hover:text-main hover:underline">{currentBook.title}</button>
              <button type="button" onClick={() => { setWorkId(''); setIsDirty(true); }} title={t('notesDetachSource')} aria-label={t('notesDetachSource')} className="rounded p-0.5 opacity-0 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"><X className="size-3" aria-hidden="true" /></button></span>}
            {attaching && !workId && <select autoFocus aria-label={t('notesSourceAttached')} value="" onBlur={() => setAttaching(false)} onChange={e => { setWorkId(e.target.value); setIsDirty(true); setAttaching(false); }} className="h-7 max-w-60 rounded-md bg-text/6 px-1.5 text-sm text-main outline-none">
              <option value="">{t('noteLinkBook')}</option>
              {books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
            </select>}
          </div>}
          {!small && about && !preview && <NotePassage source={about} passage={passage} marked={marked} onOpen={() => openTarget(about.target)} onDetach={useBlockSuite && source ? detachSource : undefined} />}
          {!small && about && !preview && <p data-note-mine className="mt-5 flex items-center gap-1.5 text-sm text-muted"><PenLine className="size-3.5" aria-hidden="true" />{t('noteMyComment')}</p>}
          {recording && <div data-note-insert-row className="mt-4 flex items-start gap-2 rounded-xl border border-subtle p-3">
            <div className="min-w-0 flex-1"><VoiceNoteRecorder ownerRef={note?.id ? `note:${note.id}` : undefined} onRecorded={async record => {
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
                if (useBlockSuite && slotRef.current) void loadFrame(next);
              }
              setIsDirty(true);
              setRecording(false);
              showToast({ message: t('voiceSavedNotice') });
              window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
            }} /></div>
            <button type="button" onClick={() => setRecording(false)} aria-label={t('close')} title={t('close')} className="rounded p-1 text-muted hover:text-main"><X className="size-4" aria-hidden="true" /></button>
          </div>}
        </section>
        {useBlockSuite && !preview && noteMode === 'page' && headings.length > 1 && <NoteOutline headings={headings} onSelect={id => quickNoteFrame.showHeading(slotRef.current, id)} />}
        {preview ? (
          <div className="mx-auto max-w-[44rem] px-5 py-4 sm:px-7" data-note-preview={note?.id ?? ''}>
            <StudyNoteContent content={content} notes={notes} onOpen={openTarget} t={t} />
          </div>
        ) : (
          <div className={useBlockSuite ? `flex min-h-0 w-full flex-1 flex-col ${noteMode === 'edgeless' ? '' : 'pt-1'}` : 'mx-auto max-w-[44rem] space-y-3 px-5 py-4 font-reading sm:px-7'}>
            {useBlockSuite ? <NoteFramePlace className="min-h-0 flex-1" active={frameHere} content={content} onActivate={() => slotRef.current && quickNoteFrame.activate(slotRef.current)}><div ref={slotRef} data-quicknote-editor-slot data-note-editor-kind="affine" aria-label={title || t('dashScratchpadGeneralNote')} dir={effectiveDir} className="absolute inset-0" /></NoteFramePlace> : <StudyNoteEditor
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
                  if (useBlockSuite && slotRef.current) void loadFrame(stripped);
                }}
              />
            ))}
          </div>
        )}
      </main>
      {linking && <CanvasLinkPicker notes={notes.filter(item => item.id !== note?.id)} onClose={() => setLinking(false)} onPick={async target => {
        setLinking(false);
        if (await quickNoteFrame.insertCanvasLink(slotRef.current, target).catch(() => false)) keepCanvas();
        else showToast({ message: t('studyActionFailed'), type: 'danger' });
      }} />}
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
