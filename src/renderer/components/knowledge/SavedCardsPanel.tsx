import React, { useCallback, useEffect, useState } from 'react';
import { Archive, BarChart2, BookOpen, Ellipsis, FileUp, Filter, FolderPlus, Languages, Layers, List, Plus, RefreshCw, ScrollText, Settings, Shapes, SquarePlus, UserRound } from 'lucide-react';
import { featureEnabled } from '../../../shared/feature-flags';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { useAddons } from '../features/useAddons';
import { AddonRequiredCard } from '../features/AddonRequiredCard';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { KNOWLEDGE_CARD_SAVED } from '../../libs/knowledge-card-context';
import { useToastOptional } from '../ui/Toast';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { BAR_ICON, BarAction, BarName, BarSearch, BarViews, ScreenBar } from '../ui/ScreenBar';
import { openSettingsWindow, SCREEN_SETTINGS_SECTION } from '../../utils/settings-navigation';
import { DeckNameDialog } from './DeckDialogs';
import { FilteredDeckModal } from './FilteredDeckModal';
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
  /** Opens the place a card was made from. */
  onOpenSource?: (target: string) => void;
}

const normal = (nodes: DeckTreeNode[]): DeckTreeNode[] => nodes.flatMap(node => (node.kind === 'normal' ? [node, ...normal(node.children)] : []));

