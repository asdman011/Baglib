'use client';

import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Maximize2, MessageSquareReply, Minimize2, Palette, PanelRight, Trash2 } from 'lucide-react';
import { useThemeLanguage, useWorkspaceLibrary } from '../context/WorkspaceContext';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { useUndoFeedback } from '../../hooks/useUndoFeedback';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { NOTE_BOX_PARTS, NoteBox, NoteWords, toneFill } from '../notes/NoteBox';
import { StudyNoteContent } from '../notes/StudyNoteContent';
import { openStudyNote } from '../../utils/study-navigation';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { cite } from '../../libs/source-facts';
import { formatReaderNumber } from './reader-chrome-state';
import { around, type Area } from '../../../shared/beside';
import { markPage, parseShapeMark } from '../../../shared/pdf-markup';
import { colorKeys } from './ReaderMarkupBar';
import { COMMENT_COLORS, COMMENT_STATUSES, DEFAULT_COMMENT_COLOR, commentPlace, noteAsComment, patchLocation, type CommentStatus } from '../../../shared/reader-comments';
import type { CommentThread } from '../../../shared/comment-threads';
import type { KnowledgeItemDTO } from '../../../shared/types/knowledge';
import { studyLinkText } from '../../../shared/study-notes';
import type { TranslationKey } from '../../translations';

/** The comment that is being written and has no words yet; it is shown on the page like the others. */
export const COMMENT_DRAFT = 'comment-draft';
const COLOR_KEY = 'baglib.comment-color.v1';
const STATUS_KEYS: Record<CommentStatus, TranslationKey> = { none: 'commentStatusNone', accepted: 'commentStatusAccepted', cancelled: 'commentStatusCancelled', completed: 'commentStatusCompleted', rejected: 'commentStatusRejected' };

/** The colour new comments begin with: purple, or the one the user made the default. */
export function commentColor(): string {
  try { const saved = localStorage.getItem(COLOR_KEY); if (saved && (COMMENT_COLORS as readonly string[]).includes(saved)) return saved; } catch { /* the usual colour */ }
  return DEFAULT_COMMENT_COLOR;
}

export interface ReaderCommentsHandle {
  open: (item: KnowledgeItemDTO, at: { x: number; y: number }) => void;
  /** The Acrobat menu of a comment. */
  menu: (item: KnowledgeItemDTO, at: { x: number; y: number }) => void;
  closeAll: () => void;
  isOpen: () => boolean;
}

interface Props {
  ref?: React.Ref<ReaderCommentsHandle>;
  items: KnowledgeItemDTO[];
  draft: KnowledgeItemDTO | null;
  draftAt: { x: number; y: number } | null;
  onDraft: (draft: KnowledgeItemDTO | null) => void;
  onSaved: (item: KnowledgeItemDTO) => void;
  onDelete: (id: string) => Promise<boolean>;
  onThreadsChanged: () => void;
  onOpenPanel: () => void;
  /** KEY-751: a reader in a tab that is not in front keeps its windows but does not show them over the other tab. */
  hidden?: boolean;
}

/** `key` is the box a new comment was begun in: it goes on being that box once the comment is kept. */
type Open = Record<string, { x: number; y: number; pinned: boolean; reply?: number; key?: string }>;
/** KEY-830: a drawn line's note is its comment: it opens in the same box, but the line stays when the words go. */
const drawnLine = (item: KnowledgeItemDTO) => { const mark = parseShapeMark(item.location); return mark?.shape === 'marker' ? mark : null; };
const PAGE = '.pdf-page-container, [data-reader-text]';
const draftKey = (draft: KnowledgeItemDTO) => `${COMMENT_DRAFT}:${draft.createdAt}`;

