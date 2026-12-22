'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CircleAlert, Layers, Plus } from 'lucide-react';
import { useToast } from '../ui/Toast';
import { KNOWLEDGE_CARD_SAVED } from '../../libs/knowledge-card-context';
import { cardNeedsFront, type KnowledgeCard } from '../../../shared/types/knowledge-cards';
import { parseBookTarget } from '../../../shared/study-notes';
import { formatReaderNumber } from './reader-chrome-state';
import type { TranslationKey } from '../../translations';
import { formatCountText } from '../../../shared/count-format';
import { useThemeLanguage } from '../context/WorkspaceContext';

type T = (key: TranslationKey, params?: Record<string, string | number>) => string;

/** How many cards wait for a front, with Arabic's six number forms and English's two. */
export function needFrontLabel(count: number, lang: 'ar' | 'en', t: T): string {
  const form = (key: 'Zero' | 'One' | 'Two' | 'Few' | 'Many' | 'Other') => t(`readerCardsNeedFront${key}` as TranslationKey);
  return formatCountText(count, lang, {
    ar: { zero: form('Zero'), one: form('One'), two: form('Two'), few: form('Few'), many: form('Many'), other: form('Other') },
    en: { zero: form('Zero'), one: form('One'), other: form('Other') },
  }, { localizeDigits: lang === 'ar' });
}

/** The page or CFI a card points back to. */
function cardPlace(card: KnowledgeCard): { page: number | null; cfi: string | null } {
  const target = card.sourceRef ? parseBookTarget(card.sourceRef) : null;
  return { page: target?.page ?? null, cfi: target?.cfi ?? null };
}

function FrontEditor({ card, t, onSaved }: { card: KnowledgeCard; t: T; onSaved: (card: KnowledgeCard) => void }) {
  const { showToast } = useToast();
  const [front, setFront] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!front.trim() || busy) return;
    setBusy(true);
    try {
      const api = window.electronAPI.knowledgeCards;
      const updated = await api.update(card.id, {
        front: front.trim(), back: card.back, sourceKind: card.sourceKind, sourceRef: card.sourceRef ?? undefined,
        sourceLabel: card.sourceLabel ?? undefined, language: card.language ?? undefined, questionKind: card.questionKind ?? 'recall', payload: card.payload ?? null,
      }, card.cardRevision ?? 0);
      // With a front the card goes into its review deck.
      await api.setMemorizing(updated.id, true);
      window.dispatchEvent(new CustomEvent(KNOWLEDGE_CARD_SAVED));
      showToast({ message: t('readerCardsFrontSaved'), type: 'success' });
      onSaved({ ...updated, memorizing: true });
    } catch {
      showToast({ message: t('feedbackActionFailed'), type: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return <form data-reader-card-front-form className="flex items-end gap-1.5" onSubmit={event => { event.preventDefault(); void save(); }}>
    <textarea data-reader-card-front dir="auto" rows={1} value={front} onChange={event => setFront(event.target.value)}
      onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void save(); } }}
      placeholder={t('highlightCardQuestionPlaceholder')} aria-label={t('highlightCardFrontLabel')}
      className="min-h-9 flex-1 resize-y rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-sm leading-relaxed placeholder:text-muted/70 focus:border-primary focus:outline-hidden" />
    <button type="submit" data-reader-card-front-save disabled={busy || !front.trim()} className="rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{t('readerCardsSaveFront')}</button>
  </form>;
}

/**
 * KEY-651: every card made from this book, in the reader's side panel. Cards without a front wait here, out of review,
 * until the reader writes one; "Add all highlights as cards" turns each highlight without a card into one.
 */
