'use client';

import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Maximize2, MessageSquareReply, Minimize2, MoreHorizontal, NotebookPen, Palette, PanelRight, Pencil, Trash2, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { useUndoFeedback } from '../../hooks/useUndoFeedback';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { quickNoteFrame } from '../notes/QuickNoteFrameHost';
import { colorKeys } from './ReaderMarkupBar';
import { HIGHLIGHT_COLORS } from '../../libs/reader/highlight-manager';
import { COMMENT_COLORS, COMMENT_STATUSES, DEFAULT_COMMENT_COLOR, commentPlace, noteAsComment, patchLocation, type CommentStatus } from '../../../shared/reader-comments';
import type { CommentThread } from '../../../shared/comment-threads';
import type { KnowledgeItemDTO } from '../../../shared/types/knowledge';
import type { TranslationKey } from '../../translations';

const QuickNoteScratchpad = React.lazy(() => import('../dashboard/QuickNoteScratchpad').then(module => ({ default: module.QuickNoteScratchpad })));

/** The comment that is being written and not posted yet; it is shown on the page like the others. */
export const COMMENT_DRAFT = 'comment-draft';
const COLOR_KEY = 'baglib.comment-color.v1';
const STATUS_KEYS: Record<CommentStatus, TranslationKey> = { none: 'commentStatusNone', accepted: 'commentStatusAccepted', cancelled: 'commentStatusCancelled', completed: 'commentStatusCompleted', rejected: 'commentStatusRejected' };
const hex = (color: string) => HIGHLIGHT_COLORS.find(entry => entry.id === color)?.hex ?? '#8b5cf6';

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

type Open = Record<string, { x: number; y: number; expanded: boolean; reply?: number }>;

