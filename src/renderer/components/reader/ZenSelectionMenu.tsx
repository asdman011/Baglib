'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  MessageSquare,
  Quote,
  HelpCircle,
  Copy,
  BookA,
  Library,
  Sparkles,
  Headphones,
  X,
  Underline,
  MoreHorizontal,
  Strikethrough, Layers } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import { colorKeys } from './ReaderMarkupBar';
import { HIGHLIGHT_COLORS } from '../../libs/reader/highlight-manager';
import { useToastOptional } from '../ui/Toast';

export interface ZenSelectionMenuProps {
  /** Where the mouse was released (viewport px). The menu opens beside that point, as in Acrobat; without it, at the top. */
  anchor?: { x: number; y: number } | null;
  selectedText: string;
  readingPage: number;
  bookTitle: string;
  bookAuthor?: string;
  bookPublisher?: string;
  onApplyHighlight: (colorId: string) => void;
  onApplyUnderline?: () => void;
  onApplyStrike?: () => void;
  /** Opens the comment window of the selected words. */
  onComment: (at: { x: number; y: number }) => void;
  onSaveQuote: (contextNote?: string) => void;
  onSaveQuestion: (questionText: string) => void;
  onOpenDictionary: () => void;
  onOpenKnowledgeCard: () => void;
  /** KEY-651: a review card from the selected words, without highlighting them. */
  onMakeCard?: () => void;
  onOpenAI: () => void;
  onPlayTTS: () => void;
  onClose: () => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}

