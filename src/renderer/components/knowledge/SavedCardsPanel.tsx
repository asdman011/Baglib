import React, { useCallback, useEffect, useState } from 'react';
import { featureEnabled } from '../../../shared/feature-flags';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { useAddons } from '../features/useAddons';
import { AddonRequiredCard } from '../features/AddonRequiredCard';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { KNOWLEDGE_CARD_SAVED } from '../../libs/knowledge-card-context';
import { AnkiTopBar } from './AnkiTopBar';
import { DeckManagerPanel } from './DeckManagerPanel';
import { DeckOverviewScreen } from './DeckOverviewScreen';
import { DeckOptionsModal } from './DeckOptionsModal';
import { RevisionBrowserPanel } from './RevisionBrowserPanel';
import { NoteEditorModal } from './NoteEditorModal';
import { NoteTypeManagerModal } from './NoteTypeManagerModal';
import { AnkiPackageDialog } from './AnkiPackageDialog';
import { SyncReviewModal } from './SyncReviewModal';
import { PersonDeckDialog } from './PersonDeckDialog';
import { LexiconDeckDialog } from './LexiconDeckDialog';
import { SunnahDeckDialog } from './SunnahDeckDialog';
import { CardDecksPanel } from './CardDecksPanel';
import { requestBookRevision } from './BookRevisionHost';
import { StatisticsWorkspace } from '../statistics/StatisticsWorkspace';
import {
  ANKI_VIEW_EVENT,
  queueAnkiView,
  takeAnkiView,
  type AnkiViewIntent,
} from '../../libs/revision-intent';
import type { PreservedKnowledge } from '../../../shared/types/knowledge-cards';
import type { DeckTreeNode } from '../../../shared/srs';

export { ANKI_VIEW_EVENT, queueAnkiView, type AnkiViewIntent };

export interface SavedCardsPanelProps {
  initialSearch?: string;
  onStartReview?: (deckId?: string | null) => void;
}

