'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, ExternalLink, Layers, MapPin, Minus, Play, Plus, Smartphone, UserCheck } from 'lucide-react';
import type { BookDetailSummary, BookItem, LendingRecord } from '../../../shared/types/work';
import type { BookTextStatusRecord } from '../../../shared/book-text-status';
import { useWorkspace } from '../context/WorkspaceContext';
import { ReadingLogPanel } from '../notes/ReadingLogPanel';
import { textStatusLabelKey } from '../search/UnsearchedBooksNotice';
import { Sheet } from '../ui/Sheet';
import { Badge } from '../ui/Badge';
import { Button, IconButton } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import { formatCoverUrl } from '../../utils/file-path-helper';
import { placeText } from './ShelfPlace';
import { BookVolumeBadge } from './BookVolumesPanel';
import { canOpen, FORM_NAME, hasLending, openAction, webAddress } from './library-card-actions';
import { openAddMaterial } from '../add-material/open';
import { isMediaForm, materialForm } from '../../../shared/material-form';
import { isOnlineLecture } from '../../../shared/online-lectures';
import { seriesOfWorks } from '../../../shared/library-series';
import { openLibrarySeries, useLibrarySeries } from '../../libs/library-series';

export function BookDetailOverview({ book, onClose, onEdit, onDelete, onReturnLoan, returnFocus }: {
  book: BookItem;
  onClose: () => void;
  onEdit: (tab: 'info' | 'lending') => void;
  onDelete: () => void;
  onReturnLoan?: (loan: LendingRecord) => void;
  returnFocus: React.RefObject<HTMLElement | null>;
}) {
  const { t, lang, openBookForReading, books } = useWorkspace();
  const form = materialForm(book), isBook = form === 'book' || form === 'paper', open = openAction(form), web = webAddress(book);
  const { series: groups } = useLibrarySeries(books);
  const series = useMemo(() => seriesOfWorks(groups, books).of.get(book.id), [groups, books, book.id]);
  const OpenIcon = open?.icon === 'Play' ? Play : BookOpen;
  const [zoom, setZoom] = useState(1);
  const [summary, setSummary] = useState<BookDetailSummary | null>(null);
  const [textStatus, setTextStatus] = useState<BookTextStatusRecord | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [opening, setOpening] = useState(false);
  const [actionsExpanded, setActionsExpanded] = useState(false);
  const [logExpanded, setLogExpanded] = useState(false);
  useEffect(() => {
    let active = true;
    window.electronAPI.getBookDetailSummary(book.id).then(value => {
      if (active) { setSummary(value); setFailed(!value); }
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [book.id, attempt]);
  useEffect(() => {
    if (book.bookType === 'physical') return;
    let active = true;
    const api = window.electronAPI?.searchIndex;
    const load = () => {
      void api?.getBookTextStatus?.(book.id).then(value => {
        if (active) setTextStatus(value ?? null);
      }).catch(() => {});
    };
    load();
    const off = api?.onChanged?.(load);
    return () => { active = false; off?.(); };
  }, [book.id, book.bookType]);
  const readSource = async (sourceId?: string) => {
    if (opening) return;
    setOpening(true);
    try {
      const sourceBook = sourceId ? await window.electronAPI.getBookSource(book.id, sourceId) : book;
      if (!sourceBook || !canOpen(sourceBook)) throw new Error('source-required');
      onClose();
      openBookForReading(sourceBook);
    } catch { setFailed(true); }
    finally { setOpening(false); }
  };
  const progress = Math.round(Math.min(100, Math.max(0, Number(book.readingProgress) || 0)));
  const isCompleted = book.readingStatus === 'completed';
  const activeLoan = useMemo(() => (book.lendingHistory ?? []).find((loan) => !loan.isReturned) ?? null, [book.lendingHistory]);
  const todayIso = new Date().toISOString().split('T')[0];
  const shelfLocation = placeText(t, lang, book);
  const searchInsideLabel = textStatus && textStatus.workId === book.id
    ? textStatus.status === 'not_indexed'
      ? t('detailTextStatusReadyAfterOpen')
      : t(textStatusLabelKey(textStatus.status))
    : null;
  return <Sheet open onClose={onClose} returnFocus={returnFocus} title={t(isBook ? 'bookDetailsBtn' : 'materialDetails')} className="!max-w-3xl">
    <div data-book-detail-overview className="space-y-6 text-sm leading-loose">
      <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-6 items-start">
        <div className="space-y-3 mx-auto sm:mx-0 max-w-full">
          <div data-cover-zoom style={{ width: 160 * zoom, maxWidth: '100%' }} className="aspect-[2/3] flex items-center justify-center rounded-xl overflow-hidden bg-canvas border border-subtle shadow-sm">
            {book.coverImage ? <img src={formatCoverUrl(book.coverImage)} alt={book.title} className="size-full object-contain" /> : <OpenIcon className="size-16 text-muted" aria-hidden="true" />}
          </div>
          <div className="flex justify-center gap-2">
            <IconButton label={t('readerZoomOut')} variant="secondary" disabled={zoom <= 1} onClick={() => setZoom(value => Math.max(1, value - 0.25))}><Minus className="size-4" /></IconButton>
            <IconButton label={t('readerZoomIn')} variant="secondary" disabled={zoom >= 1.75} onClick={() => setZoom(value => Math.min(1.75, value + 0.25))}><Plus className="size-4" /></IconButton>
          </div>
        </div>
        <div className="min-w-0 space-y-4">
          <BookVolumeBadge book={book} t={t} />
          <h1 dir="auto" className="font-display text-2xl sm:text-3xl font-bold leading-relaxed break-words">{book.title}</h1>
          <p dir="auto" className="text-base text-muted leading-loose break-words">{book.author || t('unknownAuthor')}</p>
          {series && <button type="button" data-detail-series onClick={() => { onClose(); openLibrarySeries(series.id); }} className="inline-flex max-w-full items-center gap-1.5 text-start leading-relaxed text-primary-text hover:underline"><Layers className="size-4 shrink-0" aria-hidden="true" /><bdi className="min-w-0 break-words">{t('seriesPartOf', { name: series.title })}</bdi></button>}
          {!isMediaForm(form) && (
            <div className="space-y-1.5" data-detail-reading-progress>
              {isCompleted ? (
                <div className="flex items-center gap-3">
                  {canOpen(book) && <progress aria-label={t('sortReadingProgress')} max={100} value={100} className="block flex-1 h-2 accent-primary" />}
                  <p data-detail-status-completed className="font-semibold text-success">{t('statusCompleted')}</p>
                </div>
              ) : (
                <>
                  <p className="text-muted">{progress === 0 && book.readingStatus !== 'reading' ? t('materialNotStarted') : t('readingProgressPercent', { percent: progress.toLocaleString(lang) })}</p>
                  {canOpen(book) && <progress aria-label={t('sortReadingProgress')} max={100} value={progress} className="block w-full h-2 accent-primary" />}
                </>
              )}
            </div>
          )}
          {book.bookType !== 'digital' && shelfLocation && (
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t('bookTypePhysical')}: {shelfLocation}</span>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {FORM_NAME[form] && <Badge className="leading-relaxed">{t(FORM_NAME[form]!)}</Badge>}
            {isBook && book.bookType !== 'physical' && <Badge className="leading-relaxed">{t('bookTypeDigital')}</Badge>}
            {book.bookType !== 'digital' && <Badge className="leading-relaxed">{t('bookTypePhysical')}</Badge>}
          </div>
          <div className="flex flex-wrap gap-2 empty:hidden">
            {open && canOpen(book) && <Button data-detail-read disabled={opening} loading={opening} onClick={() => void readSource()} icon={<OpenIcon className="size-4" />}>{t(isCompleted && form === 'book' ? 'detailReadAgain' : open.label)}</Button>}
            {form === 'paper' && !canOpen(book) && (
              <Button data-detail-scan-pages onClick={() => { onClose(); openAddMaterial({ view: 'scan', forWork: { id: book.id, title: book.title } }); }} icon={<Smartphone className="size-4" />}>
                {t('detailAddPagesPhone')}
              </Button>
            )}
            {web && <Button data-detail-web variant="secondary" onClick={() => void window.electronAPI.openExternal(web)} icon={<ExternalLink className="size-4" />}>{t(isOnlineLecture(book) ? 'ctxOnYouTube' : 'ctxWebPage')}</Button>}
          </div>
          {summary && <dl className="flex gap-6">
            <div><dt className="text-muted">{t('detailNotes')}</dt><dd data-detail-notes className="font-semibold text-lg">{summary.notes.toLocaleString(lang)}</dd></div>
            <div><dt className="text-muted">{t('detailCards')}</dt><dd data-detail-cards className="font-semibold text-lg">{summary.cards.toLocaleString(lang)}</dd></div>
          </dl>}
        </div>
      </div>
      {/* LIB-10: Active loan banner */}
      {activeLoan && (
        <div
          data-detail-active-loan
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <UserCheck className="size-5 shrink-0 text-primary-text mt-0.5" aria-hidden="true" />
            <div className="min-w-0 leading-snug">
              <p className="font-semibold text-text break-words">
                <bdi>
                  {activeLoan.borrowDate === todayIso
                    ? t('bookWithBorrowerSinceToday', { name: activeLoan.borrowerName })
                    : activeLoan.borrowDate
                      ? t('bookWithBorrowerSince', { name: activeLoan.borrowerName, date: activeLoan.borrowDate })
                      : t('bookWithBorrower', { name: activeLoan.borrowerName })}
                </bdi>
              </p>
              <p className="text-xs text-muted mt-0.5">
                {activeLoan.expectedReturnDate
                  ? `${t('expectedReturnDate')}: ${activeLoan.expectedReturnDate}`
                  : t('loanNoReturnDateLong')}
              </p>
            </div>
          </div>
          <Button
            data-detail-return-loan
            variant="secondary"
            size="sm"
            onClick={() => (onReturnLoan ? onReturnLoan(activeLoan) : onEdit('lending'))}
          >
            {t('loanItIsBack')}
          </Button>
        </div>
      )}
      {searchInsideLabel && (
        <div data-detail-text-status={textStatus!.status} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-t border-subtle pt-4 text-sm">
          <span className="text-muted min-w-28">{t('detailSearchInside')}</span>
          <span className="text-text">{searchInsideLabel}</span>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button data-detail-edit variant="secondary" onClick={() => onEdit('info')}>{t('ctxEditMetadata')}</Button>
        <div>
          <Button variant="secondary" aria-expanded={actionsExpanded} onClick={() => setActionsExpanded(value => !value)}>{t('detailMoreActions')}</Button>
          {actionsExpanded && <div className="flex flex-wrap gap-2 pt-2">
            {hasLending(book) && <Button variant="secondary" onClick={() => onEdit('lending')}>{t('detailLend')}</Button>}
            <Button variant="danger" onClick={onDelete}>{t('deleteFromLibrary')}</Button>
          </div>}
        </div>
      </div>
      {book.description && <p dir="auto" className="text-muted whitespace-pre-wrap break-words">{book.description}</p>}
      {!isOnlineLecture(book) && <section aria-label={t(isBook ? 'detailEditions' : 'materialFile')} className="space-y-3 border-t border-subtle pt-5">
        <h2 className="font-semibold text-base">{t(isBook ? 'detailEditions' : 'materialFile')}</h2>
        {!summary && !failed && <Skeleton className="h-24 w-full" />}
        {failed && <div role="alert" className="flex flex-wrap gap-3 items-center"><p>{t('detailLoadFailed')}</p><Button variant="secondary" onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>{t('lookupRetry')}</Button></div>}
        {summary?.editions.map(edition => <div key={edition.id} data-detail-edition className="rounded-xl border border-subtle p-4 space-y-3 min-w-0">
          {(isBook || edition.label) && <h3 className="font-semibold break-words">{edition.label || t('detailUnlabelledEdition')}</h3>}
          <p dir="auto" className="text-muted break-words">{[edition.publisher, edition.publicationYear, edition.language, edition.isbn].filter(Boolean).join(' · ')}</p>
          <ul className="space-y-2">
            {edition.sources.map(source => <li key={source.id} data-detail-source className="flex flex-wrap items-center gap-2 rounded-lg bg-canvas p-3 min-w-0">
              <Badge className="leading-relaxed">{t(source.type === 'physical' ? 'bookTypePhysical' : source.type === 'wishlist' ? 'detailWishlist' : 'bookTypeDigital')}</Badge>
              {source.type === 'hybrid' && <Badge className="leading-relaxed">{t('bookTypePhysical')}</Badge>}
              {source.format && <Badge className="leading-relaxed">{source.format}</Badge>}
              <span dir="auto" className="flex-1 min-w-0 break-words [overflow-wrap:anywhere]">{source.filePath?.split(/[\\/]/).pop() || placeText(t, lang, source) || t('detailSource')}</span>
              {source.filePath && <Button variant="secondary" size="sm" disabled={opening} onClick={() => void readSource(source.id)}>{t(open?.label ?? 'readBook')}</Button>}
            </li>)}
          </ul>
        </div>)}
      </section>}
      {!isMediaForm(form) && <section className="border-t border-subtle pt-4" data-detail-reading-log>
        <Button variant="ghost" aria-expanded={logExpanded} onClick={() => setLogExpanded(value => !value)}>{t('waveReadingLog')}</Button>
        {logExpanded && <div className="pt-3 [&>details>summary]:hidden" ref={node => { node?.querySelector('details')?.setAttribute('open', ''); }}><ReadingLogPanel workId={book.id} /></div>}
      </section>}
    </div>
  </Sheet>;
}
