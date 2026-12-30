'use client';
import { useToast } from '../ui/Toast';
import { FeedbackSkeleton } from '../ui/FeedbackSkeleton';

import { relationLabels } from '../../utils/relation-labels';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ListTodo, SquareCode, SeparatorHorizontal, Bold, Italic, Underline, Strikethrough, List, ListOrdered, Quote, Code, Link, Link2, Video, Superscript, Heading, MessageSquareWarning, Braces, MoreHorizontal, Type, Save, Paperclip, X, Info, ChevronsDown, ChevronsUp } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import type { StudyNoteEditorHandle } from '../../libs/note-editor-handle';
import { NotePictureButton } from '../notes/NotePictureButton';
import { useNotePictures } from '../../hooks/useNotePictures';
import { NoteFramePlace } from '../notes/NoteFramePlace';
import { useNoteKeeper } from '../../hooks/useNoteKeeper';
import { quickNoteFrame, type QuickNoteFormatCommand, type QuickNoteFormatState } from '../../libs/quick-note-frame';
import { calculateHijriDate } from '../../../shared/athan-calculator';
import { noteMedia } from '../../../shared/note-media';
import { searchCorpus } from '../../utils/corpus-lookup';
import { cardsFromLine } from '../../../shared/note-cards';
import { anchorParagraph } from '../../../shared/note-paragraphs';
import { HONORIFICS_SETTING } from '../../../shared/honorifics';
import { registerActiveNoteInserter } from '../../utils/active-note-insert';
import { collectionKeys } from '../../utils/sunnah-collections';
import type { StudyNote } from '../../../shared/study-notes';
import { noteHashtags, studyLinkText, studyNoteHeading } from '../../../shared/study-notes';
import { picturesAsWords } from '../../../shared/note-pictures';
import { personalLists, usePersonalLists } from '../../libs/personal-lists';
import type { TranslationKey } from '../../translations';
import { openStudyNote } from '../../utils/study-navigation';
import { useOpenStudyLink } from '../../utils/use-study-link';

const LazyKnowledgeGraphButton = React.lazy(() => import('../notes/KnowledgeGraph').then(module => ({ default: module.KnowledgeGraphButton })));
const LazyLinkSearch = React.lazy(() => import('./PlannerLinkSearch').then(module => ({ default: module.PlannerLinkSearch })));
const LazyStudyNoteEditor = React.lazy(() => import('../notes/StudyNoteEditor').then(module => ({ default: module.StudyNoteEditor })));

type Tool = readonly [typeof Bold, TranslationKey, string, string];
type EditorTool = readonly [typeof Bold, TranslationKey, QuickNoteFormatCommand];
const SIMPLE_TOOLS: Tool[] = [[Bold, 'studyBold', '**', '**'], [Italic, 'studyItalic', '*', '*'], [Underline, 'noteUnderline', '<u>', '</u>'], [Strikethrough, 'noteStrike', '~~', '~~'], [List, 'studyList', '- ', '']];
const EXTENDED_TOOLS: Tool[] = [[Link2, 'noteWebLink', '[', '](https://)'], [Video, 'noteVideo', '[▶ ', '](https://)'], [Bold, 'studyBold', '**', '**'], [Italic, 'studyItalic', '*', '*'], [Strikethrough, 'noteStrike', '~~', '~~'], [Superscript, 'noteSuperscript', '<sup>', '</sup>'], [Heading, 'studyHeading', '## ', ''], [List, 'studyList', '- ', ''], [ListOrdered, 'noteNumbered', '1. ', ''], [MessageSquareWarning, 'noteCallout', '> [!note] ', ''], [Quote, 'studyQuote', '> ', ''], [Code, 'studyCode', '`', '`'], [Braces, 'noteEmbed', '![[', ']]']];
const MARKDOWN_FORMATS: Array<[TranslationKey, string, string]> = [['noteFormatTitle', '# ', ''], ['noteFormatHeading', '## ', ''], ['noteFormatSubheading', '### ', ''], ['noteFormatQuote', '> ', ''], ['noteFormatCode', '`', '`']];
const EDITOR_SIMPLE_TOOLS: EditorTool[] = [[Bold, 'studyBold', 'bold'], [Italic, 'studyItalic', 'italic'], [Underline, 'noteUnderline', 'underline'], [Strikethrough, 'noteStrike', 'strike'], [List, 'studyList', 'bulleted']];
const EDITOR_EXTENDED_TOOLS: EditorTool[] = [[Link2, 'noteWebLink', 'link'], [Bold, 'studyBold', 'bold'], [Italic, 'studyItalic', 'italic'], [Underline, 'noteUnderline', 'underline'], [Strikethrough, 'noteStrike', 'strike'], [Code, 'studyCode', 'code'], [Heading, 'studyHeading', 'h2'], [List, 'studyList', 'bulleted'], [ListOrdered, 'noteNumbered', 'numbered'], [ListTodo, 'noteTodo', 'todo'], [Quote, 'studyQuote', 'quote'], [MessageSquareWarning, 'noteCallout', 'callout'], [SquareCode, 'noteCodeBlock', 'codeblock'], [SeparatorHorizontal, 'noteDivider', 'divider']];
const EDITOR_FORMATS: Array<[TranslationKey, QuickNoteFormatCommand]> = [['noteFormatText', 'text'], ['noteFormatTitle', 'h1'], ['noteFormatHeading', 'h2'], ['noteFormatSubheading', 'h3'], ['noteFormatQuote', 'quote'], ['noteFormatCode', 'code']];

