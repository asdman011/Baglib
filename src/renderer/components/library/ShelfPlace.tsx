'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { UsedShelf } from '../../../shared/shelf-place';
import { shelfNumber } from '../../../shared/shelf-place';
import type { TranslationKey } from '../../translations';
import { counted, numberWord } from '../add-material/words';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { AnchoredPopup } from '../ui/Layer';

export interface Place { room?: string; shelf?: string; shelfNumber?: number }
type SomePlace = { [Key in keyof Place]: Place[Key] | null };
type T = (key: TranslationKey, params?: Record<string, string | number>) => string;

/** "Shelf 2, no. 12", with the room before it when there is one. */
export function placeText(t: T, lang: string, place: SomePlace, room = true): string {
  const shelf = place.shelf && place.shelfNumber ? t('shelfWithNumber', { shelf: place.shelf, number: numberWord(lang, place.shelfNumber) }) : place.shelf;
  return [room ? place.room : undefined, shelf].filter(Boolean).join(' › ');
}

/** The shelves and rooms already in use. Read once when it is first needed. */
export function useShelves(when = true): { rooms: string[]; shelves: UsedShelf[] } {
  const [used, setUsed] = useState<{ rooms: string[]; shelves: UsedShelf[] }>({ rooms: [], shelves: [] });
  useEffect(() => {
    if (!when) return;
    let alive = true;
    window.electronAPI?.physical?.getLocations?.().then((found: { rooms: string[]; shelves: UsedShelf[] }) => { if (alive && found) setUsed(found); }).catch((error: unknown) => console.warn('[shelves]', error));
    return () => { alive = false; };
  }, [when]);
  return used;
}

const LABEL = 'flex min-w-0 flex-col gap-1 text-sm leading-normal text-text-muted';
export const FIELD = 'h-11 w-full rounded-[10px] border border-border-hover px-3 text-base text-text outline-none placeholder:text-text-muted focus:border-primary-text focus-visible:outline-2 focus-visible:outline-focus';

