import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Filter,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { useAddonEnabled } from '../features/useAddons';
import type { TranslationKey } from '../../translations';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { AnchoredPopup } from '../ui/Layer';
import { KNOWLEDGE_CARD_SAVED } from '../../libs/knowledge-card-context';
import { REVISION_INTENT_EVENT, takeRevisionIntent } from '../../libs/revision-intent';
import { DeckOptionsModal } from './DeckOptionsModal';
import { FilteredDeckModal } from './FilteredDeckModal';
import { DeckExercisesDialog } from './DeckExercisesDialog';
import { DeckSubscriptionsModal } from './DeckSubscriptionsModal';
import { SyncReviewModal } from './SyncReviewModal';
import { AnkiPackageDialog } from './AnkiPackageDialog';
import { PersonDeckDialog } from './PersonDeckDialog';
import { LexiconDeckDialog } from './LexiconDeckDialog';
import { SunnahDeckDialog } from './SunnahDeckDialog';
import { AddToPathwayRow } from '../steps/AddToPathway';
import { deckReference } from '../../../shared/step-parts';
import type { DeckTreeNode, StudiedTodayStats } from '../../../shared/srs';

import { deckDisplayName } from '../../../shared/deck-display-name';
export interface DeckManagerPanelProps {
  onSelectDeck?: (deck: DeckTreeNode) => void;
  onStudyDeck?: (deckId: string) => void;
  onAddCard?: () => void;
}

interface FlatDeckRow {
  node: DeckTreeNode;
  depth: number;
  hasChildren: boolean;
}

function flattenVisibleDecks(
  nodes: DeckTreeNode[],
  collapsedIds: Set<string>,
  depth = 0,
): FlatDeckRow[] {
  const out: FlatDeckRow[] = [];
  for (const node of nodes) {
    const hasChildren = node.children.length > 0;
    out.push({ node, depth, hasChildren });
    if (hasChildren && !collapsedIds.has(node.id)) {
      out.push(...flattenVisibleDecks(node.children, collapsedIds, depth + 1));
    }
  }
  return out;
}

function collectAllNodes(nodes: DeckTreeNode[]): DeckTreeNode[] {
  const out: DeckTreeNode[] = [];
  for (const n of nodes) {
    out.push(n);
    out.push(...collectAllNodes(n.children));
  }
  return out;
}

function formatStudiedDuration(
  seconds: number,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe < 60) {
    return t('ankiDurationSec', { count: safe });
  }
  const mins = Math.round(safe / 60);
  return t('ankiDurationMin', { count: mins });
}

