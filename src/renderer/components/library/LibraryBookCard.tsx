'use client';

import React from 'react';
import { BookItem, ReadingStatus } from '../../types/library';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { LibraryBookCover } from './LibraryBookCover';
import { getBookSourceBadgeType } from './library-filter-model';
import { canOpen, FORM_NAME, getCardActions, composeBookMenu, openAction } from './library-card-actions';
import { materialForm } from '../../../shared/material-form';
import type { TranslationKey } from '../../translations';

import { ContextMenu } from '../ui/ContextMenu';
import type { MenuItemProps } from '../ui/Menu';
import { requestAssistant } from '../ai/AssistantContext';
import { bookStudyTarget } from '../../../shared/study-notes';

export type CardDensity = 'compact' | 'comfortable' | 'spacious';

export interface CardQuietMeta {
  text: string;
  tone?: 'muted' | 'warning';
}

/** LIB-10 & LIB-17: the single useful line under a book's title (who has it, progress, subject, or non-book kind; never "Digital"). */
export function getCardQuietMeta(
  book: BookItem,
  lang: 'ar' | 'en',
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
): CardQuietMeta | null {
  const locale = lang === 'ar' ? 'ar-EG' : 'en-US';
  const activeLoan = (book.lendingHistory ?? []).find((loan) => !loan.isReturned);
  if (activeLoan?.borrowerName?.trim()) {
    return { text: t('bookWithBorrower', { name: activeLoan.borrowerName.trim() }), tone: 'warning' };
  }
  if (book.readingStatus === 'completed') {
    return { text: t('statusCompleted'), tone: 'muted' };
  }
  const progress = Math.round(Math.min(100, Math.max(0, Number(book.readingProgress) || 0)));
  if (book.readingStatus === 'reading') {
    if (progress > 0) {
      return { text: `${progress.toLocaleString(locale)}%`, tone: 'muted' };
    }
    return { text: t('statusReading'), tone: 'muted' };
  }
  if (book.primaryCategory) {
    const name = lang === 'ar' ? book.primaryCategory.nameAr : (book.primaryCategory.nameEn || book.primaryCategory.nameAr);
    if (name) return { text: name, tone: 'muted' };
  }
  if (book.categories && book.categories.length > 0 && book.categories[0]) {
    return { text: book.categories[0], tone: 'muted' };
  }
  const cleanTag = book.tags?.find((tag) => tag !== '#جديد' && tag !== '#new');
  if (cleanTag) {
    return { text: cleanTag.replace(/^#/, ''), tone: 'muted' };
  }
  const badgeType = getBookSourceBadgeType(book);
  if (badgeType === 'physical') return { text: t('badgePhysical'), tone: 'muted' };
  if (badgeType === 'wishlist') return { text: t('badgeWishlist'), tone: 'muted' };
  const form = materialForm(book);
  if (FORM_NAME[form]) return { text: t(FORM_NAME[form]!), tone: 'muted' };
  return null;
}

export interface LibraryBookCardProps {
  onOpenMenu?: () => MenuItemProps[];
  book: BookItem;
  isSelected: boolean;
  onToggleSelect: (bookId: string, e: React.MouseEvent) => void;
  onOpenBook: (book: BookItem) => void;
  onOpenDetails: (book: BookItem) => void;
  onUpdateReadingStatus?: (bookId: string, status: ReadingStatus) => void;
  onLend?: (book: BookItem) => void;
  onDelete?: (bookId: string) => void;
  cardDensity?: CardDensity;
  /** KEY-386: star, add-to-list and list chips. */
  listControls?: React.ReactNode;
  /** The series it stands in, when it is shown alone. */
  series?: { title: string; open: () => void };
}

export const LibraryBookCard: React.FC<LibraryBookCardProps> = ({
  book,
  onOpenMenu,
  isSelected,
  onToggleSelect,
  onOpenBook,
  onOpenDetails,
  onUpdateReadingStatus,
  onDelete,
  cardDensity = 'comfortable',
  listControls,
  series,
}) => {
  const { t, lang } = useThemeLanguage();
  const form = materialForm(book), open = canOpen(book) ? openAction(form) : null;
  const main: { label: TranslationKey; run: (item: BookItem) => void } = open ? { label: open.label, run: onOpenBook } : { label: 'materialDetails', run: onOpenDetails };
  // Centralized Card Actions (reusable by KEY-316 context menu)
  const actions = getCardActions(
    book,
    {
      onContinueLastPage: onOpenBook,
      onOpenDetails,
      onUpdateReadingStatus,
      onAddToAi: (item) => requestAssistant({ sources: [{ target: bookStudyTarget({ id: item.id, sourceId: item.sourceId }), label: item.title }] }),
      onDelete,
    },
    t
  );

  const defaultItems: MenuItemProps[] = composeBookMenu(actions);
  const quietMeta = getCardQuietMeta(book, lang, t);

  const isCompact = cardDensity === 'compact';
  const isSpacious = cardDensity === 'spacious';

  return (
    <ContextMenu items={defaultItems} onOpenMenu={onOpenMenu}
      tabIndex={0}
      role="article"
      aria-label={book.title}
      data-library-book-card
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) {
          e.preventDefault();
          main.run(book);
        }
      }}
      className={`group relative bg-surface border rounded-2xl flex flex-col justify-between [content-visibility:auto] [contain-intrinsic-size:200px_340px] transition-[border-color,box-shadow] duration-150 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-focus outline-none select-none ${
        isCompact ? 'p-2.5 rounded-xl' : isSpacious ? 'p-5 rounded-3xl' : 'p-3.5'
      } ${
        isSelected
          ? 'border-primary ring-1 ring-primary bg-primary/5'
          : 'border-border/70 hover:border-primary-text/40'
      }`}
    >
      {/* Top Cover Container — LIB-03: clicking opens the book; pointing shows only the selection checkbox */}
      <div
        data-card-cover-open
        onClick={() => main.run(book)}
        className="relative w-full aspect-[2/3] rounded-xl overflow-hidden bg-canvas/30 shrink-0 cursor-pointer"
      >
        <LibraryBookCover url={book.coverImage} title={book.title} />

        {/* Selection Checkbox in Cover Corner */}
        <input
          type="checkbox"
          checked={isSelected}
          aria-checked={isSelected}
          aria-label={t(isSelected ? 'deselectBook' : 'selectBook', { title: book.title })}
          title={t(isSelected ? 'deselectBook' : 'selectBook', { title: book.title })}
          onChange={() => {}}
          onClick={(event) => {
            event.stopPropagation();
            onToggleSelect(book.id, event);
          }}
          className={`absolute top-2 end-2 z-30 size-5 cursor-pointer rounded accent-primary transition-opacity focus:opacity-100 ${
            isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
          }`}
        />
      </div>

      {/* Resting Card Details: Title, Author, Quiet Meta + List Controls */}
      <div className="pt-2.5 flex-1 flex flex-col justify-between gap-1">
        <div>
          <h3
            onClick={() => main.run(book)}
            className="font-sans font-semibold text-sm text-text hover:text-primary-text cursor-pointer leading-relaxed line-clamp-2"
            title={book.title}
          >
            <bdi>{book.title}</bdi>
          </h3>
          <p className="text-xs text-text-muted font-sans truncate leading-relaxed mt-0.5">
            <bdi>{book.author || t('unknownAuthor')}</bdi>
          </p>
          {series && <button type="button" data-card-series onClick={event => { event.stopPropagation(); series.open(); }} title={t('ctxOpenSeries', { name: series.title })} className="mt-0.5 block max-w-full truncate text-start text-xs leading-relaxed text-text-muted hover:text-primary-text hover:underline"><bdi>{t('seriesPartOf', { name: series.title })}</bdi></button>}
        </div>

        {/* One quiet line (progress / lent / parts / subject) beside star & add-to-list */}
        <div className="pt-1 flex items-center justify-between gap-2 min-h-7">
          <span
            data-card-quiet-meta
            className={`text-xs truncate leading-relaxed min-w-0 ${quietMeta?.tone === 'warning' ? 'text-warning font-medium' : 'text-text-muted'}`}
          >
            {quietMeta ? <bdi>{quietMeta.text}</bdi> : null}
          </span>
          {listControls && <div className="shrink-0" onClick={event => event.stopPropagation()}>{listControls}</div>}
        </div>
      </div>
    </ContextMenu>
  );
};
