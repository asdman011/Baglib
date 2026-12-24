'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KhatmahPlan } from '../../../shared/types/khatmah';
import { cleanPlaceName, freeColor, khatmahColors, khatmahPage, MOST_PLACES, parsePlaces, QURAN_PLACES_SETTING, type OwnPlace, type PlaceColor, type PlaceMarks } from '../../../shared/quran-place-marks';

/** A bookmark in the Mushaf: the reader's own, or a khatmah's, which stands where its reading goes on. */
export interface QuranPlaceMark { id: string; kind: 'own' | 'khatmah'; name: string; color: PlaceColor; surah: number; ayah: number; /** For a khatmah: the page in its own layout. */ page?: number; layout?: string }
export const PLACE_FILL: Record<PlaceColor, string> = { red: '#b4232f', green: '#2f7d4f', blue: '#2b62ad', gold: '#b7811c', violet: '#7a4aa8', teal: '#1f7f86' };
const CHANGED = 'baglib:quran-places-changed';

export function useQuranPlaces(plans: readonly KhatmahPlan[], profile: 'hafs' | 'warsh' | undefined) {
  const [marks, setMarks] = useState<PlaceMarks>({ own: [], khatmah: {} });
  const latest = useRef(marks);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => void window.electronAPI?.settings?.get(QURAN_PLACES_SETTING).then(value => { if (alive) { latest.current = parsePlaces(value); setMarks(latest.current); } }).catch(() => { if (alive) setFailed(true); });
    load();
    window.addEventListener(CHANGED, load);
    return () => { alive = false; window.removeEventListener(CHANGED, load); };
  }, []);
  const change = useCallback(async (edit: (before: PlaceMarks) => PlaceMarks) => {
    const next = parsePlaces(edit(latest.current));
    latest.current = next; setMarks(next); setFailed(false);
    try { await window.electronAPI.settings.set(QURAN_PLACES_SETTING, next); window.dispatchEvent(new CustomEvent(CHANGED)); } catch { setFailed(true); }
  }, []);
  // Where each khatmah goes on, as an ayah, so its bookmark is found in every layout and in Verse by verse.
  const goingOn = useMemo(() => plans.flatMap(plan => { const page = plan.binding.profile === profile ? khatmahPage(plan) : null; return page ? [{ id: plan.id, title: plan.title, script: plan.script, layout: plan.layout, page }] : []; }), [plans, profile]);
  const key = JSON.stringify(goingOn);
  const [begins, setBegins] = useState<Record<string, { surah: number; ayah: number }>>({});
  useEffect(() => {
    let alive = true;
    for (const plan of JSON.parse(key) as typeof goingOn) {
      void window.electronAPI?.quran?.mushafPage({ pack: plan.layout, page: plan.page, script: plan.script }).then(result => {
        if (!alive || !result.ok) return;
        // The first ayah that begins on the page; the one before it is already half read.
        const first = result.data.words.find(word => word.wordIndex === 1 && word.type !== 'aya-mark') ?? { surah: result.data.surahStart, ayah: result.data.ayahStart };
        setBegins(before => ({ ...before, [`${plan.id}:${plan.page}`]: { surah: first.surah, ayah: first.ayah } }));
      }).catch(() => {});
    }
    return () => { alive = false; };
  }, [key]);
  const colors = useMemo(() => khatmahColors(plans, marks), [plans, marks]);
  const places = useMemo<QuranPlaceMark[]>(() => [
    ...goingOn.flatMap(plan => { const at = begins[`${plan.id}:${plan.page}`]; return at ? [{ id: plan.id, kind: 'khatmah' as const, name: plan.title, color: colors.get(plan.id)!, ...at, page: plan.page, layout: plan.layout }] : []; }),
    ...marks.own.filter(item => item.profile === profile).map(item => ({ id: item.id, kind: 'own' as const, name: item.name, color: item.color, surah: item.surah, ayah: item.ayah })),
  ], [goingOn, begins, colors, marks.own, profile]);
  const put = useCallback((place: { id?: string; name?: string; color?: PlaceColor; surah: number; ayah: number }) => {
    const id = place.id ?? crypto.randomUUID();
    void change(before => {
      const old = before.own.find(item => item.id === id);
      if (!old && before.own.length >= MOST_PLACES) return before;
      const next: OwnPlace = { id, name: cleanPlaceName(place.name ?? old?.name), color: place.color ?? old?.color ?? freeColor([...before.own.map(item => item.color), ...Object.values(before.khatmah)]), profile: profile ?? 'hafs', surah: place.surah, ayah: place.ayah, updatedAt: new Date().toISOString() };
      return { ...before, own: old ? before.own.map(item => item.id === id ? next : item) : [...before.own, next] };
    });
    return id;
  }, [change, profile]);
  const edit = useCallback((mark: Pick<QuranPlaceMark, 'id' | 'kind'>, part: { name?: string; color?: PlaceColor }) => void change(before => mark.kind === 'khatmah'
    ? { ...before, khatmah: part.color ? { ...before.khatmah, [mark.id]: part.color } : before.khatmah }
    : { ...before, own: before.own.map(item => item.id === mark.id ? { ...item, ...part } : item) }), [change]);
  const remove = useCallback((id: string) => void change(before => ({ ...before, own: before.own.filter(item => item.id !== id) })), [change]);
  return { places, put, edit, remove, failed };
}
/** The bookmarks that stand on a page: a khatmah's by its page when the layout is its own, the others where their ayah begins. */
export function placesOnPage(places: readonly QuranPlaceMark[], page: { pageNumber: number; words: readonly { surah: number; ayah: number; wordIndex: number }[] }, layout: string | undefined): QuranPlaceMark[] {
  return places.filter(place => place.layout && place.layout === layout ? place.page === page.pageNumber : page.words.some(word => word.surah === place.surah && word.ayah === place.ayah && word.wordIndex === 1));
}
