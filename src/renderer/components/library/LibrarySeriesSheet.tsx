'use client';

import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CircleCheck, FileUp, GripVertical, ListOrdered, MoreHorizontal, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useWorkspace, useThemeLanguage } from '../context/WorkspaceContext';
import { useToast } from '../ui/Toast';
import { Sheet } from '../ui/Sheet';
import { ContextMenu } from '../ui/ContextMenu';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { countedItems } from '../add-material/words';
import type { BookItem } from '../../../shared/types/work';
import type { LibrarySeries, LibrarySeriesEntry } from '../../../shared/library-series';
import { byPart, missingParts, otherParts, partNumber, titlePart } from '../../../shared/series-parts';
import { formatLocalizedNumber, normalizeSearchText, matchesSearchQuery } from './library-filter-model';
import { LibraryBookCover } from './LibraryBookCover';
import { librarySeries } from '../../libs/library-series';

const button = 'inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs leading-relaxed hover:bg-canvas disabled:opacity-40';
const icon = 'rounded-lg p-1.5 text-text-muted hover:bg-canvas hover:text-text disabled:opacity-30';
const field = 'min-w-0 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-sm leading-relaxed';
const DRAG = 'application/x-baglib-series-part';
const RESULTS = 30;
/** From this many items on, a series has a search of its own. */
const LONG = 12;

