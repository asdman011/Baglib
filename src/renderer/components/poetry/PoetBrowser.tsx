'use client';
import React, { useEffect, useState } from 'react';
import type { PoetSummary } from '../../../shared/types/poetry';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { ContextMenu } from '../ui/ContextMenu';
import { PoemDeckDialog, type PoemDeckSource } from '../knowledge/PoemDeckDialog';

export function PoetBrowser({ language, era, location, onPoet }: { language: 'ar' | 'en'; era: string; location: string; onPoet: (id: number) => void }) {
  const { t, lang } = useThemeLanguage();
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<{ items: PoetSummary[]; total: number; offset: number }>({ items: [], total: 0, offset: 0 });
  const [failed, setFailed] = useState(false);
  const [poemDeck, setPoemDeck] = useState<PoemDeckSource | null>(null);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      void window.electronAPI.poetry.poets({ language, era: era || undefined, location: location || undefined, query, offset }).then(response => {
        if (!alive) return;
        if (response.ok) { setResult(response.data); setFailed(false); } else setFailed(true);
      }).catch(() => { if (alive) setFailed(true); });
    }, 100);
    return () => { alive = false; clearTimeout(timer); };
  }, [language, era, location, query, offset]);
  return <aside aria-label={t('bayanPoets')} className="rounded-2xl border border-border bg-surface p-3 shadow-xs">
    <input type="search" dir="auto" aria-label={t('bayanPoetSearch')} placeholder={t('bayanPoetSearch')} value={query} onChange={event => { setQuery(event.target.value); setOffset(0); }} className="mb-3 w-full rounded border border-subtle bg-canvas p-2" />
    {failed && <p role="alert">{t('bayanUnavailable')}</p>}
    <div key={query} className="h-64 overflow-y-auto" onScroll={event => setOffset(Math.max(0, Math.floor(event.currentTarget.scrollTop / 64) - 3))}>
      <div className="relative" style={{ height: result.total * 64 }}>
        {result.items.map((poet, index) => <ContextMenu key={poet.id} items={[{ id: 'deck-poet', label: t('poetAddDeck'), onClick: () => setPoemDeck({ kind: 'poet', ref: String(poet.id), label: poet.name }) }]} data-poet-row={poet.id} className="absolute w-full" style={{ top: (result.offset + index) * 64, height: 64, insetInlineStart: 0 }}><button type="button" onClick={() => onPoet(poet.id)} className="h-full w-full overflow-hidden border-b border-subtle px-3 text-start transition-colors hover:bg-surface-raised">
          <span dir="auto" className="block truncate leading-relaxed">{poet.name}</span><span dir="auto" className="block truncate text-xs text-muted">{[poet.era, poet.location, poet.poemCount.toLocaleString(lang)].filter(Boolean).join(' · ')}</span>
        </button></ContextMenu>)}
      </div>
    </div>
    {poemDeck && <PoemDeckDialog open source={poemDeck} onClose={() => setPoemDeck(null)} />}
  </aside>;
}
