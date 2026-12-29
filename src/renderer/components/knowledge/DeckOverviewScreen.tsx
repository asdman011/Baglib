import React, { useCallback, useEffect, useState } from 'react';
import { matchesKeyCode } from '../actions/shortcuts';
import { SlidersHorizontal, Sparkles, Unlock } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import type { CustomStudyAction, DeckOverviewData, DeckTreeNode } from '../../../shared/srs';

import { deckDisplayName } from '../../../shared/deck-display-name';
export interface DeckOverviewScreenProps {
  deckId: string;
  onBackToDecks: () => void;
  onStudyNow: (deckId: string) => void;
  onOpenOptions: (deck: DeckTreeNode) => void;
  onOpenDeckOverview?: (deckId: string) => void;
}

export const DeckOverviewScreen: React.FC<DeckOverviewScreenProps> = ({
  deckId,
  onBackToDecks,
  onStudyNow,
  onOpenOptions,
  onOpenDeckOverview,
}) => {
  const { t, dir, lang } = useThemeLanguage();
  const [data, setData] = useState<DeckOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customAction, setCustomAction] = useState<CustomStudyAction>('increase_new');
  const [customAmount, setCustomAmount] = useState<number>(20);
  const [customTag, setCustomTag] = useState('');
  const [customStateMode, setCustomStateMode] = useState<'new' | 'due' | 'all' | 'random'>('new');
  const [customBusy, setCustomBusy] = useState(false);

  const [descModalOpen, setDescModalOpen] = useState(false);
  const [descDraft, setDescDraft] = useState('');
  const [descBusy, setDescBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const api = window.electronAPI?.knowledgeCards;
      if (!api?.deckOverview) {
        setData(null);
        return;
      }
      const res = await api.deckOverview(deckId);
      setData(res);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [deckId]);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      if (alive) await load();
    };
    const timer = window.setTimeout(() => void run(), 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [load]);

  useEffect(() => {
    const refresh = () => void load();
    window.addEventListener('baglib:knowledge-card-saved', refresh);
    window.addEventListener('baglib:srs-reviewed', refresh);
    return () => {
      window.removeEventListener('baglib:knowledge-card-saved', refresh);
      window.removeEventListener('baglib:srs-reviewed', refresh);
    };
  }, [load]);

  const totalBuried =
    (data?.buriedNewCount ?? 0) + (data?.buriedLearnCount ?? 0) + (data?.buriedDueCount ?? 0);
  const totalDue = (data?.newCount ?? 0) + (data?.learnCount ?? 0) + (data?.dueCount ?? 0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (customModalOpen || descModalOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      const hasVisibleDialog = Array.from(
        document.querySelectorAll('[role="dialog"], dialog[open]'),
      ).some(
        (el) =>
          !el.hasAttribute('hidden') &&
          !el.closest('[hidden]') &&
          el.getAttribute('aria-hidden') !== 'true',
      );
      if (hasVisibleDialog) return;
      if (e.key === 'Enter' && totalDue > 0 && data) {
        e.preventDefault();
        onStudyNow(data.deck.id);
      } else if (matchesKeyCode(e, 'o') && data) {
        e.preventDefault();
        onOpenOptions(data.deck);
      } else if (matchesKeyCode(e, 'c') && data && data.deck.kind === 'normal') {
        e.preventDefault();
        setCustomModalOpen(true);
      } else if (matchesKeyCode(e, 'd') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        onBackToDecks();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [customModalOpen, descModalOpen, totalDue, data, onStudyNow, onOpenOptions, onBackToDecks]);

  const handleUnbury = async () => {
    await window.electronAPI?.knowledgeCards?.unbury?.(deckId);
    await load();
  };

  const handleRebuild = async () => {
    await window.electronAPI?.knowledgeCards?.rebuildFilteredDeck?.(deckId);
    await load();
  };

  const handleEmpty = async () => {
    await window.electronAPI?.knowledgeCards?.emptyFilteredDeck?.(deckId);
    await load();
  };

  const handleCustomStudySubmit = async () => {
    if (!data) return;
    setCustomBusy(true);
    try {
      const res = await window.electronAPI?.knowledgeCards?.customStudy?.({
        deckId: data.deck.id,
        action: customAction,
        amount: Math.max(0, Number(customAmount) || 0),
        sessionName: t('extraReviewDeckName'),
        ...(customAction === 'study_by_state' ? { tag: customTag.trim(), mode: customStateMode } : {}),
      });
      setCustomModalOpen(false);
      if (res?.createdFiltered && res.deckId !== data.deck.id) {
        if (onOpenDeckOverview) onOpenDeckOverview(res.deckId);
        else onStudyNow(res.deckId);
      } else {
        await load();
      }
    } finally {
      setCustomBusy(false);
    }
  };

  const handleSaveDescription = async () => {
    if (!data) return;
    setDescBusy(true);
    try {
      await window.electronAPI?.knowledgeCards?.updateDeckMeta?.({
        deckId: data.deck.id,
        description: descDraft,
      });
      setDescModalOpen(false);
      await load();
    } finally {
      setDescBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="max-w-[580px] mx-auto w-full rounded-2xl border border-border bg-surface p-8 space-y-4">
        <div className="h-7 w-48 mx-auto rounded-lg bg-canvas animate-pulse" />
        <div className="h-24 rounded-xl bg-canvas animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-[580px] mx-auto w-full rounded-2xl border border-border bg-surface p-8 text-center space-y-3">
        <p className="text-sm text-danger">{t('srsFailed')}</p>
        <Button variant="secondary" size="sm" onClick={onBackToDecks}>
          {t('ankiNavDecks')}
        </Button>
      </div>
    );
  }

  const { deck, congratsReason } = data;
  const parts = deck.fullName.split('::');
  const ancestors = parts.slice(0, -1).join(' / ');
  const isFiltered = deck.kind === 'filtered';

  const countRow = (
    label: string,
    count: number,
    buried: number,
    colorClass: string,
    attr: string,
  ) => (
    <div className="flex items-center justify-between gap-6 text-sm">
      <span className="text-text-muted">{label}</span>
      <span className="inline-flex items-baseline gap-1.5 font-semibold tabular-nums">
        <span data-overview-count={attr} className={count > 0 ? colorClass : 'text-text-muted/50'}>
          {count}
        </span>
        {buried > 0 && (
          <span className="text-xs font-normal text-text-muted">
            {t('ankiOverviewBuriedDelta', { count: buried })}
          </span>
        )}
      </span>
    </div>
  );

  return (
    <div dir={dir} data-deck-overview={deck.id} className="max-w-[580px] mx-auto w-full pt-2">
      <div className="rounded-2xl border border-border bg-surface px-6 py-7 sm:px-8 sm:py-8 shadow-xs space-y-6">
        <div className="text-center space-y-1.5">
          {ancestors && (
            <div dir="auto" className="text-xs text-text-muted truncate">
              {ancestors}
            </div>
          )}
          <h2
            dir="auto"
            className={`text-2xl font-bold leading-[1.8] tracking-tight ${
              isFiltered ? 'text-sky-600 dark:text-sky-400' : 'text-text'
            }`}
          >
            {deckDisplayName(deck, t('highlightCardDefaultDeck'))}
          </h2>
          {deck.description && deck.description.trim() && (
            <p
              dir="auto"
              className="text-sm text-text-muted leading-[2.0] max-w-md mx-auto whitespace-pre-line pt-1"
            >
              {deck.description}
            </p>
          )}
        </div>

        {congratsReason === 'none' ? (
          <div className="flex flex-col sm:flex-row items-center justify-center gap-8 sm:gap-12 py-2">
            <div className="w-48 space-y-2.5">
              {countRow(
                t('ankiOverviewNew'),
                data.newCount,
                data.buriedNewCount,
                'text-blue-600 dark:text-blue-400',
                'new',
              )}
              {countRow(
                t('ankiOverviewLearning'),
                data.learnCount,
                data.buriedLearnCount,
                'text-rose-600 dark:text-rose-400',
                'learn',
              )}
              {countRow(
                t('ankiOverviewToReview'),
                data.dueCount,
                data.buriedDueCount,
                'text-emerald-600 dark:text-emerald-400',
                'due',
              )}
            </div>

            <Button
              variant="primary"
              data-deck-study-now={deck.id}
              onClick={() => onStudyNow(deck.id)}
              className="min-w-[156px] h-10 px-6 text-sm font-semibold rounded-xl shadow-sm"
            >
              {t('ankiStudyNow')}
            </Button>
          </div>
        ) : (
          <div data-deck-congrats className="text-center py-3 space-y-3">
            <h3 className="text-lg font-semibold text-text leading-[1.9]">
              {congratsReason === 'empty' ? t('ankiCongratsEmpty') : t('ankiCongratsTitle')}
            </h3>
            <p className="text-sm text-text-muted leading-relaxed">
              {t('ankiCongratsSubtext')}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-text-muted pt-1">
              <span>{t('ankiOverviewInDeck', { count: data.totalInDeck })}</span>
              {data.suspendedCount > 0 && (
                <span>{t('ankiOverviewSuspended', { count: data.suspendedCount })}</span>
              )}
              {totalBuried > 0 && (
                <span>{t('ankiOverviewBuriedDelta', { count: totalBuried })}</span>
              )}
            </div>
          </div>
        )}

        <div className="border-t border-border/60 pt-5 flex flex-wrap items-center justify-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            data-overview-options
            icon={<SlidersHorizontal className="size-3.5" />}
            onClick={() => onOpenOptions(deck)}
          >
            {t('ankiOverviewOptions')}
          </Button>

          {!isFiltered && (
            <Button
              variant="secondary"
              size="sm"
              data-overview-custom-study
              icon={<Sparkles className="size-3.5" />}
              onClick={() => setCustomModalOpen(true)}
            >
              {t('ankiOverviewCustomStudy')}
            </Button>
          )}

          {totalBuried > 0 && (
            <Button
              variant="secondary"
              size="sm"
              data-overview-unbury
              icon={<Unlock className="size-3.5" />}
              onClick={() => void handleUnbury()}
            >
              {t('ankiOverviewUnbury')}
            </Button>
          )}

          {!isFiltered && (
            <Button
              variant="secondary"
              size="sm"
              data-overview-description
              onClick={() => {
                setDescDraft(deck.description ?? '');
                setDescModalOpen(true);
              }}
            >
              {t('ankiOverviewDescription')}
            </Button>
          )}

          {isFiltered && (
            <>
              <Button variant="secondary" size="sm" data-overview-rebuild onClick={() => void handleRebuild()}>
                {t('ankiDeckGearRebuild')}
              </Button>
              <Button variant="secondary" size="sm" data-overview-empty onClick={() => void handleEmpty()}>
                {t('ankiDeckGearEmpty')}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Custom Study Modal */}
      <Modal
        open={customModalOpen}
        onClose={() => setCustomModalOpen(false)}
        title={t('ankiCustomStudyTitle')}
        size="md"
      >
        <div dir={dir} data-custom-study-modal className="space-y-4">
          <div className="space-y-2">
            {(
              [
                { id: 'increase_new', label: t('ankiCustomIncreaseNew'), defaultAmt: 20 },
                { id: 'increase_review', label: t('ankiCustomIncreaseReview'), defaultAmt: 50 },
                { id: 'review_forgotten', label: t('ankiCustomReviewForgotten'), defaultAmt: 1 },
                { id: 'review_ahead', label: t('ankiCustomReviewAhead'), defaultAmt: 1 },
                { id: 'preview_new', label: t('ankiCustomPreviewNew'), defaultAmt: 1 },
                { id: 'study_by_state', label: t('ankiCustomStudyByState'), defaultAmt: 100 },
              ] as Array<{ id: CustomStudyAction; label: string; defaultAmt: number }>
            ).map((opt) => (
              <label
                key={opt.id}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border cursor-pointer transition-colors ${
                  customAction === opt.id
                    ? 'border-primary bg-primary/8 text-text font-medium'
                    : 'border-border/70 hover:bg-canvas text-text'
                }`}
              >
                <input
                  type="radio"
                  name="customStudyAction"
                  checked={customAction === opt.id}
                  onChange={() => {
                    setCustomAction(opt.id);
                    setCustomAmount(opt.defaultAmt);
                  }}
                />
                <span className="text-sm">{opt.label}</span>
              </label>
            ))}
          </div>

          <div className="rounded-xl border border-border/70 bg-canvas/50 p-3.5 space-y-3">
            <label className="flex items-center justify-between gap-3 text-sm">
              <span className="text-text-muted">
                {customAction === 'increase_new'
                  ? t('ankiCustomIncreaseNewBy')
                  : customAction === 'increase_review'
                  ? t('ankiCustomIncreaseReviewBy')
                  : customAction === 'review_forgotten'
                  ? t('ankiCustomReviewForgottenDays')
                  : customAction === 'review_ahead'
                  ? t('ankiCustomReviewAheadDays')
                  : customAction === 'preview_new'
                  ? t('ankiCustomPreviewNewDays')
                  : t('ankiCustomCardLimit')}
              </span>
              <input
                type="number"
                min={customAction === 'increase_new' || customAction === 'increase_review' ? 0 : 1}
                max={9999}
                value={customAmount}
                onChange={(e) => setCustomAmount(Number(e.target.value))}
                className="w-24 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-end tabular-nums"
              />
            </label>

            {customAction === 'study_by_state' && (
              <>
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-text-muted">{t('filteredDeckOrder')}</span>
                  <select
                    value={customStateMode}
                    onChange={(e) =>
                      setCustomStateMode(e.target.value as 'new' | 'due' | 'all' | 'random')
                    }
                    className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
                  >
                    <option value="new">{t('ankiCustomStateModeNew')}</option>
                    <option value="due">{t('ankiCustomStateModeDue')}</option>
                    <option value="all">{t('ankiCustomStateModeAll')}</option>
                    <option value="random">{t('ankiCustomStateModeRandom')}</option>
                  </select>
                </label>

                <label className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-text-muted">{t('ankiCustomTagFilter')}</span>
                  <input
                    type="text"
                    value={customTag}
                    dir={dir}
                    onChange={(e) => setCustomTag(e.target.value)}
                    placeholder={lang === 'ar' ? 'اختياري…' : 'optional…'}
                    className="w-48 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
                  />
                </label>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setCustomModalOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={customBusy}
              data-custom-study-submit
              onClick={() => void handleCustomStudySubmit()}
            >
              {t('ankiOptSave')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Description Modal */}
      <Modal
        open={descModalOpen}
        onClose={() => setDescModalOpen(false)}
        title={t('ankiDescriptionTitle')}
        size="md"
      >
        <div dir={dir} className="space-y-4">
          <textarea
            value={descDraft}
            dir="auto"
            rows={5}
            onChange={(e) => setDescDraft(e.target.value)}
            placeholder={t('ankiDescriptionPlaceholder')}
            className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm leading-[2.0] text-text"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDescModalOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={descBusy}
              data-description-save
              onClick={() => void handleSaveDescription()}
            >
              {t('ankiOptSave')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
