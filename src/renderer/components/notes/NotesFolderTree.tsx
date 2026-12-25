'use client';
/**
 * KEY-338: the Notes tab's folder tree (the user's mock-up): Quran › surah, Sunnah › collection › chapter,
 * Library › book, Poetry › poem, Lectures › lecture, Other. Folders without notes are hidden unless "Show empty folders".
 */
import React, { useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight, FileText, Folder, FolderOpen, FolderPlus, GraduationCap, ListTree } from 'lucide-react';
import { ContextMenu } from '../ui/ContextMenu';
import type { MenuItemProps } from '../ui/Menu';
import { inPlace, noteFolderOf, type NotesFiling } from '../../../shared/notes-filing';
import type { TranslationKey } from '../../translations';
import { childFolders, rootFolders, sectionListsPath, type NotesRoot } from '../../../shared/notes-tree';
import { SURAH_NAMES_AR, SURAH_NAMES_EN } from '../../../shared/quran-wird';
import { SUNNAH_COLLECTION_IDS, type SunnahCollectionId } from '../../../shared/types/sunnah';
import { collectionKeys } from '../../utils/sunnah-collections';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
export const ROOT_LABELS: Record<NotesRoot, TranslationKey> = { my: 'notesFolderMine', courses: 'notesFolderCourses', quran: 'notesFolderQuran', sunnah: 'notesFolderSunnah', library: 'notesFolderLibrary', poetry: 'notesFolderPoetry', lectures: 'notesFolderLectures', other: 'notesFolderOther' };

/** The display name of any folder path, in the interface language. */
export function folderName(path: string, t: Translate, lang: string, labels: Map<string, string>, books: { id: string; title: string }[]): string {
  const parts = path.split('/');
  const root = parts[0] as NotesRoot;
  if (parts.length === 1) return t(ROOT_LABELS[root] ?? 'notesFolderOther');
  if (parts[1] === 'lists') return parts.length === 2 ? t('notesTabLists') : labels.get(path) || t('notesTabLists');
  if (root === 'quran') {
    const surah = Number(parts[1]);
    const ar = SURAH_NAMES_AR[surah - 1] ?? '', en = SURAH_NAMES_EN[surah - 1] ?? '';
    return lang === 'ar' ? `${surah.toLocaleString('ar-EG')}. ${ar}` : `${surah}. ${en}${ar ? ` (${ar})` : ''}`;
  }
  if (root === 'sunnah') {
    const key = collectionKeys[parts[1] as SunnahCollectionId];
    if (parts.length === 2) return key ? t(key) : parts[1];
    return labels.get(path) || t('notesChapter', { number: Number(parts[2]).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US') });
  }
  if (root === 'library') return books.find(book => book.id === parts[1])?.title || labels.get(path) || t('notesFolderLibrary');
  // KEY-703: an untitled poem inside its poet's folder gets a plain name instead of repeating the poet.
  if (root === 'poetry' && parts.length === 3) return labels.get(path) || t('notesPoem', { number: Number(parts[2]).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { useGrouping: false }) });
  return labels.get(path) || parts[parts.length - 1];
}

export function NameForm({ depth, initial, action, t, onDone }: { depth: number; initial: string; action: string; t: Translate; onDone: (name: string) => void }) {
  const [name, setName] = useState(initial);
  return <form data-notes-folder-form className="flex items-center gap-1 py-1 pe-2" style={{ paddingInlineStart: `${(depth - 1) * 14 + 22}px` }} onSubmit={event => { event.preventDefault(); onDone(name.trim()); }}>
    <input autoFocus dir="auto" value={name} maxLength={120} onChange={event => setName(event.target.value)} onFocus={event => event.target.select()} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onDone(''); } }} placeholder={t('notesFolderNamePlaceholder')} aria-label={t('notesFolderNamePlaceholder')} className="min-w-0 flex-1 rounded-lg border border-subtle bg-canvas px-2 py-1 text-sm" />
    <button type="submit" disabled={!name.trim()} className="shrink-0 rounded-lg bg-primary px-2 py-1 text-xs text-primary-contrast disabled:opacity-50">{action}</button>
  </form>;
}