export const DeckManagerPanel: React.FC<DeckManagerPanelProps> = ({
  onSelectDeck,
  onStudyDeck,
  onAddCard,
}) => {
  const { t, dir } = useThemeLanguage();
  const ankiEnabled = useAddonEnabled('anki');
  const [tree, setTree] = useState<DeckTreeNode[]>([]);
  const [studied, setStudied] = useState<StudiedTodayStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());

  // Modals & Popups
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newParentId, setNewParentId] = useState<string>('');
  const [createBusy, setCreateBusy] = useState(false);

  const [filteredModalOpen, setFilteredModalOpen] = useState(false);
  const [optionsDeck, setOptionsDeck] = useState<DeckTreeNode | null>(null);
  const [renameDeck, setRenameDeck] = useState<DeckTreeNode | null>(null);
  const [renameText, setRenameText] = useState('');
  const [moveDeck, setMoveDeck] = useState<DeckTreeNode | null>(null);
  const [moveParentId, setMoveParentId] = useState<string>('');
  const [deleteDeck, setDeleteDeck] = useState<DeckTreeNode | null>(null);

  const [ankiDialog, setAnkiDialog] = useState<{ deck: { id: string; name: string } | null } | null>(
    null,
  );
  const [exercisesDeck, setExercisesDeck] = useState<DeckTreeNode | null>(null);
  const [subscriptionsDeck, setSubscriptionsDeck] = useState<DeckTreeNode | null>(null);
  const [syncReviewOpen, setSyncReviewOpen] = useState(false);
  const [personDialogOpen, setPersonDialogOpen] = useState(false);
  const [lexiconDialogOpen, setLexiconDialogOpen] = useState(false);
  const [narratorDialogOpen, setNarratorDialogOpen] = useState(false);

  // Gear menu state per row
  const [gearDeck, setGearDeck] = useState<DeckTreeNode | null>(null);
  const gearAnchorRef = useRef<HTMLButtonElement | null>(null);

  const refresh = useCallback(async () => {
    try {
      const api = window.electronAPI?.knowledgeCards;
      if (!api?.deckTree) {
        setTree([]);
        setLoadError(false);
        return;
      }
      const [rows, stats] = await Promise.all([
        api.deckTree(),
        api.studiedToday ? api.studiedToday().catch(() => null) : Promise.resolve(null),
      ]);
      const safeRows = Array.isArray(rows) ? rows : [];
      setTree(safeRows);
      setStudied(stats);
      setLoadError(false);
      const nextCollapsed = new Set<string>();
      for (const n of collectAllNodes(safeRows)) {
        if (n.collapsed) nextCollapsed.add(n.id);
      }
      setCollapsedIds(nextCollapsed);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refresh();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  useEffect(() => {
    const onChanged = () => void refresh();
    window.addEventListener(KNOWLEDGE_CARD_SAVED, onChanged);
    window.addEventListener('baglib:srs-reviewed', onChanged);
    return () => {
      window.removeEventListener(KNOWLEDGE_CARD_SAVED, onChanged);
      window.removeEventListener('baglib:srs-reviewed', onChanged);
    };
  }, [refresh]);

  // Honor pending revision intents (matching prior DeckManagerPanel behavior)
  useEffect(() => {
    const applyIntent = () => {
      const narr = takeRevisionIntent('narrators');
      if (narr) {
        setNarratorDialogOpen(true);
        return;
      }
      const rev = takeRevisionIntent('review');
      if (rev && rev.deckId && onStudyDeck) {
        onStudyDeck(rev.deckId);
      }
    };
    applyIntent();
    window.addEventListener(REVISION_INTENT_EVENT, applyIntent);
    return () => window.removeEventListener(REVISION_INTENT_EVENT, applyIntent);
  }, [onStudyDeck]);

  const toggleCollapse = async (node: DeckTreeNode) => {
    const nextCollapsed = !collapsedIds.has(node.id);
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (nextCollapsed) next.add(node.id);
      else next.delete(node.id);
      return next;
    });
    await window.electronAPI?.knowledgeCards
      ?.updateDeckMeta?.({ deckId: node.id, collapsed: nextCollapsed })
      ?.catch(() => {});
  };

  const handleCreateDeck = async () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setCreateBusy(true);
    try {
      await window.electronAPI?.knowledgeCards?.createDeck?.({
        name: trimmed,
        parentId: newParentId || null,
      });
      setNewName('');
      setNewParentId('');
      setCreateOpen(false);
      await refresh();
    } finally {
      setCreateBusy(false);
    }
  };

  const handleRenameSubmit = async () => {
    if (!renameDeck || !renameText.trim()) return;
    await window.electronAPI?.knowledgeCards?.renameDeck?.(renameDeck.id, renameText.trim());
    setRenameDeck(null);
    await refresh();
  };

  const handleMoveSubmit = async () => {
    if (!moveDeck) return;
    await window.electronAPI?.knowledgeCards?.moveDeck?.(moveDeck.id, moveParentId || null);
    setMoveDeck(null);
    await refresh();
  };

  const handleDeleteConfirm = async () => {
    if (!deleteDeck) return;
    await window.electronAPI?.knowledgeCards?.deleteDeck?.(deleteDeck.id, true);
    setDeleteDeck(null);
    await refresh();
  };

  const flatRows = flattenVisibleDecks(tree, collapsedIds);
  const allNormalDecks = collectAllNodes(tree).filter((d) => d.kind === 'normal');

  const countCell = (value: number, cls: string, attr: string, deckId: string) => (
    <span
      {...{ [attr]: deckId }}
      className={`text-sm font-medium tabular-nums text-end w-14 sm:w-16 shrink-0 ${
        value > 0 ? cls : 'text-text-muted/45'
      }`}
    >
      {value}
    </span>
  );

  return (
    <div dir={dir} data-deck-manager className="max-w-[700px] mx-auto w-full space-y-5">
      <div className="rounded-2xl border border-border bg-surface shadow-xs overflow-hidden">
        {/* Table Column Header */}
        <div className="flex items-center px-4 py-2.5 border-b border-border bg-canvas/55 text-xs font-semibold text-text-muted">
          <div className="flex-1 min-w-0 text-start">{t('ankiColDeck')}</div>
          <div className="w-14 sm:w-16 text-end shrink-0">{t('ankiColNew')}</div>
          <div className="w-14 sm:w-16 text-end shrink-0">{t('ankiColLearn')}</div>
          <div className="w-14 sm:w-16 text-end shrink-0">{t('ankiColDue')}</div>
          <div className="w-9 shrink-0" />
        </div>

        {/* Rows */}
        {loading ? (
          <div className="p-5 space-y-2.5">
            <div className="h-7 rounded-lg bg-canvas animate-pulse" />
            <div className="h-7 rounded-lg bg-canvas animate-pulse" />
          </div>
        ) : loadError ? (
          <div role="alert" className="px-6 py-10 text-center space-y-3">
            <div className="inline-flex items-center justify-center size-10 rounded-full bg-danger/10 text-danger">
              <AlertTriangle className="size-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-danger leading-relaxed">{t('srsFailed')}</p>
            <div className="flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                data-deck-retry-btn
                icon={<RotateCcw className="size-3.5" />}
                onClick={() => void refresh()}
              >
                {t('lookupRetry')}
              </Button>
            </div>
          </div>
        ) : flatRows.length === 0 ? (
          <div data-cards-empty-state aria-label={t('ankiEmptyDecksHint')} className="px-6 py-10 text-center space-y-4">
            <div className="inline-flex items-center justify-center size-11 rounded-2xl bg-primary/10 text-primary-text">
              <Sparkles className="size-5" aria-hidden="true" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="text-base font-semibold text-text leading-relaxed">{t('cardsEmptyTitle')}</h2>
              <p className="text-sm text-text-muted leading-relaxed">{t('cardsEmptyHowTo')}</p>
            </div>
            {onAddCard && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <Button
                  variant="primary"
                  size="sm"
                  data-empty-add-card-btn
                  icon={<Plus className="size-3.5" />}
                  onClick={onAddCard}
                >
                  {t('cardsEmptyAddButton')}
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div role="list" className="divide-y divide-border/50">
            {flatRows.map(({ node, depth, hasChildren }) => {
              const isCollapsed = collapsedIds.has(node.id);
              const isFiltered = node.kind === 'filtered';
              return (
                <div
                  key={node.id}
                  role="listitem"
                  data-deck-node={node.id}
                  data-deck-fullname={node.fullName}
                  className="group flex items-center px-4 py-2.5 hover:bg-canvas/70 transition-colors"
                >
                  <div
                    className="flex-1 min-w-0 flex items-center gap-1.5"
                    style={{ paddingInlineStart: `${depth * 20}px` }}
                  >
                    {hasChildren ? (
                      <button
                        type="button"
                        aria-label={t('ankiDeckCollapse')}
                        data-deck-collapse={node.id}
                        onClick={() => void toggleCollapse(node)}
                        className="size-5 inline-flex items-center justify-center rounded-md text-text-muted hover:text-text hover:bg-surface cursor-pointer shrink-0"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="size-3.5" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      <span className="size-5 shrink-0" aria-hidden="true" />
                    )}

                    <button
                      type="button"
                      dir="auto"
                      data-deck-open={node.id}
                      onClick={() => {
                        if (onSelectDeck) onSelectDeck(node);
                        else onStudyDeck?.(node.id);
                      }}
                      className={`text-start truncate text-sm font-medium leading-[2.0] hover:underline cursor-pointer ${
                        isFiltered ? 'text-sky-600 dark:text-sky-400' : 'text-text'
                      }`}
                    >
                      {deckDisplayName(node, t('highlightCardDefaultDeck'))}
                    </button>
                  </div>

                  {countCell(node.newCount, 'text-blue-600 dark:text-blue-400', 'data-deck-new', node.id)}
                  {countCell(node.learningCount, 'text-rose-600 dark:text-rose-400', 'data-deck-learn', node.id)}
                  {countCell(node.dueCount, 'text-emerald-600 dark:text-emerald-400', 'data-deck-due', node.id)}

                  <div className="w-9 flex justify-end shrink-0">
                    <button
                      type="button"
                      data-deck-gear={node.id}
                      aria-label={`${t('deckOptionsBtn')} — ${deckDisplayName(node, t('highlightCardDefaultDeck'))}`}
                      onClick={(e) => {
                        gearAnchorRef.current = e.currentTarget;
                        setGearDeck(node);
                      }}
                      className="size-7 inline-flex items-center justify-center rounded-lg text-text-muted opacity-75 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-surface hover:text-text cursor-pointer"
                    >
                      <Settings className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Studied Today Summary */}
      {studied && (
        <p className="text-center text-xs text-text-muted tabular-nums">
          {t('ankiStudiedTodayLine', {
            cards: studied.cards,
            duration: formatStudiedDuration(studied.timeSeconds, t),
          })}
        </p>
      )}

      {/* Centered Bottom Action Bar (Anki Style) */}
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        <Button
          variant="secondary"
          size="sm"
          data-create-deck-btn
          icon={<FolderPlus className="size-3.5" />}
          onClick={() => setCreateOpen(true)}
        >
          {t('ankiCreateDeck')}
        </Button>

        {ankiEnabled && (
          <Button
            variant="secondary"
            size="sm"
            data-import-file-btn
            icon={<Upload className="size-3.5" />}
            onClick={() => setAnkiDialog({ deck: null })}
          >
            {t('ankiImportFile')}
          </Button>
        )}

        <Button
          variant="secondary"
          size="sm"
          data-create-filtered-btn
          icon={<Filter className="size-3.5" />}
          onClick={() => setFilteredModalOpen(true)}
        >
          {t('ankiCreateFiltered')}
        </Button>
      </div>

      {/* Single Per-Row Gear Popup */}
      {gearDeck && (
        <AnchoredPopup
          anchor={gearAnchorRef}
          align="end"
          onClose={() => setGearDeck(null)}
          className="w-52 rounded-xl border border-border bg-surface p-1.5 shadow-lg z-50"
        >
          <div role="menu" className="flex flex-col gap-0.5 text-sm">
            {gearDeck.kind === 'normal' ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  data-deck-options={gearDeck.id}
                  onClick={() => {
                    const target = gearDeck;
                    setGearDeck(null);
                    setOptionsDeck(target);
                  }}
                  className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                >
                  {t('ankiOverviewOptions')}
                </button>
                <AddToPathwayRow material={{ reference: deckReference(gearDeck.id), title: deckDisplayName(gearDeck, t('highlightCardDefaultDeck')) }} onDone={() => setGearDeck(null)}
                  className="flex w-full items-center justify-between px-3 py-2 rounded-lg hover:bg-canvas text-start text-text cursor-pointer" />
                <button
                  type="button"
                  role="menuitem"
                  data-deck-rename={gearDeck.id}
                  onClick={() => {
                    const target = gearDeck;
                    setGearDeck(null);
                    setRenameText(target.name);
                    setRenameDeck(target);
                  }}
                  className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                >
                  {t('deckRenameBtn')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-deck-move={gearDeck.id}
                  onClick={() => {
                    const target = gearDeck;
                    setGearDeck(null);
                    setMoveParentId(target.parentId ?? '');
                    setMoveDeck(target);
                  }}
                  className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                >
                  {t('deckMoveBtn')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-deck-export={gearDeck.id}
                  onClick={() => {
                    const target = gearDeck;
                    setGearDeck(null);
                    setAnkiDialog({ deck: { id: target.id, name: target.name } });
                  }}
                  className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                >
                  {t('ankiDeckGearExport')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-deck-exercises-open={gearDeck.id}
                  onClick={() => {
                    const target = gearDeck;
                    setGearDeck(null);
                    setExercisesDeck(target);
                  }}
                  className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                >
                  {t('ankiToolExercises')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = gearDeck;
                    setGearDeck(null);
                    setSubscriptionsDeck(target);
                  }}
                  className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                >
                  {t('deckSyncOpen')}
                </button>
                {gearDeck.buriedCount > 0 && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      const target = gearDeck;
                      setGearDeck(null);
                      await window.electronAPI?.knowledgeCards?.unbury?.(target.id);
                      await refresh();
                    }}
                    className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                  >
                    {t('ankiOverviewUnbury')}
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={async () => {
                    const target = gearDeck;
                    setGearDeck(null);
                    await window.electronAPI?.knowledgeCards?.rebuildFilteredDeck?.(target.id);
                    await refresh();
                  }}
                  className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                >
                  {t('ankiDeckGearRebuild')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={async () => {
                    const target = gearDeck;
                    setGearDeck(null);
                    await window.electronAPI?.knowledgeCards?.emptyFilteredDeck?.(target.id);
                    await refresh();
                  }}
                  className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                >
                  {t('ankiDeckGearEmpty')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = gearDeck;
                    setGearDeck(null);
                    setRenameText(target.name);
                    setRenameDeck(target);
                  }}
                  className="text-start px-3 py-2 rounded-lg hover:bg-canvas text-text cursor-pointer"
                >
                  {t('deckRenameBtn')}
                </button>
              </>
            )}

            <div className="my-1 border-t border-border/60" />
            <button
              type="button"
              role="menuitem"
              data-deck-delete={gearDeck.id}
              onClick={() => {
                const target = gearDeck;
                setGearDeck(null);
                setDeleteDeck(target);
              }}
              className="text-start px-3 py-2 rounded-lg hover:bg-danger/10 text-danger cursor-pointer"
            >
              {t('deckDeleteBtn')}
            </button>
          </div>
        </AnchoredPopup>
      )}

      {/* Create Deck Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('ankiCreateDeck')}
        size="sm"
      >
        <div dir={dir} className="space-y-4">
          <label className="block space-y-1.5 text-sm">
            <span className="text-text-muted">{t('ankiColDeck')}</span>
            <input
              type="text"
              data-deck-create-name
              value={newName}
              dir="auto"
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateDeck();
              }}
              autoFocus
              className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-text"
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-text-muted">{t('deckTopLevel')}</span>
            <select
              data-deck-create-parent
              value={newParentId}
              onChange={(e) => setNewParentId(e.target.value)}
              className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-text"
            >
              <option value="">{t('deckTopLevel')}</option>
              {allNormalDecks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName}
                </option>
              ))}
            </select>
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              data-deck-create-btn
              loading={createBusy}
              onClick={() => void handleCreateDeck()}
            >
              {t('ankiOptSave')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Rename Modal */}
      <Modal
        open={renameDeck !== null}
        onClose={() => setRenameDeck(null)}
        title={t('deckRenameBtn')}
        size="sm"
      >
        <div dir={dir} className="space-y-4">
          <input
            type="text"
            value={renameText}
            dir="auto"
            onChange={(e) => setRenameText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleRenameSubmit();
            }}
            autoFocus
            className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-text"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setRenameDeck(null)}>
              {t('cancel')}
            </Button>
            <Button variant="primary" size="sm" onClick={() => void handleRenameSubmit()}>
              {t('ankiOptSave')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Move Modal */}
      <Modal
        open={moveDeck !== null}
        onClose={() => setMoveDeck(null)}
        title={t('deckMoveBtn')}
        size="sm"
      >
        <div dir={dir} className="space-y-4">
          <select
            value={moveParentId}
            onChange={(e) => setMoveParentId(e.target.value)}
            className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-text"
          >
            <option value="">{t('deckTopLevel')}</option>
            {allNormalDecks
              .filter((d) => d.id !== moveDeck?.id)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName}
                </option>
              ))}
          </select>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setMoveDeck(null)}>
              {t('cancel')}
            </Button>
            <Button variant="primary" size="sm" onClick={() => void handleMoveSubmit()}>
              {t('ankiOptSave')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={deleteDeck !== null}
        onClose={() => setDeleteDeck(null)}
        title={t('deckDeleteBtn')}
        size="sm"
      >
        <div dir={dir} className="space-y-4">
          <p className="text-sm text-text leading-relaxed">{t('deckDeleteConfirmCards')}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDeleteDeck(null)}>
              {t('cancel')}
            </Button>
            <Button variant="danger" size="sm" onClick={() => void handleDeleteConfirm()}>
              {t('deckDeleteBtn')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Integrated Sub-Modals */}
      {exercisesDeck && (
        <DeckExercisesDialog deck={exercisesDeck} onClose={() => setExercisesDeck(null)} />
      )}
      <DeckSubscriptionsModal
        deck={subscriptionsDeck}
        onClose={() => setSubscriptionsDeck(null)}
        onChanged={() => void refresh()}
      />
      <SyncReviewModal
        open={syncReviewOpen}
        onClose={() => setSyncReviewOpen(false)}
        onChanged={() => void refresh()}
      />
      {personDialogOpen && (
        <PersonDeckDialog
          onClose={() => {
            setPersonDialogOpen(false);
            void refresh();
          }}
        />
      )}
      {lexiconDialogOpen && (
        <LexiconDeckDialog
          onClose={() => {
            setLexiconDialogOpen(false);
            void refresh();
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
            void refresh();
          }}
        />
      )}
      {ankiDialog && (
        <AnkiPackageDialog
          deck={ankiDialog.deck}
          onClose={() => {
            setAnkiDialog(null);
            void refresh();
          }}
        />
      )}

      <DeckOptionsModal
        open={optionsDeck !== null}
        deck={optionsDeck}
        onClose={() => setOptionsDeck(null)}
        onSaved={() => void refresh()}
      />

      <FilteredDeckModal
        open={filteredModalOpen}
        onClose={() => setFilteredModalOpen(false)}
        onCreated={(deckId) => {
          void refresh();
          if (onStudyDeck) onStudyDeck(deckId);
        }}
      />
    </div>
  );
};
