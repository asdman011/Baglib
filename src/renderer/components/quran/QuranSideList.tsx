'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Search, X } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import type { QuranBookmark } from '../../utils/quran-bookmarks';
import type { QuranSide } from './quran-view-prefs';
import { HIZB_STARTS, JUZ_STARTS } from '../../../shared/quran-divisions';
import { quranReferenceLabel } from '../../utils/quran-reference-label';
import { normalizeArabicText } from '../../../shared/utils/text-normalizer';

type Surah = { number: number; count: number; arabic?: string; name?: string };
type Reference = { surah: number; ayah: number };

/** The surahs, the juz and what was saved, at the side of the page. */
export function QuranSideList({ side, onSide, onClose, surahs, surahPages, juzPages, now, page, bookmarks, failed, lists, onGo, lang, t }: {
  side: QuranSide; onSide: (side: QuranSide) => void; onClose: () => void;
  surahs: Surah[]; surahPages: number[]; juzPages: number[]; now: number; page: number;
  bookmarks: QuranBookmark[]; failed: boolean; lists?: React.ReactNode; onGo: (reference: Reference) => void;
  lang: 'ar' | 'en'; t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}) {
  const [query, setQuery] = useState('');
  const number = new Intl.NumberFormat(lang, { useGrouping: false });
  const plain = (text: string) => normalizeArabicText(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const found = useMemo(() => { const wanted = plain(query); return surahs.filter(surah => !wanted || String(surah.number) === wanted || plain(surah.arabic ?? '').includes(wanted) || plain(surah.name ?? '').includes(wanted)); }, [surahs, query]);
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => { current.current?.scrollIntoView?.({ block: 'nearest' }); }, [now, side]);
  const juz = juzPages.findLastIndex(start => start <= page);
  const row = (active: boolean) => `flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-start leading-relaxed focus-visible:outline-2 focus-visible:outline-focus ${active ? 'bg-primary/12 font-bold text-primary-text' : 'hover:bg-canvas'}`;
  const mark = 'grid size-7 shrink-0 place-items-center rounded-lg bg-canvas text-xs tabular-nums text-muted';
  return <aside data-quran-side={side} aria-label={t('quranContents')} className="flex w-64 shrink-0 flex-col border-e border-subtle bg-surface max-md:absolute max-md:inset-y-0 max-md:start-0 max-md:z-30 max-md:shadow-xl">
    <div className="flex items-center gap-1 p-2">
      <div role="tablist" aria-label={t('quranContents')} className="flex flex-1 rounded-xl bg-canvas p-0.5">
        {([['surahs', 'quranSurahs'], ['juz', 'quranJuz'], ['saved', 'quranSaved']] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={side === id} data-quran-side-tab={id} onClick={() => onSide(id)} className="flex-1 cursor-pointer rounded-lg px-2 py-1.5 text-xs font-semibold text-muted focus-visible:outline-2 focus-visible:outline-focus aria-selected:bg-surface aria-selected:text-main aria-selected:shadow-sm">{t(label)}</button>)}
      </div>
      <button type="button" data-quran-side-close onClick={onClose} title={t('close')} aria-label={t('close')} className="cursor-pointer rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main"><X className="size-4" /></button>
    </div>
    {side === 'surahs' && <label className="mx-2 mb-1 flex items-center gap-2 rounded-xl border border-subtle bg-canvas px-2.5 py-1.5"><Search className="size-3.5 shrink-0 text-muted" aria-hidden="true" /><input data-quran-surah-search value={query} dir="auto" onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && found[0]) { onGo({ surah: found[0].number, ayah: 1 }); setQuery(''); } }} placeholder={t('quranFindSurah')} aria-label={t('quranFindSurah')} className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>}
    <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain p-2 text-sm">
      {side === 'surahs' && found.map(surah => <button key={surah.number} ref={surah.number === now ? current : undefined} type="button" data-quran-surah={surah.number} aria-current={surah.number === now ? 'true' : undefined} onClick={() => { onGo({ surah: surah.number, ayah: 1 }); setQuery(''); }} className={row(surah.number === now)}>
        <span className={mark}>{number.format(surah.number)}</span>
        <span className="min-w-0 flex-1 truncate">{(lang === 'ar' ? surah.arabic : surah.name) || t('quranSurahNumber', { number: surah.number })}</span>
        {surahPages[surah.number - 1] && <span className="text-xs font-normal tabular-nums text-muted">{number.format(surahPages[surah.number - 1])}</span>}
      </button>)}
      {side === 'juz' && JUZ_STARTS.map((start, index) => { const [surah, ayah] = start.split(':').map(Number), entry = surahs.find(item => item.number === surah); return <div key={start}><button ref={index === juz ? current : undefined} type="button" data-quran-juz={index + 1} aria-current={index === juz ? 'true' : undefined} onClick={() => onGo({ surah, ayah })} className={row(index === juz)}>
        <span className={mark}>{number.format(index + 1)}</span>
        <span className="min-w-0 flex-1 truncate">{(lang === 'ar' ? entry?.arabic : entry?.name) || t('quranSurahNumber', { number: surah })} <bdi className="text-xs font-normal text-muted">{number.format(ayah)}</bdi></span>
        {juzPages[index] && <span className="text-xs font-normal tabular-nums text-muted">{number.format(juzPages[index])}</span>}
      </button><span className="flex gap-1 ps-11">{[index * 2, index * 2 + 1].map(hizb => <button key={hizb} type="button" data-quran-hizb={hizb + 1} onClick={() => { const [at, verse] = HIZB_STARTS[hizb].split(':').map(Number); onGo({ surah: at, ayah: verse }); }} className="cursor-pointer rounded-md px-1.5 py-0.5 text-xs text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus">{t('quranHizb')} {number.format(hizb + 1)}</button>)}</span></div>; })}
      {side === 'saved' && <>
        {failed ? <p role="alert" className="p-3 leading-loose">{t('quranStorageError')}</p> : bookmarks.length ? bookmarks.map(bookmark => <button key={bookmark.target} type="button" data-quran-bookmark={bookmark.target} onClick={() => onGo(bookmark)} className={row(false)}><Bookmark className="size-4 shrink-0 text-amber-600" aria-hidden="true" /><bdi className="min-w-0 flex-1 truncate">{quranReferenceLabel({ surah: bookmark.surah, from: bookmark.ayah, to: bookmark.ayah }, lang)}</bdi></button>)
          : <p className="p-3 leading-loose text-muted">{t('quranSavedEmpty')}</p>}
        {lists}
      </>}
    </div>
  </aside>;
}