export const SavedCardsPanel: React.FC<SavedCardsPanelProps> = ({
  initialSearch = '',
  onStartReview,
}) => {
  const { t, dir } = useThemeLanguage();
  const { isEnabled: isAddonOn } = useAddons();
  const ankiEnabled = isAddonOn('anki');
  const statsEnabled = isAddonOn('statistics');
  const [view, setView] = useState<'decks' | 'overview' | 'browse'>(
    initialSearch ? 'browse' : 'decks',
  );
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [browseSearch, setBrowseSearch] = useState(initialSearch);
  const [optionsDeck, setOptionsDeck] = useState<DeckTreeNode | null>(null);

  // Top-bar triggered modals
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [statsModalOpen, setStatsModalOpen] = useState(false);
  const [noteTypeManagerOpen, setNoteTypeManagerOpen] = useState(false);
  const [ankiDialogOpen, setAnkiDialogOpen] = useState(false);
  const [syncReviewOpen, setSyncReviewOpen] = useState(false);
  const [personDialogOpen, setPersonDialogOpen] = useState(false);
  const [lexiconDialogOpen, setLexiconDialogOpen] = useState(false);
  const [narratorDialogOpen, setNarratorDialogOpen] = useState(false);
  const [sourceGenModalOpen, setSourceGenModalOpen] = useState(false);
  const [preservedModalOpen, setPreservedModalOpen] = useState(false);
  const [preserved, setPreserved] = useState<PreservedKnowledge[]>([]);

  const loadPreserved = useCallback(async () => {
    try {
      const api = window.electronAPI?.knowledgeCards;
      if (!api?.listPreserved) return;
      const rows = await api.listPreserved();
      setPreserved(Array.isArray(rows) ? rows : []);
    } catch {
      // ignore if optional in tests
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadPreserved(), 0);
    const onChanged = () => void loadPreserved();
    window.addEventListener(KNOWLEDGE_CARD_SAVED, onChanged);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(KNOWLEDGE_CARD_SAVED, onChanged);
    };
  }, [loadPreserved]);

  const applyViewIntent = useCallback((detail: AnkiViewIntent) => {
    if (detail.view === 'browse') {
      if (detail.search !== undefined) setBrowseSearch(detail.search);
      setView('browse');
    } else if (detail.view === 'overview' && detail.deckId) {
      setSelectedDeckId(detail.deckId);
      setView('overview');
    } else if (detail.view === 'stats') {
      setStatsModalOpen(true);
    } else if (detail.view === 'add') {
      setAddModalOpen(true);
    } else {
      setSelectedDeckId(null);
      setView('decks');
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const queued = takeAnkiView();
      if (queued) applyViewIntent(queued);
    }, 0);
    const onAnkiView = (ev: Event) => {
      const detail = (ev as CustomEvent<AnkiViewIntent>).detail;
      if (!detail) return;
      takeAnkiView();
      applyViewIntent(detail);
    };
    window.addEventListener(ANKI_VIEW_EVENT, onAnkiView);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(ANKI_VIEW_EVENT, onAnkiView);
    };
  }, [applyViewIntent]);

  return (
    <section
      dir={dir}
      data-saved-cards
      className="flex flex-col w-full max-w-5xl mx-auto space-y-5 pb-10"
    >
      <AnkiTopBar
        activeView={view === 'browse' ? 'browse' : 'decks'}
        onDecks={() => {
          setSelectedDeckId(null);
          setView('decks');
        }}
        onAdd={() => setAddModalOpen(true)}
        onBrowse={() => setView('browse')}
        onStats={() => setStatsModalOpen(true)}
        onOpenImportExport={ankiEnabled ? () => setAnkiDialogOpen(true) : undefined}
        onOpenNoteTypes={() => setNoteTypeManagerOpen(true)}
        onOpenSyncReview={() => setSyncReviewOpen(true)}
        onOpenBookRevision={() => setSourceGenModalOpen(true)}
        onOpenPersonDeck={() => setPersonDialogOpen(true)}
        onOpenLexiconDeck={() => setLexiconDialogOpen(true)}
        onOpenSunnahDeck={featureEnabled('narratorInfo') ? () => setNarratorDialogOpen(true) : undefined}
        onOpenPreserved={() => {
          void loadPreserved();
          setPreservedModalOpen(true);
        }}
        preservedCount={preserved.length}
      />

      {view === 'decks' && (
        <DeckManagerPanel
          onSelectDeck={(deck) => {
            setSelectedDeckId(deck.id);
            setView('overview');
          }}
          onStudyDeck={(deckId) => onStartReview?.(deckId)}
          onAddCard={() => setAddModalOpen(true)}
        />
      )}

      {view === 'overview' && selectedDeckId && (
        <DeckOverviewScreen
          deckId={selectedDeckId}
          onBackToDecks={() => {
            setSelectedDeckId(null);
            setView('decks');
          }}
          onStudyNow={(deckId) => onStartReview?.(deckId)}
          onOpenOptions={(deck) => setOptionsDeck(deck)}
          onOpenDeckOverview={(nextId) => setSelectedDeckId(nextId)}
        />
      )}

      {view === 'browse' && <RevisionBrowserPanel key={browseSearch} initialSearch={browseSearch} />}

      {/* Modals */}
      <NoteEditorModal
        isOpen={addModalOpen}
        deckId={selectedDeckId ?? undefined}
        onClose={() => setAddModalOpen(false)}
        onSaved={() => {
          window.dispatchEvent(new Event(KNOWLEDGE_CARD_SAVED));
        }}
      />

      <NoteTypeManagerModal
        isOpen={noteTypeManagerOpen}
        onClose={() => setNoteTypeManagerOpen(false)}
      />

      <DeckOptionsModal
        open={optionsDeck !== null}
        deck={optionsDeck}
        onClose={() => setOptionsDeck(null)}
        onSaved={() => {
          window.dispatchEvent(new Event(KNOWLEDGE_CARD_SAVED));
        }}
      />

      {ankiDialogOpen && (
        <AnkiPackageDialog
          onClose={() => {
            setAnkiDialogOpen(false);
            window.dispatchEvent(new Event(KNOWLEDGE_CARD_SAVED));
          }}
        />
      )}

      <SyncReviewModal
        open={syncReviewOpen}
        onClose={() => setSyncReviewOpen(false)}
        onChanged={() => window.dispatchEvent(new Event(KNOWLEDGE_CARD_SAVED))}
      />

      {personDialogOpen && (
        <PersonDeckDialog
          onClose={() => {
            setPersonDialogOpen(false);
            window.dispatchEvent(new Event(KNOWLEDGE_CARD_SAVED));
          }}
        />
      )}

      {lexiconDialogOpen && (
        <LexiconDeckDialog
          onClose={() => {
            setLexiconDialogOpen(false);
            window.dispatchEvent(new Event(KNOWLEDGE_CARD_SAVED));
          }}
        />
      )}

      {narratorDialogOpen && (
        <SunnahDeckDialog
          open
          source={null}
          initialMode="narrator"
          onClose={() => {
            setNarratorDialogOpen(false);
            window.dispatchEvent(new Event(KNOWLEDGE_CARD_SAVED));
          }}
        />
      )}

      <Modal
        open={statsModalOpen}
        onClose={() => setStatsModalOpen(false)}
        title={t('ankiNavStats')}
        size="xl"
      >
        <div className="max-h-[78vh] overflow-y-auto pe-1">
          {statsEnabled ? <StatisticsWorkspace /> : <AddonRequiredCard addonId="statistics" />}
        </div>
      </Modal>

      <Modal
        open={sourceGenModalOpen}
        onClose={() => {
          setSourceGenModalOpen(false);
          window.dispatchEvent(new Event(KNOWLEDGE_CARD_SAVED));
        }}
        title={t('ankiToolGenerateFromSource')}
        size="lg"
      >
        <div dir={dir} className="space-y-4 max-h-[75vh] overflow-y-auto pe-1">
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setSourceGenModalOpen(false);
                requestBookRevision({ mode: 'deck' });
              }}
            >
              {t('ankiToolGenerateFromSource')}
            </Button>
          </div>
          <CardDecksPanel />
        </div>
      </Modal>

      <Modal
        open={preservedModalOpen}
        onClose={() => setPreservedModalOpen(false)}
        title={t('ankiToolPreservedCards')}
        size="lg"
      >
        <div dir={dir} className="space-y-3 max-h-[70vh] overflow-y-auto">
          {preserved.length === 0 ? (
            <p className="text-sm text-text-muted py-6 text-center">{t('savedCardsEmpty')}</p>
          ) : (
            preserved.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-border bg-canvas/50 p-3.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
                  <span dir="auto" className="font-medium truncate">
                    {item.bookTitle}
                  </span>
                  <span className="shrink-0">{item.type}</span>
                </div>
                <p dir="auto" className="text-sm text-text leading-[2.0] whitespace-pre-wrap break-words">
                  {item.text}
                </p>
              </div>
            ))
          )}
        </div>
      </Modal>
    </section>
  );
};