function FormatMenuItems({
  useBlockSuite,
  isActive,
  t,
  onEditorFormat,
  onMarkdownFormat,
}: {
  useBlockSuite: boolean;
  isActive: (command: QuickNoteFormatCommand) => boolean;
  t: (key: TranslationKey) => string;
  onEditorFormat: (command: QuickNoteFormatCommand) => void;
  onMarkdownFormat: (prefix: string, suffix: string) => void;
}) {
  if (useBlockSuite) {
    return <>
      {EDITOR_FORMATS.map(([label, command]) => (
        <button type="button" role="menuitemcheckbox" aria-checked={isActive(command)} key={label} data-note-format={label} data-note-command={command} onMouseDown={event => event.preventDefault()} className="block w-full text-start rounded px-2 py-1.5 text-xs hover:bg-canvas" onClick={() => onEditorFormat(command)}>
          {isActive(command) ? '✓ ' : ''}{t(label)}
        </button>
      ))}
    </>;
  }
  return <>
    {MARKDOWN_FORMATS.map(([label, prefix, suffix]) => (
      <button type="button" role="menuitem" key={label} data-note-format={label} onMouseDown={event => event.preventDefault()} className="block w-full text-start rounded px-2 py-1.5 text-xs hover:bg-canvas" onClick={() => onMarkdownFormat(prefix, suffix)}>
        {t(label)}
      </button>
    ))}
  </>;
}

const DRAFT_KEY = 'dashboard.scratchpad.draft.v1';
const FORMAT_MAP: Record<string, QuickNoteFormatCommand> = {
  '**': 'bold', '*': 'italic', '<u>': 'underline', '~~': 'strike', '`': 'code',
  '- ': 'bulleted', '1. ': 'numbered', '# ': 'h1', '## ': 'h2', '### ': 'h3',
  '> ': 'quote', '> [!note] ': 'callout', '[': 'link',
};
/** KEY-482: the note's editor is a fixed frame laid over this card (QuickNoteFrameHost), so a popup opening upward over
 * it was drawn under it, and a click on the popup went into the note instead. Such popups are drawn at body level,
 * fixed just above their button, and follow it when the page scrolls. */
function AboveNote({ anchor, align, className, onClose, children, ...rest }: { anchor: React.RefObject<HTMLElement | null>; align: 'start' | 'end'; className: string; onClose?: () => void; children: React.ReactNode } & Omit<React.HTMLAttributes<HTMLDivElement>, 'className' | 'children' | 'style'>) {
  const [box, setBox] = useState<DOMRect | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const measure = () => { if (anchor.current) setBox(anchor.current.getBoundingClientRect()); };
    measure();
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => { window.removeEventListener('scroll', measure, true); window.removeEventListener('resize', measure); };
  }, [anchor]);
  useEffect(() => {
    if (!onClose) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popupRef.current?.contains(target) || anchor.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
      anchor.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [anchor, onClose]);
  if (!box) return null;
  const rtl = document.documentElement.dir === 'rtl';
  const style: React.CSSProperties = { position: 'fixed', zIndex: 80, bottom: window.innerHeight - box.top + 4 };
  if ((align === 'start') !== rtl) style.left = box.left; else style.right = window.innerWidth - box.right;
  return createPortal(<div ref={popupRef} {...rest} style={style} className={className}>{children}</div>, document.body);
}

export function detectTextDirection(text: string, fallback: 'rtl' | 'ltr' = 'rtl'): 'rtl' | 'ltr' {
  for (const ch of text.trim()) {
    if (/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u.test(ch)) return 'rtl';
    if (/[A-Za-z]/u.test(ch)) return 'ltr';
  }
  return fallback;
}

