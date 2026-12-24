'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookmarkPlus, Check, Minus, Plus, Star, Trash2, X } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import { STARRED_LIST_ID } from '../../../shared/personal-lists';
import { freeColor, MOST_PLACE_NAME, PLACE_COLORS, type PlaceColor } from '../../../shared/quran-place-marks';
import { personalLists, useListMembership, usePersonalLists } from '../../libs/personal-lists';
import { listName } from '../lists/PersonalListControls';
import type { Point } from './quran-ayah-menu';
import { PLACE_FILL, type QuranPlaceMark, type useQuranPlaces } from './useQuranPlaces';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

/** A small window by the place pressed: it stays open while several things are chosen, and gives the focus back. */
export function QuranPopover({ at, title, about, onClose, children, dir, t, ...rest }: { at: Point; title: string; about?: string; onClose: () => void; children: React.ReactNode; dir: 'rtl' | 'ltr'; t: Translate } & Record<`data-${string}`, string>) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const fit = () => { const size = element.getBoundingClientRect(); setPlace({ left: Math.max(8, Math.min(dir === 'rtl' ? at.x - size.width : at.x, window.innerWidth - size.width - 8)), top: Math.max(8, Math.min(at.y, window.innerHeight - size.height - 8)) }); };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [at, dir]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close.current(); return; }
      if (event.key !== 'Tab' || !box.current) return;
      const stops = [...box.current.querySelectorAll<HTMLElement>('button:not([disabled]),input')], index = stops.indexOf(document.activeElement as HTMLElement);
      if (!stops.length) return;
      event.preventDefault();
      stops[(index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
    };
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) close.current(); };
    document.addEventListener('keydown', key, true); document.addEventListener('pointerdown', away, true);
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', away, true); if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);
  const shown = place !== null;
  useEffect(() => { if (shown) box.current?.querySelector<HTMLElement>('[data-first],button:not([data-close])')?.focus({ preventScroll: true }); }, [shown]);
  return createPortal(<div ref={box} role="dialog" aria-label={title} dir={dir} {...rest} style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? undefined : 'hidden' }}
    className="fixed z-[9100] flex max-h-[min(26rem,calc(100dvh-1rem))] w-72 max-w-[calc(100vw-1rem)] flex-col rounded-2xl border border-subtle bg-surface p-2 text-sm text-main shadow-2xl">
    <header className="flex items-start gap-2 px-2 pb-1.5 pt-1"><div className="min-w-0 flex-1"><h2 className="font-semibold leading-relaxed">{title}</h2>{about && <p className="truncate text-xs leading-relaxed text-muted"><bdi>{about}</bdi></p>}</div>
      <button type="button" data-close onClick={onClose} title={t('close')} aria-label={t('close')} className="cursor-pointer rounded-lg p-1 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus"><X className="size-4" /></button></header>
    {children}
  </div>, document.fullscreenElement ?? document.body);
}
const line = 'flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-start leading-relaxed hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus';

export interface ListPick { itemRef: string; label: string }
/** Which lists hold these ayahs. One press puts all of them in a list, another takes them out; a new list can be made here. */
export function QuranListChooser({ picks, about, at, onClose, dir, t }: { picks: readonly ListPick[]; about: string; at: Point; onClose: () => void; dir: 'rtl' | 'ltr'; t: Translate }) {
  const { lists } = usePersonalLists();
  const membership = useListMembership('ayah', picks.map(pick => pick.itemRef));
  const [name, setName] = useState('');
  const [failed, setFailed] = useState(false);
  const guard = async (action: () => Promise<unknown>) => { setFailed(false); try { await action(); } catch { setFailed(true); } };
  const items = picks.map(pick => ({ itemKind: 'ayah' as const, itemRef: pick.itemRef, label: pick.label }));
  const toggle = (id: string, all: boolean) => guard(async () => { if (!all) await personalLists.addMany(id, items); else for (const pick of picks) await personalLists.removeItem(id, 'ayah', pick.itemRef); });
  const create = () => name.trim() && guard(async () => { const list = await personalLists.create(name); await personalLists.addMany(list.id, items); setName(''); });
  return <QuranPopover at={at} title={t('quranMenuSave')} about={about} onClose={onClose} dir={dir} t={t} data-quran-list-chooser="">
    <div role="group" aria-label={t('quranMenuSave')} className="min-h-0 flex-1 overflow-y-auto">{lists.map((list, index) => {
      const held = picks.filter(pick => membership[pick.itemRef]?.includes(list.id)).length, all = picks.length > 0 && held === picks.length;
      return <button key={list.id} type="button" role="checkbox" aria-checked={all ? true : held ? 'mixed' : false} data-list-choice={list.id} {...(index === 0 ? { 'data-first': '' } : {})} onClick={() => void toggle(list.id, all)} className={line}>
        <span aria-hidden="true" className={`grid size-4.5 shrink-0 place-items-center rounded-md border ${held ? 'border-primary bg-primary text-primary-contrast' : 'border-border'}`}>{all ? <Check className="size-3.5" /> : held ? <Minus className="size-3.5" /> : null}</span>
        <span dir="auto" className="min-w-0 flex-1 truncate">{listName(list, t)}</span>{list.id === STARRED_LIST_ID && <Star className="size-3.5 shrink-0 text-amber-500" fill="currentColor" aria-hidden="true" />}<span className="text-xs tabular-nums text-muted">{list.counts.ayah || ''}</span></button>;
    })}</div>
    <form className="mt-1 flex items-center gap-1 border-t border-subtle pt-2" onSubmit={event => { event.preventDefault(); void create(); }}>
      <input dir="auto" value={name} maxLength={120} data-list-choice-new onChange={event => setName(event.target.value)} placeholder={t('quranListNew')} aria-label={t('quranListNew')} className="min-w-0 flex-1 rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-sm" />
      <button type="submit" disabled={!name.trim()} title={t('listsCreate')} aria-label={t('listsCreate')} className="cursor-pointer rounded-lg bg-primary p-2 text-primary-contrast disabled:cursor-default disabled:opacity-40"><Plus className="size-4" /></button>
    </form>
    {failed && <p role="alert" className="px-2 pt-1 text-xs text-danger">{t('listsActionFailed')}</p>}
  </QuranPopover>;
}

