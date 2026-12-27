'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Globe, ImagePlus, LoaderCircle, Search, Trash2 } from 'lucide-react';
import type { CoverChoice, OtherPerson, ScanFields, ScanItem } from '../../../../shared/book-scanner';
import { coverNow, freeCopy, listFrom, peopleText, readPeople, readYear, type BookChange, type BookPlace } from '../../../../shared/paper-books';
import type { UsedShelf } from '../../../../shared/shelf-place';
import type { CategoryNode } from '../../../../shared/types/category';
import { WORK_TYPES } from '../../../../shared/types/metadata';
import { LANGUAGE_CODES, knownLanguage, languageName } from '../../../../shared/language-names';
import { useWorkspace } from '../../context/WorkspaceContext';
import { DayField, NumberField, PickOrType, ShelfFields } from '../../library/ShelfPlace';
import type { TranslationKey } from '../../../translations';
import { AddButton } from '../add-ui';
import { asJpeg } from '../scan/as-jpeg';
import { numberWord } from '../words';
import { Cover, PickField, SPAN, TextField } from './book-parts';

const Part = ({ children }: { children: React.ReactNode }) => <h3 className="col-span-full -mb-1 mt-2 text-base font-bold leading-snug text-primary-text">{children}</h3>;
const PERSON: Record<OtherPerson['role'], TranslationKey> = { translator: 'booksTranslator', editor: 'booksEditor', commentator: 'booksCommentator', advisor: 'booksAdvisor', scribe: 'booksScribe', co_author: 'booksCoAuthor' };
const CONDITIONS = { mint: 'conditionMint', good: 'conditionGood', fair: 'conditionFair', poor: 'conditionPoor', antique: 'conditionAntique' } as const satisfies Record<string, TranslationKey>;

export interface BookFieldsProps {
  session: string; item: ScanItem; place: BookPlace; defaultCover: CoverChoice; used: { rooms: string[]; shelves: UsedShelf[] }; photoSearch: boolean;
  onChange: (change: BookChange) => void; onRemove: () => void; onFault: (key: TranslationKey) => void;
}

