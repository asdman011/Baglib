'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, BookmarkPlus, LibraryBig, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { useToast } from '../ui/Toast';
import { ContextMenu } from '../ui/ContextMenu';
import { LIBRARY_SHELVES_SETTING, MAX_SHELVES, cleanShelfFilters, hasFilters, moveShelf, readShelves, sameFilters, saveShelf, type LibraryShelf, type ShelfFilters } from '../../../shared/library-shelves';
import { filterAndSortBooks, formatLocalizedNumber, type LibrarySortState } from './library-filter-model';
import type { BookItem } from '../../../shared/types/work';

const ico = 'size-4';

/** The saved shelves over the library's books, with how many each holds now (KEY-517). */
export function LibraryShelves({ books, filters, sort, onApply, onClear }: {
  books: BookItem[];
  filters: ShelfFilters;
  sort: LibrarySortState;
  onApply: (shelf: LibraryShelf) => void;
  onClear: () => void;
}) {
  const { t, lang, dir } = useThemeLanguage();
  const { showToast } = useToast();
  const [shelves, setShelves] = useState<LibraryShelf[]>([]);
  const [naming, setNaming] = useState<{ id: string | null; name: string } | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => void window.electronAPI?.settings?.get(LIBRARY_SHELVES_SETTING).then((value: unknown) => { if (alive) setShelves(readShelves(value)); }, () => {});
    const timer = setTimeout(load, 0);
    // Another tab of the library may have changed them.
    window.addEventListener('baglib:shelves-changed', load);
    return () => { alive = false; clearTimeout(timer); window.removeEventListener('baglib:shelves-changed', load); };
  }, []);
  const counts = useMemo(() => new Map(shelves.map(shelf => [shelf.id, filterAndSortBooks(books, shelf.filters, { field: 'newest', direction: 'desc' }).length])), [shelves, books]);
  const write = async (next: LibraryShelf[]) => {
    const before = shelves;
    setShelves(next);
    try {
      await window.electronAPI.settings.set(LIBRARY_SHELVES_SETTING, next);
      window.dispatchEvent(new Event('baglib:shelves-changed'));
    } catch { setShelves(before); showToast({ message: t('feedbackActionFailed'), type: 'danger' }); }
  };
  const narrowed = hasFilters(filters);
  const open = shelves.find(shelf => sameFilters(shelf.filters, filters));
  const submit = () => {
    const name = naming?.name.replace(/\s+/gu, ' ').trim();
    if (!naming || !name) return;
    const own = shelves.find(shelf => shelf.id === naming.id);
    void write(saveShelf(shelves, own ? { ...own, name } : { id: crypto.randomUUID(), name, filters: cleanShelfFilters(filters), sort }));
    setNaming(null);
  };
  const remove = (shelf: LibraryShelf) => {
    const before = shelves;
    void write(shelves.filter(item => item.id !== shelf.id));
    showToast({ message: t('shelfRemoved', { name: shelf.name }), duration: 8000, action: { label: t('undo'), onClick: () => void write(before) } });
  };
  if (!shelves.length && !narrowed) return null;
  const [Before, After] = dir === 'rtl' ? [ArrowRight, ArrowLeft] : [ArrowLeft, ArrowRight];
  return <div data-library-shelves role="group" aria-label={t('shelvesTitle')} className="flex flex-wrap items-center gap-1.5">
    {shelves.length > 0 && <LibraryBig className="size-4 shrink-0 text-text-muted" aria-hidden="true" />}
    {shelves.map((shelf, index) => <ContextMenu as="span" key={shelf.id} className="inline-flex" items={[
      { id: 'shelf-rename', label: t('shelfRename'), icon: <Pencil className={ico} />, onClick: () => setNaming({ id: shelf.id, name: shelf.name }) },
      { id: 'shelf-update', label: t('shelfUpdate'), icon: <RefreshCw className={ico} />, disabled: !narrowed || shelf === open, onClick: () => write(saveShelf(shelves, { ...shelf, filters: cleanShelfFilters(filters), sort })) },
      { id: 'shelf-before', label: t('shelfMoveBefore'), icon: <Before className={ico} />, disabled: index === 0, onClick: () => write(moveShelf(shelves, shelf.id, -1)) },
      { id: 'shelf-after', label: t('shelfMoveAfter'), icon: <After className={ico} />, disabled: index === shelves.length - 1, onClick: () => write(moveShelf(shelves, shelf.id, 1)) },
      { id: 'shelf-remove', label: t('shelfRemove'), icon: <Trash2 className={ico} />, danger: true, onClick: () => remove(shelf) },
    ]}>
      <button type="button" data-library-shelf={shelf.id} aria-pressed={shelf === open} title={shelf.name} onClick={() => shelf === open ? onClear() : onApply(shelf)}
        className={`inline-flex max-w-[16rem] items-center gap-1.5 rounded-full border px-3 py-1 text-xs leading-relaxed ${shelf === open ? 'border-primary bg-primary/10 text-primary-text' : 'border-border hover:bg-canvas'}`}>
        <span dir="auto" className="truncate">{shelf.name}</span><span data-shelf-count className="tabular-nums text-text-muted">{formatLocalizedNumber(counts.get(shelf.id) ?? 0, lang)}</span>
      </button>
    </ContextMenu>)}
    {naming ? <form data-shelf-form className="inline-flex items-center gap-1" onSubmit={event => { event.preventDefault(); submit(); }}>
      <input autoFocus dir="auto" maxLength={80} value={naming.name} onChange={event => setNaming({ ...naming, name: event.target.value })} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setNaming(null); } }} placeholder={t('shelfName')} aria-label={t('shelfName')} className="w-44 rounded-lg border border-border bg-canvas px-2 py-1 text-xs" />
      <button type="submit" disabled={!naming.name.trim()} className="rounded-lg bg-primary px-2.5 py-1 text-xs text-white disabled:opacity-50">{t('save')}</button>
      <button type="button" onClick={() => setNaming(null)} className="rounded-lg px-2 py-1 text-xs text-text-muted hover:bg-canvas">{t('cancel')}</button>
    </form> : narrowed && !open && shelves.length < MAX_SHELVES && <button type="button" data-shelf-save onClick={() => setNaming({ id: null, name: '' })} className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-3 py-1 text-xs leading-relaxed text-text-muted hover:text-text"><BookmarkPlus className="size-3.5" />{t('shelfSave')}</button>}
  </div>;
}
