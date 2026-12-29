'use client';
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { PoetryDetail, PoetrySummary } from '../../../shared/types/poetry';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { openPoetryReference } from '../../utils/poetry-navigation';

export function PoetBiography({ poem, onClose, onPoet }: { poem: PoetryDetail; onClose: () => void; onPoet?: (id: number) => void }) {
  const { t } = useThemeLanguage();
  const closeButton = useRef<HTMLButtonElement>(null);
  const [after, setAfter] = useState(0);
  const [items, setItems] = useState<PoetrySummary[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => { closeButton.current?.focus(); }, []);
  useEffect(() => {
    setAfter(0);
    setItems([]);
    setNext(null);
  }, [poem.id, poem.poet_id, poem.language]);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    void window.electronAPI.poetry.search({ language: poem.language, poetId: poem.poet_id, after, limit: 40 }).then(result => {
      if (!alive) return;
      if (result.ok) {
        const filtered = result.data.items.filter(item => item.id !== poem.id);
        setItems(prev => (after === 0 ? filtered : [...prev, ...filtered.filter(item => !prev.some(p => p.id === item.id))]));
        setNext(result.data.next);
        setFailed(false);
      } else {
        setFailed(true);
      }
      setLoading(false);
    }).catch(() => { if (alive) { setFailed(true); setLoading(false); } });
    return () => { alive = false; };
  }, [poem.id, poem.poet_id, poem.language, after]);
  return <aside role="dialog" aria-modal="false" aria-label={t('bayanBiography')} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }} className="absolute bottom-4 end-4 top-20 z-30 flex w-[min(28rem,calc(100%-2rem))] flex-col rounded-xl border border-subtle bg-surface p-4 shadow-xl">
    <header className="mb-3 flex items-start justify-between gap-3"><h2 dir="auto" className="font-semibold leading-loose">{poem.poet_name}</h2><button ref={closeButton} type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-xs text-muted hover:bg-canvas hover:text-main">{t('bayanClose')}</button></header>
    <div className="min-h-0 flex-1 overflow-y-auto pb-20 leading-loose">
      <p dir="auto">{[poem.poet_era, poem.poet_location].filter(Boolean).join(' · ')}</p><p dir="auto" className="whitespace-pre-wrap break-words">{poem.poet_bio}</p>
      <h3 className="mt-5 font-semibold">{t('bayanOtherPoems')}</h3>
      {loading && items.length === 0 && <p role="status" className="text-sm text-muted">{t('bayanLoading')}</p>}{failed && <p role="alert" className="text-sm text-danger">{t('bayanUnavailable')}</p>}
      <ul aria-busy={loading}>{items.map(item => <li key={item.id} className="border-b border-subtle"><button type="button" disabled={loading} dir="auto" className="w-full p-2 text-start hover:bg-surface-raised" onClick={() => openPoetryReference({ poemId: item.id, from: 0, to: 0 })}>{item.title || item.poetName}<span className="block text-xs text-muted">{[item.meter, item.theme].filter(Boolean).join(' · ')}</span></button></li>)}</ul>
      {!failed && next !== null && (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            disabled={loading}
            data-bayan-poet-more
            onClick={() => setAfter(next)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-canvas px-4 py-2 text-xs font-medium text-main hover:bg-surface-raised disabled:opacity-50"
          >
            <ChevronDown size={14} aria-hidden="true" />
            {t('bayanShowMorePoems')}
          </button>
        </div>
      )}
      {onPoet && <button type="button" className="mt-3 text-sm text-primary-text underline" onClick={() => onPoet(poem.poet_id)}>{t('bayanPoetPoems')}</button>}
    </div>
  </aside>;
}