export function ReaderComments({ ref, items, draft, draftAt, onDraft, onSaved, onDelete, onThreadsChanged, onOpenPanel, hidden = false }: Props) {
  const { t } = useThemeLanguage();
  const [open, setOpen] = useState<Open>({});
  const [menuFor, setMenuFor] = useState<{ item: KnowledgeItemDTO; at: { x: number; y: number } } | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const latest = useRef({ items, open, draft, onDraft });
  useEffect(() => { latest.current = { items, open, draft, onDraft }; });
  /** Comments written in since they were opened: they are not closed by a page that moves. */
  const [written] = useState(() => new Set<string>());
  const draftPinned = useRef(false);

  const show = useCallback((item: KnowledgeItemDTO, at: { x: number; y: number }, reply?: number) => {
    setHover(null);
    setOpen(current => ({ ...current, [item.id]: { ...(current[item.id] ?? { x: at.x, y: at.y, pinned: false }), reply } }));
  }, []);
  const close = useCallback((id: string) => { written.delete(id); setOpen(current => { const next = { ...current }; delete next[id]; return next; }); }, [written]);
  const closeAll = useCallback(() => setOpen({}), []);
  const openAll = useCallback(() => {
    const next: Open = {};
    for (const item of items) {
      if (!commentPlace(item)) continue;
      const mark = [...document.querySelectorAll<HTMLElement>(`[data-mark-id="${CSS.escape(item.id)}"]`)].find(element => { const box = element.getBoundingClientRect(); return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight; });
      const box = mark?.getBoundingClientRect();
      if (box) next[item.id] = { x: box.right, y: box.top, pinned: false };
    }
    setOpen(next);
  }, [items]);
  useImperativeHandle(ref, () => ({
    open: show,
    menu: (item, at) => { setHover(null); setMenuFor({ item, at }); },
    closeAll,
    isOpen: () => Object.keys(latest.current.open).length > 0,
  }), [show, closeAll]);

  // The note of a comment is seen while the pointer is on its words or its sign.
  useEffect(() => {
    let frame = 0, last: MouseEvent | null = null;
    const look = () => {
      frame = 0;
      const event = last;
      if (!event) return;
      const under = document.elementsFromPoint?.(event.clientX, event.clientY) ?? [];
      if (event.buttons || !under[0]?.closest('.pdf-page-container, [data-reader-text]')) { setHover(null); return; }
      const mark = under.find(element => element.closest('[data-mark-id]'))?.closest<HTMLElement>('[data-mark-id]');
      const item = mark && latest.current.items.find(entry => entry.id === mark.dataset.markId);
      if (!mark || !item || latest.current.open[item.id] || !(commentPlace(item) || drawnLine(item) && item.noteContent?.trim())) { setHover(null); return; }
      const box = mark.getBoundingClientRect();
      setHover(current => current?.id === item.id ? current : { id: item.id, x: Math.max(box.left, Math.min(event.clientX, box.right)), y: box.bottom + 4 });
    };
    const move = (event: MouseEvent) => { last = event; if (!frame) frame = requestAnimationFrame(look); };
    const onScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest(`${NOTE_BOX_PARTS}, [data-pdf-mark-popover]`)) return;
      setHover(null);
      setMenuFor(null);
      setOpen(current => {
        const remaining: Open = {};
        for (const [id, entry] of Object.entries(current)) {
          if (entry.pinned || written.has(id)) remaining[id] = entry;
        }
        return Object.keys(remaining).length === Object.keys(current).length ? current : remaining;
      });
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(`${NOTE_BOX_PARTS}, [data-comment-icon], [data-pdf-mark="pin"], [data-mark-id], [data-pdf-mark-popover]`)) return;
      setHover(null);
      setMenuFor(null);
      setOpen(current => {
        const remaining: Open = {};
        for (const [id, entry] of Object.entries(current)) {
          if (entry.pinned) remaining[id] = entry;
        }
        return Object.keys(remaining).length === Object.keys(current).length ? current : remaining;
      });
      // Its words, if it has any, are kept as it closes.
      if (latest.current.draft && !draftPinned.current) latest.current.onDraft(null);
    };
    document.addEventListener('mousemove', move, { passive: true });
    document.addEventListener('scroll', onScroll, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('mousemove', move);
      document.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [written]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key !== '7') return;
      if (!Object.keys(latest.current.open).length) return;
      // Before the seventh tab of the window, while there is something to close.
      event.preventDefault(); event.stopImmediatePropagation();
      closeAll();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [closeAll]);

  const save = useCallback(async (item: KnowledgeItemDTO, patch: { text?: string; place?: Record<string, unknown> }): Promise<KnowledgeItemDTO> => {
    const location = patch.place ? patchLocation(item.location, patch.place) : item.location;
    const place = commentPlace({ ...item, location });
    const saved = await window.electronAPI.knowledge.save({
      actor: 'reader', ...(item.id === COMMENT_DRAFT ? {} : { id: item.id, createdAt: item.createdAt }),
      workId: item.workId, editionId: item.editionId, sourceId: item.sourceId, type: 'note', location,
      noteContent: patch.text ?? item.noteContent ?? '', quotedText: place?.text || undefined, color: place?.color,
    }) as KnowledgeItemDTO;
    onSaved(saved);
    window.dispatchEvent(new Event('baglib:notes-changed'));
    return saved;
  }, [onSaved]);

  const statusItems = (item: KnowledgeItemDTO): MenuItemProps[] => COMMENT_STATUSES.map(status => ({
    id: `comment-status-${status}`, label: t(STATUS_KEYS[status]), icon: commentPlace(item)?.status === status ? <Check className="size-4" /> : <span className="inline-block size-4" />,
    onClick: () => save(item, { place: { status: status === 'none' ? undefined : status } }),
  }));
  const colorItems = (item: KnowledgeItemDTO): MenuItemProps[] => COMMENT_COLORS.map(color => ({
    id: `comment-color-${color}`, label: t(colorKeys[color]), icon: <span className="inline-block size-3.5 rounded-full" style={{ backgroundColor: toneFill(color) }} />,
    onClick: () => item.id === COMMENT_DRAFT ? onDraft({ ...item, location: patchLocation(item.location, { color }) }) : save(item, { place: { color } }),
  }));
  const makeDefault = (item: KnowledgeItemDTO) => { const color = commentPlace(item)?.color; try { if (color) localStorage.setItem(COLOR_KEY, color); } catch { /* this session only */ } };
  const remove = async (item: KnowledgeItemDTO) => { if (await onDelete(item.id)) close(item.id); };
  if (hidden) return null;
  const shown = (item: KnowledgeItemDTO) => items.find(entry => entry.id === item.id) ?? item;

  const hovered = hover ? items.find(item => item.id === hover.id) : undefined;
  const windows = items.filter(item => open[item.id]);
  return <>
    {menuFor && (() => {
      const item = shown(menuFor.item);
      return <Menu portal anchor={menuFor.at} onClose={() => setMenuFor(null)} items={[
        { id: 'comment-reply', label: t('commentsReply'), icon: <MessageSquareReply className="size-4" />, onClick: () => show(item, menuFor.at, Date.now()) },
        { id: 'comment-delete', label: t('delete'), icon: <Trash2 className="size-4" />, danger: true, onClick: () => remove(item) },
        { id: 'comment-status', label: t('commentSetStatus'), icon: <Check className="size-4" />, children: statusItems(item) },
        { id: 'comment-panel', label: t('commentOpenPanel'), icon: <PanelRight className="size-4" />, onClick: onOpenPanel },
        { id: 'comment-open-all', label: t('commentOpenAll'), icon: <Maximize2 className="size-4" />, onClick: () => openAll() },
        { id: 'comment-close-all', label: t('commentCloseAll'), icon: <Minimize2 className="size-4" />, shortcut: 'Ctrl+7', onClick: () => closeAll() },
        { id: 'comment-default', label: t('commentMakeDefault'), icon: <span className="inline-block size-4" />, onClick: () => makeDefault(item) },
        { id: 'comment-properties', label: t('commentProperties'), icon: <Palette className="size-4" />, children: colorItems(item) },
      ]} />;
    })()}
    {hovered && hover && <HoverNote item={hovered} x={hover.x} y={hover.y} />}
    {/* One list, so that a new comment stays in its box, with the cursor where it is, once it is kept. */}
    {[
      ...windows.map(item => <CommentWindow key={open[item.id].key ?? item.id} item={item} place={open[item.id]} save={save} onClose={() => close(item.id)} onPinned={pinned => setOpen(current => current[item.id] ? { ...current, [item.id]: { ...current[item.id], pinned } } : current)}
        onWritten={() => written.add(item.id)} onThreadsChanged={onThreadsChanged} statusItems={statusItems} onDefault={() => makeDefault(item)} onDelete={() => void remove(item)} onOpenPanel={onOpenPanel} />),
      ...(draft && draftAt ? [<CommentWindow key={draftKey(draft)} item={draft} place={{ ...draftAt, pinned: false }} statusItems={statusItems} onDefault={() => makeDefault(draft)} onDelete={() => onDraft(null)} onOpenPanel={onOpenPanel} onThreadsChanged={onThreadsChanged} onWritten={() => undefined}
        save={save} onTone={color => onDraft({ ...draft, location: patchLocation(draft.location, { color }), color })}
        onClose={() => onDraft(null)}
        onPinned={pinned => { draftPinned.current = pinned; }}
        onKept={saved => {
          written.add(saved.id);
          setOpen(current => ({ ...current, [saved.id]: { ...draftAt, pinned: draftPinned.current, key: draftKey(draft) } }));
          draftPinned.current = false;
          onDraft(null);
        }} />] : []),
    ]}
  </>;
}

