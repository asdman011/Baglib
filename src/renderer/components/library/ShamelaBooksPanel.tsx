'use client';
import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { BookCheck, Check, Download, ExternalLink, FileSpreadsheet, Library, Loader2, Search, X } from 'lucide-react';
import { shamelaPage, type ShamelaBook, type ShamelaCatalogue, type ShamelaDownloadResult, type ShamelaError, type ShamelaOnDisk, type ShamelaStatus } from '../../../shared/shamela-books';
import { normalizeArabicText } from '../../../shared/utils/text-normalizer';
import type { TranslationKey } from '../../translations';
import { formatLibraryNumber } from '../../utils/book-count';
import { useWorkspace } from '../context/WorkspaceContext';

const STEP = 60;
/** Above this, a book is large enough to say so before it is taken. */
const LARGE = 30 * 1024 * 1024;
const ERRORS: Record<ShamelaError, TranslationKey> = {
  'not-found': 'shamelaErrorNotFound', busy: 'shamelaErrorBusy', cancelled: 'shamelaErrorCancelled', offline: 'shamelaErrorOffline',
  'rate-limited': 'shamelaErrorLimited', changed: 'shamelaErrorChanged', unreadable: 'shamelaErrorUnreadable', disk: 'shamelaErrorDisk', incomplete: 'shamelaErrorIncomplete', failed: 'shamelaErrorUnreadable',
};
type Order = 'match' | 'title' | 'death' | 'pages';

let cached: Promise<ShamelaCatalogue | null> | null = null;
const loadCatalogue = () => (cached ??= window.electronAPI.shamela.catalogue().then(value => { if (!value) cached = null; return value; }, () => { cached = null; return null; }));

interface Props {
  onDownloaded: (book: ShamelaBook, section: string, result: ShamelaDownloadResult) => void;
  onMessage: (message: string, isError: boolean, path?: string) => void;
}