export const SavedCardsPanel: React.FC<SavedCardsPanelProps> = ({
  initialSearch = '',
  onStartReview,
  onOpenSource,
}) => {
  const { t, dir, lang } = useThemeLanguage();
  const toast = useToastOptional();
  const { isEnabled: isAddonOn } = useAddons();
  const ankiEnabled = isAddonOn('anki');
  const statsEnabled = isAddonOn('statistics');
  const [view, setView] = useState<'decks' | 'overview' | 'browse'>(
    initialSearch ? 'browse' : 'decks',
  );
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [browseSearch, setBrowseSearch] = useState(initialSearch);
  const [optionsDeck, setOptionsDeck] = useState<DeckTreeNode | null>(null);

  const [filterSlot, setFilterSlot] = useState<HTMLElement | null>(null);
  /** The decks a new one may stand in; null while the window is closed. */
  const [newDeckIn, setNewDeckIn] = useState<DeckTreeNode[] | null>(null);
  const [practiceOpen, setPracticeOpen] = useState(false);

  // Windows opened from the bar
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

  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');
  const changed = () => window.dispatchEvent(new Event(KNOWLEDGE_CARD_SAVED));
  const openNewDeck = async () => {
    try { setNewDeckIn(normal((await window.electronAPI?.knowledgeCards?.deckTree?.()) ?? [])); } catch { toast?.showToast({ message: t('cardsUnreadableTitle'), type: 'warning' }); }
  };
  const show = (next: 'decks' | 'browse') => { setSelectedDeckId(null); setView(next); };
  const some = (items: (MenuItemProps | false)[]) => items.filter((item): item is MenuItemProps => !!item);
  // REV-14: everything that makes cards is behind "New"; the rest is behind ⋯.
  const make = some([
    { id: 'card', label: t('newCard'), icon: <SquarePlus size={15} />, marks: { 'data-anki-nav': 'add' }, onClick: () => setAddModalOpen(true) },
    { id: 'deck', label: t('newDeck'), icon: <FolderPlus size={15} />, marks: { 'data-create-deck-btn': true }, onClick: () => void openNewDeck() },
    { id: 'practice', label: t('newPracticeDeck'), icon: <Filter size={15} />, marks: { 'data-create-filtered-btn': true }, onClick: () => setPracticeOpen(true) },
    { id: 'book', label: t('cardsFromBook'), icon: <BookOpen size={15} />, separator: true, marks: { 'data-anki-tool': 'book-revision' }, onClick: () => setSourceGenModalOpen(true) },
    featureEnabled('narratorInfo') && { id: 'hadith', label: t('cardsFromHadith'), icon: <ScrollText size={15} />, marks: { 'data-anki-tool': 'sunnah-deck' }, onClick: () => setNarratorDialogOpen(true) },
    { id: 'person', label: t('cardsFromPeople'), icon: <UserRound size={15} />, marks: { 'data-anki-tool': 'person-deck' }, onClick: () => setPersonDialogOpen(true) },
    { id: 'lexicon', label: t('cardsFromDictionary'), icon: <Languages size={15} />, marks: { 'data-anki-tool': 'lexicon-deck' }, onClick: () => setLexiconDialogOpen(true) },
    ankiEnabled && { id: 'anki', label: t('cardsFromAnki'), icon: <FileUp size={15} />, separator: true, marks: { 'data-anki-tool': 'import-export' }, onClick: () => setAnkiDialogOpen(true) },
  ]);
  const more = some([
    { id: 'stats', label: t('ankiNavStats'), icon: <BarChart2 size={15} />, marks: { 'data-anki-nav': 'stats' }, onClick: () => setStatsModalOpen(true) },
    { id: 'types', label: t('ankiToolNoteTypes'), icon: <Shapes size={15} />, marks: { 'data-anki-tool': 'note-types' }, onClick: () => setNoteTypeManagerOpen(true) },
    { id: 'sync', label: t('ankiToolSourceSync'), icon: <RefreshCw size={15} />, marks: { 'data-anki-tool': 'source-sync' }, onClick: () => setSyncReviewOpen(true) },
    { id: 'preserved', label: t('ankiToolPreservedCards'), icon: <Archive size={15} />, note: preserved.length > 0 ? number(preserved.length) : undefined, marks: { 'data-anki-tool': 'preserved' }, onClick: () => { void loadPreserved(); setPreservedModalOpen(true); } },
    { id: 'settings', label: t('settingsForThisScreen'), icon: <Settings size={15} />, separator: true, marks: { 'data-screen-settings-entry': SCREEN_SETTINGS_SECTION.cards }, onClick: () => openSettingsWindow({ section: SCREEN_SETTINGS_SECTION.cards }) },
  ]);

  return (
    <section dir={dir} data-saved-cards className="flex min-h-0 w-full flex-1 flex-col">
      <ScreenBar
        data-anki-topbar
        name={<BarName>{t('navNotesCards')}</BarName>}
        end={<><div ref={setFilterSlot} className="shrink-0 empty:hidden" />
          <BarViews attribute="data-anki-nav" label={t('navNotesCards')} value={view === 'browse' ? 'browse' : 'decks'} onChange={show}
            options={[{ value: 'decks', label: t('ankiNavDecks'), icon: <Layers className="size-[18px]" /> }, { value: 'browse', label: t('ankiNavBrowse'), icon: <List className="size-[18px]" /> }]} /></>}
        action={<Menu portal align="end" items={make} trigger={({ onClick, ref, ...props }) => <BarAction ref={ref} onClick={onClick} {...props} data-cards-new icon={<Plus className="size-4" aria-hidden="true" />}>{t('cardsNew')}</BarAction>} />}
        menu={<Menu portal align="end" items={more} trigger={({ onClick, ref, ...props }) => <button type="button" ref={ref} onClick={onClick} {...props} data-anki-nav="tools" aria-label={t('todayMoreActions')} title={t('todayMoreActions')} className={BAR_ICON}><Ellipsis className="size-[18px]" aria-hidden="true" /></button>} />}
      >
        <BarSearch value={browseSearch} onChange={value => { setBrowseSearch(value); if (value.trim() && view !== 'browse') show('browse'); }} placeholder={t('cardsSearch')} inputProps={{ 'data-revision-search': true }} />
      </ScreenBar>

      {view === 'browse' && <RevisionBrowserPanel search={browseSearch} onSearch={setBrowseSearch} barSlot={filterSlot} onOpenSource={onOpenSource} />}
      <div className={view === 'browse' ? 'hidden' : 'min-h-0 flex-1 overflow-y-auto p-4 pb-24 sm:p-6 sm:pb-24'}>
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

      </div>

      {newDeckIn && <DeckNameDialog deck={null} decks={newDeckIn} onClose={() => setNewDeckIn(null)} onSave={async (name, parentId) => { await window.electronAPI.knowledgeCards.createDeck({ name, parentId }); setNewDeckIn(null); show('decks'); changed(); }} />}
      {practiceOpen && <FilteredDeckModal onClose={() => setPracticeOpen(false)} onCreated={deckId => { changed(); onStartReview?.(deckId); }} />}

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