export function ReaderCardsPanel({ workId, t, onJump, onAddHighlights, highlightsWithoutCard }: {
  workId: string;
  t: T;
  onJump: (page: number | null, cfi: string | null) => void;
  /** Makes a front-less card from every highlight that has none; resolves to how many were made. */
  onAddHighlights: () => Promise<number>;
  highlightsWithoutCard: number;
}) {
  const { showToast } = useToast();
  const { lang } = useThemeLanguage();
  const [cards, setCards] = useState<KnowledgeCard[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<'all' | 'front'>('all');
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const rows = await window.electronAPI.knowledgeCards.forWork(workId);
      setCards(Array.isArray(rows) ? rows : []);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [workId]);
  useEffect(() => {
    queueMicrotask(() => void load());
    const onSaved = () => void load();
    window.addEventListener(KNOWLEDGE_CARD_SAVED, onSaved);
    return () => window.removeEventListener(KNOWLEDGE_CARD_SAVED, onSaved);
  }, [load]);

  const needFront = useMemo(() => (cards ?? []).filter(cardNeedsFront).length, [cards]);
  const shown = useMemo(() => (cards ?? []).filter(card => filter === 'all' || cardNeedsFront(card)), [cards, filter]);

  const addHighlights = async () => {
    setAdding(true);
    try {
      const added = await onAddHighlights();
      showToast({ message: added ? t('readerCardsAddedHighlights', { count: formatReaderNumber(added, lang === 'ar' ? 'ar' : 'en') }) : t('readerCardsNoNewHighlights'), type: added ? 'success' : 'default' });
      await load();
    } catch {
      showToast({ message: t('feedbackActionFailed'), type: 'danger' });
    } finally {
      setAdding(false);
    }
  };

  return <section data-reader-cards className="flex h-full flex-col gap-3 p-3 text-sm">
    <p className="text-xs leading-relaxed text-muted">{t('readerCardsHint')}</p>
    <button type="button" data-reader-cards-add-highlights disabled={adding || highlightsWithoutCard === 0} onClick={() => void addHighlights()}
      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary-text hover:bg-primary/20 disabled:opacity-50">
      <Plus className="size-3.5" aria-hidden="true" />{t('readerCardsAddHighlights')}
    </button>
    {needFront > 0 && <div data-reader-cards-need-front={needFront} role="status" className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-800 dark:text-amber-200">
      <CircleAlert className="size-4 shrink-0" aria-hidden="true" /><span className="flex-1">{needFrontLabel(needFront, lang === 'ar' ? 'ar' : 'en', t)}</span>
    </div>}
    {cards && cards.length > 0 && <div role="group" className="flex gap-1">
      {(['all', 'front'] as const).map(value => <button key={value} type="button" data-reader-cards-filter={value} aria-pressed={filter === value} onClick={() => setFilter(value)}
        className={'rounded-full border px-2.5 py-0.5 text-[11px] ' + (filter === value ? 'border-primary bg-primary/15 font-semibold text-primary-text' : 'border-subtle text-muted hover:text-main')}>
        {t(value === 'all' ? 'readerCardsShowAll' : 'readerCardsShowNeedFront')}
      </button>)}
    </div>}
    {failed && <p role="alert" className="text-xs text-red-600">{t('feedbackActionFailed')}</p>}
    {cards && cards.length === 0 && <p data-reader-cards-empty className="text-xs leading-relaxed text-muted">{t('readerCardsEmpty')}</p>}
    <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto">
      {shown.map(card => {
        const place = cardPlace(card);
        const noFront = cardNeedsFront(card);
        return <li key={card.id} data-reader-card={card.id} data-reader-card-needs-front={noFront || undefined} className="space-y-1.5 rounded-xl border border-subtle bg-canvas/50 p-2.5">
          <div className="flex items-center gap-1.5 text-[10px] text-muted">
            <Layers className="size-3" aria-hidden="true" />
            <span className={noFront ? 'text-amber-700 dark:text-amber-300' : card.memorizing ? 'text-primary-text' : ''}>{t(noFront ? 'readerCardsNoFront' : card.memorizing ? 'readerCardsInReview' : 'readerCardsNotInReview')}</span>
            {(place.page || place.cfi) && <button type="button" data-reader-card-jump onClick={() => onJump(place.page, place.cfi)} className="ms-auto rounded px-1 py-0.5 hover:bg-surface hover:text-main" title={t('readerCardsGoTo')}>
              {place.page ? `${t('page')} ${formatReaderNumber(place.page, lang === 'ar' ? 'ar' : 'en')}` : t('readerCardsGoTo')}
            </button>}
          </div>
          {!noFront && <p dir="auto" className="font-semibold leading-relaxed break-words">{card.front}</p>}
          <p dir="auto" className="line-clamp-4 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted">{card.back}</p>
          {noFront && <FrontEditor card={card} t={t} onSaved={next => setCards(previous => previous?.map(item => item.id === next.id ? next : item) ?? previous)} />}
        </li>;
      })}
    </ul>
  </section>;
}