export const QuickNoteScratchpad: React.FC<{
  initialNote?: StudyNote; initialContent?: string; onSaved?: (note?: StudyNote) => void; autoFocus?: boolean;
  /** A draft of its own, apart from the dashboard's draft. */
  draftKey?: string;
  /** KEY-720: beside the courses card on Today: a fixed height, small margins, and most of it for writing. */
  fill?: boolean;
}> = ({ initialNote, initialContent, onSaved, autoFocus, draftKey: ownDraftKey, fill }) => {
  const { books, dir, t, lang, refreshTags, allTags, researchEditorAvailable, theme } = useWorkspace();
  const [asMarkdown, setAsMarkdown] = useState(false);
  const useBlockSuite = !!researchEditorAvailable && !asMarkdown;
  const [engaged, setEngaged] = useState(() => Boolean(autoFocus || initialNote));
  const [frameReady, setFrameReady] = useState(false);
  // The tools under the note can be folded away for more room to write (2026-12-17); remembered on this computer.
  const [toolsHidden, setToolsHidden] = useState(() => { try { return window.localStorage.getItem('baglib.scratchpad.toolsHidden') === '1'; } catch { return false; } });
  const [frameHere, setFrameHere] = useState(true);
  const [focusOnEngage, setFocusOnEngage] = useState(() => Boolean(autoFocus));
  const engageEditor = (shouldFocus = true) => {
    if (shouldFocus) setFocusOnEngage(true);
    setEngaged(true);
  };
  useOpenStudyLink();
  const slashLabels = { link: t('slashLink'), card: t('slashCard'), quran: t('slashQuran'), hadith: t('slashHadith'), poem: t('slashPoem'), heading: t('studyHeading'), quote: t('studyQuote'), list: t('studyList'), table: t('slashTable'), calloutNote: t('slashCalloutNote'), calloutTip: t('slashCalloutTip'), calloutWarning: t('slashCalloutWarning'), date: t('slashDate'), salla: t('slashSalla'), azza: t('slashAzza'), subhanahu: t('slashSubhanahu'), radiyaHu: t('slashRadiyaHu'), radiyaHa: t('slashRadiyaHa'), rahimahu: t('slashRahimahu') };
  const draftKey = ownDraftKey ?? (initialContent !== undefined ? 'study.capture.draft.v1' : DRAFT_KEY);
  const [title, setTitle] = useState(initialNote?.title || '');
  const [content, setContent] = useState(initialNote?.content || initialContent || '');
  const [tagsInput, setTagsInput] = useState(initialNote?.tags.join(', ') || '');
  const [aliasesInput, setAliasesInput] = useState(initialNote?.aliases.join(', ') || '');
  const [workId, setWorkId] = useState(initialNote?.workId || '');
  const [linksOpen, setLinksOpen] = useState<null | 'insert' | 'source'>(null);
  // KEY-740: the note list feeds the editor's links and the link picker, so it is read once the notepad is in use.
  const { notes } = useStudyNotes({ enabled: engaged || linksOpen !== null || Boolean(initialNote) });
  // KEY-467: the simple toolbar by default; the extended one is chosen from the ⋯ menu (remembered on this device).
  const [extended, setExtended] = useState(() => { try { return localStorage.getItem('baglib-quicknote-toolbar') === 'extended'; } catch { return false; } });
  const [moreOpen, setMoreOpen] = useState(false);
  const [formatOpen, setFormatOpen] = useState(false);
  const [formatState, setFormatState] = useState<QuickNoteFormatState>({ marks: [], block: null, hasSelection: false });
  const [hintOpen, setHintOpen] = useState(false);
  const chooseToolbar = (next: boolean) => { setExtended(next); setMoreOpen(false); try { localStorage.setItem('baglib-quicknote-toolbar', next ? 'extended' : 'simple'); } catch { /* per-device convenience */ } };
  // Lists and tags offered after # (lists first: a hashtag that names a list also files the note there).
  const { lists: userLists } = usePersonalLists();
  const tagSuggestions = [...new Set([...userLists.filter(list => list.kind === 'custom').map(list => list.name), ...allTags.map(tag => tag.name)])];
  const [ready, setReady] = useState(!!initialNote);
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();
  const setStatus = (key: TranslationKey | null) => { if (key) showToast({ message: t(key), type: key === 'studySaveFailed' ? 'danger' : 'default' }); };
  const setCardMessage = (message: string) => { showToast({ message }); };
  // Honorific expansion is on unless the user turned it off (decision S1).
  const [honorificsOn, setHonorificsOn] = useState(true);
  useEffect(() => {
    let alive = true;
    window.electronAPI?.settings?.get(HONORIFICS_SETTING).then(value => { if (alive && value === false) setHonorificsOn(false); }, () => {});
    return () => { alive = false; };
  }, []);
  const toggleHonorifics = () => { const next = !honorificsOn; setHonorificsOn(next); void window.electronAPI?.settings?.set(HONORIFICS_SETTING, next).catch(() => {}); };
  const [draftStatus, setDraftStatus] = useState<TranslationKey | null>(null);
  const [direction, setDirection] = useState<'auto' | 'rtl' | 'ltr'>('auto');
  const [hashQuery, setHashQuery] = useState<string | null>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const formatButton = useRef<HTMLButtonElement>(null);
  const hintButton = useRef<HTMLButtonElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const editor = useRef<StudyNoteEditorHandle>(null);
  // The editor reports changes outside React events, so Save reads the newest text from here, not a stale render.
  const contentRef = useRef(content);
  useEffect(() => { contentRef.current = content; }, [content]);
  const changeContent = (value: string) => { contentRef.current = value; setContent(value); };
  const noteId = useRef(initialNote?.id);
  const savingRef = useRef(false);
  const pendingDraft = useRef<{ key: string; value: object } | null>(null);
  const effectiveDir = direction === 'auto' ? detectTextDirection(noteMedia(content).words, dir) : direction;
  const clear = () => { setTitle(''); setContent(''); setTagsInput(''); setAliasesInput(''); setWorkId(''); setDraftStatus(null); if (useBlockSuite && slotRef.current) void quickNoteFrame.loadMarkdown(slotRef.current, ''); };

  useEffect(() => {
    let alive = true;
    if (initialNote) return;
    void (async () => {
      const saved = await window.electronAPI?.settings?.get(draftKey);
      if (!alive) return;
      if (saved && typeof saved === 'object') {
        const draft = saved as { title?: string; content?: string; tagsInput?: string; aliasesInput?: string; workId?: string };
        setTitle(draft.title || ''); setContent(initialContent && !draft.content?.includes(initialContent.trim()) ? [draft.content, initialContent].filter(Boolean).join('\n\n') : draft.content || initialContent || ''); setTagsInput(draft.tagsInput || ''); setAliasesInput(draft.aliasesInput || ''); setWorkId(draft.workId || '');
      }
    })().catch(() => { if (alive) setDraftStatus('studySaveFailed'); }).finally(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, [initialNote, initialContent, draftKey]);

  useEffect(() => {
    return () => {
      const draft = pendingDraft.current;
      if (draft) void window.electronAPI?.settings?.set(draft.key, draft.value).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (!ready || initialNote || saving) return;
    let alive = true;
    const hasDraft = Boolean(title.trim() || content.trim() || tagsInput.trim() || aliasesInput.trim() || workId);
    const value = { title, content, tagsInput, aliasesInput, workId, updatedAt: new Date().toISOString() };
    pendingDraft.current = { key: draftKey, value };
    if (!hasDraft) setDraftStatus(null);
    const timer = setTimeout(() => {
      const api = window.electronAPI?.settings;
      if (!api?.set) return;
      void api.set(draftKey, value)
        .then(() => { if (alive) setDraftStatus(hasDraft ? 'dashScratchpadAutoSaved' : null); })
        .catch(() => { if (alive) setDraftStatus('studySaveFailed'); });
    }, 350);
    return () => { alive = false; clearTimeout(timer); };
  }, [ready, initialNote, title, content, tagsInput, aliasesInput, workId, draftKey, saving]);

  useEffect(() => {
    if (!initialNote) return;
    return registerActiveNoteInserter({
      id: `quick-note:${initialNote.id}`,
      title: initialNote.title || title || undefined,
      insert: async (text: string) => {
        if (!text) return;
        if (useBlockSuite && quickNoteFrame.isReady(slotRef.current)) {
          if (!text.trim().includes('\n') && quickNoteFrame.insertText(slotRef.current, text)) return;
          const current = ((await quickNoteFrame.getMarkdown(slotRef.current)) ?? contentRef.current).trimEnd();
          const next = `${current}${current ? '\n\n' : ''}${text.trim()}\n`;
          changeContent(next);
          if (slotRef.current) await quickNoteFrame.loadMarkdown(slotRef.current, next);
          return;
        }
        if (editor.current) {
          editor.current.insert(text, '', { spaced: true });
          return;
        }
        changeContent(`${contentRef.current}${contentRef.current && !contentRef.current.endsWith('\n') ? '\n' : ''}${text}`);
      },
    });
  }, [initialNote, title, useBlockSuite]);
  const runFormat = React.useCallback((command: QuickNoteFormatCommand) => {
    if (!engaged) { setFocusOnEngage(true); setEngaged(true); return; }
    if (quickNoteFrame.execFormat(slotRef.current, command)) quickNoteFrame.focus();
  }, [engaged]);
  const insert = React.useCallback((prefix: string, suffix = '') => {
    if (!engaged) { setFocusOnEngage(true); setEngaged(true); }
    // KEY-482: in the AFFINE editor a formatting prefix runs the editor's own command and never types syntax.
    if (useBlockSuite) { const cmd = FORMAT_MAP[prefix]; if (cmd) { runFormat(cmd); return; } if (quickNoteFrame.isReady(slotRef.current)) { quickNoteFrame.insertText(slotRef.current, `${prefix}${suffix}`); quickNoteFrame.focus(); } else { contentRef.current = `${contentRef.current}${prefix}${suffix}`; setContent(contentRef.current); } return; }
    if (!editor.current) { contentRef.current = `${contentRef.current}${prefix}${suffix}`; setContent(contentRef.current); return; }
    editor.current.insert(prefix, suffix);
  }, [engaged, useBlockSuite, runFormat]);
  const pictures = useNotePictures();
  const addPictures = async (files: File[]) => {
    if (useBlockSuite && quickNoteFrame.isReady(slotRef.current)) {
      const kept = pictures.sift(files);
      if (kept.length && !await quickNoteFrame.insertPictures(slotRef.current, kept).catch(() => false)) pictures.failed();
      return;
    }
    const text = await pictures.asMarkdown(files);
    if (!text) return;
    if (!useBlockSuite && editor.current) { editor.current.insert(`\n${text}\n`, '', { spaced: true }); return; }
    const next = [contentRef.current.trimEnd(), text].filter(Boolean).join('\n\n');
    changeContent(next);
    if (slotRef.current) void quickNoteFrame.loadMarkdown(slotRef.current, next);
  };
  // KEY-467: a source (a hadith, ayah, book place…) goes right under the title line, so the note reads as a comment on it.
  const addSource = (link: string) => {
    const current = contentRef.current;
    const lines = current.split('\n');
    const next = lines.length <= 1 && !current.trim() ? `\n📎 ${link}\n` : [lines[0], `📎 ${link}`, ...lines.slice(1)].join('\n');
    changeContent(next);
    if (useBlockSuite && slotRef.current) void quickNoteFrame.loadMarkdown(slotRef.current, next);
  };
  // `/card`: each card is saved and queued for review; the note keeps its text, so the card stays traceable to it.
  // A paragraph link to a paragraph without an anchor: add ` ^id` to that paragraph in its note, through the
  // normal save path with its revision, so history records it and a concurrent edit is refused, not overwritten.
  const anchorParagraphIn = async (id: string, start: number, anchor: string) => {
    const target = notes.find(note => note.id === id);
    try {
      if (!target) throw new Error('missing-note');
      const updated = anchorParagraph(target.content, start, anchor);
      if (updated.content === target.content) return;
      await window.electronAPI.studyNotes.save({ id: target.id, title: target.title, content: updated.content, aliases: target.aliases, tags: target.tags, workId: target.workId, expectedRevision: target.revision ?? 0 });
      window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
    } catch { setCardMessage(t('studyParagraphAnchorFailed')); }
  };
  const makeCards = async (line: string, nextLine: string | null): Promise<boolean> => {
    const cards = cardsFromLine(line, nextLine);
    if (!cards.length) { setCardMessage(t('cardNeedsFormat')); return false; }
    try {
      for (const card of cards) {
        const saved = await window.electronAPI.knowledgeCards.save({ ...card, sourceKind: 'note', sourceRef: noteId.current ? `note:${noteId.current}` : undefined, sourceLabel: title.trim() || undefined, workId: workId || undefined });
        await window.electronAPI.knowledgeCards.setMemorizing(saved.id, true);
      }
      window.dispatchEvent(new CustomEvent('baglib:knowledge-card-saved'));
      const form = new Intl.PluralRules(lang).select(cards.length);
      setCardMessage(t(form === 'one' ? 'cardsCreatedOne' : form === 'two' ? 'cardsCreatedTwo' : form === 'few' ? 'cardsCreatedFew' : 'cardsCreatedOther', { count: cards.length }));
      return true;
    } catch { setCardMessage(t('studySaveFailed')); return false; }
  };
  // KEY-505: an existing note in the side pane is kept while it is written, like in the Notes tab.
  const split = (value: string) => [...new Set(value.split(/[,،]/u).map(value => value.trim()).filter(Boolean))];
  const noteTags = (text: string) => {
    const hashtags = noteHashtags(text);
    const oldHashtags = new Set(noteHashtags(initialNote?.content ?? '').map(tag => tag.toLocaleLowerCase()));
    const kept = split(tagsInput).filter(tag => !oldHashtags.has(tag.toLocaleLowerCase()));
    return [...new Map([...kept, ...hashtags].map(tag => [tag.toLocaleLowerCase(), tag])).values()];
  };
  // A title the user gave the note stays; one that was its first line goes on being that.
  const ownTitle = Boolean(initialNote?.title && initialNote.title !== studyNoteHeading(initialNote.content));
  const keptValue = () => ({ title: ownTitle ? title.trim() : studyNoteHeading(contentRef.current) || title.trim(), content: contentRef.current, aliases: split(aliasesInput), tags: noteTags(contentRef.current), workId });
  const keeper = useNoteKeeper(initialNote ?? null, {
    value: keptValue,
    dirty: content !== (initialNote?.content ?? ''),
    onSaved: () => { void refreshTags(); window.dispatchEvent(new CustomEvent('baglib:notes-changed')); },
    onClean: () => {},
    onShow: (shown, sameText) => { if (!sameText) changeContent(shown.content); setTitle(shown.title); setTagsInput(shown.tags.join(', ')); setAliasesInput(shown.aliases.join(', ')); setWorkId(shown.workId); if (!sameText && slotRef.current) void quickNoteFrame.loadMarkdown(slotRef.current, shown.content); },
  });
  const keeperRef = useRef(keeper);
  const keptRef = useRef(keptValue);
  useEffect(() => { keeperRef.current = keeper; keptRef.current = keptValue; });
  const shownContent = useRef(initialNote?.content ?? '');
  useEffect(() => {
    if (!initialNote) return;
    if (content === shownContent.current) return;
    shownContent.current = content;
    keeperRef.current.change(keptValue());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content]);
  const save = async () => {
    const liveMd = useBlockSuite ? await quickNoteFrame.getMarkdown(slotRef.current) : null;
    const content = liveMd || contentRef.current;
    if (liveMd) contentRef.current = liveMd;
    if (!content.trim() || savingRef.current) return;
    if (initialNote) {
      keeper.change(keptValue());
      const ok = await keeper.flush();
      setStatus(ok ? 'dashScratchpadSavedToast' : keeper.state() === 'conflict' ? 'noteConflictShort' : keeper.state() === 'too-long' ? 'noteTooLong' : 'studySaveFailed');
      if (!ok) return;
    }
    savingRef.current = true; setSaving(true); setStatus(null);
    try {
      const api = window.electronAPI;
      if (!api?.studyNotes?.save) throw new Error('desktop-required');
      const id = noteId.current || crypto.randomUUID();
      noteId.current = id;
      // KEY-467: the first line is the title; hashtags are the tags. Tags from the old field that were never
      // hashtags are kept, so removing the field loses nothing.
      const hashtags = noteHashtags(content);
      const tags = noteTags(content);
      const note = { id, title: studyNoteHeading(content) || title.trim(), content, aliases: split(aliasesInput), tags, workId: workId || undefined, expectedRevision: initialNote?.revision ?? 0 };
      const saved = initialNote ? { ...initialNote, ...keptValue() } : await api.studyNotes.save(note);
      // A hashtag that names one of the user's lists also files the note in that list.
      if (hashtags.length && api.personalLists) {
        const key = (name: string) => name.toLocaleLowerCase().replace(/[\s_]+/gu, '_');
        const wanted = new Set(hashtags.map(key));
        const lists = await personalLists.all().catch(() => []);
        for (const list of lists.filter(item => item.kind === 'custom' && wanted.has(key(item.name)))) {
          await personalLists.add(list.id, { itemKind: 'note', itemRef: `note:${saved.id}`, label: saved.title }).catch(() => undefined);
        }
      }
      if (!initialNote) { await api.settings.set(draftKey, { content: '', title: '', tagsInput: '', aliasesInput: '', workId: '' }); pendingDraft.current = null; clear(); noteId.current = undefined; }
      void refreshTags();
      window.dispatchEvent(new CustomEvent('baglib:notes-changed'));
      showToast({
        message: t('dashScratchpadSavedToast'),
        type: 'success',
        duration: 8000,
        ...(!initialNote && saved?.id
          ? {
              action: {
                label: t('dashScratchpadOpenNote'),
                onClick: () => openStudyNote({ id: saved.id }),
              },
            }
          : {}),
      });
      onSaved?.(saved);
    } catch { setStatus('studySaveFailed'); }
    finally { savingRef.current = false; setSaving(false); }
  };
  const isActive = (command: QuickNoteFormatCommand) => (formatState.marks as string[]).includes(command) || formatState.block === command;
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; });
  useEffect(() => {
    if (!ready || !useBlockSuite || !engaged || !slotRef.current) return;
    const slot = slotRef.current;
    const alreadyReady = quickNoteFrame.isReady(slot);
    quickNoteFrame.setAppearance({ theme, lang, dir: effectiveDir, fontScale: 1 });
    quickNoteFrame.acquire(slot, {
      initialMarkdown: contentRef.current,
      autoFocus: Boolean(autoFocus || focusOnEngage),
      onChange: markdown => {
        changeContent(markdown);
        if (initialNote) {
          shownContent.current = markdown;
          keeperRef.current.change(keptRef.current());
        }
      },
      onHashQuery: setHashQuery,
      onFormatState: setFormatState,
      content: () => contentRef.current,
      onReady: () => setFrameReady(true),
      onActive: active => {
        setFrameHere(active);
        if (!active) setFrameReady(false);
      },
      onUnsafe: () => setAsMarkdown(true),
      onReleased: () => keeperRef.current.released(),
      onSaveShortcut: () => void saveRef.current(),
    });
    if (alreadyReady) Promise.resolve().then(() => setFrameReady(true));
    return () => {
      quickNoteFrame.release(slot);
      setFrameReady(false);
    };
  }, [ready, useBlockSuite, engaged, initialNote?.id]);
  useEffect(() => { if (useBlockSuite && engaged) quickNoteFrame.setAppearance({ theme, lang, dir: effectiveDir, fontScale: 1 }); }, [useBlockSuite, engaged, theme, lang, effectiveDir]);
  useEffect(() => {
    if (frameReady && useBlockSuite && engaged && (autoFocus || focusOnEngage) && slotRef.current) {
      quickNoteFrame.focusSlot(slotRef.current);
    }
  }, [frameReady, useBlockSuite, engaged, autoFocus, focusOnEngage]);
  const filteredHashTags = hashQuery === null ? [] : tagSuggestions.filter(tag => !hashQuery || tag.toLocaleLowerCase().includes(hashQuery.toLocaleLowerCase())).slice(0, 8);
  const applyEditorFormat = React.useCallback((command: QuickNoteFormatCommand) => {
    runFormat(command);
    setFormatOpen(false);
  }, [runFormat]);
  const applyMarkdownFormat = React.useCallback((prefix: string, suffix: string) => {
    insert(prefix, suffix);
    setFormatOpen(false);
  }, [insert]);
  const toolsToggle = (
    <button type="button" data-note-tools-toggle aria-pressed={toolsHidden} title={t(toolsHidden ? 'noteToolsShow' : 'noteToolsHide')} aria-label={t(toolsHidden ? 'noteToolsShow' : 'noteToolsHide')} onClick={() => setToolsHidden(value => { const next = !value; try { window.localStorage.setItem('baglib.scratchpad.toolsHidden', next ? '1' : '0'); } catch {} return next; })} className="rounded-lg border border-subtle p-1 text-muted hover:bg-canvas">
      {toolsHidden ? <ChevronsUp size={14} aria-hidden /> : <ChevronsDown size={14} aria-hidden />}
    </button>
  );
  const editorHeight = fill ? 'h-full min-h-[6rem]' : 'min-h-[10.5rem]';
  const toolButton = ([Icon, label, prefix, suffix]: Tool, index: number) => <button type="button" key={`${label}-${index}`} data-note-tool={label} title={t(label)} aria-label={t(label)} className="p-1.5 rounded hover:bg-canvas" onMouseDown={event => event.preventDefault()} onClick={() => insert(prefix, suffix)}><Icon size={14} /></button>;
  const editorToolButton = ([Icon, label, command]: EditorTool, index: number) => {
    const needsSelection = command === 'link' && !formatState.hasSelection;
    const title = needsSelection ? t('noteLinkSelectFirst') : t(label);
    return <button type="button" key={`${label}-${index}`} data-note-tool={label} data-note-command={command} title={title} aria-label={t(label)} aria-pressed={isActive(command)} aria-disabled={needsSelection || undefined} className={`p-1.5 rounded hover:bg-canvas ${isActive(command) ? 'bg-canvas text-amber-600' : ''} ${needsSelection ? 'opacity-40' : ''}`} onMouseDown={event => event.preventDefault()} onClick={() => { if (!needsSelection) runFormat(command); }}><Icon size={14} /></button>;
  };
  if (!ready) return <FeedbackSkeleton />;

  return <section data-dashboard-module="quick-note-scratchpad" data-scratchpad-fill={fill || undefined} aria-label={t('dashScratchpadTitle')} className={fill ? 'flex h-full min-w-0 flex-col gap-2 rounded-2xl border border-subtle bg-surface p-3 shadow-xs' : 'rounded-2xl border border-subtle bg-surface p-4 space-y-3 min-w-0'}>
    <header className="flex flex-wrap items-center justify-between gap-2"><h2 className={fill ? 'text-sm font-bold text-text' : 'font-display font-bold leading-relaxed'}>{t('dashScratchpadTitle')}</h2><span className="flex flex-wrap items-center gap-2">{toolsToggle}<span data-scratchpad-autosave-status className="text-xs text-muted" role="status">{draftStatus && t(draftStatus)}</span>{fill && <>{Boolean(content.trim() || title.trim() || workId) && <button type="button" data-scratchpad-clear onClick={clear} className="shrink-0 whitespace-nowrap rounded-lg border border-subtle px-2 py-1 text-xs hover:bg-canvas">{t('dashScratchpadClear')}</button>}<button type="button" data-scratchpad-save disabled={!ready || !content.trim() || saving} onClick={() => void save()} className="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold text-primary-contrast disabled:opacity-40"><Save size={13} aria-hidden="true" />{t('dashScratchpadSaveToKb')}</button></>}</span></header>
    {linksOpen && <div className="flex items-center gap-1.5" data-note-link-search onKeyDown={event => { if (event.key === 'Escape') setLinksOpen(null); }}>
      <div className="min-w-0 flex-1">
      <React.Suspense fallback={<FeedbackSkeleton />}>
        <LazyLinkSearch deep autoFocus notes={notes} onSelect={({ target, label }) => { const text = studyLinkText(target, label); if (linksOpen === 'source') addSource(text); else insert(text); setLinksOpen(null); }} />
      </React.Suspense>
      </div>
      <button type="button" aria-label={t('close')} title={t('close')} className="grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-canvas" onClick={() => setLinksOpen(null)}><X size={16} /></button>
    </div>}
    {/* KEY-472: one box — the text, then the toolbar and the source at its bottom. */}
    <div data-note-box className={`relative rounded-lg border border-subtle bg-canvas transition-colors ${fill ? 'flex min-h-0 flex-1 flex-col' : ''}`}>
      {!engaged ? (
        <div
          role="textbox"
          aria-readonly="true"
          aria-multiline="true"
          aria-label={t('dashScratchpadTitle')}
          data-quicknote-placeholder
          tabIndex={0}
          dir={effectiveDir}
          onClick={() => engageEditor(true)}
          onFocus={() => engageEditor(true)}
          className={`${editorHeight} ${fill ? 'flex-1' : ''} w-full cursor-text overflow-y-auto rounded-t-lg bg-canvas p-3 text-start text-sm leading-relaxed focus:outline-none`}
        >
          {content ? (
            <span dir="auto" className="block whitespace-pre-wrap break-words text-main">{picturesAsWords(content)}</span>
          ) : (
            <span className="block text-muted/70">{t('dashScratchpadPlaceholder')}</span>
          )}
        </div>
      ) : useBlockSuite ? (
        <NoteFramePlace className={fill ? 'min-h-0 flex-1' : ''} active={frameHere} content={content} onActivate={() => slotRef.current && quickNoteFrame.activate(slotRef.current)}>
          <div className={fill ? 'relative h-full' : 'relative'}>
            <div ref={slotRef} data-quicknote-editor-slot aria-label={t('dashScratchpadTitle')} dir={effectiveDir} className={`${editorHeight} w-full rounded-t-lg`} />
            {frameHere && !frameReady && (
              <textarea
                data-quicknote-loading-input
                aria-label={t('dashScratchpadTitle')}
                dir={effectiveDir}
                autoFocus={Boolean(autoFocus || focusOnEngage)}
                value={content}
                onFocus={event => {
                  const len = event.currentTarget.value.length;
                  try { event.currentTarget.setSelectionRange(len, len); } catch {}
                }}
                onChange={event => changeContent(event.target.value)}
                className="absolute inset-0 z-10 h-full w-full resize-none rounded-t-lg bg-canvas p-3 text-start text-sm leading-relaxed text-main focus:outline-none"
              />
            )}
          </div>
        </NoteFramePlace>
      ) : (
        <React.Suspense fallback={<div className={`${editorHeight} w-full rounded-t-lg bg-canvas p-3 text-start text-sm leading-relaxed text-main whitespace-pre-wrap`} dir={effectiveDir}>{picturesAsWords(content)}</div>}>
  <LazyStudyNoteEditor ref={editor} notesMode bare tagSuggestions={tagSuggestions} formatLabels={{ bold: t('studyBold'), italic: t('studyItalic'), underline: t('noteUnderline'), strike: t('noteStrike'), link: t('noteWebLink') }} disabled={!ready || saving} ariaLabel={t('dashScratchpadTitle')} placeholder="" value={content} onChange={changeContent} dir={effectiveDir} notes={notes} books={books} kindLabels={{ note: t('studyLinkKindNote'), book: t('studyLinkKindBook'), quran: t('studyLinkKindAyah'), hadith: t('studyLinkKindHadith'), poem: t('studyLinkKindPoem'), paragraph: t('studyLinkKindParagraph') }} relationLabels={relationLabels(t)} currentNoteId={initialNote?.id} onAnchorParagraph={anchorParagraphIn} searchCorpus={(kinds, query, options) => searchCorpus(kinds, query, id => t(collectionKeys[id]), options?.limit, 'hafs', { ...options, unsplitNotice: t('sunnahUnsplitNotice') })} autoFocus={Boolean(autoFocus || focusOnEngage)} onMakeCards={makeCards} expandHonorifics={honorificsOn} slashSearchLabels={{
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
      }} slashLabels={slashLabels} calloutLabels={{ note: t('calloutNote'), tip: t('calloutTip'), warning: t('calloutWarning'), ayah: t('calloutAyah'), hadith: t('calloutHadith'), poem: t('calloutPoem'), question: t('calloutQuestion'), summary: t('calloutSummary') }} dateText={() => { const today = new Date(); const hijri = calculateHijriDate(today); return `${today.toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'long' })} — ${lang === 'ar' ? hijri.formattedAr : hijri.formattedEn}`; }} onPictures={pictures.asMarkdown} onSave={() => void save()} />
        </React.Suspense>
      )}
      {useBlockSuite && filteredHashTags.length > 0 && (
        <div role="listbox" data-note-hash-menu className="absolute z-[70] bottom-full mb-1 [inset-inline-start:0] max-h-44 w-56 overflow-auto rounded-lg border border-subtle bg-surface p-1 shadow-lg text-xs">
          {filteredHashTags.map(tag => (
            <button key={tag} type="button" role="option" aria-selected={false} data-note-hash-option={tag} className="block w-full text-start rounded px-2 py-1.5 hover:bg-canvas" onMouseDown={event => event.preventDefault()} onClick={() => { quickNoteFrame.replaceHashTag(slotRef.current, tag); setHashQuery(null); quickNoteFrame.focus(); }}>
              #{tag}
            </button>
          ))}
        </div>
      )}
      {!toolsHidden && <div data-note-bottom className="border-t border-subtle/60 px-2 py-1.5 space-y-1.5">
        <div data-note-toolbar={extended ? 'extended' : 'simple'} className="relative flex flex-wrap items-center gap-0.5">
          {useBlockSuite ? (extended ? EDITOR_EXTENDED_TOOLS : EDITOR_SIMPLE_TOOLS).map(editorToolButton) : (extended ? EXTENDED_TOOLS : SIMPLE_TOOLS).map(toolButton)}
          <div className="relative">
            <button ref={formatButton} type="button" data-note-format-menu aria-haspopup="menu" onMouseDown={event => event.preventDefault()} aria-expanded={formatOpen} title={t('noteFormatMenu')} aria-label={t('noteFormatMenu')} onClick={() => { setFormatOpen(value => !value); setMoreOpen(false); }} className="p-1.5 rounded hover:bg-canvas inline-flex items-center gap-0.5"><Type size={14} /></button>
            {formatOpen && <AboveNote anchor={formatButton} align="start" role="menu" onClose={() => setFormatOpen(false)} className="min-w-40 rounded-lg border border-subtle bg-surface p-1 shadow-lg">
              <FormatMenuItems useBlockSuite={useBlockSuite} isActive={isActive} t={t} onEditorFormat={applyEditorFormat} onMarkdownFormat={applyMarkdownFormat} />
            </AboveNote>}
          </div>
          <button type="button" aria-label={t('studyInsertLink')} title={t('studyInsertLink')} aria-expanded={linksOpen === 'insert'} onClick={() => { setMoreOpen(false); setFormatOpen(false); setLinksOpen(value => value === 'insert' ? null : 'insert'); }} className="p-1.5 rounded hover:bg-canvas"><Link size={14} /></button>
          <NotePictureButton onFiles={files => void addPictures(files)} className="p-1.5 rounded hover:bg-canvas" />
          {/* KEY-472: the note hint, as a small popup instead of permanent text. */}
      <div className="relative ms-auto">
        <button ref={hintButton} type="button" data-note-hint aria-expanded={hintOpen} aria-label={t('noteHintLabel')} title={t('noteHashtagHint')} onClick={() => { setMoreOpen(false); setFormatOpen(false); setHintOpen(value => !value); }} onBlur={() => setHintOpen(false)} className="p-1.5 rounded hover:bg-canvas text-muted"><Info size={15} /></button>
        {hintOpen && <AboveNote anchor={hintButton} align="end" role="tooltip" data-note-hint-popup onClose={() => setHintOpen(false)} className="w-64 rounded-lg border border-subtle bg-surface p-2 text-[11px] leading-relaxed text-muted shadow-lg">{t('noteHashtagHint')}</AboveNote>}
      </div>
      <div className="relative">
            <button ref={moreButton} type="button" data-note-more aria-haspopup="menu" aria-expanded={moreOpen} title={t('noteMoreOptions')} aria-label={t('noteMoreOptions')} onClick={() => { setMoreOpen(value => !value); setFormatOpen(false); setHintOpen(false); }} className="p-1.5 rounded hover:bg-canvas"><MoreHorizontal size={16} /></button>
            {moreOpen && <AboveNote anchor={moreButton} align="end" role="menu" data-note-more-menu onClose={() => setMoreOpen(false)} className="w-64 max-w-[calc(100vw-1rem)] rounded-xl border border-subtle bg-surface p-1.5 shadow-lg text-xs">
              <button type="button" role="menuitemradio" aria-checked={!extended} data-note-toolbar-choice="simple" className="block w-full text-start rounded-lg px-2.5 py-1.5 hover:bg-canvas" onClick={() => chooseToolbar(false)}>{!extended ? '✓ ' : ''}{t('noteToolbarSimple')}</button>
              <button type="button" role="menuitemradio" aria-checked={extended} data-note-toolbar-choice="extended" className="block w-full text-start rounded-lg px-2.5 py-1.5 hover:bg-canvas" onClick={() => chooseToolbar(true)}>{extended ? '✓ ' : ''}{t('noteToolbarExtended')}</button>
              <div className="my-1 border-t border-subtle" />
              <button type="button" role="menuitemcheckbox" data-honorifics-toggle aria-checked={honorificsOn} title={t(honorificsOn ? 'honorificsOnHint' : 'honorificsOffHint')} className="block w-full text-start rounded-lg px-2.5 py-1.5 hover:bg-canvas" onClick={() => { toggleHonorifics(); setMoreOpen(false); }}>{honorificsOn ? '✓ ' : ''}{t('noteHonorificsExpand')}</button>
              <button type="button" role="menuitem" data-scratchpad-dir-toggle className="block w-full text-start rounded-lg px-2.5 py-1.5 hover:bg-canvas" onClick={() => { setDirection(value => value === 'auto' ? 'rtl' : value === 'rtl' ? 'ltr' : 'auto'); setMoreOpen(false); }}>{t(direction === 'auto' ? 'dashScratchpadDirByLang' : direction === 'rtl' ? 'dashScratchpadDirRtl' : 'dashScratchpadDirLtr')}</button>
              {initialNote && <div className="px-2 py-1"><React.Suspense fallback={null}><LazyKnowledgeGraphButton noteId={initialNote.id} notes={notes} /></React.Suspense></div>}
            </AboveNote>}
          </div>
        </div>
          {/* The source (material, hadith, ayah…) for this note. */}
        <div data-scratchpad-source className="flex flex-wrap items-center gap-2 text-xs">
          <Paperclip size={13} className="text-muted shrink-0" aria-hidden />
          <select aria-label={t('dashScratchpadAttachBook')} value={workId} disabled={!!initialNote?.workId || !!initialNote?.knowledgeId} onChange={event => setWorkId(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-xs"><option value="">{t('dashScratchpadGeneralNote')}</option>{books.map(book => <option key={book.id} value={book.id}>{book.title}</option>)}</select>
          <button type="button" data-scratchpad-add-source aria-expanded={linksOpen === 'source'} onClick={() => { setMoreOpen(false); setFormatOpen(false); setLinksOpen(value => value === 'source' ? null : 'source'); }} className="rounded-lg border border-subtle px-2 py-1.5 hover:bg-canvas">{t('noteAddSource')}</button>
        </div>
      </div>}
    </div>
    {!fill && <div className="flex flex-wrap gap-2"><button type="button" data-scratchpad-save disabled={!ready || !content.trim() || saving} onClick={() => void save()} className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-primary text-primary-contrast px-4 py-2 text-sm disabled:opacity-40"><Save size={15} />{t('dashScratchpadSaveToKb')}</button><button type="button" data-scratchpad-clear onClick={clear} className="rounded-lg border border-subtle px-3 py-2 text-xs">{t('dashScratchpadClear')}</button></div>}
  </section>;
};