export function PlaceSwatches({ value, onChange, t }: { value: PlaceColor; onChange: (color: PlaceColor) => void; t: Translate }) {
  return <div role="radiogroup" aria-label={t('markColor')} className="flex gap-1">{PLACE_COLORS.map(color => <button key={color} type="button" role="radio" aria-checked={value === color} data-place-color={color} title={t(`quranPlaceColor_${color}` as TranslationKey)} aria-label={t(`quranPlaceColor_${color}` as TranslationKey)} onClick={() => onChange(color)} className="cursor-pointer rounded-full p-1 focus-visible:outline-2 focus-visible:outline-focus aria-checked:ring-2 aria-checked:ring-current"><span className="block size-4 rounded-full" style={{ background: PLACE_FILL[color] }} /></button>)}</div>;
}

/** The reader's bookmarks: one that exists is moved to the ayah, as in a real Mushaf, or a new one is made. */
export function QuranPlaceChooser({ reference, about, at, places, onClose, dir, t, labelOf }: { reference: { surah: number; ayah: number }; about: string; at: Point; places: ReturnType<typeof useQuranPlaces>; onClose: () => void; dir: 'rtl' | 'ltr'; t: Translate; labelOf: (reference: { surah: number; ayah: number }) => string }) {
  const own = places.places.filter(place => place.kind === 'own');
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<PlaceColor | null>(null);
  const color = picked ?? freeColor(places.places.map(place => place.color));
  const here = (place: QuranPlaceMark) => place.surah === reference.surah && place.ayah === reference.ayah;
  return <QuranPopover at={at} title={t('quranMenuBookmark')} about={about} onClose={onClose} dir={dir} t={t} data-quran-place-chooser="">
    {own.length > 0 && <div className="min-h-0 flex-1 overflow-y-auto">{own.map(place => <div key={place.id} className="group/row flex items-center">
      <button type="button" data-place-choice={place.id} aria-pressed={here(place)} onClick={() => { if (here(place)) places.remove(place.id); else { places.put({ id: place.id, ...reference }); onClose(); } }} className={line}>
        <Ribbon color={place.color} /><span className="min-w-0 flex-1"><span dir="auto" className="block truncate">{place.name || t('quranPlaceUnnamed')}</span><span className="block truncate text-xs text-muted">{here(place) ? t('quranPlaceHere') : <>{t('quranPlaceMove')} · <bdi>{labelOf(place)}</bdi></>}</span></span>
        {here(place) && <Trash2 className="size-4 shrink-0 text-muted" aria-hidden="true" />}</button></div>)}</div>}
    <form className={`space-y-2 px-1 pt-2 ${own.length ? 'mt-1 border-t border-subtle' : ''}`} onSubmit={event => { event.preventDefault(); places.put({ name, color, ...reference }); onClose(); }}>
      <input dir="auto" {...(own.length ? {} : { 'data-first': '' })} data-place-name value={name} maxLength={MOST_PLACE_NAME} onChange={event => setName(event.target.value)} placeholder={t('quranPlaceName')} aria-label={t('quranPlaceName')} className="w-full rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-sm" />
      <div className="flex items-center justify-between gap-2"><PlaceSwatches value={color} onChange={setPicked} t={t} />
        <button type="submit" data-place-new title={t('quranPlaceNew')} aria-label={t('quranPlaceNew')} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-contrast"><BookmarkPlus className="size-4" aria-hidden="true" />{t('quranPlacePut')}</button></div>
    </form>
  </QuranPopover>;
}

/** A small ribbon in a bookmark's colour. */
export function Ribbon({ color, className = 'h-4.5 w-2.5' }: { color: PlaceColor; className?: string }) {
  return <svg aria-hidden="true" viewBox="0 0 10 18" preserveAspectRatio="none" className={`shrink-0 ${className}`}><path d="M0 0H10V18L5 13.6L0 18Z" fill={PLACE_FILL[color]} /></svg>;
}
