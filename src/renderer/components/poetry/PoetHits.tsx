'use client';
import React, { useEffect, useState } from 'react';
import { Feather } from 'lucide-react';
import type { PoetryAPI, PoetrySummary, PoetSummary } from '../../../shared/types/poetry';
import { normalizeArabicForSearch } from '../../../shared/poetry';
import { useThemeLanguage } from '../context/WorkspaceContext';

export type PoetHit = { query: string; poets: PoetSummary[]; poems: PoetrySummary[] };
const EMPTY: PoetHit = { query: '', poets: [], poems: [] };

/** BYN-05: whose name was typed. The poet of exactly this name comes alone; otherwise up to three, the one with the most
 * poems first. A name that stands only inside a longer word (such as «مر» in «عمرو») does not count. */
export function poetsNamed(poets: PoetSummary[], query: string): PoetSummary[] {
  const wanted = normalizeArabicForSearch(query).trim().split(/\s+/u).filter(Boolean);
  if (!wanted.length || wanted.join('').length < 3) return [];
  const words = (poet: PoetSummary) => normalizeArabicForSearch(poet.name).trim().split(/\s+/u);
  const exact = poets.filter(poet => words(poet).join(' ') === wanted.join(' '));
  if (exact.length === 1) return exact;
  const bare = (word: string) => word.replace(/^ال(?=.{2})/u, '');
  const isExact = (poet: PoetSummary) => Number(exact.includes(poet));
  return poets.filter(poet => { const own = words(poet).map(bare); return wanted.every(word => own.includes(bare(word))); })
    .sort((a, b) => isExact(b) - isExact(a) || b.poemCount - a.poemCount).slice(0, 3);
}

/** Whether the names mean one poet: exactly what was typed, or the same name in each collection of poems. */
export function onePoet(poets: PoetSummary[], query: string): boolean {
  const name = (text: string) => normalizeArabicForSearch(text).trim();
  return poets.length > 0 && (name(poets[0].name) === name(query) || poets.every(poet => name(poet.name) === name(poets[0].name)));
}

/** The poets for what was typed, and the first six poems when they are one poet. Empty while `query` is empty. */
export function usePoetHit(query: string, language: 'ar' | 'en'): PoetHit {
  const [hit, setHit] = useState<PoetHit>(EMPTY);
  useEffect(() => {
    let alive = true;
    const api: PoetryAPI | undefined = window.electronAPI?.poetry;
    if (!query || !api) return;
    const timer = setTimeout(() => void (async () => {
      const found = await api.poets({ query, language });
      const poets = found.ok ? poetsNamed(found.data.items, query) : [];
      const poems = onePoet(poets, query) ? await api.search({ language, poetId: poets[0].id, limit: 6 }) : null;
      if (alive) setHit({ query, poets, poems: poems?.ok ? poems.data.items : [] });
    })().catch(() => { if (alive) setHit(EMPTY); }), 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [query, language]);
  return query && hit.query === query ? hit : EMPTY;
}

export function PoetHits({ hit, card, onPoet }: { hit: PoetHit; card: (item: PoetrySummary) => React.ReactNode; onPoet: (poet: PoetSummary) => void }) {
  const { t, lang } = useThemeLanguage();
  const heading = 'mb-3 text-base font-semibold leading-loose';
  return <section data-bayan-poet-hits className="mx-auto mb-6 max-w-5xl">
    <h2 className={heading}>{t(hit.poets.length === 1 ? 'bayanPoetHit' : 'bayanPoetsHit')}</h2>
    <div className="flex flex-col gap-2">{hit.poets.map((poet, index) => <div key={poet.id} data-bayan-poet-hit={poet.id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-border bg-surface p-4 shadow-xs">
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-raised text-primary-text"><Feather className="size-5" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1"><p className="truncate text-lg font-semibold leading-loose"><bdi>{poet.name}</bdi></p><p className="text-xs leading-relaxed text-muted">{[poet.era, poet.location].filter(Boolean).map((part, place) => <React.Fragment key={place}>{place > 0 && ' · '}<bdi>{part}</bdi></React.Fragment>)}</p></div>
      <button type="button" data-bayan-poet-all onClick={() => onPoet(poet)} className={`min-h-10 cursor-pointer rounded-xl px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-focus ${index === 0 ? 'bg-primary text-primary-contrast' : 'border border-subtle bg-surface text-main hover:bg-surface-raised'}`}>{t('bayanPoetAllPoems')} · {poet.poemCount.toLocaleString(lang)}</button>
    </div>)}</div>
    {hit.poems.length > 0 && <>
      <h2 className={`${heading} mt-6`}>{t('bayanPoemsBy', { name: hit.poets[0].name })}</h2>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{hit.poems.map(card)}</div>
    </>}
  </section>;
}