/** A box to type in, with the names already used under it. */
export function PickOrType({ label, value, onChange, onPick, options, placeholder, ground = 'bg-surface-raised', mark }: {
  label: string; value: string; onChange: (value: string) => void; onPick?: (index: number) => void; options: { name: string; note?: string }[]; placeholder?: string; ground?: string; mark: string;
}) {
  const list = useId(), box = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false), [at, setAt] = useState(-1), [typed, setTyped] = useState(false);
  const wanted = value.trim().toLocaleLowerCase();
  const shown = options.map((option, index) => ({ ...option, index })).filter(option => !typed || !wanted || option.name.toLocaleLowerCase().includes(wanted)).slice(0, 50);
  const showing = open && shown.length > 0;
  const pick = (index: number) => { onChange(options[index].name); onPick?.(index); setOpen(false); setAt(-1); };
  return <label className={LABEL}>{label}
    <input ref={box} data-shelf-field={mark} type="text" dir="auto" autoComplete="off" maxLength={100} value={value} placeholder={placeholder} role="combobox" aria-expanded={showing} aria-controls={showing ? list : undefined} aria-autocomplete="list" aria-activedescendant={showing && at >= 0 ? `${list}-${at}` : undefined}
      onFocus={() => { setTyped(false); setOpen(true); }} onClick={() => setOpen(true)} onBlur={() => { setOpen(false); setAt(-1); }}
      onChange={event => { setTyped(true); setOpen(true); setAt(-1); onChange(event.target.value); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && shown.length) { event.preventDefault(); setOpen(true); setAt(before => event.key === 'ArrowDown' ? (before + 1) % shown.length : (before <= 0 ? shown.length : before) - 1); }
        else if (event.key === 'Enter') { event.preventDefault(); if (showing && at >= 0) pick(shown[at].index); else setOpen(false); }
      }} className={`${FIELD} ${ground}`} />
    {showing && <AnchoredPopup anchor={box} align="start" onClose={() => setOpen(false)} className="rounded-xl border border-border bg-surface-raised p-1.5 font-sans text-text shadow-lg" style={{ width: box.current?.offsetWidth }}>
      <div id={list} role="listbox" aria-label={label} data-shelf-list>{shown.map((option, row) => <div key={option.index} id={`${list}-${row}`} role="option" aria-selected={row === at} onMouseDown={event => { event.preventDefault(); pick(option.index); }} onMouseEnter={() => setAt(row)}
        className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-base ${row === at ? 'bg-primary-subtle' : ''}`}><bdi className="min-w-0 truncate">{option.name}</bdi>{option.note && <span className="shrink-0 text-sm text-text-muted">{option.note}</span>}</div>)}</div>
    </AnchoredPopup>}
  </label>;
}

/** A number typed in either script. Anything that is not a number is not kept. */
export function NumberField({ label, value, onChange, placeholder, ground = 'bg-surface-raised', mark }: { label: string; value: number | undefined; onChange: (value: number | undefined) => void; placeholder?: string; ground?: string; mark: string }) {
  const { lang } = useThemeLanguage();
  const [draft, setDraft] = useState<string | null>(null);
  return <label className={LABEL}>{label}<input data-shelf-field={mark} type="text" inputMode="numeric" autoComplete="off" maxLength={6} placeholder={placeholder} value={draft ?? (value ? value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { useGrouping: false }) : '')}
    onChange={event => { const text = event.target.value; setDraft(text); if (!text.trim()) onChange(undefined); else { const number = shelfNumber(text); if (number) onChange(number); } }} onBlur={() => setDraft(null)} className={`${FIELD} ${ground}`} /></label>;
}

/** Shelf, number and, for those who use one, the room. One line where there is space for it. */
export function ShelfFields({ place, onChange, used, forAll, ground }: { place: Place; onChange: (change: Place) => void; used: { rooms: string[]; shelves: UsedShelf[] }; /** One shelf for a whole row of books. */ forAll?: boolean; ground?: string }) {
  const { t, lang } = useThemeLanguage();
  const [asked, setAsked] = useState(false);
  const room = asked || !!place.room || used.rooms.length > 0;
  const here = used.shelves.find(shelf => shelf.shelf === place.shelf?.trim() && (shelf.room ?? '') === (place.room?.trim() ?? '')) ?? used.shelves.find(shelf => shelf.shelf === place.shelf?.trim());
  return <div data-shelf-fields className={`grid grid-cols-2 items-end gap-3.5 ${room ? 'sm:grid-cols-[minmax(0,4fr)_minmax(0,5fr)_minmax(0,3fr)]' : 'sm:grid-cols-[minmax(0,6fr)_minmax(0,3fr)_minmax(0,3fr)]'}`}>
    {room && <div className="col-span-2 sm:col-span-1"><PickOrType mark="room" ground={ground} label={t('shelfRoom')} value={place.room ?? ''} onChange={value => onChange({ room: value })} options={used.rooms.map(name => ({ name }))} /></div>}
    <div className={room ? '' : 'col-span-2 sm:col-span-1'}><PickOrType mark="shelf" ground={ground} label={t(forAll ? 'shelfForAll' : 'shelfName')} value={place.shelf ?? ''} placeholder={t(forAll ? 'shelfPick' : 'shelfAnyName')} onChange={value => onChange({ shelf: value })}
      onPick={index => { const picked = used.shelves[index]; onChange({ shelf: picked.shelf, ...(picked.room ? { room: picked.room } : {}), ...(forAll ? { shelfNumber: (picked.last ?? 0) + 1 } : {}) }); }}
      options={used.shelves.map(shelf => ({ name: shelf.shelf, note: [used.rooms.length > 1 ? shelf.room : undefined, counted(t, lang, 'Books', shelf.books)].filter(Boolean).join(' · ') }))} /></div>
    <NumberField mark="number" ground={ground} label={t(forAll ? 'shelfFirstNumber' : 'shelfNumber')} value={place.shelfNumber} onChange={value => onChange({ shelfNumber: value })} placeholder={!forAll && here?.last ? numberWord(lang, here.last + 1) : undefined} />
    {!room && <button type="button" data-shelf-add-room onClick={() => setAsked(true)} className="inline-flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-xl px-2.5 text-[15px] font-bold text-primary-text hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-focus"><Plus className="size-[18px]" aria-hidden="true" />{t('shelfAddRoom')}</button>}
  </div>;
}

/** A day. Empty, it says what goes in it in the reader's language and not in the computer's. */
export function DayField({ label, value, onChange, ground = 'bg-surface-raised' }: { label: string; value: string | undefined; onChange: (value: string) => void; ground?: string }) {
  const { t } = useThemeLanguage();
  const [busy, setBusy] = useState(false);
  const empty = !value && !busy;
  return <label className={LABEL}>{label}<span className="relative block">
    <input type="date" data-shelf-field="bought" value={value ?? ''} onFocus={() => setBusy(true)} onBlur={() => setBusy(false)} onChange={event => onChange(event.target.value)} className={`${FIELD} ${ground} relative [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:m-0 ltr:[&::-webkit-calendar-picker-indicator]:right-3 rtl:[&::-webkit-calendar-picker-indicator]:left-3 ${empty ? '[&::-webkit-datetime-edit]:opacity-0' : ''}`} />
    {empty && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-base">{t('yourCopyDay')}</span>}
  </span></label>;
}