/** What is dragged from the list of notes onto a folder. */
export const NOTE_DRAG_TYPE = 'application/x-baglib-note';
/** A folder that is dragged to another place (KEY-819). What it is cannot be read before it is dropped, so it is kept here as well. */
const FOLDER_DRAG_TYPE = 'application/x-baglib-note-folder';

export function NotesFolderTree({ counts, labels, books, folder, onSelect, showEmpty, t, lang, filing, editing, onEditing, onCreate, onRename, onRemove, onFile, onPlace, total = 0, elsewhere = false, children }: {
  /** All the notes. */ total?: number; /** The chosen place is one of `children`, under the folders. */ elsewhere?: boolean; children?: React.ReactNode;
  counts: Map<string, number>; labels: Map<string, string>; books: { id: string; title: string }[];
  folder: string | null; onSelect: (path: string | null) => void; showEmpty: boolean; t: Translate; lang: string; filing?: NotesFiling;
  /** The folder that is being named: a new one under `parent`, or one that is renamed. */
  editing?: { parent: string | null } | { rename: string } | null; onEditing?: (editing: { parent: string | null } | { rename: string } | null) => void;
  /** Puts a folder before another one beside it, or last (null); `shown` is their order now. */
  onPlace?: (parent: string, shown: readonly string[], path: string, next: string | null) => void;
  onCreate?: (name: string, parent: string | null) => void; onRename?: (id: string, name: string) => void; onRemove?: (id: string, name: string) => void; onFile?: (note: string, folder: string) => void;
}) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(folder ? folder.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/')) : []));
  // A folder that is opened from elsewhere is shown in the tree.
  const [shown, setShown] = useState(folder);
  if (shown !== folder) {
    setShown(folder);
    if (folder) setOpen(current => new Set([...current, ...folder.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/'))]));
  }
  const [dropping, setDropping] = useState<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [gap, setGap] = useState<{ path: string; after: boolean } | null>(null);
  const endDrag = () => { setDragged(null); setGap(null); setDropping(null); };
  const parentOf = (path: string) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  const toggle = (path: string) => setOpen(current => { const next = new Set(current); if (next.has(path)) next.delete(path); else next.add(path); return next; });
  // With "Show empty folders", the known sources are listed even before any note is written about them.
  const inside = (path: string): string[] => {
    const found = childFolders(counts, path, filing);
    if (!showEmpty) return found;
    const known = path === 'quran' ? Array.from({ length: 114 }, (_, index) => `quran/${index + 1}`)
      : path === 'sunnah' ? SUNNAH_COLLECTION_IDS.map(id => `sunnah/${id}`)
        : path === 'library' ? books.map(book => `library/${book.id}`)
          : path === 'lectures' || path.startsWith('lectures/') ? [...labels.keys()].filter(key => key.startsWith(path + '/') && key.split('/').length === path.split('/').length + 1) : [];
    if (/^(?:my|courses)(?:\/|$)/u.test(path) || path.endsWith('/lists')) return found;
    return inPlace([...new Set([...known, ...found])].sort((a, b) => {
      if (a.endsWith('/lists') || b.endsWith('/lists')) return a.endsWith('/lists') ? -1 : 1;
      const x = Number(a.split('/').pop()), y = Number(b.split('/').pop());
      return Number.isFinite(x) && Number.isFinite(y) ? x - y : 0;
    }), filing?.placed?.[path]);
  };
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');
  const there = (path: string) => !!(counts.get(path) || showEmpty || noteFolderOf(path) || counts.has(`${path}/lists`) || path === 'my' && filing?.known.length);
  const roots = rootFolders(filing);
  const row = (path: string, depth: number, beside: string[]): React.ReactNode => {
    const count = counts.get(path) ?? 0;
    const mine = noteFolderOf(path);
    if (!there(path)) return null;
    const seen = beside.filter(there), at = seen.indexOf(path), parent = parentOf(path);
    // The place a folder is let go at: before this one, or after it.
    const move = (from: string, after: boolean) => { const rest = beside.filter(item => item !== from); const next = after ? rest[rest.indexOf(path) + 1] ?? null : path; if (from !== next) onPlace?.(parent, beside, from, next); };
    const step = (by: -1 | 1) => { const other = seen[at + by]; if (!other || !onPlace) return; const rest = beside.filter(item => item !== path); onPlace(parent, beside, path, by < 0 ? other : rest[rest.indexOf(other) + 1] ?? null); };
    const movable = !!onPlace && seen.length > 1;
    const takes = !!dragged && dragged !== path && parentOf(dragged) === parent;
    const kids = depth < (/^(?:my|courses)(?:\/|$)/u.test(path) ? 9 : 3) && path !== 'other' ? inside(path) : [];
    const expandable = kids.length > 0 || (showEmpty && ['quran', 'sunnah', 'library'].includes(path));
    const naming = !!editing && 'parent' in editing && mine !== null && editing.parent === mine;
    const expanded = open.has(path) || naming || (path === 'my' && !!editing && 'parent' in editing);
    const selected = folder === path && !elsewhere;
    const Icon = sectionListsPath(path) ? ListTree : path.startsWith('library/') ? BookOpen : path.startsWith('courses/certificate-') && depth === 2 ? GraduationCap : expanded ? FolderOpen : Folder;
    const line = <div data-notes-folder-row={path} className={`group relative flex h-9 items-center gap-1 rounded-lg pe-2.5 text-sm transition-colors ${dropping === path ? 'ring-2 ring-primary' : ''} ${dragged === path ? 'opacity-40' : ''} ${selected ? 'bg-text/6 font-bold' : 'hover:bg-text/6'}`}
        draggable={movable}
        onDragStart={movable ? event => { event.stopPropagation(); event.dataTransfer.setData(FOLDER_DRAG_TYPE, path); event.dataTransfer.effectAllowed = 'move'; setDragged(path); } : undefined}
        onDragEnd={endDrag}
        onDragOver={event => {
          if (takes) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; const r = event.currentTarget.getBoundingClientRect(), after = event.clientY > r.top + r.height / 2; if (gap?.path !== path || gap.after !== after) setGap({ path, after }); return; }
          if (!mine || !onFile || !event.dataTransfer.types.includes(NOTE_DRAG_TYPE)) return;
          event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setDropping(path);
        }}
        onDragLeave={() => { setDropping(null); setGap(null); }}
        onDrop={event => { event.preventDefault(); const note = event.dataTransfer.getData(NOTE_DRAG_TYPE); if (takes) move(dragged!, !!gap?.after); else if (note && mine) onFile?.(note, mine); endDrag(); }}
        style={{ paddingInlineStart: `${(depth - 1) * 16 + 2}px` }}>
        {gap?.path === path && takes && <span aria-hidden="true" data-notes-folder-gap={gap.after ? 'after' : 'before'} className={`pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-primary-text ${gap.after ? '-bottom-px' : '-top-px'}`} />}
        {expandable ? <button type="button" onClick={() => toggle(path)} aria-label={t(expanded ? 'notesFolderCollapse' : 'notesFolderExpand')} className="shrink-0 rounded p-0.5 text-muted hover:text-main">
          {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5 rtl:rotate-180" />}
        </button> : <span className="w-[18px] shrink-0" aria-hidden="true" />}
        <button type="button" data-notes-folder={path} title={movable ? t('notesFolderMoveHint') : undefined} aria-keyshortcuts={movable ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
          onKeyDown={event => { if (!movable || !event.altKey || event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return; event.preventDefault(); event.stopPropagation(); step(event.key === 'ArrowUp' ? -1 : 1); }}
          onClick={() => { onSelect(path); if (expandable && !expanded) toggle(path); }} className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-start">
          <Icon className="size-4 shrink-0 text-muted" aria-hidden="true" />
          <span dir="auto" className="min-w-0 flex-1 truncate">{folderName(path, t, lang, labels, books)}</span>
          {count > 0 && <span className="shrink-0 text-xs font-normal tabular-nums text-muted">{number(count)}</span>}
        </button>
        {mine && onEditing && <button type="button" data-notes-folder-add={mine} onClick={() => onEditing({ parent: mine })} aria-label={t('notesFolderNewInside')} title={t('notesFolderNewInside')} className="shrink-0 rounded p-0.5 text-muted opacity-0 hover:text-main focus-visible:opacity-100 group-hover:opacity-100"><FolderPlus className="size-3.5" /></button>}
      </div>;
    const name = labels.get(path) ?? '';
    const items: MenuItemProps[] = [
      ...(mine && onEditing ? [{ id: 'new', label: t('notesFolderNewInside'), onClick: () => onEditing({ parent: mine }) }, { id: 'rename', label: t('notesFolderRename'), onClick: () => onEditing({ rename: mine }) }] : []),
      ...(movable ? [{ id: 'up', label: t('notesFolderMoveUp'), shortcut: 'Alt ↑', separator: !!mine, disabled: at <= 0, onClick: () => step(-1) }, { id: 'down', label: t('notesFolderMoveDown'), shortcut: 'Alt ↓', disabled: at >= seen.length - 1, onClick: () => step(1) }] : []),
      ...(mine && onEditing ? [{ id: 'delete', label: t('notesFolderDelete'), danger: true, separator: true, onClick: () => onRemove?.(mine, name) }] : []),
    ];
    return <li key={path} role="treeitem" aria-level={depth} aria-expanded={expandable || naming ? expanded : undefined} aria-selected={selected}>
      {editing && 'rename' in editing && mine && editing.rename === mine ? <NameForm depth={depth} initial={name} action={t('save')} t={t} onDone={value => { if (value) onRename?.(mine, value); onEditing?.(null); }} />
        : items.length ? <ContextMenu tabIndex={-1} items={items}>{line}</ContextMenu> : line}
      {(naming || (path === 'my' && editing && 'parent' in editing && editing.parent === null)) && <NameForm depth={depth + 1} initial="" action={t('notesFolderCreate')} t={t} onDone={value => { if (value) { setOpen(current => new Set([...current, 'my', path])); onCreate?.(value, mine); } onEditing?.(null); }} />}
      {expandable && expanded && <ul role="group">{kids.map(kid => row(kid, depth + 1, kids))}</ul>}
    </li>;
  };
  return <nav aria-label={t('notesFoldersLabel')} data-notes-folder-tree className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
    <button type="button" data-notes-folder="" onClick={() => onSelect(null)} className={`flex h-9 w-full items-center gap-2 rounded-lg ps-[22px] pe-2.5 text-sm ${folder === null && !elsewhere ? 'bg-text/6 font-bold' : 'hover:bg-text/6'}`}>
      <FileText className="size-4 shrink-0 text-muted" aria-hidden="true" /><span className="flex-1 text-start">{t('notesFolderAll')}</span>{total > 0 && <span className="shrink-0 text-xs font-normal tabular-nums text-muted">{number(total)}</span>}
    </button>
    <ul role="tree" aria-label={t('notesFoldersLabel')}>{roots.map(root => root === 'my' && editing && 'parent' in editing && !filing?.known.length
      ? <li key="my"><NameForm depth={1} initial="" action={t('notesFolderCreate')} t={t} onDone={value => { if (value) { setOpen(current => new Set([...current, 'my'])); onCreate?.(value, null); } onEditing?.(null); }} /></li>
      : row(root, 1, roots))}</ul>
    {children}
  </nav>;
}