/** KEY-495: every book of Shamela, each taken from the public dataset as an EPUB. */
export function ShamelaBooksPanel({ onDownloaded, onMessage }: Props) {
  const { lang, dir, t, books: library } = useWorkspace();
  const [catalogue, setCatalogue] = useState<ShamelaCatalogue | null | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState(-1);
  const [order, setOrder] = useState<Order>('match');
  const [available, setAvailable] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  const [disk, setDisk] = useState<ShamelaOnDisk>({ books: [], program: false });
  const [limit, setLimit] = useState(STEP);
  const [active, setActive] = useState<Record<number, ShamelaStatus>>({});
  const wanted = useDeferredValue(query);

  useEffect(() => { let here = true; void loadCatalogue().then(value => { if (here) setCatalogue(value); }); return () => { here = false; }; }, []);
  // A book downloaded in Shamela meanwhile is there when the user comes back.
  useEffect(() => {
    let here = true;
    const look = () => { void window.electronAPI.shamela.onDisk().then(value => { if (here) setDisk(value); }, () => undefined); };
    look();
    window.addEventListener('focus', look);
    return () => { here = false; window.removeEventListener('focus', look); };
  }, []);
  useEffect(() => window.electronAPI.shamela.onStatus(status => setActive(now => now[status.id] ? { ...now, [status.id]: status } : now)), []);

  const mine = useMemo(() => new Set(disk.books), [disk]);
  const indexed = useMemo(() => (catalogue?.books ?? []).map(book => {
    const title = normalizeArabicText(book.title);
    return { book, title, text: `${title} ${normalizeArabicText(book.printed ?? '')} ${normalizeArabicText(book.author)} ${book.id}` };
  }), [catalogue]);
  const shown = useMemo(() => {
    const phrase = normalizeArabicText(wanted).replace(/[٠-٩]/gu, digit => String(digit.charCodeAt(0) - 0x660)).trim();
    const words = phrase.split(/\s+/u).filter(Boolean);
    const found = indexed.filter(entry => (section < 0 || entry.book.section === section) && (!available || entry.book.pages > 0 || mine.has(entry.book.id)) && (!onlyMine || mine.has(entry.book.id)) && words.every(word => entry.text.includes(word)));
    const rank = (entry: typeof found[number]) => String(entry.book.id) === phrase ? 0 : entry.title === phrase ? 1 : entry.title.startsWith(phrase) ? 2 : words.every(word => entry.title.includes(word)) ? 3 : 4;
    const byTitle = new Intl.Collator('ar').compare;
    if (order === 'title') found.sort((a, b) => byTitle(a.title, b.title));
    else if (order === 'death') found.sort((a, b) => (a.book.death || 9999) - (b.book.death || 9999) || byTitle(a.title, b.title));
    else if (order === 'pages') found.sort((a, b) => b.book.pages - a.book.pages);
    else if (phrase) { const ranks = new Map(found.map(entry => [entry, rank(entry)])); found.sort((a, b) => ranks.get(a)! - ranks.get(b)! || a.title.length - b.title.length); }
    return found.map(entry => entry.book);
  }, [indexed, wanted, section, available, onlyMine, mine, order]);
  const owned = useMemo(() => new Set(library.map(book => book.sourceUrl).filter(Boolean)), [library]);

  const number = (value: number) => formatLibraryNumber(value, lang);
  const size = (bytes: number) => bytes >= 1024 * 1024 ? t('shamelaMegabytes', { count: number(Math.round(bytes / 104857.6) / 10) }) : t('shamelaKilobytes', { count: number(Math.max(1, Math.round(bytes / 1024))) });

  const take = async (book: ShamelaBook) => {
    setActive(now => ({ ...now, [book.id]: { id: book.id, phase: mine.has(book.id) ? 'shamela' : 'reading', received: 0, total: book.bytes } }));
    let result: ShamelaDownloadResult;
    try { result = await window.electronAPI.shamela.download(book.id); } catch { result = { success: false, error: 'failed' }; }
    setActive(now => { const next = { ...now }; delete next[book.id]; return next; });
    if (result.success && result.filePath) onDownloaded(book, catalogue?.sections[book.section] ?? '', result);
    else onMessage(t(ERRORS[result.error ?? 'failed'], { title: book.title }), result.error !== 'cancelled');
  };
  const exportTable = async () => {
    const answer = await window.electronAPI.shamela.exportTable();
    if (answer.saved) onMessage(t('shamelaTableSaved'), false, answer.filePath);
    else if (answer.error) onMessage(t('shamelaTableFailed'), true);
  };

  if (catalogue === undefined) return <p className="flex items-center justify-center gap-2 p-8 text-sm text-muted" role="status"><Loader2 className="size-4 animate-spin" aria-hidden="true" />{t('shamelaLoading')}</p>;
  if (catalogue === null) return <p className="p-8 text-center text-sm text-muted" role="alert">{t('shamelaUnavailable')}</p>;
  const field = 'rounded-xl border border-subtle bg-canvas px-3 py-2 text-xs text-main outline-none focus:border-pale-sky-500';
  return <div className="space-y-3" dir={dir} data-shamela-panel>
    <p className="text-xs leading-relaxed text-muted">{t('shamelaIntro', { count: number(catalogue.books.length), text: number(catalogue.books.filter(book => book.pages > 0).length) })}</p>
    <div className="flex items-center gap-2 rounded-2xl border border-subtle bg-canvas p-3">
      <Search className="size-4 shrink-0 text-pale-sky-500" aria-hidden="true" />
      <input type="search" dir="auto" value={query} onChange={event => { setQuery(event.target.value); setLimit(STEP); }} maxLength={200} placeholder={t('shamelaSearch')} aria-label={t('shamelaSearch')} data-shamela-search className="min-w-0 flex-1 bg-transparent text-sm text-main outline-none placeholder:text-muted" />
    </div>
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-subtle bg-canvas p-2.5 text-xs leading-relaxed text-muted" data-shamela-exact={disk.books.length}>
      <p className="min-w-0 flex-1 basis-64">{disk.books.length ? t('shamelaExactHint') : t('shamelaExactNone')}</p>
      {disk.program && <button type="button" onClick={() => void window.electronAPI.shamela.openProgram()} data-shamela-open className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-subtle bg-surface px-3 py-2 font-bold text-main hover:bg-canvas"><Library className="size-3.5" aria-hidden="true" />{t('shamelaOpenProgram')}</button>}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <select value={section} onChange={event => { setSection(Number(event.target.value)); setLimit(STEP); }} aria-label={t('shamelaSection')} data-shamela-section className={`${field} max-w-full`}>
        <option value={-1}>{t('shamelaAllSections')}</option>
        {catalogue.sections.map((name, index) => <option key={name} value={index}>{name}</option>)}
      </select>
      <select value={order} onChange={event => setOrder(event.target.value as Order)} aria-label={t('shamelaOrder')} data-shamela-order className={field}>
        <option value="match">{t('shamelaOrderMatch')}</option>
        <option value="title">{t('shamelaOrderTitle')}</option>
        <option value="death">{t('shamelaOrderDeath')}</option>
        <option value="pages">{t('shamelaOrderPages')}</option>
      </select>
      <label className="flex cursor-pointer items-center gap-1.5 text-xs text-main"><input type="checkbox" checked={available} onChange={event => { setAvailable(event.target.checked); setLimit(STEP); }} data-shamela-available />{t('shamelaOnlyAvailable')}</label>
      {disk.books.length > 0 && <label className="flex cursor-pointer items-center gap-1.5 text-xs text-main"><input type="checkbox" checked={onlyMine} onChange={event => { setOnlyMine(event.target.checked); setLimit(STEP); }} data-shamela-mine />{t('shamelaOnlyMine', { count: number(disk.books.length) })}</label>}
      <button type="button" onClick={() => void exportTable()} data-shamela-export className="ms-auto inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-subtle bg-surface px-3 py-2 text-xs font-bold text-main hover:bg-canvas"><FileSpreadsheet className="size-3.5" aria-hidden="true" />{t('shamelaExport')}</button>
    </div>
    <p className="text-xs text-muted" role="status" data-shamela-count={shown.length}>{t('shamelaFound', { count: number(shown.length) })}</p>
    {shown.length > 0 && <div className="overflow-hidden rounded-2xl border border-subtle"><table className="w-full table-fixed text-start text-xs">
      <thead className="bg-canvas text-muted"><tr>
        <th scope="col" className="p-2.5 text-start font-bold">{t('shamelaColumnBook')}</th>
        <th scope="col" className="hidden w-40 p-2.5 text-start font-bold md:table-cell">{t('shamelaSection')}</th>
        <th scope="col" className="hidden w-28 p-2.5 text-start font-bold sm:table-cell">{t('shamelaColumnSize')}</th>
        <th scope="col" className="w-32 p-2.5 text-start font-bold">{t('shamelaColumnTake')}</th>
      </tr></thead>
      <tbody>{shown.slice(0, limit).map(book => {
        const status = active[book.id];
        const percent = status ? Math.min(100, Math.round(100 * status.received / Math.max(1, status.total))) : 0;
        const amount = book.pages ? `${t('shamelaPages', { count: number(book.pages) })}${book.volumes > 1 ? ` · ${t('shamelaVolumes', { count: number(book.volumes) })}` : ''}` : '';
        return <tr key={book.id} data-shamela-book={book.id} className="border-t border-subtle align-top">
          <td className="p-2.5"><p dir="auto" className="break-words text-sm font-bold leading-relaxed text-main">{book.title}</p>
            {book.printed && !book.title.startsWith(book.printed) && <p dir="auto" className="break-words leading-relaxed text-muted">{book.printed}</p>}
            <p dir="auto" className="break-words leading-relaxed text-muted">{book.author || t('unknownAuthor')}{book.death > 0 && ` (${t('shamelaDied', { year: number(book.death) })})`}</p>
            {amount && <p className="leading-relaxed text-muted sm:hidden">{amount}</p>}</td>
          <td dir="auto" className="hidden break-words p-2.5 leading-relaxed text-muted md:table-cell">{catalogue.sections[book.section] ?? ''}</td>
          <td className="hidden p-2.5 leading-relaxed text-muted sm:table-cell">{amount}{book.pages > 0 && !mine.has(book.id) && <span className={`block ${book.bytes > LARGE ? 'font-bold text-amber-600 dark:text-amber-400' : ''}`}>{size(book.bytes)}</span>}</td>
          <td className="p-2.5"><div className="flex flex-wrap items-center gap-1.5">
            {status ? <div className="w-full space-y-1" data-shamela-progress={status.phase}>
              <div className="h-1.5 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={book.title}><div className="h-full bg-pale-sky-500" style={{ width: `${percent}%` }} /></div>
              <div className="flex items-center justify-between gap-1 text-[11px] text-muted"><span>{status.phase === 'making' ? t('shamelaMaking') : status.phase === 'shamela' ? t('shamelaReadingOwn') : size(status.received)}</span>
                {status.phase !== 'making' && <button type="button" onClick={() => void window.electronAPI.shamela.cancel(book.id)} aria-label={t('shamelaCancel', { title: book.title })} title={t('shamelaCancel', { title: book.title })} className="cursor-pointer rounded p-1 hover:text-main"><X className="size-3.5" aria-hidden="true" /></button>}</div>
            </div> : book.pages > 0 || mine.has(book.id) ? <button type="button" onClick={() => void take(book)} data-shamela-take={book.id} aria-label={t('shamelaTake', { title: book.title })} title={t('shamelaTake', { title: book.title })} className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-primary px-2.5 py-2 font-bold text-primary-contrast"><Download className="size-3.5" aria-hidden="true" />{t('shamelaEpub')}</button>
              : <span className="text-[11px] leading-relaxed text-muted">{t('shamelaNoText')}</span>}
            <button type="button" onClick={() => void window.electronAPI.openExternal(shamelaPage(book.id))} aria-label={t('shamelaOpenPage', { title: book.title })} title={t('shamelaOpenPage', { title: book.title })} className="cursor-pointer rounded-xl border border-subtle bg-surface p-2 text-muted hover:text-main"><ExternalLink className="size-3.5 rtl:-scale-x-100" aria-hidden="true" /></button>
            {mine.has(book.id) ? <span className="inline-flex items-center gap-1 text-[11px] leading-relaxed text-pale-sky-700 dark:text-pale-sky-300" data-shamela-exact-book={book.id}><BookCheck className="size-3 shrink-0" aria-hidden="true" />{t('shamelaExact')}</span>
              : book.pages > 0 && <span className="text-[11px] leading-relaxed text-muted" data-shamela-flat-book={book.id}>{t('shamelaFlat')}</span>}
            {owned.has(shamelaPage(book.id)) && <span className="inline-flex items-center gap-1 text-[11px] text-evergreen-600 dark:text-evergreen-400" data-shamela-owned={book.id}><Check className="size-3" aria-hidden="true" />{t('shamelaOwned')}</span>}
          </div></td>
        </tr>;
      })}</tbody></table></div>}
    {shown.length > limit && <button type="button" onClick={() => setLimit(now => now + STEP)} data-shamela-more className="w-full cursor-pointer rounded-xl border border-subtle bg-surface p-2.5 text-xs font-bold text-main hover:bg-canvas">{t('shamelaMore', { count: number(shown.length - limit) })}</button>}
    <p className="text-[11px] leading-relaxed text-muted">{t('shamelaNotice')}</p>
  </div>;
}
