'use client';

import React, { useEffect, useState } from 'react';
import { useOptionalTab, useThemeLanguage } from '../context/WorkspaceContext';
import { isTabEventTarget } from '../../utils/study-navigation';
import { useOpenStudyLink, type LinkOpenOptions } from '../../utils/use-study-link';
import { peekRevisionIntent, REVISION_INTENT_EVENT, takeRevisionIntent } from '../../libs/revision-intent';
import { queueAnkiView, SavedCardsPanel } from './SavedCardsPanel';
import { SrsReviewScreen } from './SrsReviewScreen';

/**
 * Knowledge cards in a view of their own, apart from the notes log (the user's request of 2026-12-03).
 * The decks and the reviewer used to be two tabs of the Notes view.
 */
export function KnowledgeCardsView() {
  const { dir } = useThemeLanguage();
  const [mode, setMode] = useState<'cards' | 'review'>('cards');
  const [reviewDeckId, setReviewDeckId] = useState<string | null>(null);
  const [initialSearch, setInitialSearch] = useState('');
  const { openLink } = useOpenStudyLink();
  const tab = useOptionalTab();
  const tabRef = React.useRef(tab);
  useEffect(() => { tabRef.current = tab; }, [tab]);

  useEffect(() => {
    const startReview = (deckId: string | null) => { setReviewDeckId(deckId); setMode('review'); };
    const handleStartReview = (e: Event) => {
      if (!isTabEventTarget(tabRef.current, e)) return;
      startReview((e as CustomEvent<{ deckId?: string | null }>).detail?.deckId ?? null);
    };
    const handleShowCards = (e: Event) => { if (isTabEventTarget(tabRef.current, e)) setMode('cards'); };
    const handleNewCard = (e: Event) => {
      if (!isTabEventTarget(tabRef.current, e)) return;
      queueAnkiView({ view: 'add' });
      setMode('cards');
    };
    // KEY-412: "Revise next" asks to review a deck, or to open the narrator deck dialog (in the deck list).
    const handleRevisionIntent = (e?: Event) => {
      if (e && !isTabEventTarget(tabRef.current, e)) return;
      const review = takeRevisionIntent('review');
      if (review) startReview(review.deckId);
      else if (peekRevisionIntent()?.kind === 'narrators') setMode('cards');
    };
    handleRevisionIntent();
    window.addEventListener(REVISION_INTENT_EVENT, handleRevisionIntent);
    window.addEventListener('baglib:start-review', handleStartReview);
    window.addEventListener('baglib:open-cards', handleShowCards);
    window.addEventListener('baglib:new-card', handleNewCard);
    return () => {
      window.removeEventListener(REVISION_INTENT_EVENT, handleRevisionIntent);
      window.removeEventListener('baglib:start-review', handleStartReview);
      window.removeEventListener('baglib:open-cards', handleShowCards);
      window.removeEventListener('baglib:new-card', handleNewCard);
    };
  }, []);

  const openTarget = async (target: string, options?: LinkOpenOptions) => {
    try { await openLink(target, options); } catch { /* the reviewer stays open; the link's own view reports what is missing */ }
  };

  return (
    <section data-knowledge-cards-view className="flex-1 min-h-0 flex flex-col bg-canvas overflow-hidden" dir={dir}>
      {mode === 'cards' ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <SavedCardsPanel
            key={initialSearch}
            initialSearch={initialSearch}
            onStartReview={(deckId) => { setReviewDeckId(deckId ?? null); setMode('review'); }}
          />
        </div>
      ) : (
        <SrsReviewScreen
          key={reviewDeckId ?? 'all'}
          deckId={reviewDeckId}
          onReviewDeck={setReviewDeckId}
          onClose={() => { setReviewDeckId(null); setMode('cards'); }}
          onCompareSimilar={(term) => { setReviewDeckId(null); setInitialSearch(term); setMode('cards'); }}
          onNavigateSource={openTarget}
        />
      )}
    </section>
  );
}