export function ReaderComments({ ref, items, draft, draftAt, onDraft, onSaved, onDelete, onThreadsChanged, onOpenPanel, hidden = false }: Props) {
  const { t } = useThemeLanguage();
  const [open, setOpen] = useState<Open>({});
  const [menuFor, setMenuFor] = useState<{ item: KnowledgeItemDTO; at: { x: number; y: number } } | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const latest = useRef({ items, open, draft, onDraft });
  useEffect(() => { latest.current = { items, open, draft, onDraft }; });

  const show = useCallback((item: KnowledgeItemDTO, at: { x: number; y: number }, reply?: number) => {
    setHover(null);
    setOpen(current => ({ ...current, [item.id]: { x: current[item.id]?.x ?? at.x + 14, y: current[item.id]?.y ?? at.y + 10, expanded: current[item.id]?.expanded ?? false, reply } }));
  }, []);
  const close = useCallback((id: string) => setOpen(current => { const next = { ...current }; delete next[id]; return next; }), []);
  const closeAll = useCallback(() => setOpen({}), []);
  const openAll = useCallback(() => {
    const next: Open = {};
    for (const item of items) {
      if (!commentPlace(item)) continue;
      const mark = [...document.querySelectorAll<HTMLElement>(`[data-mark-id="${CSS.escape(item.id)}"]`)].find(element => { const box = element.getBoundingClientRect(); return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight; });
      const box = mark?.getBoundingClientRect();
      if (box) next[item.id] = { x: box.right + 10, y: box.top, expanded: false };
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
      if (!mark || !item || latest.current.open[item.id] || !commentPlace(item)) { setHover(null); return; }
      const box = mark.getBoundingClientRect();
      setHover(current => current?.id === item.id ? current : { id: item.id, x: Math.max(box.left, Math.min(event.clientX, box.right)), y: box.bottom + 4 });
    };
    const move = (event: MouseEvent) => { last = event; if (!frame) frame = requestAnimationFrame(look); };
    const onScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-comment-window], [data-pdf-mark-popover], [role="menu"]')) return;
      setHover(null);
      setMenuFor(null);
      setOpen(current => {
        const remaining: Open = {};
        for (const [id, entry] of Object.entries(current)) {
          if (entry.expanded) remaining[id] = entry;
        }
        return Object.keys(remaining).length === Object.keys(current).length ? current : remaining;
      });
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-comment-window], [data-comment-icon], [data-pdf-mark="pin"], [data-mark-id], [role="menu"], [data-pdf-mark-popover], [data-tour-card]')) return;
      setHover(null);
      setMenuFor(null);
      setOpen(current => {
        const remaining: Open = {};
        for (const [id, entry] of Object.entries(current)) {
          if (entry.expanded) remaining[id] = entry;
        }
        return Object.keys(remaining).length === Object.keys(current).length ? current : remaining;
      });
      if (latest.current.draft && !(latest.current.draft.noteContent || '').trim()) {
        latest.current.onDraft(null);
      }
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
  }, []);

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
    id: `comment-color-${color}`, label: t(colorKeys[color]), icon: <span className="inline-block size-3.5 rounded-full" style={{ backgroundColor: hex(color) }} />,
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
    {windows.map(item => <CommentWindow key={item.id} item={item} place={open[item.id]} save={save} onClose={() => close(item.id)} onExpand={expanded => setOpen(current => current[item.id] ? { ...current, [item.id]: { ...current[item.id], expanded } } : current)}
      onThreadsChanged={onThreadsChanged} colorItems={colorItems} statusItems={statusItems} onDefault={() => makeDefault(item)} onDelete={() => void remove(item)} onOpenPanel={onOpenPanel} />)}
    {draft && draftAt && <CommentWindow key={COMMENT_DRAFT} item={draft} place={{ x: draftAt.x + 14, y: draftAt.y + 10, expanded: false }} colorItems={colorItems} statusItems={statusItems} onDefault={() => makeDefault(draft)} onDelete={() => onDraft(null)} onOpenPanel={onOpenPanel} onThreadsChanged={onThreadsChanged}
      save={async (item, patch) => { const saved = await save(item, patch); onDraft(null); return saved; }}
      onClose={() => onDraft(null)}
      onExpand={() => undefined}
      onPosted={(saved, at, expanded) => setOpen(current => ({ ...current, ...(expanded ? { [saved.id]: { ...at, expanded: true } } : {}) }))} />}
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
  const color = commentPlace(item)?.color ?? DEFAULT_COMMENT_COLOR;
  return createPortal(<div ref={box} role="tooltip" data-comment-hover={item.id} dir={dir} style={{ left: place?.left ?? x, top: place?.top ?? y, visibility: place ? 'visible' : 'hidden', borderColor: hex(color) }}
    className="pointer-events-none fixed z-[1001] max-w-[16rem] rounded border bg-surface-raised px-3 py-2 text-xs leading-relaxed text-main shadow-lg">
    <b className="block">{t('commentYou')}</b>
    <p dir="auto" className="line-clamp-6 whitespace-pre-wrap break-words">{item.noteContent || t('commentEmpty')}</p>
  </div>, document.body);
}

