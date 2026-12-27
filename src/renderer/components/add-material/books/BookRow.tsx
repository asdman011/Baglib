'use client';

import React, { useRef, useState } from 'react';
import { Check, ChevronDown, Download, LibraryBig, LoaderCircle, Trash2, TriangleAlert } from 'lucide-react';
import { alreadyOwned, beingRead, coverNow, freeCopy } from '../../../../shared/paper-books';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { FIELD, placeText } from '../../library/ShelfPlace';
import { AnchoredPopup } from '../../ui/Layer';
import { AddButton, Fact } from '../add-ui';
import { BookFields, type BookFieldsProps } from './BookFields';
import { Cover } from './book-parts';

/** One book of the list. A click opens it in its place. */
export function BookRow({ open, onOpen, ...book }: BookFieldsProps & { open: boolean; onOpen: () => void }) {
  const { t, lang } = useThemeLanguage();
  const { item, place, session, defaultCover } = book, reading = beingRead(item), where = placeText(t, lang, place, false), author = item.fields.authors?.join(lang === 'ar' ? '، ' : ', ');
  const joins = item.duplicate && !item.duplicate.physical && !item.keepDuplicate, owned = alreadyOwned(item);
  return <li data-book-row={item.id} data-book-state={reading ? 'reading' : owned ? 'owned' : 'ready'} className={`shrink-0 rounded-[14px] border bg-surface-raised ${open ? 'border-primary-text' : 'border-border'}`}>
    <button type="button" aria-expanded={open} onClick={onOpen} className="flex w-full cursor-pointer items-center gap-4 rounded-[13px] px-4 py-2 text-start hover:bg-text/3 focus-visible:outline-2 focus-visible:outline-focus">
      <Cover session={session} item={item} which={coverNow(item, defaultCover).which} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {item.fields.title ? <b className="truncate font-serif text-xl leading-normal"><bdi>{item.fields.title}</bdi></b> : <span className="text-text-muted">{t('booksReading')}</span>}
        {author && <span className="truncate text-sm text-text-muted"><bdi>{author}</bdi></span>}
      </span>
      {reading ? <LoaderCircle role="status" aria-label={t('booksReading')} className="size-5 shrink-0 animate-spin text-primary-text motion-reduce:animate-none" /> : <span className="hidden sm:contents">
        {owned ? <Fact icon={<TriangleAlert aria-hidden="true" />}>{t(item.duplicate?.workId ? 'booksOwned' : 'booksTwice')}</Fact> : joins ? <Fact icon={<LibraryBig aria-hidden="true" />}>{t('booksJoins')}</Fact> : freeCopy(item) && !item.skipDigital && <Fact icon={<Download aria-hidden="true" />}>{t('booksFreeCopy')}</Fact>}
      </span>}
      {where && <span data-book-place className="inline-flex max-w-52 shrink-0 items-center gap-1.5 text-[15px]"><LibraryBig className="size-[17px] shrink-0 text-primary-text" aria-hidden="true" /><span className="truncate">{where}</span></span>}
      <ChevronDown className={`size-[22px] shrink-0 text-text-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
    {open && <BookFields {...book} />}
  </li>;
}

/** The only thing BagLib asks: what a book is called when its cover does not say it. */
export function UnnamedRow({ session, item, defaultCover, onName, onRemove }: Pick<BookFieldsProps, 'session' | 'item' | 'defaultCover' | 'onRemove'> & { onName: (title: string) => void }) {
  const { t, dir } = useThemeLanguage();
  const read = item.fields.title ?? '';
  const [title, setTitle] = useState(read), [near, setNear] = useState(false);
  const cover = useRef<HTMLButtonElement>(null), which = coverNow(item, defaultCover).which;
  const done = () => { if (title.trim()) onName(title.trim()); };
  return <li data-book-row={item.id} data-book-state="unnamed" className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-[14px] border border-warning bg-[#fdf1dc] px-4 py-2 dark:bg-warning/12">
    <button ref={cover} type="button" data-book-near aria-label={t('booksSeePhoto')} title={t('booksSeePhoto')} aria-expanded={near} onClick={() => setNear(!near)} className="cursor-pointer rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"><Cover session={session} item={item} which={which} /></button>
    {near && <AnchoredPopup anchor={cover} align="start" onClose={() => setNear(false)} className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-surface-raised p-3 font-sans text-text shadow-lg"><Cover session={session} item={item} which={which} className="h-[360px] w-64" /><AddButton kind="ghost" data-book-remove icon={<Trash2 className="size-[18px]" aria-hidden="true" />} onClick={onRemove}>{t('booksRemove')}</AddButton></AnchoredPopup>}
    <label className="flex min-w-60 flex-1 flex-wrap items-center gap-x-4 gap-y-1"><b className="text-warning">{t(read ? 'booksIsThisName' : 'booksWhatCalled')}</b>
      <input data-book-name type="text" dir={title ? 'auto' : dir} autoComplete="off" maxLength={300} value={title} placeholder={t('booksNotRead')} onChange={event => setTitle(event.target.value)} onBlur={() => { if (title.trim() !== read) done(); }} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); done(); } }}
        className={`${FIELD} min-w-48 flex-1 bg-surface-raised ${dir === 'rtl' ? 'text-right' : 'text-left'}`} /></label>
    {read && <AddButton kind="plain" data-book-right icon={<Check className="size-[18px]" aria-hidden="true" />} disabled={!title.trim()} onMouseDown={event => event.preventDefault()} onClick={done}>{t('booksNameRight')}</AddButton>}
  </li>;
}