/** Everything about one book, in the order it is most often needed. It stands inside the list and scrolls by itself. */
export function BookFields({ session, item, place, defaultCover, used, photoSearch, onChange, onRemove, onFault }: BookFieldsProps) {
  const { t, lang, categoryTree } = useWorkspace();
  const { fields } = item, comma = lang === 'ar' ? '،' : ',';
  const set = (change: ScanFields) => onChange({ fields: change });
  const [standing, setStanding] = useState<BookPlace | null>(null);
  const [searching, setSearching] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const wordOf = (role: OtherPerson['role']) => t(PERSON[role]);
  const languages = useMemo(() => {
    const names = new Intl.DisplayNames([lang], { type: 'language' }), own = languageName(fields.language);
    return [{ value: '', name: '' }, ...LANGUAGE_CODES.map(code => ({ value: languageName(code), name: names.of(code) ?? code })), ...(own && !LANGUAGE_CODES.includes(knownLanguage(own)?.code ?? '') ? [{ value: own, name: own }] : [])];
  }, [fields.language, lang]);
  const copy = freeCopy(item), now = coverNow(item, defaultCover).which;

  const choose = async (picked: File | undefined) => {
    if (!picked) return;
    try { await window.electronAPI.bookScanner.chooseCover(session, item.id, await asJpeg(picked)); } catch (error) { console.error('[books] cover', error); onFault('booksPictureFailed'); }
  };
  const search = async () => {
    setSearching(true);
    try { if (!(await window.electronAPI.bookScanner.searchByPhoto(session, item.id)).found) onFault('booksNothingFound'); } catch (error) { console.error('[books] search', error); onFault('booksSearchFailed'); } finally { setSearching(false); }
  };
  const [found, setFound] = useState<{ source: string; url: string }[] | null>(null), [looking, setLooking] = useState(false);
  useEffect(() => () => { for (const { url } of found ?? []) URL.revokeObjectURL(url); }, [found]);
  const lookOnline = async () => {
    setLooking(true);
    try { const covers = await window.electronAPI.bookScanner.findCovers(session, item.id); if (covers.length) setFound(covers.map(({ source, picture }) => ({ source, url: URL.createObjectURL(new Blob([picture])) }))); else onFault('booksNoCovers'); } catch (error) { console.error('[books] covers', error); onFault('booksCoversFailed'); } finally { setLooking(false); }
  };
  const take = async (index: number) => { try { await window.electronAPI.bookScanner.takeCover(session, item.id, index); setFound(null); } catch (error) { console.error('[books] cover', error); onFault('booksPictureFailed'); } };
  const Tile = ({ which, label }: { which: CoverChoice; label: string }) => <button type="button" role="radio" aria-checked={now === which} data-book-cover={which} onClick={() => onChange({ coverChoice: which })}
    className={`flex cursor-pointer items-center gap-2.5 rounded-xl py-1.5 pe-3 ps-1.5 text-[15px] focus-visible:outline-2 focus-visible:outline-focus ${now === which ? 'border-2 border-primary-text bg-primary-subtle font-bold' : 'm-px border border-border font-medium hover:bg-text/5'}`}><Cover session={session} item={item} which={which} className="h-[54px] w-[38px]" />{label}</button>;

  return <div tabIndex={0} role="group" aria-label={t('booksDetails')} data-book-details className="h-[202px] overflow-y-auto overscroll-contain rounded-b-[13px] border-t border-border px-4 pb-4 pt-3 [scrollbar-width:thin] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-12">
      {item.duplicate?.physical && !item.keepDuplicate && <p data-book-owned className="col-span-full flex flex-wrap items-center gap-x-3 rounded-xl bg-warning/12 py-1.5 pe-1.5 ps-4 text-[15px]"><span className="min-w-0 flex-1">{t(item.duplicate.workId ? 'booksOwnedHint' : 'booksTwiceHint')}</span><AddButton kind="ghost" data-book-another onClick={() => onChange({ keepDuplicate: true })}>{t('booksAnotherCopy')}</AddButton></p>}
      <TextField mark="title" label={t('booksTitle')} value={fields.title ?? ''} onChange={title => set({ title })} />
      <TextField mark="author" label={t('booksAuthor')} value={(fields.authors ?? []).join(`${comma} `)} onChange={text => set({ authors: listFrom(text) })} />
      <div className="col-span-full" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setStanding(null); }}>
        <ShelfFields ground="bg-surface" used={used} place={{ ...place, ...standing }} onChange={change => { setStanding(before => ({ ...before, ...change })); onChange({ place: { ...('room' in change ? { room: change.room ?? '' } : {}), ...('shelf' in change ? { shelf: change.shelf ?? '' } : {}), ...('shelfNumber' in change ? { shelfNumber: change.shelfNumber ?? null } : {}) } }); }} />
      </div>
      <Part>{t('booksCover')}</Part>
      <div className="col-span-full flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label={t('booksCover')} className="flex flex-wrap items-center gap-2">
          {item.onlineCover && Tile({ which: 'online', label: t('booksOnline') })}{Tile({ which: 'photo', label: t('booksMyPhoto') })}{item.own && Tile({ which: 'own', label: t('booksOwnPicture') })}
        </div>
        <input ref={file} type="file" accept="image/*" data-book-picture className="hidden" onChange={event => { void choose(event.target.files?.[0]); event.target.value = ''; }} />
        <AddButton kind="ghost" className="px-2.5 text-[15px]" data-book-choose icon={<ImagePlus className="size-[18px]" aria-hidden="true" />} onClick={() => file.current?.click()}>{t('booksChoosePicture')}</AddButton>
        {fields.title && <AddButton kind="ghost" className="px-2.5 text-[15px]" data-book-online disabled={looking} icon={looking ? <LoaderCircle className="size-[18px] animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Globe className="size-[18px]" aria-hidden="true" />} onClick={() => void lookOnline()}>{t('booksFindOnline')}</AddButton>}
        {photoSearch && <AddButton kind="ghost" className="px-2.5 text-[15px]" data-book-search disabled={searching} title={t('booksSearchPhotoHint')} icon={searching ? <LoaderCircle className="size-[18px] animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Search className="size-[18px]" aria-hidden="true" />} onClick={() => void search()}>{t('booksSearchPhoto')}</AddButton>}
      </div>
      {found && <div data-book-found className="col-span-full flex flex-col gap-1.5"><p role="status" className="text-sm text-text-muted">{t('booksFoundOnline')}</p>
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">{found.map(({ source, url }, i) => <button key={url} type="button" data-book-take={i} aria-label={t('booksPickCover', { n: numberWord(lang, i + 1), source })} title={source} onClick={() => void take(i)} className="h-[92px] w-16 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-border bg-canvas hover:border-primary-text focus-visible:outline-2 focus-visible:outline-focus">
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture held in memory */}
          <img src={url} alt="" className="size-full object-contain" /></button>)}</div></div>}
      <Part>{t('booksEdition')}</Part>
      <TextField mark="publisher" label={t('booksPublisher')} value={fields.publisher ?? ''} onChange={publisher => set({ publisher })} max={200} />
      <TextField mark="edition" span="quarter" label={t('booksEdition')} value={fields.edition ?? ''} onChange={edition => set({ edition })} max={120} />
      <TextField mark="year" span="quarter" label={t('booksYear')} value={fields.publicationYear ? fields.publicationYear.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { useGrouping: false }) : fields.yearLabel ?? ''} onChange={text => set(readYear(text))} max={40} />
      <TextField mark="isbn" latin label={t('booksIsbn')} value={fields.isbn ?? ''} onChange={isbn => set({ isbn })} max={20} />
      <PickField mark="language" span="quarter" label={t('booksLanguage')} value={languageName(fields.language)} onChange={language => set({ language })} options={languages} />
      <div className={SPAN.quarter}><NumberField mark="pages" ground="bg-surface" label={t('booksPages')} value={fields.pagesCount} onChange={pagesCount => set({ pagesCount })} /></div>
      <Part>{t('booksSet')}</Part>
      <TextField mark="set" label={t('booksSetName')} value={fields.seriesTitle ?? ''} onChange={seriesTitle => set({ seriesTitle })} />
      <TextField mark="volume" span="quarter" label={t('booksVolume')} value={fields.volumeNumber ?? ''} onChange={volumeNumber => set({ volumeNumber })} max={40} />
      <div className={SPAN.quarter}><NumberField mark="volumes" ground="bg-surface" label={t('booksOutOf')} value={fields.totalVolumes} onChange={totalVolumes => set({ totalVolumes })} /></div>
      <Part>{t('yourCopy')}</Part>
      <PickField mark="condition" label={t('yourCopyCondition')} value={fields.condition ?? 'good'} onChange={condition => set({ condition })} options={Object.entries(CONDITIONS).map(([value, key]) => ({ value, name: t(key) }))} />
      <div className={SPAN.third}><DayField ground="bg-surface" label={t('yourCopyBought')} value={fields.purchaseDate} onChange={purchaseDate => set({ purchaseDate })} /></div>
      <TextField mark="price" span="third" label={t('yourCopyPrice')} value={fields.price ?? ''} onChange={price => set({ price })} max={30} />
      <Part>{t('booksMore')}</Part>
      <PickField mark="kind" label={t('booksKind')} value={fields.workTypeId ?? 'wt-book'} onChange={workTypeId => set({ workTypeId })} options={Object.values(WORK_TYPES).map(kind => ({ value: kind.id, name: lang === 'ar' ? kind.nameAr : kind.nameEn }))} />
      <Category tree={categoryTree as CategoryNode[]} value={fields.categoryId} onChange={categoryId => set({ categoryId })} label={t('booksCategory')} lang={lang} />
      <TextField mark="tags" span="third" label={t('booksTags')} value={(fields.tags ?? []).join(`${comma} `)} onChange={text => set({ tags: listFrom(text) })} placeholder={t('booksCommas')} />
      <TextField mark="people" span="line" label={t('booksPeople')} value={peopleText(fields, wordOf, comma)} onChange={text => set(readPeople(text))} placeholder={t('booksPeopleHint')} max={1000} />
      <TextField mark="about" lines={2} label={t('booksAbout')} value={fields.description ?? ''} onChange={description => set({ description })} max={4000} />
      <TextField mark="about-author" lines={2} label={t('booksAboutAuthor')} value={fields.authorBio ?? ''} onChange={authorBio => set({ authorBio })} max={4000} />
      <div className="col-span-full mt-1 flex flex-wrap items-center justify-between gap-2">
        {copy ? <AddButton kind="ghost" className="px-2.5 text-[15px]" data-book-copy aria-pressed={!!item.skipDigital} icon={<Download className="size-[18px]" aria-hidden="true" />} onClick={() => onChange({ skipDigital: !item.skipDigital })}>{t(item.skipDigital ? 'booksTakeCopy' : 'booksSkipCopy')}</AddButton> : <span />}
        <AddButton kind="ghost" className="px-2.5 text-[15px]" data-book-remove icon={<Trash2 className="size-[18px]" aria-hidden="true" />} onClick={onRemove}>{t('booksRemove')}</AddButton>
      </div>
    </div>
  </div>;
}

/** One of the library's categories, found by typing a part of its name. */
function Category({ tree, value, onChange, label, lang }: { tree: CategoryNode[]; value: string | undefined; onChange: (id: string | undefined) => void; label: string; lang: string }) {
  const all = useMemo(() => {
    const found: { id: string; name: string; note?: string }[] = [];
    const walk = (nodes: CategoryNode[], above?: string) => { for (const node of nodes) { const name = (lang === 'ar' ? node.nameAr : node.nameEn) || node.nameAr; found.push({ id: node.id, name, note: above }); walk(node.children ?? [], name); } };
    walk(tree ?? []);
    return found;
  }, [lang, tree]);
  const [typed, setTyped] = useState<string | null>(null);
  return <div className={SPAN.third} onBlur={() => setTyped(null)}><PickOrType mark="category" ground="bg-surface" label={label} value={typed ?? all.find(entry => entry.id === value)?.name ?? ''} options={all}
    onChange={text => { setTyped(text); if (!text.trim()) onChange(undefined); }} onPick={index => { setTyped(null); onChange(all[index].id); }} /></div>;
}
