'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { TranslationKey } from '../../translations';
import type { QuranSearchHit } from '../../../shared/types/quran';
import { JUZ_STARTS } from '../../../shared/quran-divisions';
import { parseQuranReference } from '../../../shared/quran-reference';
import { lineSide } from '../../../shared/line-side';
import { normalizeArabicText } from '../../../shared/utils/text-normalizer';
import { BarSearch } from '../ui/ScreenBar';

type Reference = { surah: number; ayah: number };
interface Place { key: string; title: string; detail?: string; text?: string; go: () => void }

const digits = (value: string) => value.replace(/[٠-٩]/gu, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/[۰-۹]/gu, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
const plain = (text: string) => normalizeArabicText(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * KEY-820: one field in the Quran's bar for going somewhere and for looking for words: "2:255", "kahf 10", "page 300", a
 * number, the name of a surah, or words of an ayah or of its translation. Enter opens the first of what is found.
 */
export function QuranBarSearch({ script, profile, translation, surahs, pages, onGo, onPage, requested, lang, t }: {
  script: string; profile: 'hafs' | 'warsh'; translation: string; surahs: { number: number; arabic?: string; name?: string }[];
  /** How many pages there are; 0 where there is no Mushaf to open them in. */ pages: number;
  onGo: (reference: Reference) => void; onPage: (page: number) => void;
  /** External request (QRN-14: "Search the text of the Quran" from the surahs sidebar). */
  requested?: { text: string; key: number } | null;
  lang: 'ar' | 'en'; t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [found, setFound] = useState<{ key: string; hits: QuranSearchHit[]; failed?: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [lastRequestedKey, setLastRequestedKey] = useState(0);
  if (requested && requested.key !== lastRequestedKey) {
    setLastRequestedKey(requested.key);
    setQuery(requested.text);
    setAt(0);
    setOpen(true);
  }
  useEffect(() => {
    if (!requested?.key) return;
    box.current?.querySelector<HTMLInputElement>('[data-quran-bar-search]')?.focus();
  }, [requested?.key]);
  const id = useId();
  const wanted = query.trim(), key = `${script}|${translation}|${wanted}`;
  const number = useMemo(() => new Intl.NumberFormat(lang, { useGrouping: false }), [lang]);
  const nameOf = (surah: number) => { const item = surahs.find(entry => entry.number === surah); return (lang === 'ar' ? item?.arabic : item?.name) || t('quranSurahNumber', { number: surah }); };
  const typed = digits(wanted), page = /^(?:page|p\.?|صفحة|ص)\s*(\d{1,3})$/iu.exec(typed)?.[1], bare = /^\d{1,3}$/u.test(typed) ? Number(typed) : 0;
  const reference = wanted && !bare ? parseQuranReference(wanted, profile) : null;
  // A surah's name can also be a word of the ayahs ("الكهف"), so only a number rules the words out.
  const words = !!wanted && !page && !bare && !/\d/u.test(typed) && wanted.replace(/[^\p{L}]/gu, '').length > 1;

  useEffect(() => {
    if (!words || !script) return;
    let alive = true;
    const timer = setTimeout(() => {
      void window.electronAPI.quran.searchAyahs({ script, text: wanted, includeScript: true, translations: translation ? [translation] : [] })
        .then(result => { if (alive) setFound({ key, hits: result.ok ? result.data : [], failed: !result.ok }); }, () => { if (alive) setFound({ key, hits: [], failed: true }); });
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [words, script, translation, wanted, key]);
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const places: Place[] = [];
  const goPage = Number(page ?? bare);
  if (goPage >= 1 && goPage <= pages) places.push({ key: 'page', title: `${t('quranPage')} ${number.format(goPage)}`, go: () => onPage(goPage) });
  if (bare >= 1 && bare <= 114) places.push({ key: 'surah', title: nameOf(bare), detail: `${t('quranSurah')} ${number.format(bare)}`, go: () => onGo({ surah: bare, ayah: 1 }) });
  if (bare >= 1 && bare <= 30) { const [surah, ayah] = JUZ_STARTS[bare - 1].split(':').map(Number); places.push({ key: 'juz', title: `${t('quranJuz')} ${number.format(bare)}`, detail: `${nameOf(surah)} ${number.format(ayah)}`, go: () => onGo({ surah, ayah }) }); }
  if (reference) places.push({ key: 'reference', title: `${nameOf(reference.surah)} ${number.format(reference.from)}`, detail: `${number.format(reference.surah)}:${number.format(reference.from)}`, go: () => onGo({ surah: reference.surah, ayah: reference.from }) });
  if (words || reference) { const name = plain(wanted.replace(/\d+/gu, '')); if (name) for (const surah of surahs.filter(item => plain(item.arabic ?? '').includes(name) || plain(item.name ?? '').includes(name)).slice(0, 5)) if (surah.number !== reference?.surah) places.push({ key: `s${surah.number}`, title: nameOf(surah.number), detail: `${t('quranSurah')} ${number.format(surah.number)}`, go: () => onGo({ surah: surah.number, ayah: 1 }) }); }
  const current = found?.key === key ? found : null;
  for (const hit of words ? current?.hits.slice(0, 60) ?? [] : []) places.push({ key: `${hit.source?.id ?? ''}:${hit.surah}:${hit.ayah}`, title: `${nameOf(hit.surah)} ${number.format(hit.ayah)}`, text: hit.text, go: () => onGo({ surah: hit.surah, ayah: hit.ayah }) });
  const chosen = Math.min(at, places.length - 1), waiting = words && !current;
  const go = (place: Place | undefined) => { if (!place) return; place.go(); setOpen(false); setQuery(''); (document.activeElement as HTMLElement | null)?.blur(); };
  const shown = open && !!wanted;

  return <div ref={box} className="flex min-w-24 flex-1">
    <BarSearch value={query} onChange={value => { setQuery(value); setAt(0); setOpen(true); }} placeholder={t('quranBarSearch')} label={t('quranSearchReferenceHint')}
      inputProps={{ 'data-quran-bar-search': true, role: 'combobox', 'aria-expanded': shown, 'aria-controls': id, 'aria-activedescendant': shown && places.length ? `${id}-${chosen}` : undefined, onFocus: () => setOpen(true), onKeyDown: event => {
        if (event.key === 'Escape') { if (shown) { event.preventDefault(); event.stopPropagation(); setOpen(false); } return; }
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); go(places[chosen]); return; }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' || !places.length) return;
        event.preventDefault();
        const next = (chosen + (event.key === 'ArrowDown' ? 1 : -1) + places.length) % places.length;
        setAt(next); document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: 'nearest' });
      } }}>
      {shown && <div id={id} role="listbox" aria-label={t('quranGlobalSearch')} data-quran-bar-results className="absolute inset-x-0 top-full z-50 mt-1 max-h-[min(32rem,70dvh)] min-w-72 overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface p-1.5 text-sm shadow-2xl">
        {places.map((place, index) => <button key={place.key} id={`${id}-${index}`} type="button" role="option" aria-selected={index === chosen} tabIndex={-1} data-quran-bar-result={place.key} onMouseMove={() => setAt(index)} onMouseDown={event => event.preventDefault()} onClick={() => go(place)}
          className="block w-full cursor-pointer rounded-lg px-3 py-2 text-start aria-selected:bg-text/6">
          <span className="flex items-baseline gap-3"><span className={`min-w-0 flex-1 truncate ${place.text ? 'text-[13px] text-citation' : 'font-medium'}`}>{place.text ? '— ' : ''}{place.title}</span>{place.detail && <span className="shrink-0 text-xs tabular-nums text-text-muted">{place.detail}</span>}</span>
          {place.text && <span dir={lineSide(place.text)} className={`line-clamp-2 text-start ${lineSide(place.text) === 'rtl' ? 'font-reading text-lg leading-[1.9]' : 'leading-relaxed'}`}>{place.text}</span>}
        </button>)}
        {(waiting || !places.length) && <p role="status" className="px-3 py-2 text-text-muted">{t(waiting ? 'quranLoading' : current?.failed ? 'quranReaderError' : 'quranBarNothing')}</p>}
      </div>}
    </BarSearch>
  </div>;
}