export const ZenSelectionMenu: React.FC<ZenSelectionMenuProps> = ({
  selectedText,
  anchor = null,
  readingPage,
  bookTitle,
  bookAuthor,
  bookPublisher,
  onApplyHighlight,
  onApplyUnderline,
  onApplyStrike,
  onComment,
  onSaveQuote,
  onSaveQuestion,
  onOpenDictionary,
  onOpenKnowledgeCard,
  onMakeCard,
  onOpenAI,
  onPlayTTS,
  onClose,
  t,
}) => {
  const [activeTab, setActiveTab] = useState<'toolbar' | 'quote' | 'question'>('toolbar');
  const [quoteContextNote, setQuoteContextNote] = useState('');
  const [questionText, setQuestionText] = useState('');
  const toast = useToastOptional();
  /** The rest of the actions: closed, below the bar, or above it when there is no room below. */
  const [more, setMore] = useState<'below' | 'above' | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<{ top: number; left: number } | null>(null);
  // KEY-335 follow-up: open below the release point (above it near the bottom), kept inside the window.
  useLayoutEffect(() => {
    const element = menu.current;
    if (!anchor || !element) { setPlaced(null); return; }
    const box = element.getBoundingClientRect();
    const margin = 8, gap = 14;
    const left = Math.max(margin, Math.min(window.innerWidth - box.width - margin, anchor.x - box.width / 2));
    let top = anchor.y + gap;
    if (top + box.height > window.innerHeight - margin) top = Math.max(margin, anchor.y - box.height - gap);
    setPlaced(current => current && current.top === top && current.left === left ? current : { top, left });
  }, [anchor, activeTab, selectedText]);

  if (!selectedText.trim()) return null;

  // RDR-24: the words with their source. What is not known about the book is left out, never invented.
  const handleCopyWithSource = () => {
    const unknown = new Set(['unknown author', t('unknownAuthor').toLocaleLowerCase(), t('zenCitationUnknownAuthor').toLocaleLowerCase()]);
    const known = [bookTitle, bookAuthor, bookPublisher].map(part => part?.trim()).filter((part): part is string => !!part && !unknown.has(part.toLocaleLowerCase()));
    const source = [...known, t('zenCitationPage', { page: readingPage })].join(t('listComma'));
    void navigator.clipboard.writeText(t('zenCopiedWords', { text: selectedText.trim(), source }))
      .then(() => toast?.showToast({ message: t('zenCopiedWithSource'), type: 'success', duration: 2500 }), () => toast?.showToast({ message: t('zenCopyFailed'), type: 'danger' }));
  };
  const keep = (event: React.MouseEvent) => { event.stopPropagation(); event.preventDefault(); };
  const run = (action: (event: React.MouseEvent) => void) => (event: React.MouseEvent) => { event.stopPropagation(); setMore(null); action(event); };
  const named = 'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium leading-relaxed text-main hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus';
  const row = 'flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-xs leading-relaxed text-main hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus';

  return (
    <div
      ref={menu}
      data-selection-menu-anchored={anchor ? 'true' : undefined}
      style={anchor ? {
        top: placed?.top ?? anchor.y + 14,
        left: placed?.left ?? Math.max(8, anchor.x - 200),
        maxHeight: 'calc(100dvh - 1rem)',
        overflowY: activeTab === 'toolbar' ? undefined : 'auto',
        visibility: placed ? 'visible' : 'hidden',
      } : {
        top: 'max(4rem, calc(var(--reader-toolbar-bottom, 0px) + 0.75rem))',
        maxHeight: 'calc(100dvh - max(4rem, calc(var(--reader-toolbar-bottom, 0px) + 0.75rem)) - 1rem)',
        overflowY: activeTab === 'toolbar' ? undefined : 'auto',
      }}
      role="dialog"
      aria-label={t('readerStudyActions')}
      onMouseDown={(e) => {
        // Prevent action menu mousedown from bubbling to reader containers and stealing focus/selection,
        // except allow native dragstart on the source drag handle.
        e.stopPropagation();
        if (!(e.target as HTMLElement).closest('[data-source-drag-handle]')) {
          e.preventDefault();
        }
      }}
      className={`fixed z-50 animate-in fade-in zoom-in-95 duration-150 select-none w-max max-w-[min(46rem,calc(100vw-1rem))] ${anchor ? '' : 'top-16 start-1/2 -translate-x-1/2 rtl:translate-x-1/2'}`}
    >
      <div className="bg-surface border border-subtle shadow-xl rounded-2xl p-2.5 text-xs text-main">
        {/* Default Pill Toolbar */}
        {activeTab === 'toolbar' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {/* 5 Semantic Highlight Colors */}
            <div data-selection-colours className="flex items-center gap-1 pe-2 border-e border-subtle/50">
              {HIGHLIGHT_COLORS.map((c) => (
                <button
                  key={c.id}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onApplyHighlight(c.id);
                  }}
                  title={t(colorKeys[c.id])}
                  aria-label={t(colorKeys[c.id])}
                  className="w-5 h-5 rounded-full hover:scale-125 transition-transform cursor-pointer shadow-xs border border-white/20"
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>

            {/* RDR-09: five actions with their names; the rest is under "…". */}
            <div className="flex flex-wrap items-center gap-0.5">
              <button type="button" data-selection-comment title={t('commentAdd')} onMouseDown={keep} onClick={run(e => onComment({ x: anchor?.x ?? e.clientX, y: anchor?.y ?? e.clientY }))} className={named}>
                <MessageSquare className="size-4" aria-hidden="true" />{t('zenActionNote')}
              </button>
              {onMakeCard && <button type="button" data-selection-make-card title={t('highlightMakeCard')} onMouseDown={keep} onClick={run(onMakeCard)} className={named}>
                <Layers className="size-4" aria-hidden="true" />{t('zenActionCard')}
              </button>}
              <button type="button" data-selection-look-up title={t('dictionaryLookupBtn')} onMouseDown={keep} onClick={run(onOpenDictionary)} className={named}>
                <BookA className="size-4" aria-hidden="true" />{t('zenActionLookUp')}
              </button>
              <button type="button" data-selection-ask title={t('aiAssistantTitle')} onMouseDown={keep} onClick={run(onOpenAI)} className={named}>
                <Sparkles className="size-4" aria-hidden="true" />{t('zenActionAsk')}
              </button>
              <button type="button" data-selection-copy onMouseDown={keep} onClick={run(handleCopyWithSource)} className={named}>
                <Copy className="size-4" aria-hidden="true" />{t('copyWithSource')}
              </button>
              <div className="relative">
                <button type="button" data-selection-more aria-haspopup="menu" aria-expanded={more !== null} title={t('noteMoreOptions')} aria-label={t('noteMoreOptions')} onMouseDown={keep}
                  onClick={e => { e.stopPropagation(); const box = e.currentTarget.getBoundingClientRect(); setMore(open => open ? null : box.bottom + 260 > window.innerHeight ? 'above' : 'below'); }}
                  className={`${named} ${more ? 'bg-canvas' : ''}`}><MoreHorizontal className="size-4" aria-hidden="true" /></button>
                {more && <div role="menu" data-selection-more-menu className={`absolute end-0 z-10 w-56 rounded-xl border border-subtle bg-surface p-1.5 shadow-xl ${more === 'above' ? 'bottom-full mb-2' : 'top-full mt-2'}`}>
                  {onApplyUnderline && <button type="button" role="menuitem" onMouseDown={keep} onClick={run(onApplyUnderline)} className={row}><Underline className="size-4" aria-hidden="true" />{t('zenActionUnderline')}</button>}
                  {onApplyStrike && <button type="button" role="menuitem" onMouseDown={keep} onClick={run(onApplyStrike)} className={row}><Strikethrough className="size-4" aria-hidden="true" />{t('markupToolStrike')}</button>}
                  <div className="my-1 border-t border-subtle" />
                  <button type="button" role="menuitem" onMouseDown={keep} onClick={run(() => setActiveTab('quote'))} className={row}><Quote className="size-4" aria-hidden="true" />{t('saveQuoteAction')}</button>
                  <button type="button" role="menuitem" onMouseDown={keep} onClick={run(() => setActiveTab('question'))} className={row}><HelpCircle className="size-4" aria-hidden="true" />{t('askQuestionAction')}</button>
                  <button type="button" role="menuitem" data-selection-knowledge onMouseDown={keep} onClick={run(onOpenKnowledgeCard)} className={row}><Library className="size-4" aria-hidden="true" />{t('zenActionKnown')}</button>
                  <button type="button" role="menuitem" onMouseDown={keep} onClick={run(onPlayTTS)} className={row}><Headphones className="size-4" aria-hidden="true" />{t('zenActionAloud')}</button>
                </div>}
              </div>
              <button type="button" onMouseDown={keep} onClick={run(onClose)} title={t('close')} aria-label={t('close')} className="cursor-pointer rounded-lg p-1 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus"><X className="size-4" aria-hidden="true" /></button>
            </div>
          </div>
        )}

        {/* Save Quote Sub-Card with Scholarly Citation */}
        {activeTab === 'quote' && (
          <div className="space-y-2 p-1">
            <div className="flex items-center justify-between font-bold text-xs">
              <span className="flex items-center gap-1.5 text-amber-600">
                <Quote className="w-3.5 h-3.5" />
                {t('saveQuoteAction')}
              </span>
              <button
                onMouseDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                }}
                onClick={() => setActiveTab('toolbar')}
                className="text-muted hover:text-main cursor-pointer"
               aria-label={t('close')}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-muted text-[11px] font-serif border-s-2 border-amber-500/50 ps-2 line-clamp-2">
              &quot;{selectedText}&quot;
            </p>
            <input
              type="text"
              onMouseDown={(e) => e.stopPropagation()}
              value={quoteContextNote}
              onChange={(e) => setQuoteContextNote(e.target.value)}
              placeholder={t('zenQuotePlaceholder')}
              className="w-full p-2 rounded-xl bg-canvas border border-subtle text-main text-xs outline-none focus:border-amber-500 font-sans"
            />
            <div className="flex items-center justify-between pt-1">
              <button
                onMouseDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                }}
                onClick={handleCopyWithSource}
                className="flex items-center gap-1 text-[11px] text-amber-600 hover:text-amber-700 font-bold cursor-pointer"
              >
                <Copy className="w-3 h-3" aria-hidden="true" />
                <span>{t('copyWithSource')}</span>
              </button>
              <div className="flex gap-2">
                <button
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                  }}
                  onClick={() => setActiveTab('toolbar')}
                  className="px-3 py-1 rounded-lg border border-subtle text-muted hover:text-main font-bold cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                  }}
                  onClick={() => {
                    onSaveQuote(quoteContextNote);
                    setActiveTab('toolbar');
                    onClose();
                  }}
                  className="px-3 py-1 rounded-lg bg-primary text-primary-contrast font-bold hover:bg-primary/90 cursor-pointer"
                >
                  {t('zenSaveQuote')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Ask Question Sub-Card */}
        {activeTab === 'question' && (
          <div className="space-y-2 p-1">
            <div className="flex items-center justify-between font-bold text-xs">
              <span className="flex items-center gap-1.5 text-indigo-600">
                <HelpCircle className="w-3.5 h-3.5" />
                {t('askQuestionAction')}
              </span>
              <button
                onMouseDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                }}
                onClick={() => setActiveTab('toolbar')}
                className="text-muted hover:text-main cursor-pointer"
               aria-label={t('close')}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <textarea
              autoFocus
              onMouseDown={(e) => e.stopPropagation()}
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              placeholder={t('zenQuestionPlaceholder')}
              className="w-full h-20 p-2 rounded-xl bg-canvas border border-subtle text-main text-xs outline-none focus:border-indigo-500 font-sans resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                onMouseDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                }}
                onClick={() => setActiveTab('toolbar')}
                className="px-3 py-1 rounded-lg border border-subtle text-muted hover:text-main font-bold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                disabled={!questionText.trim()}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                }}
                onClick={() => {
                  onSaveQuestion(questionText);
                  setActiveTab('toolbar');
                  onClose();
                }}
                className="px-3 py-1 rounded-lg bg-primary text-primary-contrast font-bold hover:bg-primary/90 disabled:opacity-40 cursor-pointer"
              >
                {t('zenSaveQuestion')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