function HoverNote({ item, x, y }: { item: KnowledgeItemDTO; x: number; y: number }) {
  const { t, dir } = useThemeLanguage();
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const size = box.current?.getBoundingClientRect();
    if (size) setPlace({ left: Math.max(8, Math.min(x, window.innerWidth - size.width - 8)), top: y + size.height > window.innerHeight - 8 ? Math.max(8, y - size.height - 34) : y });
  }, [x, y, item.noteContent]);
  const color = (commentPlace(item) ?? drawnLine(item))?.color ?? DEFAULT_COMMENT_COLOR;
  return createPortal(<div ref={box} role="tooltip" data-comment-hover={item.id} dir={dir} style={{ left: place?.left ?? x, top: place?.top ?? y, visibility: place ? 'visible' : 'hidden', borderColor: toneFill(color) }}
    className="pointer-events-none fixed z-[1001] max-w-[16rem] rounded border bg-surface-raised px-3 py-2 text-xs leading-relaxed text-main shadow-lg">
    <b className="block">{t('commentYou')}</b>
    <p dir="auto" className="line-clamp-6 whitespace-pre-wrap break-words">{item.noteContent || t('commentEmpty')}</p>
  </div>, document.body);
}

function CommentWindow({ item, place, save, onClose, onPinned, onWritten, onKept, onTone, onThreadsChanged, statusItems, onDefault, onDelete, onOpenPanel }: {
  item: KnowledgeItemDTO;
  place: { x: number; y: number; pinned: boolean; reply?: number };
  save: (item: KnowledgeItemDTO, patch: { text?: string; place?: Record<string, unknown> }) => Promise<KnowledgeItemDTO>;
  onClose: () => void;
  onPinned: (pinned: boolean) => void;
  onWritten: () => void;
  /** A new comment has its first words, and is one of the book's comments from now on. */
  onKept?: (item: KnowledgeItemDTO) => void;
  /** The colour of a comment that is not kept yet. */
  onTone?: (color: string) => void;
  onThreadsChanged: () => void;
  statusItems: (item: KnowledgeItemDTO) => MenuItemProps[];
  onDefault: () => void;
  onDelete: () => void;
  onOpenPanel: () => void;
}) {
  const { t, lang } = useThemeLanguage();
  const { books } = useWorkspaceLibrary();
  const { openLink } = useOpenStudyLink();
  const own = commentPlace(item), line = drawnLine(item);
  // An older comment may have a note of its own beside it (the expanded view until KEY-821); its words are kept in both.
  const { notes, loading } = useStudyNotes({ enabled: Boolean(own?.noteId) });
  const note = own?.noteId ? notes.find(entry => entry.id === own.noteId) : undefined;
  const [threads, setThreads] = useState<CommentThread[]>([]);
  const [replying, setReplying] = useState(Boolean(place.reply));
  const [asked, setAsked] = useState(place.reply);
  if (place.reply !== asked) { setAsked(place.reply); if (place.reply) setReplying(true); }
  const [reply, setReply] = useState('');
  const [failed, setFailed] = useState(false);
  const removeWithUndo = useUndoFeedback();

  // The comment as it is now: saving a new one gives it its name before the page has drawn it again.
  const current = useRef(item);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (item.id !== COMMENT_DRAFT || current.current.id === COMMENT_DRAFT) current.current = item; }, [item]);
  const noteRef = useRef(note);
  useEffect(() => { noteRef.current = note; }, [note]);
  const keep = async (words: string) => {
    onWritten();
    const before = current.current, kept = noteRef.current;
    if (kept) {
      const saved = await window.electronAPI.studyNotes.save({ id: kept.id, title: kept.title, content: words, aliases: kept.aliases, tags: kept.tags, workId: kept.workId, expectedRevision: kept.revision });
      noteRef.current = saved;
      window.dispatchEvent(new CustomEvent('baglib:notes-changed', { detail: { action: 'save', note: saved } }));
    }
    const saved = await save(before, { text: kept ? noteAsComment(words) : words.trim() });
    current.current = saved;
    if (before.id === COMMENT_DRAFT && mounted.current) onKept?.(saved);
  };

  const load = useCallback(async () => {
    if (item.id === COMMENT_DRAFT) return;
    try { setThreads(await window.electronAPI.knowledgeHistory.comments(item.id)); } catch { setFailed(true); }
  }, [item.id]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);
  const sending = useRef(false);
  const sendReply = async () => {
    const words = reply.trim();
    if (!words || sending.current) return;
    sending.current = true; setFailed(false);
    try {
      await window.electronAPI.knowledgeHistory.addComment(item.id, words, { actor: 'reader' });
      setReply(''); await load(); onThreadsChanged();
    } catch { setFailed(true); } finally { sending.current = false; }
  };
  const when = (iso: string) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const today = date.toDateString() === new Date().toDateString();
    return date.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', { ...(today ? {} : { dateStyle: 'medium' }), timeStyle: 'short' });
  };
  const entries = threads.flatMap(thread => [thread, ...thread.replies]);
  const find = (): { words: Area; page: Area | null } => {
    const marks = [...document.querySelectorAll<HTMLElement>(`[data-mark-id="${CSS.escape(item.id)}"]`)].map(element => ({ element, area: element.getBoundingClientRect() })).filter(({ area }) => area.width > 0 && area.bottom > 0 && area.top < window.innerHeight);
    // Of a mark on two pages, the page that was pressed.
    const near = marks.filter(({ element }) => element.closest(PAGE) === (marks.find(({ area }) => place.x >= area.left - 40 && place.x <= area.right + 40 && place.y >= area.top - 40 && place.y <= area.bottom + 40) ?? marks[0])?.element.closest(PAGE));
    const page = near[0]?.element.closest(PAGE) ?? document.elementsFromPoint(place.x, place.y).map(element => element.closest(PAGE)).find(Boolean);
    return { words: around(near.map(({ area }) => area)) ?? { left: place.x, right: place.x, top: place.y - 20, bottom: place.y }, page: page?.getBoundingClientRect() ?? null };
  };
  const page = markPage(item.location);
  const target = `book:${item.workId}${page ? `#p=${page}` : ''}`;
  const passage = own?.text || item.quotedText || '';
  const book = books.find(entry => entry.id === item.workId);
  const bookTitle = book?.title?.trim() ?? '';
  const pagePrefix = page ? (lang === 'ar' ? `ص ${formatReaderNumber(page, 'ar')}` : `p. ${page}`) : '';
  const headText = [pagePrefix, bookTitle].filter(Boolean).join(' · ');
  const headNode = pagePrefix && bookTitle
    ? <>{pagePrefix}{' · '}<bdi>{bookTitle}</bdi></>
    : pagePrefix
      ? pagePrefix
      : bookTitle
        ? <bdi>{bookTitle}</bdi>
        : undefined;
  if (own?.noteId && loading && !note) return null;

  return <NoteBox label={t('commentOne')} cite={cite(target, t('commentOne'), { lang, t, books })} head={headNode} headTitle={headText || undefined} place={find}
    marks={{ 'data-comment-window': item.id }}
    words={note?.content ?? item.noteContent ?? ''} save={keep} onEmptied={line ? () => void save(current.current, { text: '' }) : onDelete} onClose={onClose} onPinned={onPinned}
    onOpenNotes={words => openStudyNote(current.current.id === COMMENT_DRAFT ? { content: [studyLinkText(target, passage.slice(0, 80) || t('commentOne')), words].filter(Boolean).join('\n\n') } : { id: noteRef.current?.id ?? current.current.id })}
    tone={(own ?? line)?.color ?? DEFAULT_COMMENT_COLOR} onTone={color => { if (item.id === COMMENT_DRAFT) onTone?.(color); else void save(current.current, { place: { color } }).then(saved => { current.current = saved; }, () => setFailed(true)); }}
    badge={own && own.status !== 'none' && <span data-comment-status={own.status} className="truncate rounded-full bg-text/7 px-2 text-[13px] text-text-muted">{t(STATUS_KEYS[own.status])}</span>}
    card={{ kind: 'book', ref: target, label: cite(target, '', { lang, t, books }), workId: item.workId ?? undefined }} passage={passage} voiceOwner={item.id === COMMENT_DRAFT ? undefined : `note:${item.id}`}
    autoFocus={!place.reply}
    more={[
      ...(item.id === COMMENT_DRAFT ? [] : [
        { id: 'comment-window-reply', label: t('commentsReply'), icon: <MessageSquareReply className="size-4" />, onClick: () => setReplying(true) },
        ...(line ? [] : [{ id: 'comment-window-status', label: t('commentSetStatus'), icon: <Check className="size-4" />, children: statusItems(item) }]),
        { id: 'comment-window-panel', label: t('commentOpenPanel'), icon: <PanelRight className="size-4" />, onClick: onOpenPanel },
      ]),
      { id: 'comment-window-default', label: t('commentMakeDefault'), icon: <Palette className="size-4" />, onClick: onDefault },
      { id: 'comment-window-delete', label: t('delete'), icon: <Trash2 className="size-4" />, danger: true, onClick: line ? () => { void save(current.current, { text: '' }).then(onClose, () => setFailed(true)); } : onDelete },
    ]}>
    {(entries.length > 0 || replying) && <div className="border-t border-border/70 px-3.5 pb-2 pt-2">
      {entries.map(entry => <div key={entry.id} data-comment-entry={entry.id} className="group pb-1.5">
        <p className="flex items-center gap-2 text-[13px] text-text-muted"><span>{t('commentYou')}</span><span>{when(entry.createdAt)}</span>
          <button type="button" data-comment-reply-delete aria-label={t('commentsDelete')} title={t('commentsDelete')} onClick={() => void removeWithUndo(item.id, () => window.electronAPI.knowledgeHistory.removeComment(entry.id, 'reader'), async () => { await load(); onThreadsChanged(); }).catch(() => setFailed(true))} className="ms-auto rounded-md p-1 opacity-0 hover:bg-text/7 hover:text-text focus-visible:opacity-100 group-hover:opacity-100"><Trash2 className="size-3.5" aria-hidden="true" /></button></p>
        <div dir="auto" className="break-words"><StudyNoteContent short content={entry.content} notes={notes} t={t} onOpen={(target, options) => void openLink(target, options).catch(() => setFailed(true))} /></div>
      </div>)}
      <div data-note-reply data-comment-reply-form className="rounded-lg bg-text/5"><NoteWords value={reply} onChange={setReply} label={t('commentAddReply')} placeholder={t('commentAddReply')} autoFocus={replying && Boolean(place.reply || !entries.length)} onEnter={() => void sendReply()} min={36} max={140} card={{ kind: 'book', ref: target, workId: item.workId ?? undefined }} quick={false} /></div>
    </div>}
    {failed && <p role="alert" className="px-3.5 pb-2 text-sm text-danger">{t('studyActionFailed')}</p>}
  </NoteBox>;
}
