'use client';

import React, { useEffect, useRef, useState } from 'react';
import { BarChart3, ChevronRight, Copy, GalleryHorizontal, Info, Languages, Layers, Library, ListTree, Maximize2, Minimize2, MoreHorizontal, Settings, Target, type LucideIcon } from 'lucide-react';
import type { TranslationKey } from '../../translations';

export interface QuranChoice { id: string; label: TranslationKey; value: string; options: { value: string; label: string }[]; /** May be turned off. */ off?: boolean; onChange: (value: string) => void }
export type QuranPlace = 'khatmah' | 'frequency' | 'resources';

/** "More": what the Quran screen shows, what it uses, and where else to go. */
export function QuranOptions({ themes, onThemes, themesIn, onThemesIn, floating, onFloating, onLists, meaning, onMeaning, gharib, fullscreen, onFullscreen, onCopyPage, onIntro, onPlace, onSettings, choices, note, t }: {
  /** Undefined where there is no page to tint. */
  themes?: boolean; onThemes: (on: boolean) => void; /** Undefined while the themes are installed in one language only. */ themesIn?: 'ui' | 'ar' | 'en'; onThemesIn: (choice: 'ui' | 'ar' | 'en') => void; /** Undefined outside the Mushaf. */ floating?: boolean; onFloating: (on: boolean) => void; onLists: () => void;
  /** What a word means beside its button; `gharib` is the Arabic book of uncommon words, null while none is installed. */
  meaning: 'off' | 'en' | 'ar'; onMeaning: (choice: 'off' | 'en' | 'ar') => void; gharib: string | null; fullscreen: boolean; onFullscreen: () => void; onCopyPage?: () => void; onIntro: () => void;
  onPlace: (place: QuranPlace) => void; onSettings: () => void; choices: QuranChoice[]; note?: React.ReactNode;
  t: (key: TranslationKey) => string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key, true); };
  }, [open]);
  const line = 'flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-start text-sm leading-relaxed hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus';
  const row = (id: string, Icon: LucideIcon, label: TranslationKey, onClick: () => void, on?: boolean, leads = false) => <button type="button" data-quran-option={id} role={on === undefined ? undefined : 'switch'} aria-checked={on} onClick={() => { onClick(); if (on === undefined) setOpen(false); }} className={line}>
    <Icon className="size-4 shrink-0 text-muted" aria-hidden="true" /><span className="flex-1">{t(label)}</span>
    {on !== undefined && <span aria-hidden="true" className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${on ? 'bg-primary' : 'bg-border'}`}><span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-[inset-inline-start] ${on ? 'start-[1.125rem]' : 'start-0.5'}`} /></span>}
    {leads && <ChevronRight className="size-4 shrink-0 text-muted rtl:rotate-180" aria-hidden="true" />}
  </button>;
  const title = (label: TranslationKey) => <h3 className="px-2.5 pb-1 text-xs font-semibold text-muted">{t(label)}</h3>;
  return <div ref={root} className="relative shrink-0">
    <button ref={trigger} type="button" data-quran-options aria-haspopup="dialog" aria-expanded={open} title={t('quranMore')} aria-label={t('quranMore')} onClick={() => setOpen(shown => !shown)} className="cursor-pointer rounded-lg p-2 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus aria-expanded:bg-canvas aria-expanded:text-main"><MoreHorizontal className="size-4.5" /></button>
    {open && <div role="dialog" aria-label={t('quranMore')} data-quran-options-panel className="absolute end-0 top-full z-50 mt-2 max-h-[min(38rem,75dvh)] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-2xl border border-subtle bg-surface p-2 text-main shadow-xl">
      <section className="pb-2">{title('quranOptionsPage')}
        {themes !== undefined && row('themes', Layers, 'quranThemes', () => onThemes(!themes), themes)}
        {themes && themesIn && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-2"><Languages className="size-4 shrink-0 text-muted" aria-hidden="true" /><span id="quran-themes-in-label" className="min-w-24 flex-1 text-sm leading-relaxed">{t('quranThemesIn')}</span>
          <div role="radiogroup" aria-labelledby="quran-themes-in-label" data-quran-themes-in-choice={themesIn} className="flex rounded-lg bg-canvas p-0.5 text-xs">{([['ui', 'quranThemesInUi'], ['en', 'quranMeaningEnglish'], ['ar', 'quranMeaningArabic']] as const).map(([id, label], index, all) => <button key={id} type="button" role="radio" aria-checked={themesIn === id} tabIndex={themesIn === id ? 0 : -1} data-quran-themes-in={id} onClick={() => onThemesIn(id)} onKeyDown={event => { if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return; event.preventDefault(); event.stopPropagation(); const next = (index + ((event.key === 'ArrowRight') === (document.documentElement.dir === 'rtl') ? -1 : 1) + 3) % 3; onThemesIn(all[next][0]); (event.currentTarget.parentElement?.children[next] as HTMLElement).focus(); }} className="cursor-pointer rounded-md px-2 py-1 text-muted focus-visible:outline-2 focus-visible:outline-focus aria-checked:bg-surface aria-checked:font-semibold aria-checked:text-main aria-checked:shadow-sm">{t(label)}</button>)}</div>
        </div>}
        {floating !== undefined && row('floating', GalleryHorizontal, 'quranFloatingPages', () => onFloating(!floating), floating)}
        {row('fullscreen', fullscreen ? Minimize2 : Maximize2, fullscreen ? 'quranExitFullscreen' : 'quranEnterFullscreen', onFullscreen)}
        {onCopyPage && row('copy-page', Copy, 'quranCopyPage', onCopyPage)}
        {row('intro', Info, 'quranSurahIntro', onIntro)}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-2"><Languages className="size-4 shrink-0 text-muted" aria-hidden="true" /><span id="quran-meaning-label" className="min-w-24 flex-1 text-sm leading-relaxed">{t('quranMeaningOption')}</span>
          <div role="radiogroup" aria-labelledby="quran-meaning-label" data-quran-meaning-choice={meaning} className="flex rounded-lg bg-canvas p-0.5 text-xs">{([['off', 'quranOff'], ['en', 'quranMeaningEnglish'], ['ar', 'quranMeaningArabic']] as const).map(([id, label], index, all) => <button key={id} type="button" role="radio" aria-checked={meaning === id} tabIndex={meaning === id ? 0 : -1} data-quran-meaning={id} onClick={() => onMeaning(id)} onKeyDown={event => { if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return; event.preventDefault(); event.stopPropagation(); const next = (index + ((event.key === 'ArrowRight') === (document.documentElement.dir === 'rtl') ? -1 : 1) + 3) % 3; onMeaning(all[next][0]); (event.currentTarget.parentElement?.children[next] as HTMLElement).focus(); }} className="cursor-pointer rounded-md px-2 py-1 text-muted focus-visible:outline-2 focus-visible:outline-focus aria-checked:bg-surface aria-checked:font-semibold aria-checked:text-main aria-checked:shadow-sm">{t(label)}</button>)}</div>
          {meaning === 'ar' && <p data-quran-gharib={gharib ? 'ready' : 'missing'} className="w-full text-xs leading-relaxed text-muted">{gharib ? <>{t('quranGharibSource')} <bdi>{gharib}</bdi></> : <>{t('quranGharibMissing')} <button type="button" onClick={() => { setOpen(false); onPlace('resources'); }} className="cursor-pointer font-semibold text-primary-text underline">{t('quranBookGet')}</button></>}</p>}
        </div>
      </section>
      <section className="border-t border-subtle py-2">{title('quranOptionsGo')}
        {row('lists', ListTree, 'quranBarLists', onLists, undefined, true)}
        {row('khatmah', Target, 'khatmahTitle', () => onPlace('khatmah'), undefined, true)}
        {row('frequency', BarChart3, 'quranFrequencyTitle', () => onPlace('frequency'), undefined, true)}
        {row('resources', Library, 'quranBookGet', () => onPlace('resources'), undefined, true)}
        {row('settings', Settings, 'quranAllSettings', onSettings, undefined, true)}
      </section>
      {choices.length > 0 && <details className="group border-t border-subtle pt-2" data-quran-sources>
        <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-2.5 py-2 text-xs font-semibold text-muted hover:bg-canvas [&::-webkit-details-marker]:hidden"><span className="flex-1">{t('quranOptionsSources')}</span><ChevronRight className="size-4 transition-transform group-open:rotate-90 rtl:rotate-180 rtl:group-open:rotate-90" aria-hidden="true" /></summary>
        <div className="space-y-1 pt-1">{choices.map(choice => <label key={choice.id} className="flex items-center gap-3 px-2.5 py-1 text-sm"><span className="w-28 shrink-0 leading-relaxed">{t(choice.label)}</span>
          <select data-quran-choice={choice.id} value={choice.value} onChange={event => choice.onChange(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-xs">{choice.off && <option value="">{t('quranOff')}</option>}{choice.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>)}
          {note}</div>
      </details>}
    </div>}
  </div>;
}
