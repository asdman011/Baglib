import React, { useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  ChevronDown,
  FileUp,
  Layers,
  RefreshCw,
  Shapes,
  Sparkles,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { AnchoredPopup } from '../ui/Layer';
import { ScreenSettingsMenu } from '../layout/ScreenSettingsMenu';

export type AnkiTopView = 'decks' | 'add' | 'browse' | 'stats' | 'review';

export interface AnkiTopBarProps {
  activeView: AnkiTopView;
  onDecks: () => void;
  onAdd: () => void;
  onBrowse: () => void;
  onStats: () => void;
  onOpenImportExport?: () => void;
  onOpenNoteTypes?: () => void;
  onOpenBookRevision?: () => void;
  onOpenPersonDeck?: () => void;
  onOpenLexiconDeck?: () => void;
  onOpenSunnahDeck?: () => void;
  onOpenSyncReview?: () => void;
  onOpenPreserved?: () => void;
  preservedCount?: number;
}

export const AnkiTopBar: React.FC<AnkiTopBarProps> = ({
  activeView,
  onDecks,
  onAdd,
  onBrowse,
  onStats,
  onOpenImportExport,
  onOpenNoteTypes,
  onOpenBookRevision,
  onOpenPersonDeck,
  onOpenLexiconDeck,
  onOpenSunnahDeck,
  onOpenSyncReview,
  onOpenPreserved,
  preservedCount = 0,
}) => {
  const { t, dir } = useThemeLanguage();
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsBtnRef = useRef<HTMLButtonElement>(null);

  const hasTools = Boolean(
    onOpenImportExport ||
      onOpenNoteTypes ||
      onOpenBookRevision ||
      onOpenPersonDeck ||
      onOpenLexiconDeck ||
      onOpenSunnahDeck ||
      onOpenSyncReview ||
      onOpenPreserved,
  );

  const itemClass = (isActive: boolean) =>
    `px-3.5 py-1.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
      isActive
        ? 'bg-primary/14 text-primary-text font-semibold shadow-2xs'
        : 'text-text-muted hover:text-text hover:bg-canvas/80'
    }`;

  return (
    <div dir={dir} data-anki-topbar className="flex justify-center w-full py-2">
      <nav
        aria-label={t('ankiNavDecks')}
        className="inline-flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-border bg-surface/95 px-2 py-1 shadow-xs backdrop-blur-xs"
      >
        <button
          type="button"
          data-anki-nav="decks"
          data-srs-exit-button={activeView === 'review' ? 'true' : undefined}
          aria-current={activeView === 'decks' ? 'page' : undefined}
          onClick={onDecks}
          className={itemClass(activeView === 'decks')}
        >
          {t('ankiNavDecks')}
        </button>

        <button
          type="button"
          data-anki-nav="add"
          aria-current={activeView === 'add' ? 'page' : undefined}
          onClick={onAdd}
          className={itemClass(activeView === 'add')}
        >
          {t('ankiNavAdd')}
        </button>

        <button
          type="button"
          data-anki-nav="browse"
          aria-current={activeView === 'browse' ? 'page' : undefined}
          onClick={onBrowse}
          className={itemClass(activeView === 'browse')}
        >
          {t('ankiNavBrowse')}
        </button>

        <button
          type="button"
          data-anki-nav="stats"
          aria-current={activeView === 'stats' ? 'page' : undefined}
          onClick={onStats}
          className={itemClass(activeView === 'stats')}
        >
          {t('ankiNavStats')}
        </button>

        {hasTools && (
          <div className="relative">
            <button
              ref={toolsBtnRef}
              type="button"
              data-anki-nav="tools"
              aria-haspopup="menu"
              aria-expanded={toolsOpen}
              onClick={() => setToolsOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-sm font-medium text-text-muted hover:text-text hover:bg-canvas/80 transition-colors cursor-pointer whitespace-nowrap select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <Wrench className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
              <span>{t('ankiNavTools')}</span>
              <ChevronDown className="size-3.5 shrink-0 opacity-70" aria-hidden="true" />
            </button>

            {toolsOpen && (
              <AnchoredPopup
                anchor={toolsBtnRef}
                align="end"
                onClose={() => setToolsOpen(false)}
                className="w-60 rounded-xl border border-border bg-surface p-1.5 shadow-lg z-50"
              >
                <div role="menu" className="flex flex-col gap-0.5 text-sm">
                  {onOpenImportExport && (
                    <button
                      type="button"
                      role="menuitem"
                      data-anki-tool="import-export"
                      onClick={() => {
                        setToolsOpen(false);
                        onOpenImportExport();
                      }}
                      className="flex items-center gap-2.5 w-full text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                    >
                      <FileUp className="size-4 text-text-muted shrink-0" aria-hidden="true" />
                      <span>{t('ankiToolImportExport')}</span>
                    </button>
                  )}

                  {onOpenNoteTypes && (
                    <button
                      type="button"
                      role="menuitem"
                      data-anki-tool="note-types"
                      onClick={() => {
                        setToolsOpen(false);
                        onOpenNoteTypes();
                      }}
                      className="flex items-center gap-2.5 w-full text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                    >
                      <Shapes className="size-4 text-text-muted shrink-0" aria-hidden="true" />
                      <span>{t('ankiToolNoteTypes')}</span>
                    </button>
                  )}

                  {onOpenSyncReview && (
                    <button
                      type="button"
                      role="menuitem"
                      data-anki-tool="source-sync"
                      onClick={() => {
                        setToolsOpen(false);
                        onOpenSyncReview();
                      }}
                      className="flex items-center gap-2.5 w-full text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                    >
                      <RefreshCw className="size-4 text-text-muted shrink-0" aria-hidden="true" />
                      <span>{t('ankiToolSourceSync')}</span>
                    </button>
                  )}

                  {(onOpenBookRevision || onOpenPersonDeck || onOpenLexiconDeck || onOpenSunnahDeck) && (
                    <div className="my-1 border-t border-border/60" />
                  )}

                  {onOpenBookRevision && (
                    <button
                      type="button"
                      role="menuitem"
                      data-anki-tool="book-revision"
                      onClick={() => {
                        setToolsOpen(false);
                        onOpenBookRevision();
                      }}
                      className="flex items-center gap-2.5 w-full text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                    >
                      <BookOpen className="size-4 text-text-muted shrink-0" aria-hidden="true" />
                      <span>{t('ankiToolGenerateFromSource')}</span>
                    </button>
                  )}

                  {onOpenSunnahDeck && (
                    <button
                      type="button"
                      role="menuitem"
                      data-anki-tool="sunnah-deck"
                      onClick={() => {
                        setToolsOpen(false);
                        onOpenSunnahDeck();
                      }}
                      className="flex items-center gap-2.5 w-full text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                    >
                      <Sparkles className="size-4 text-text-muted shrink-0" aria-hidden="true" />
                      <span>{t('sunnahDeckTitle')}</span>
                    </button>
                  )}

                  {onOpenPersonDeck && (
                    <button
                      type="button"
                      role="menuitem"
                      data-anki-tool="person-deck"
                      onClick={() => {
                        setToolsOpen(false);
                        onOpenPersonDeck();
                      }}
                      className="flex items-center gap-2.5 w-full text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                    >
                      <UserCheck className="size-4 text-text-muted shrink-0" aria-hidden="true" />
                      <span>{t('personDeckOpen')}</span>
                    </button>
                  )}

                  {onOpenLexiconDeck && (
                    <button
                      type="button"
                      role="menuitem"
                      data-anki-tool="lexicon-deck"
                      onClick={() => {
                        setToolsOpen(false);
                        onOpenLexiconDeck();
                      }}
                      className="flex items-center gap-2.5 w-full text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                    >
                      <Layers className="size-4 text-text-muted shrink-0" aria-hidden="true" />
                      <span>{t('lexiconDeckOpen')}</span>
                    </button>
                  )}

                  {onOpenPreserved && (
                    <>
                      <div className="my-1 border-t border-border/60" />
                      <button
                        type="button"
                        role="menuitem"
                        data-anki-tool="preserved"
                        onClick={() => {
                          setToolsOpen(false);
                          onOpenPreserved();
                        }}
                        className="flex items-center justify-between gap-2 w-full text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <Archive className="size-4 text-text-muted shrink-0" aria-hidden="true" />
                          <span>{t('ankiToolPreservedCards')}</span>
                        </span>
                        {preservedCount > 0 && (
                          <span className="text-xs text-text-muted tabular-nums">{preservedCount}</span>
                        )}
                      </button>
                    </>
                  )}
                </div>
              </AnchoredPopup>
            )}
          </div>
        )}
        <ScreenSettingsMenu screen="cards" />
      </nav>
    </div>
  );
};
