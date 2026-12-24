'use client';
/**
 * KEY-338: the Notes tab's folder tree (the user's mock-up): Quran › surah, Sunnah › collection › chapter,
 * Library › book, Poetry › poem, Lectures › lecture, Other. Folders without notes are hidden unless "Show empty folders".
 */
import React, { useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight, Folder, FolderOpen, FolderPlus, GraduationCap, ListTree } from 'lucide-react';
import { ContextMenu } from '../ui/ContextMenu';
import { noteFolderOf, type NotesFiling } from '../../../shared/notes-filing';
import type { TranslationKey } from '../../translations';
import { NOTES_ROOTS, childFolders, sectionListsPath, type NotesRoot } from '../../../shared/notes-tree';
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

export function NotesFolderTree({ counts, labels, books, folder, onSelect, showEmpty, t, lang, filing, editing, onEditing, onCreate, onRename, onRemove, onFile }: {
  counts: Map<string, number>; labels: Map<string, string>; books: { id: string; title: string }[];
  folder: string | null; onSelect: (path: string | null) => void; showEmpty: boolean; t: Translate; lang: string; filing?: NotesFiling;
  /** The folder that is being named: a new one under `parent`, or one that is renamed. */
  editing?: { parent: string | null } | { rename: string } | null; onEditing?: (editing: { parent: string | null } | { rename: string } | null) => void;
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
  const toggle = (path: string) => setOpen(current => { const next = new Set(current); if (next.has(path)) next.delete(path); else next.add(path); return next; });
  // With "Show empty folders", the known sources are listed even before any note is written about them.
  const children = (path: string): string[] => {
    const found = childFolders(counts, path, filing);
    if (!showEmpty) return found;
    const known = path === 'quran' ? Array.from({ length: 114 }, (_, index) => `quran/${index + 1}`)
      : path === 'sunnah' ? SUNNAH_COLLECTION_IDS.map(id => `sunnah/${id}`)
        : path === 'library' ? books.map(book => `library/${book.id}`)
          : path === 'lectures' || path.startsWith('lectures/') ? [...labels.keys()].filter(key => key.startsWith(path + '/') && key.split('/').length === path.split('/').length + 1) : [];
    if (/^(?:my|courses)(?:\/|$)/u.test(path) || path.endsWith('/lists')) return found;
    return [...new Set([...known, ...found])].sort((a, b) => {
      if (a.endsWith('/lists') || b.endsWith('/lists')) return a.endsWith('/lists') ? -1 : 1;
      const x = Number(a.split('/').pop()), y = Number(b.split('/').pop());
      return Number.isFinite(x) && Number.isFinite(y) ? x - y : 0;
    });
  };
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');
  const row = (path: string, depth: number): React.ReactNode => {
    const count = counts.get(path) ?? 0;
    const mine = noteFolderOf(path);
    if (!count && !showEmpty && !mine && !counts.has(`${path}/lists`) && !(path === 'my' && filing?.known.length)) return null;
    const kids = depth < (/^(?:my|courses)(?:\/|$)/u.test(path) ? 9 : 3) && path !== 'other' ? children(path) : [];
    const expandable = kids.length > 0 || (showEmpty && ['quran', 'sunnah', 'library'].includes(path));
    const naming = !!editing && 'parent' in editing && mine !== null && editing.parent === mine;
    const expanded = open.has(path) || naming || (path === 'my' && !!editing && 'parent' in editing);
    const selected = folder === path;
    const Icon = sectionListsPath(path) ? ListTree : path.startsWith('library/') ? BookOpen : path.startsWith('courses/certificate-') && depth === 2 ? GraduationCap : expanded ? FolderOpen : Folder;
    const line = <div className={`group flex items-center gap-1 rounded-lg pe-2 text-sm transition-colors ${dropping === path ? 'ring-2 ring-primary' : ''} ${selected ? 'bg-amber-500/15 text-amber-800 dark:text-amber-200' : 'hover:bg-canvas'}`}
        onDragOver={mine && onFile ? event => { if (!event.dataTransfer.types.includes(NOTE_DRAG_TYPE)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setDropping(path); } : undefined}
        onDragLeave={mine ? () => setDropping(null) : undefined}
        onDrop={mine && onFile ? event => { event.preventDefault(); setDropping(null); const note = event.dataTransfer.getData(NOTE_DRAG_TYPE); if (note) onFile(note, mine); } : undefined}
        style={{ paddingInlineStart: `${(depth - 1) * 14 + 4}px` }}>
        {expandable ? <button type="button" onClick={() => toggle(path)} aria-label={t(expanded ? 'notesFolderCollapse' : 'notesFolderExpand')} className="shrink-0 rounded p-0.5 text-muted hover:text-main">
          {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5 rtl:rotate-180" />}
        </button> : <span className="w-[18px] shrink-0" aria-hidden="true" />}
        <button type="button" data-notes-folder={path} onClick={() => { onSelect(path); if (expandable && !expanded) toggle(path); }} className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-start">
          <Icon className={`size-4 shrink-0 ${selected ? 'text-amber-600' : depth === 1 ? 'text-muted' : 'text-emerald-600/80'}`} aria-hidden="true" />
          <span dir="auto" className="min-w-0 flex-1 truncate">{folderName(path, t, lang, labels, books)}</span>
          {count > 0 && <span className="shrink-0 text-xs tabular-nums text-muted">{number(count)}</span>}
        </button>
        {mine && onEditing && <button type="button" data-notes-folder-add={mine} onClick={() => onEditing({ parent: mine })} aria-label={t('notesFolderNewInside')} title={t('notesFolderNewInside')} className="shrink-0 rounded p-0.5 text-muted opacity-0 hover:text-main focus-visible:opacity-100 group-hover:opacity-100"><FolderPlus className="size-3.5" /></button>}
      </div>;
    const name = labels.get(path) ?? '';
    return <li key={path} role="treeitem" aria-level={depth} aria-expanded={expandable || naming ? expanded : undefined} aria-selected={selected}>
      {editing && 'rename' in editing && mine && editing.rename === mine ? <NameForm depth={depth} initial={name} action={t('save')} t={t} onDone={value => { if (value) onRename?.(mine, value); onEditing?.(null); }} />
        : mine && onEditing ? <ContextMenu tabIndex={-1} items={[
          { id: 'new', label: t('notesFolderNewInside'), onClick: () => onEditing({ parent: mine }) },
          { id: 'rename', label: t('notesFolderRename'), onClick: () => onEditing({ rename: mine }) },
          { id: 'delete', label: t('notesFolderDelete'), danger: true, onClick: () => onRemove?.(mine, name) },
        ]}>{line}</ContextMenu> : line}
      {(naming || (path === 'my' && editing && 'parent' in editing && editing.parent === null)) && <NameForm depth={depth + 1} initial="" action={t('notesFolderCreate')} t={t} onDone={value => { if (value) { setOpen(current => new Set([...current, 'my', path])); onCreate?.(value, mine); } onEditing?.(null); }} />}
      {expandable && expanded && <ul role="group">{kids.map(kid => row(kid, depth + 1))}</ul>}
    </li>;
  };
  return <nav aria-label={t('notesFoldersLabel')} data-notes-folder-tree className="min-h-0 flex-1 overflow-y-auto p-2">
    <button type="button" data-notes-folder="" onClick={() => onSelect(null)} className={`mb-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${folder === null ? 'bg-amber-500/15 text-amber-800 dark:text-amber-200' : 'hover:bg-canvas'}`}>
      <FolderOpen className="size-4 shrink-0 text-muted" aria-hidden="true" /><span className="flex-1 text-start">{t('notesFolderAll')}</span>
    </button>
    <ul role="tree" aria-label={t('notesFoldersLabel')}>{NOTES_ROOTS.map(root => root === 'my' && editing && 'parent' in editing && !filing?.known.length
      ? <li key="my"><NameForm depth={1} initial="" action={t('notesFolderCreate')} t={t} onDone={value => { if (value) { setOpen(current => new Set([...current, 'my'])); onCreate?.(value, null); } onEditing?.(null); }} /></li>
      : row(root, 1))}</ul>
  </nav>;
}