/** One series: its parts in order, what is missing, and everything that changes it (KEY-529). */
export function LibrarySeriesSheet({ entry, playlist = false, isFinished, itemMenu, query: asked = '', series, books, listControls, startAdding = false, onClose, onOpenBook, onStored, onRemoved, onLookAgain }: {
  entry: LibrarySeriesEntry;
  /** It came from a playlist, which can be looked at again for new videos. */
  playlist?: boolean;
  isFinished: (book: BookItem) => boolean;
  /** The menu of one item, the same as on its card. */
  itemMenu: (book: BookItem) => MenuItemProps[];
  /** What the library was searched for when the series was opened. */
  query?: string;
  onLookAgain: () => void;
  series: LibrarySeries[];
  books: BookItem[];
  listControls: React.ReactNode;
  startAdding?: boolean;
  onClose: () => void;
  onOpenBook: (book: BookItem) => void;
  /** A series that was only in the books' details has been stored, so that it can be changed. */
  onStored: (id: string) => void;
  onRemoved: () => void;
}) {
  const { t, lang, refreshBooks } = useWorkspace();
  const { showToast } = useToast();
  const [name, setName] = useState<string | null>(null);
  const [adding, setAdding] = useState(startAdding || !entry.items.length);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const number = (value: number) => formatLocalizedNumber(value, lang);
  const ids = entry.items.map(item => item.id);
  const missing = useMemo(() => missingParts(entry.items), [entry.items]);
  const within = (text: string) => entry.items.filter(item => matchesSearchQuery([item.title, item.author].filter(Boolean).join(' '), text));
  // Opened from a search, a series shows what was found in it, unless that is its name and so all of it.
  const [inside, setInside] = useState(() => { const hits = asked.trim() ? within(asked).length : 0; return hits > 0 && hits < entry.items.length ? asked : ''; });
  const looking = !!inside.trim(), shown = looking ? within(inside) : entry.items;
  const finished = entry.items.filter(isFinished).length;
  const nameOf = useMemo(() => new Map(series.flatMap(item => item.workIds.map(id => [id, item.name] as const))), [series]);
  const suggested = useMemo(() => {
    const own = new Set(entry.items.map(item => item.id));
    // An empty series named after the work finds its parts by that name.
    const seeds = entry.items.length ? entry.items : ['wt-book', 'wt-lecture'].map(workTypeId => ({ id: '', title: entry.title, workTypeId }) as BookItem);
    const found = new Map<string, BookItem>();
    for (const seed of seeds) for (const other of otherParts(seed, books)) if (!own.has(other.id) && !nameOf.has(other.id)) found.set(other.id, other);
    return [...found.values()].sort(byPart);
  }, [entry, books, nameOf]);
  const results = useMemo(() => {
    const own = new Set(entry.items.map(item => item.id));
    if (!normalizeSearchText(query)) return [];
    return books.filter(book => !book.deletedAt && !own.has(book.id) && matchesSearchQuery([book.title, book.author].filter(Boolean).join(' '), query)).slice(0, RESULTS);
  }, [query, books, entry.items]);

  const run = async (work: (id: string) => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    try {
      const id = entry.seriesId ?? (await librarySeries.create(entry.title, ids)).id;
      await work(id);
      if (!entry.seriesId) onStored(id);
      return true;
    } catch { showToast({ message: t('feedbackActionFailed'), type: 'danger' }); return false; }
    finally { setBusy(false); }
  };
  const add = (workIds: string[]) => run(id => librarySeries.add(id, workIds));
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= ids.length) return;
    const next = [...ids]; next.splice(to, 0, ...next.splice(from, 1));
    void run(id => librarySeries.reorder(id, next));
  };
  const take = async (book: BookItem) => {
    if (!await run(id => librarySeries.take(id, book.id))) return;
    const id = entry.seriesId;
    showToast({ message: t('seriesTaken', { title: book.title }), duration: 8000, ...(id ? { action: { label: t('undo'), onClick: () => void run(async () => { await librarySeries.add(id, [book.id]); await librarySeries.reorder(id, ids); }) } } : {}) });
  };
  const importFiles = async () => {
    const paths = await window.electronAPI.openFilesDialog().catch(() => [] as string[]);
    if (!paths?.length) return;
    setBusy(true);
    const found: string[] = []; let failed = 0;
    for (const filePath of paths) {
      try {
        const result = await window.electronAPI.importDigitalFile({ filePath, duplicateAction: 'skip', skipExactDuplicatesOnly: true });
        if (result.success && result.workId) found.push(result.workId); else failed++;
      } catch { failed++; }
    }
    await refreshBooks();
    setBusy(false);
    const all = await window.electronAPI.getAllBooks().catch(() => []) as BookItem[];
    const order = new Map(all.map(book => [book.id, book]));
    const next = [...new Set(found)].filter(id => !ids.includes(id)).sort((a, b) => order.has(a) && order.has(b) ? byPart(order.get(a)!, order.get(b)!) : 0);
    if (next.length) await add(next);
    if (failed) showToast({ message: t('seriesImportFailed', { count: number(failed) }), type: 'danger' });
  };
  const rename = () => { const value = name?.trim(); setName(null); if (value && value !== entry.title) void run(id => librarySeries.rename(id, value)); };
  const inOrder = ids.join() === [...entry.items].sort(byPart).map(item => item.id).join();
  const searchForMissing = () => { setAdding(true); setQuery(entry.items.map(item => titlePart(item.title)?.base).find(Boolean) ?? entry.title); };

  return <Sheet open onClose={onClose} title={<bdi>{entry.title}</bdi>}>
    <div className="space-y-4" data-series-sheet={entry.id}>
      {entry.items.length > 0 && <p data-series-summary className="flex flex-wrap gap-x-3 text-xs leading-relaxed text-text-muted"><span>{t(playlist ? 'seriesPlaylist' : 'seriesWord')} · {countedItems(t, lang, entry.items)}</span>{finished > 0 && <span>{t('seriesFinishedCount', { count: number(finished) })}</span>}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        {listControls}
        <button type="button" data-series-rename className={button} disabled={busy} onClick={() => setName(entry.title)}><Pencil className="size-3.5" />{t('lectureSeriesRename')}</button>
        <button type="button" data-series-add-toggle aria-expanded={adding} className={button} onClick={() => setAdding(value => !value)}><Plus className="size-3.5" />{t('seriesAddParts')}</button>
        {playlist && <button type="button" data-series-refresh className={button} onClick={onLookAgain}><RefreshCw className="size-3.5" />{t('lectureOnlineRefresh')}</button>}
        {!inOrder && !playlist && <button type="button" data-series-sort className={button} disabled={busy} onClick={() => void run(id => librarySeries.reorder(id, [...entry.items].sort(byPart).map(item => item.id)))}><ListOrdered className="size-3.5" />{t('seriesSortParts')}</button>}
        {entry.seriesId && <button type="button" data-series-remove className={button + ' text-danger'} disabled={busy} onClick={onRemoved}><Trash2 className="size-3.5" />{t('seriesDelete')}</button>}
      </div>
      {name !== null && <form className="flex gap-1.5" onSubmit={event => { event.preventDefault(); rename(); }}>
        <input data-series-sheet-name autoFocus dir="auto" maxLength={200} value={name} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setName(null); } }} aria-label={t('lectureSeriesName')} className={field + ' flex-1'} />
        <button type="submit" disabled={!name.trim()} className={button}>{t('save')}</button>
      </form>}

      {adding && <section data-series-add className="space-y-3 rounded-xl border border-border p-3">
        {suggested.length > 0 && <div className="space-y-2" data-series-suggested>
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-xs font-bold">{t('seriesSuggested')}</h3><button type="button" data-series-suggested-all className={button} disabled={busy} onClick={() => void add(suggested.map(item => item.id))}>{t('seriesAddAll')}</button></div>
          <ul className="space-y-1">{suggested.map(book => <Candidate key={book.id} book={book} busy={busy} add={add} />)}</ul>
        </div>}
        <div className="flex gap-1.5">
          <input data-series-search dir="auto" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('seriesSearch')} aria-label={t('seriesSearch')} className={field + ' flex-1'} />
          <button type="button" data-series-import className={button} disabled={busy} onClick={() => void importFiles()}><FileUp className="size-3.5" />{t('seriesImport')}</button>
        </div>
        {query.trim() && <ul className="max-h-64 space-y-1 overflow-y-auto" data-series-results>
          {results.map(book => <Candidate key={book.id} book={book} from={nameOf.get(book.id)} busy={busy} add={add} />)}
          {!results.length && <li className="text-xs text-text-muted">{t('seriesNoResults')}</li>}
        </ul>}
      </section>}

      {(entry.items.length > LONG || looking) && <div className="flex flex-wrap items-center gap-2">
        <input data-series-inside dir="auto" type="search" value={inside} onChange={event => setInside(event.target.value)} placeholder={t('seriesInside')} aria-label={t('seriesInside')} className={field + ' flex-1'} />
        {looking && <><span data-series-inside-count className="text-xs text-text-muted" aria-live="polite">{t('seriesFoundCount', { count: number(shown.length), total: number(entry.items.length) })}</span><button type="button" data-series-inside-all className={button} onClick={() => setInside('')}>{t('seriesShowAll')}</button></>}
      </div>}
      {looking && !shown.length && <p className="text-sm leading-relaxed text-text-muted">{t('seriesInsideNone')}</p>}

      {entry.items.length ? <ol className="space-y-2" data-library-series-items>
        {shown.map(book => {
          const part = partNumber(book), index = ids.indexOf(book.id);
          return <ContextMenu as="li" key={book.id} onOpenMenu={() => itemMenu(book)} draggable={!busy && !looking} data-series-row={book.id}
            onDragStart={event => { event.dataTransfer.setData(DRAG, book.id); event.dataTransfer.effectAllowed = 'move'; }}
            onDragOver={event => { if (event.dataTransfer.types.includes(DRAG)) { event.preventDefault(); event.stopPropagation(); setOver(book.id); } }}
            onDragLeave={() => setOver(current => current === book.id ? null : current)}
            onDrop={event => { if (!event.dataTransfer.types.includes(DRAG)) return; event.preventDefault(); event.stopPropagation(); setOver(null); const from = ids.indexOf(event.dataTransfer.getData(DRAG)); if (from >= 0) move(from, index); }}
            className={'flex items-center gap-1 rounded-xl border p-2 ' + (over === book.id ? 'border-primary' : 'border-border')}>
            {!looking && <GripVertical className="size-4 shrink-0 cursor-grab text-text-muted" aria-hidden="true" />}
            <button type="button" data-series-item={book.id} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1 text-start leading-relaxed hover:bg-primary/10" onClick={() => onOpenBook(book)}>
              <span className="w-10 shrink-0"><LibraryBookCover url={book.coverImage} title={book.title} thumb="small" /></span>
              <span className="min-w-0"><bdi className="block break-words text-sm">{book.title}</bdi>{part !== undefined && <span data-series-part className="text-xs text-text-muted">{t('seriesPart', { value: number(part) })}</span>}</span>
              {isFinished(book) && <CircleCheck data-series-item-finished className="ms-auto size-4 shrink-0 text-primary-text" role="img" aria-label={t('materialFinished')} />}
            </button>
            <span className="flex shrink-0 flex-col sm:flex-row">
              {!looking && <>
              <button type="button" data-series-up className={icon} disabled={busy || index === 0} title={t('lectureSeriesUp')} aria-label={t('lectureSeriesUp') + ' · ' + book.title} onClick={() => move(index, index - 1)}><ArrowUp className="size-4" /></button>
              <button type="button" data-series-down className={icon} disabled={busy || index === ids.length - 1} title={t('lectureSeriesDown')} aria-label={t('lectureSeriesDown') + ' · ' + book.title} onClick={() => move(index, index + 1)}><ArrowDown className="size-4" /></button>
              </>}
              <button type="button" data-series-take className={icon} disabled={busy} title={t('seriesTake')} aria-label={t('seriesTake') + ' · ' + book.title} onClick={() => void take(book)}><X className="size-4" /></button>
              <RowMenu title={book.title} items={() => itemMenu(book)} />
            </span>
          </ContextMenu>;
        })}
      </ol> : <p data-series-sheet-empty className="text-sm leading-relaxed text-text-muted">{t('seriesEmptyHint')}</p>}

      <section className="space-y-2 border-t border-border pt-3">
        {missing.length > 0 && <div data-series-missing className="space-y-1.5">
          <h3 className="text-xs font-bold">{t('seriesMissing')}</h3>
          <div className="flex flex-wrap gap-1.5">{missing.slice(0, 60).map(part => <button key={part} type="button" data-series-missing-part={part} title={t('seriesMissingAdd')} className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-1 text-xs text-text-muted hover:text-text" onClick={searchForMissing}><Plus className="size-3" />{t('seriesPart', { value: number(part) })}</button>)}</div>
        </div>}
        <p className="text-xs leading-relaxed text-text-muted">{t('seriesHint')}</p>
      </section>
    </div>
  </Sheet>;
}

function Candidate({ book, from, busy, add }: { book: BookItem; from?: string; busy: boolean; add: (ids: string[]) => Promise<boolean> }) {
  const { t } = useThemeLanguage();
  return <li><button type="button" data-series-candidate={book.id} disabled={busy} onClick={() => void add([book.id])} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm leading-relaxed hover:bg-primary/10 disabled:opacity-50">
    <Plus className="size-4 shrink-0 text-primary-text" aria-hidden="true" />
    <span className="min-w-0"><bdi className="block break-words">{book.title}</bdi><span className="block truncate text-xs text-text-muted">{from ? t('seriesMovesFrom', { name: from }) : <bdi>{book.author}</bdi>}</span></span>
  </button></li>;
}

function RowMenu({ title, items }: { title: string; items: () => MenuItemProps[] }) {
  const { t } = useThemeLanguage();
  const [opened, setOpened] = useState<MenuItemProps[]>([]);
  return <Menu portal align="end" items={opened} trigger={properties => <button {...properties} type="button" data-series-item-menu className={icon} title={t('ribbonMoreActions')} aria-label={t('ribbonMoreActions') + ' · ' + title} onClick={() => { setOpened(items()); properties.onClick(); }}><MoreHorizontal className="size-4" /></button>} />;
}