function CommentWindow({ item, place, save, onClose, onExpand, onPosted, onThreadsChanged, colorItems, statusItems, onDefault, onDelete, onOpenPanel }: {
  item: KnowledgeItemDTO;
  place: { x: number; y: number; expanded: boolean; reply?: number };
  save: (item: KnowledgeItemDTO, patch: { text?: string; place?: Record<string, unknown> }) => Promise<KnowledgeItemDTO>;
  onClose: () => void;
  onExpand: (expanded: boolean) => void;
  onPosted?: (item: KnowledgeItemDTO, at: { x: number; y: number }, expanded: boolean) => void;
  onThreadsChanged: () => void;
  colorItems: (item: KnowledgeItemDTO) => MenuItemProps[];
  statusItems: (item: KnowledgeItemDTO) => MenuItemProps[];
  onDefault: () => void;
  onDelete: () => void;
  onOpenPanel: () => void;
}) {
  const { t, lang, dir } = useThemeLanguage();
  const isDraft = item.id === COMMENT_DRAFT;
  const own = commentPlace(item);
  const { notes, loading } = useStudyNotes();
  const note = own?.noteId ? notes.find(entry => entry.id === own.noteId) : undefined;
  const expanded = place.expanded && !isDraft;
  const panel = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ x: place.x, y: place.y });
  const [placed, setPlaced] = useState(false);
  const [text, setText] = useState(isDraft ? '' : item.noteContent ?? '');
  const [editing, setEditing] = useState(isDraft || !item.noteContent);
  const [reply, setReply] = useState('');
  const [threads, setThreads] = useState<CommentThread[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const removeWithUndo = useUndoFeedback();
  const replyBox = useRef<HTMLTextAreaElement>(null);

  const keepInside = useCallback((x: number, y: number) => {
    const box = panel.current;
    const width = box?.offsetWidth ?? 264, height = box?.offsetHeight ?? 150;
    return { x: Math.max(8, Math.min(x, window.innerWidth - width - 8)), y: Math.max(8, Math.min(y, window.innerHeight - height - 8)) };
  }, []);
  // Its size changes with what is in it; it stays inside the window.
  useEffect(() => {
    if (!panel.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => { setAt(current => { const next = keepInside(current.x, current.y); return next.x === current.x && next.y === current.y ? current : next; }); setPlaced(true); });
    observer.observe(panel.current);
    return () => observer.disconnect();
  }, [keepInside]);
  useLayoutEffect(() => { if (expanded) quickNoteFrame.syncGeometry(); }, [at, expanded]);
  // The window is hidden until it has its place, and nothing hidden can be given the cursor.
  useEffect(() => {
    if (place.reply) replyBox.current?.focus({ preventScroll: true });
    else if (placed) panel.current?.querySelector<HTMLElement>('[data-comment-text]')?.focus({ preventScroll: true });
  }, [place.reply, placed]);

  const load = useCallback(async () => {
    if (isDraft) return;
    try { setThreads(await window.electronAPI.knowledgeHistory.comments(item.id)); } catch { setFailed(true); }
  }, [isDraft, item.id]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);

  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setFailed(false);
    try { await work(); } catch { setFailed(true); } finally { setBusy(false); }
  };
  const post = () => run(async () => { if (!text.trim()) return; const saved = await save(item, { text: text.trim() }); setEditing(false); onPosted?.(saved, at, false); });
  const sendReply = () => run(async () => {
    if (!reply.trim()) return;
    await window.electronAPI.knowledgeHistory.addComment(item.id, reply.trim(), { actor: 'reader' });
    setReply(''); await load(); onThreadsChanged();
  });
  /** The comment as a note of the notes log, with everything the scratchpad can do. */
  const expand = () => run(async () => {
    const value = (editing ? text : item.noteContent ?? '').trim();
    let current = item;
    if (isDraft || value !== (item.noteContent ?? '')) current = await save(item, { text: value });
    if (!commentPlace(current)?.noteId || (!loading && !note)) {
      const id = crypto.randomUUID();
      const saved = await window.electronAPI.studyNotes.save({ id, title: value.split('\n')[0].slice(0, 80) || t('commentOne'), content: value || t('commentOne'), aliases: [], tags: [], workId: item.workId ?? undefined, expectedRevision: 0 });
      current = await save(current, { place: { noteId: saved.id } });
    }
    setEditing(false);
    if (isDraft) onPosted?.(current, at, true); else onExpand(true);
  });
  // What is written in the expanded view is the comment.
  const synced = useRef<string | null>(null);
  const noteText = note ? noteAsComment(note.content) : null;
  useEffect(() => {
    if (noteText === null || synced.current === noteText) return;
    synced.current = noteText;
    if (noteText !== (item.noteContent ?? '').trim()) void save(item, { text: noteText }).catch(() => setFailed(true));
    // The note's text is what is followed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteText]);

  const beginEdit = () => { if (note) void expand(); else { setText(item.noteContent ?? ''); setEditing(true); } };
  const leave = () => {
    if (isDraft && text.trim()) { void post(); return; }
    if (!isDraft && editing && text.trim() && text.trim() !== (item.noteContent ?? '')) void run(() => save(item, { text: text.trim() }));
    onClose();
  };
  const when = (iso: string) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const today = date.toDateString() === new Date().toDateString();
    return date.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', { ...(today ? {} : { dateStyle: 'medium' }), timeStyle: 'short' });
  };
  const drag = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as Element).closest('button')) return;
    event.preventDefault();
    const header = event.currentTarget, from = { x: event.clientX - at.x, y: event.clientY - at.y };
    header.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => setAt(keepInside(next.clientX - from.x, next.clientY - from.y));
    const up = () => { header.removeEventListener('pointermove', move); header.removeEventListener('pointerup', up); header.removeEventListener('pointercancel', up); };
    header.addEventListener('pointermove', move); header.addEventListener('pointerup', up); header.addEventListener('pointercancel', up);
  };
  const entries = threads.flatMap(thread => [{ id: thread.id, content: thread.content, createdAt: thread.createdAt }, ...thread.replies.map(entry => ({ id: entry.id, content: entry.content, createdAt: entry.createdAt }))]);
  const writer = (id: string, at_: string, body: string, actions?: React.ReactNode) => <div key={id} data-comment-entry={id} className="group">
    <p className="flex items-center gap-2"><b>{t('commentYou')}</b><span className="text-[11px] text-muted">{when(at_)}</span><span className="ms-auto opacity-0 focus-within:opacity-100 group-hover:opacity-100">{actions}</span></p>
    <p dir="auto" className="whitespace-pre-wrap break-words leading-relaxed">{body}</p>
  </div>;
  const icon = 'rounded p-1 text-muted hover:bg-canvas hover:text-main';

  return createPortal(<div ref={panel} role="dialog" aria-modal="false" aria-label={t('commentOne')} data-comment-window={item.id} data-floating-note={expanded || undefined} dir={dir}
    style={{ left: at.x, top: at.y, width: expanded ? 'min(460px, calc(100vw - 16px))' : 264, visibility: placed ? 'visible' : 'hidden', borderTopColor: hex(own?.color ?? DEFAULT_COMMENT_COLOR) }}
    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') leave(); }} onMouseUp={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
    className={`fixed z-[1000] flex flex-col rounded-lg border border-t-4 border-subtle bg-surface text-xs text-main shadow-2xl ${expanded ? 'max-h-[min(560px,calc(100dvh-16px))]' : 'max-h-[min(420px,calc(100dvh-16px))]'}`}>
    <header onPointerDown={drag} data-comment-drag className="flex shrink-0 cursor-move touch-none items-center gap-2 px-3 pt-2">
      <b>{t('commentYou')}</b><span className="truncate text-[11px] text-muted">{when(isDraft ? new Date().toISOString() : item.createdAt)}</span>
      {own && own.status !== 'none' && <span data-comment-status={own.status} className="truncate rounded-full bg-primary/10 px-1.5 text-[10px] text-primary-text">{t(STATUS_KEYS[own.status])}</span>}
      <span className="ms-auto flex shrink-0">
        <button type="button" data-comment-expand aria-pressed={expanded} disabled={busy} aria-label={t(expanded ? 'commentCollapse' : 'commentExpand')} title={t(expanded ? 'commentCollapse' : 'commentExpand')} onClick={() => expanded ? onExpand(false) : void expand()} className={icon}>{expanded ? <Minimize2 className="size-3.5" /> : <NotebookPen className="size-3.5" />}</button>
        <button type="button" data-comment-more aria-label={t('commentMore')} title={t('commentMore')} onClick={event => { const box = event.currentTarget.getBoundingClientRect(); setMenuAt({ x: dir === 'rtl' ? box.right : box.left, y: box.bottom + 2 }); }} className={icon}><MoreHorizontal className="size-3.5" /></button>
        <button type="button" data-comment-close aria-label={t('close')} title={t('close')} onClick={leave} className={icon}><X className="size-3.5" /></button>
      </span>
    </header>
    <div className="min-h-0 space-y-2 overflow-y-auto px-3 pb-3 pt-1">
      {expanded ? (note ? <React.Suspense fallback={null}><QuickNoteScratchpad key={note.id} initialNote={note} /></React.Suspense> : <p role="status" className="text-muted">{t('studyLoadingNotes')}</p>)
        : editing ? <form data-comment-form onSubmit={event => { event.preventDefault(); void post(); }} className="rounded-md border border-subtle p-1.5">
          <textarea autoFocus dir="auto" rows={3} maxLength={4000} data-comment-text aria-label={t('commentOne')} value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void post(); } }} className="block w-full resize-y bg-transparent text-sm leading-relaxed outline-none" />
          <p className="flex justify-end gap-1">
            <button type="button" data-comment-cancel onClick={() => { if (isDraft || !item.noteContent) onClose(); else { setText(item.noteContent); setEditing(false); } }} className="rounded px-2 py-1 font-semibold text-muted hover:bg-canvas">{t('cancel')}</button>
            <button type="submit" data-comment-post disabled={busy || !text.trim()} className="rounded px-2 py-1 font-semibold text-primary-text hover:bg-primary/10 disabled:text-muted disabled:opacity-60">{t('commentPost')}</button>
          </p>
        </form> : <>
          <p data-comment-entry={item.id} dir="auto" onDoubleClick={beginEdit} className="whitespace-pre-wrap break-words text-sm leading-relaxed">{item.noteContent || t('commentEmpty')}</p>
          {entries.map(entry => writer(entry.id, entry.createdAt, entry.content, <button type="button" data-comment-reply-delete aria-label={t('commentsDelete')} title={t('commentsDelete')} onClick={() => void run(() => removeWithUndo(item.id, () => window.electronAPI.knowledgeHistory.removeComment(entry.id, 'reader'), async () => { await load(); onThreadsChanged(); }))} className={icon}><Trash2 className="size-3" /></button>))}
          <form data-comment-reply-form onSubmit={event => { event.preventDefault(); void sendReply(); }} className="rounded-md border border-subtle p-1.5">
            <textarea ref={replyBox} dir="auto" rows={1} maxLength={4000} data-comment-reply-text placeholder={t('commentAddReply')} aria-label={t('commentAddReply')} value={reply} onChange={event => setReply(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void sendReply(); } }} className="block w-full resize-none bg-transparent leading-relaxed outline-none" />
            {reply.trim() && <p className="flex justify-end gap-1"><button type="button" onClick={() => setReply('')} className="rounded px-2 py-1 font-semibold text-muted hover:bg-canvas">{t('cancel')}</button><button type="submit" data-comment-reply-post disabled={busy} className="rounded px-2 py-1 font-semibold text-primary-text hover:bg-primary/10">{t('commentPost')}</button></p>}
          </form>
        </>}
      {failed && <p role="alert" className="text-danger">{t('studyActionFailed')}</p>}
    </div>
    <Menu portal anchor={menuAt} onClose={() => setMenuAt(null)} items={[
      { id: 'comment-window-color', label: t('markColor'), icon: <Palette className="size-4" />, children: colorItems(item) },
      ...(isDraft ? [] : [
        { id: 'comment-window-status', label: t('commentSetStatus'), icon: <Check className="size-4" />, children: statusItems(item) },
        ...(note || expanded ? [] : [{ id: 'comment-window-edit', label: t('commentsEdit'), icon: <Pencil className="size-4" />, onClick: beginEdit }]),
        { id: 'comment-window-panel', label: t('commentOpenPanel'), icon: <PanelRight className="size-4" />, onClick: onOpenPanel },
      ] as MenuItemProps[]),
      { id: 'comment-window-default', label: t('commentMakeDefault'), icon: <span className="inline-block size-4" />, onClick: onDefault },
      { id: 'comment-window-delete', label: t('delete'), icon: <Trash2 className="size-4" />, danger: true, onClick: onDelete },
    ]} />
  </div>, document.body);
}
