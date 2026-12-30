'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, Layers, Pencil, X } from 'lucide-react';
import {
  addPhraseRange,
  BASIC_BACK_HINT_THRESHOLD,
  buildBidiPreviewSegments,
  buildClozeText,
  CLOZE_BLANKS_HINT_THRESHOLD,
  detectPassageLocale,
  flattenDeckTree,
  isTokenInRanges,
  pickDefaultDeckId,
  toggleWordInRanges,
  tokenizeForCloze,
  type ClozeRange,
  type DeckOption,
  type PreviewSegment,
} from '../../../shared/highlight-to-card';
import type { KnowledgeCard } from '../../../shared/types/knowledge-cards';
import type { TranslationKey } from '../../translations';
import { useToast } from '../ui';

export interface HighlightToCardTarget {
  highlightId: string;
  text: string;
  bookId: string;
  bookTitle: string;
  sourceRef: string;
  page?: number | null;
  chapter?: string | null;
  anchor?: { x: number; y: number } | null;
  /** RDR-19: bounding box of the visible page sheet so the card window stands beside the page instead of covering the sentence. */
  pageRect?: { left: number; right: number; top: number; bottom: number } | null;
}

export interface CardPopoverPlacement {
  left: number;
  top: number;
  width: number;
  placement: 'beside-end' | 'beside-start' | 'below' | 'above';
}

/**
 * RDR-19: places the card window beside the page sheet (end side first, then start side) so the selected sentence
 * stays readable while writing the question. On narrow windows where neither margin fits, places it below/above
 * the anchor line rather than covering it.
 */
export function computeCardPopoverPosition(input: {
  anchor: { x: number; y: number };
  pageRect?: { left: number; right: number; top: number; bottom: number } | null;
  width?: number;
  height?: number;
  viewport: { width: number; height: number };
  dir: 'rtl' | 'ltr';
}): CardPopoverPlacement {
  const margin = 12;
  const gap = 16;
  const topMargin = 104;
  const desiredWidth = input.width ?? 360;
  const effectiveWidth = Math.min(desiredWidth, Math.max(240, input.viewport.width - margin * 2));
  const estimatedHeight = Math.min(input.height ?? 380, Math.max(220, input.viewport.height - topMargin - margin));
  const clampTop = (candidate: number) => Math.max(topMargin, Math.min(candidate, Math.max(topMargin, input.viewport.height - estimatedHeight - margin)));

  const page = input.pageRect;
  if (page && page.right > page.left) {
    const endLeft = input.dir === 'rtl' ? page.left - gap - effectiveWidth : page.right + gap;
    const endFits = input.dir === 'rtl' ? endLeft >= margin : endLeft + effectiveWidth + margin <= input.viewport.width;
    if (endFits) {
      return { left: endLeft, top: clampTop(input.anchor.y - 48), width: effectiveWidth, placement: 'beside-end' };
    }
    const startLeft = input.dir === 'rtl' ? page.right + gap : page.left - gap - effectiveWidth;
    const startFits = input.dir === 'rtl' ? startLeft + effectiveWidth + margin <= input.viewport.width : startLeft >= margin;
    if (startFits) {
      return { left: startLeft, top: clampTop(input.anchor.y - 48), width: effectiveWidth, placement: 'beside-start' };
    }
  }

  // Narrow window fallback: dock toward the end edge and stay clear of the selected line vertically.
  const dockedLeft = input.dir === 'rtl'
    ? margin
    : Math.max(margin, input.viewport.width - effectiveWidth - margin);
  const belowTop = input.anchor.y + 20;
  if (belowTop + estimatedHeight + margin <= input.viewport.height) {
    return { left: dockedLeft, top: Math.max(topMargin, belowTop), width: effectiveWidth, placement: 'below' };
  }
  const aboveTop = input.anchor.y - estimatedHeight - 20;
  if (aboveTop >= topMargin) {
    return { left: dockedLeft, top: aboveTop, width: effectiveWidth, placement: 'above' };
  }
  return { left: dockedLeft, top: clampTop(belowTop), width: effectiveWidth, placement: 'below' };
}

export interface HighlightToCardPopoverProps {
  target: HighlightToCardTarget;
  lang?: 'ar' | 'en';
  dir?: 'rtl' | 'ltr';
  onClose: () => void;
  onSaved?: (card: KnowledgeCard, highlightId: string) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}

