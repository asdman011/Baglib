'use client';
import React, { useEffect, useState } from 'react';
import { Search, SearchX } from 'lucide-react';
import type { PoetSummary } from '../../../shared/types/poetry';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { ContextMenu } from '../ui/ContextMenu';
import { PoemDeckDialog, type PoemDeckSource } from '../knowledge/PoemDeckDialog';

export function PoetBrowser({ language, era, location, query, onPoet, onLookInPoems, onClearSearch }: {
  language: 'ar' | 'en';
  era: string;
  location: string;
  /** What the screen's own search holds (KEY-820). */
  query: string;
  onPoet: (id: number, name: string) => void;
  onLookInPoems?: () => void;
  onClearSearch?: () => void;
}) {
  const { t, lang } = useThemeLanguage();
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<{ items: PoetSummary[]; total: number; offset: number }>({ items: [], total: 0, offset: 0 });
  const [failed, setFailed] = useState(false);
  const [poemDeck, setPoemDeck] = useState<PoemDeckSource | null>(null);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    const timer = setTimeout(() => {
      void window.electronAPI.poetry.poets({ language, era: era || undefined, location: location || undefined, query, offset }).then(response => {
        if (!alive) return;
        setLoading(false);
        if (response.ok) { setResult(response.data); setFailed(false); } else setFailed(true);
      }).catch(() => { if (alive) { setLoading(false); setFailed(true); } });
    }, 100);
    return () => { alive = false; clearTimeout(timer); };
  }, [language, era, location, query, offset]);

  const hasQuery = Boolean(query.trim());
  const latinInArabic = language === 'ar' && /[a-zA-Z]/u.test(query) && !/[\u0600-\u06FF]/u.test(query);

  return <section aria-label={t('bayanPoets')} data-bayan-poets className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col py-3">
    {failed && <p role="alert" className="p-4 text-center text-sm text-danger">{t('bayanUnavailable')}</p>}
    {!failed && !loading && result.items.length === 0 ? (
      <div role="status" data-bayan-poets-empty className="m-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">
        <span className="grid size-12 place-items-center rounded-2xl border border-subtle bg-surface text-muted">
          <SearchX size={22} aria-hidden="true" />
        </span>
        <h2 className="font-display text-lg font-bold text-main">
          {hasQuery ? t('bayanNoPoetTitle') : t('bayanNoPoetsFilterTitle')}
        </h2>
        <p className="text-sm leading-relaxed text-muted">
          {t('bayanNoPoetHint')}
          {latinInArabic && <span className="mt-1 block">{t('bayanArabicLettersHint')}</span>}
        </p>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {hasQuery && onLookInPoems && (
            <button
              type="button"
              data-bayan-poets-look-in-poems
              onClick={onLookInPoems}
              className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-contrast"
            >
              <Search size={15} aria-hidden="true" />
              {t('bayanLookInPoems')}
            </button>
          )}
          {onClearSearch && (
            <button
              type="button"
              data-bayan-poets-clear
              onClick={onClearSearch}
              className="inline-flex min-h-9 items-center rounded-xl border border-subtle bg-surface px-4 text-sm font-medium text-main hover:bg-surface-raised"
            >
              {t('bayanClearSearch')}
            </button>
          )}
        </div>
      </div>
    ) : (
      <div key={query} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" onScroll={event => setOffset(Math.max(0, Math.floor(event.currentTarget.scrollTop / 64) - 3))}>
        <div className="relative" style={{ height: result.total * 64 }}>
          {result.items.map((poet, index) => <ContextMenu key={poet.id} items={[{ id: 'deck-poet', label: t('poetAddDeck'), onClick: () => setPoemDeck({ kind: 'poet', ref: String(poet.id), label: poet.name }) }]} data-poet-row={poet.id} className="absolute w-full" style={{ top: (result.offset + index) * 64, height: 64, insetInlineStart: 0 }}><button type="button" onClick={() => onPoet(poet.id, poet.name)} className="h-full w-full overflow-hidden border-b border-subtle px-3 text-start transition-colors hover:bg-surface-raised">
            <span dir="auto" className="block truncate leading-relaxed">{poet.name}</span><span dir="auto" className="block truncate text-xs text-muted">{[poet.era, poet.location, poet.poemCount.toLocaleString(lang)].filter(Boolean).join(' · ')}</span>
          </button></ContextMenu>)}
        </div>
      </div>
    )}
    {poemDeck && <PoemDeckDialog open source={poemDeck} onClose={() => setPoemDeck(null)} />}
  </section>;
}