function PreviewSegmentsView({ segments }: { segments: readonly PreviewSegment[] }) {
  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.kind === 'blank') {
          return (
            <bdi
              key={idx}
              data-htc-bdi="blank"
              className="mx-0.5 inline-block rounded bg-primary/15 px-1.5 py-0.5 font-semibold text-primary-text"
            >
              {seg.text}
            </bdi>
          );
        }
        if (seg.kind === 'revealed') {
          return (
            <bdi
              key={idx}
              data-htc-bdi="revealed"
              className="mx-0.5 inline-block rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300"
            >
              {seg.text}
            </bdi>
          );
        }
        if (seg.kind === 'latin') {
          return (
            <bdi key={idx} data-htc-bdi="latin">
              {seg.text}
            </bdi>
          );
        }
        return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
      })}
    </>
  );
}

export function HighlightToCardPopover({
  target,
  lang = 'en',
  dir = lang === 'ar' ? 'rtl' : 'ltr',
  onClose,
  onSaved,
  t,
}: HighlightToCardPopoverProps) {
  const { showToast } = useToast();
  const [mode, setMode] = useState<'basic' | 'cloze'>('basic');
  const [front, setFront] = useState('');
  const [back, setBack] = useState(target.text);
  const [clozeRanges, setClozeRanges] = useState<ClozeRange[]>([]);
  const [contextCue, setContextCue] = useState(target.bookTitle);
  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  // Deck picker state
  const [decks, setDecks] = useState<DeckOption[]>([
    { id: 'memorization', name: 'Memorization', label: t('highlightCardDefaultDeck'), depth: 0 },
  ]);
  const [selectedDeckId, setSelectedDeckId] = useState<string>('memorization');

  // Pointer drag state for Cloze phrase selection
  const dragRef = useRef<{ startIndex: number; currentIndex: number; moved: boolean } | null>(null);
  const [dragSpan, setDragSpan] = useState<{ start: number; end: number } | null>(null);
  const frontInputRef = useRef<HTMLTextAreaElement>(null);

  const tokens = useMemo(() => tokenizeForCloze(target.text, lang), [target.text, lang]);
  const clozeText = useMemo(() => buildClozeText(tokens, clozeRanges), [tokens, clozeRanges]);

  const showLongAnswerHint = mode === 'basic' && back.trim().length > BASIC_BACK_HINT_THRESHOLD;
  const showTooManyBlanksHint = mode === 'cloze' && clozeRanges.length > CLOZE_BLANKS_HINT_THRESHOLD;

  const canSave = !saving && (
    mode === 'basic'
      // KEY-651: the front may be left for later; the card then waits in the Cards list, out of review.
      ? Boolean(back.trim())
      : clozeRanges.length > 0
  );

  // Auto-focus Front question input when opening in Basic mode
  useEffect(() => {
    if (mode === 'basic' && !showPreview) {
      frontInputRef.current?.focus();
    }
  }, [mode, showPreview]);

  // Load decks and pick the book's deck if one exists, else the default deck
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const tree = await window.electronAPI?.knowledgeCards?.deckTree?.();
        if (!alive || !Array.isArray(tree)) return;
        const flat = flattenDeckTree(tree);
        const options = flat.length
          ? flat.map(d => (d.id === 'memorization' ? { ...d, label: t('highlightCardDefaultDeck') } : d))
          : [{ id: 'memorization', name: 'Memorization', label: t('highlightCardDefaultDeck'), depth: 0 }];
        setDecks(options);
        setSelectedDeckId(pickDefaultDeckId(options, target.bookTitle));
      } catch {
        // Keep fallback default deck
      }
    })();
    return () => { alive = false; };
  }, [target.bookTitle, t]);

  // Finish pointer drag anywhere on window
  const commitDrag = useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setDragSpan(null);
    if (drag.moved && drag.currentIndex !== drag.startIndex) {
      setClozeRanges(prev => addPhraseRange(prev, drag.startIndex, drag.currentIndex, tokens));
    } else {
      setClozeRanges(prev => toggleWordInRanges(prev, drag.startIndex));
    }
  }, [tokens]);

  useEffect(() => {
    const onPointerUp = () => commitDrag();
    window.addEventListener('pointerup', onPointerUp);
    return () => window.removeEventListener('pointerup', onPointerUp);
  }, [commitDrag]);

  const handleSave = useCallback(async () => {
    if (!canSave) return;
    const api = window.electronAPI?.knowledgeCards;
    if (!api?.save) {
      setError(true);
      return;
    }
    setSaving(true);
    setError(false);
    try {
      const language = detectPassageLocale(target.text, lang);
      const saved = await api.save(
        mode === 'cloze'
          ? {
              front: clozeText,
              back: contextCue.trim(),
              sourceKind: 'book',
              sourceRef: target.sourceRef,
              sourceLabel: target.bookTitle,
              workId: target.bookId,
              language,
              noteTypeId: 'stock-cloze',
              deckId: selectedDeckId || undefined,
            }
          : {
              front: front.trim(),
              back: back.trim(),
              sourceKind: 'book',
              sourceRef: target.sourceRef,
              sourceLabel: target.bookTitle,
              workId: target.bookId,
              language,
              noteTypeId: 'stock-basic',
              deckId: front.trim() ? selectedDeckId || undefined : undefined,
            },
      );
      const needsFront = mode === 'basic' && !front.trim();
      if (api.setMemorizing && !needsFront) {
        await api.setMemorizing(saved.id, true);
      }
      window.dispatchEvent(new CustomEvent('baglib:knowledge-card-saved'));
      showToast({ message: t(needsFront ? 'highlightCardSavedNoFrontToast' : 'highlightCardCreatedToast') });
      onSaved?.(saved, target.highlightId);
      onClose();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }, [
    canSave,
    target,
    lang,
    mode,
    clozeText,
    contextCue,
    selectedDeckId,
    front,
    back,
    showToast,
    t,
    onSaved,
    onClose,
  ]);

  // Esc = Cancel, Ctrl+Enter / Cmd+Enter = Save
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose, handleSave]);

  const pagePart = target.page != null
    ? `${t('page')} ${target.page}`
    : (target.chapter || '');
  const sourcePill = pagePart ? `${target.bookTitle} · ${pagePart}` : target.bookTitle;

  const previewFrontSegments = useMemo(
    () =>
      mode === 'cloze'
        ? buildBidiPreviewSegments(clozeText, 'cloze-front')
        : buildBidiPreviewSegments(front.trim(), 'plain'),
    [mode, clozeText, front, t],
  );
  const previewBackSegments = useMemo(
    () =>
      mode === 'cloze'
        ? buildBidiPreviewSegments(clozeText, 'cloze-back')
        : buildBidiPreviewSegments(back.trim(), 'plain'),
    [mode, clozeText, back],
  );
  const previewCueSegments = useMemo(
    () => (mode === 'cloze' && contextCue.trim() ? buildBidiPreviewSegments(contextCue.trim(), 'plain') : []),
    [mode, contextCue],
  );

  // RDR-19: stand beside the page sheet whenever there is room, so the selected sentence stays visible while writing.
  const width = 360;
  const vw = typeof window !== 'undefined' && Number.isFinite(window.innerWidth) ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' && Number.isFinite(window.innerHeight) ? window.innerHeight : 800;
  const resolvedPageRect = useMemo(() => {
    if (target.pageRect) return target.pageRect;
    if (!target.anchor || typeof document === 'undefined') return null;
    const selector = target.page != null
      ? `.pdf-page-container[data-page-number="${target.page}"], .epub-stream-page[data-page-number="${target.page}"]`
      : '.pdf-page-container, .epub-stream-page';
    const el = document.querySelector<HTMLElement>(selector) ?? document.querySelector<HTMLElement>('.pdf-page-container, .epub-stream-page');
    const rect = el?.getBoundingClientRect?.();
    return rect && rect.width > 0 && rect.height > 0
      ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
      : null;
  }, [target.pageRect, target.anchor, target.page]);
  const placement = target.anchor
    ? computeCardPopoverPosition({
        anchor: target.anchor,
        pageRect: resolvedPageRect,
        width,
        viewport: { width: vw, height: vh },
        dir,
      })
    : null;
  const anchoredStyle: React.CSSProperties | undefined = placement
    ? {
        width: `min(${placement.width}px, calc(100vw - 24px))`,
        left: placement.left,
        top: placement.top,
      }
    : undefined;

  const dialogBody = (
    <div
      role="dialog"
      aria-modal={!target.anchor}
      aria-label={t('highlightCardDialogTitle')}
      dir={dir}
      data-highlight-to-card-popover
      data-htc-anchored={target.anchor ? 'true' : 'false'}
      data-htc-placement={placement?.placement ?? 'centered'}
      onMouseDown={e => e.stopPropagation()}
      onPointerDown={e => e.stopPropagation()}
      style={anchoredStyle ?? { width: `min(${width}px, calc(100vw - 24px))` }}
      className={`${
        target.anchor ? 'fixed z-[120]' : 'relative'
      } flex max-h-[82vh] flex-col overflow-hidden rounded-xl border border-subtle bg-surface text-main shadow-2xl`}
    >
      {/* Header: Basic / Cloze toggle + quiet source pill + close */}
      <header className="flex items-center gap-2 border-b border-subtle/70 bg-canvas/40 px-3 py-2">
        <div
          role="group"
          aria-label={t('highlightCardDialogTitle')}
          className="inline-flex shrink-0 items-center rounded-lg border border-subtle bg-canvas p-0.5 text-xs"
        >
          <button
            type="button"
            data-htc-mode="basic"
            aria-pressed={mode === 'basic'}
            onClick={() => setMode('basic')}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
              mode === 'basic'
                ? 'bg-surface text-main shadow-xs'
                : 'text-muted hover:text-main'
            }`}
          >
            {t('highlightCardModeBasic')}
          </button>
          <button
            type="button"
            data-htc-mode="cloze"
            aria-pressed={mode === 'cloze'}
            onClick={() => setMode('cloze')}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
              mode === 'cloze'
                ? 'bg-surface text-main shadow-xs'
                : 'text-muted hover:text-main'
            }`}
          >
            {t('highlightCardModeCloze')}
          </button>
        </div>

        <span
          data-htc-source-pill
          dir="auto"
          title={sourcePill}
          className="min-w-0 flex-1 truncate rounded-full border border-subtle/60 bg-canvas px-2 py-0.5 text-[11px] text-muted"
        >
          {sourcePill}
        </span>

        <button
          type="button"
          data-htc-close
          aria-label={t('close')}
          title={t('close')}
          onClick={onClose}
          className="shrink-0 rounded-lg p-1 text-muted hover:bg-canvas hover:text-main cursor-pointer"
        >
          <X size={14} />
        </button>
      </header>

      {/* Body */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {showPreview ? (
          <div data-htc-preview className="space-y-3">
            <div className="rounded-lg border border-subtle bg-canvas/60 p-3 space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-muted">
                {t('highlightCardPreviewFront')}
              </div>
              <div
                data-htc-preview-front
                dir="auto"
                className="whitespace-pre-wrap break-words text-sm leading-relaxed text-main"
              >
                <PreviewSegmentsView segments={previewFrontSegments} />
              </div>
            </div>

            <div className="rounded-lg border border-subtle bg-canvas/60 p-3 space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-muted">
                {t('highlightCardPreviewBack')}
              </div>
              <div
                data-htc-preview-back
                dir="auto"
                className="whitespace-pre-wrap break-words text-sm leading-relaxed text-main"
              >
                <PreviewSegmentsView segments={previewBackSegments} />
              </div>
              {previewCueSegments.length > 0 && (
                <div
                  data-htc-preview-cue
                  dir="auto"
                  className="border-t border-subtle/60 pt-2 text-xs text-muted"
                >
                  <PreviewSegmentsView segments={previewCueSegments} />
                </div>
              )}
            </div>
          </div>
        ) : mode === 'basic' ? (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="block text-[11px] font-medium text-muted">
                {t('highlightCardFrontLabel')}
              </span>
              <textarea
                ref={frontInputRef}
                data-htc-front
                dir="auto"
                rows={2}
                value={front}
                onChange={e => setFront(e.target.value)}
                placeholder={t('highlightCardQuestionPlaceholder')}
                className="block w-full resize-none rounded-lg border border-subtle bg-canvas px-2.5 py-2 text-sm leading-relaxed text-main outline-none placeholder:text-muted/70 focus:border-primary"
              />
            </label>
            {!front.trim() && (
              <p data-htc-no-front-warning role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                {t('highlightCardNoFrontWarning')}
              </p>
            )}

            <label className="block space-y-1">
              <span className="block text-[11px] font-medium text-muted">
                {t('highlightCardBackLabel')}
              </span>
              <textarea
                data-htc-back
                dir="auto"
                rows={4}
                value={back}
                onChange={e => setBack(e.target.value)}
                className="block w-full resize-y rounded-lg border border-subtle bg-canvas px-2.5 py-2 text-sm leading-relaxed text-main outline-none focus:border-primary"
              />
            </label>

            {showLongAnswerHint && (
              <p data-htc-length-hint className="text-[11px] leading-relaxed text-muted">
                {t('highlightCardLongAnswerHint')}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[11px] text-muted">{t('highlightCardClozeHint')}</p>

            <div
              data-htc-cloze-passage
              dir="auto"
              className="select-none rounded-lg border border-subtle bg-canvas p-3 text-sm leading-loose text-main"
            >
              {tokens.map(token => {
                const inRange = isTokenInRanges(clozeRanges, token.index);
                const inDrag =
                  dragSpan !== null &&
                  token.index >= Math.min(dragSpan.start, dragSpan.end) &&
                  token.index <= Math.max(dragSpan.start, dragSpan.end);

                if (!token.isWord) {
                  return (
                    <span
                      key={token.index}
                      data-htc-sep-index={token.index}
                      className={
                        inRange || inDrag
                          ? 'bg-primary/20 text-primary-text'
                          : undefined
                      }
                    >
                      {token.text}
                    </span>
                  );
                }

                return (
                  <button
                    key={token.index}
                    type="button"
                    data-htc-token-index={token.index}
                    data-htc-blank={inRange ? 'true' : 'false'}
                    aria-pressed={inRange}
                    onPointerDown={e => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      dragRef.current = { startIndex: token.index, currentIndex: token.index, moved: false };
                      setDragSpan({ start: token.index, end: token.index });
                    }}
                    onPointerEnter={() => {
                      if (!dragRef.current) return;
                      if (token.index !== dragRef.current.startIndex) {
                        dragRef.current.moved = true;
                      }
                      dragRef.current.currentIndex = token.index;
                      setDragSpan({ start: dragRef.current.startIndex, end: token.index });
                    }}
                    onKeyDown={e => {
                      if (e.key === ' ' || e.key === 'Enter') {
                        e.preventDefault();
                        setClozeRanges(prev => toggleWordInRanges(prev, token.index));
                      }
                    }}
                    className={`inline cursor-pointer rounded px-0.5 transition-colors ${
                      inRange || inDrag
                        ? 'bg-primary/20 font-semibold text-primary-text ring-1 ring-primary/40'
                        : 'hover:bg-surface'
                    }`}
                  >
                    {token.isLatin ? <bdi>{token.text}</bdi> : token.text}
                  </button>
                );
              })}
            </div>

            {showTooManyBlanksHint && (
              <p data-htc-blanks-hint className="text-[11px] leading-relaxed text-muted">
                {t('highlightCardTooManyBlanksHint')}
              </p>
            )}

            <label className="block space-y-1">
              <span className="block text-[11px] font-medium text-muted">
                {t('highlightCardContextCueLabel')}
              </span>
              <input
                type="text"
                data-htc-context-cue
                dir="auto"
                value={contextCue}
                onChange={e => setContextCue(e.target.value)}
                placeholder={t('highlightCardContextCuePlaceholder')}
                className="block w-full rounded-lg border border-subtle bg-canvas px-2.5 py-1.5 text-xs text-main outline-none focus:border-primary"
              />
            </label>
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-red-600">
            {t('studySaveFailed')}
          </p>
        )}
      </div>

      {/* Footer: deck picker, Preview, Cancel (Esc), Save (Ctrl+Enter) */}
      <footer className="flex flex-wrap items-center gap-2 border-t border-subtle/70 bg-canvas/40 px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <Layers size={13} className="shrink-0 text-muted" aria-hidden="true" />
          <select
            data-htc-deck
            aria-label={t('highlightCardDeckLabel')}
            value={selectedDeckId}
            onChange={e => setSelectedDeckId(e.target.value)}
            className="min-w-0 flex-1 truncate rounded-lg border border-subtle bg-surface px-2 py-1 text-xs text-main outline-none focus:border-primary"
          >
            {decks.map(deck => (
              <option key={deck.id} value={deck.id}>
                {deck.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          data-htc-preview-toggle
          aria-pressed={showPreview}
          onClick={() => setShowPreview(prev => !prev)}
          className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-2 py-1 text-xs text-muted hover:bg-canvas hover:text-main cursor-pointer"
        >
          {showPreview ? <Pencil size={12} /> : <Eye size={12} />}
          {t(showPreview ? 'highlightCardEdit' : 'highlightCardPreview')}
        </button>

        <button
          type="button"
          data-htc-cancel
          onClick={onClose}
          className="rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs text-muted hover:bg-canvas hover:text-main cursor-pointer"
        >
          {t('cancel')}
        </button>

        <button
          type="button"
          data-htc-save
          disabled={!canSave}
          title={t('highlightCardSaveShortcut')}
          onClick={() => void handleSave()}
          className="rounded-lg bg-primary px-3 py-1 text-xs font-medium text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
        >
          {t('save')}
        </button>
      </footer>
    </div>
  );

  const rendered = !target.anchor ? (
    <div
      data-htc-backdrop
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/25 p-4"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {dialogBody}
    </div>
  ) : (
    dialogBody
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(rendered, document.body);
  }
  return rendered;
}
