'use client';

import React, { useState } from 'react';
import { ArrowLeft, Check, Copy, MessageSquare, Quote, X } from 'lucide-react';
import { HIGHLIGHT_COLORS } from '../../libs/reader/highlight-manager';
import { colorKeys } from '../reader/ReaderMarkupBar';
import { useThemeLanguage } from '../context/WorkspaceContext';

interface FeedSelectionMenuProps {
  anchor: { x: number; y: number };
  selectedText: string;
  onHighlight: (colorHex: string) => void;
  onSaveComment: (noteContent: string) => void;
  onSaveQuote: (contextNote?: string) => void;
  onClose: () => void;
}

/**
 * Compact floating selection mini-bar matching Baglib's PDF/EPUB ZenSelectionMenu UX.
 * Allows instant highlights, inline comments/notes, and inline quotes without opening the sidebar.
 */
export const FeedSelectionMenu: React.FC<FeedSelectionMenuProps> = ({
  anchor,
  selectedText,
  onHighlight,
  onSaveComment,
  onSaveQuote,
  onClose,
}) => {
  const { t, dir } = useThemeLanguage();
  const [tab, setTab] = useState<'toolbar' | 'comment' | 'quote'>('toolbar');
  const [commentText, setCommentText] = useState('');
  const [quoteContext, setQuoteContext] = useState('');
  const [copied, setCopied] = useState(false);

  if (!selectedText.trim()) return null;

  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 768;
  const estWidth = tab === 'toolbar' ? 280 : 320;
  const left = Math.max(10, Math.min(viewportW - estWidth - 10, anchor.x - estWidth / 2));
  const openAbove = anchor.y > viewportH - (tab === 'toolbar' ? 90 : 210);
  const top = openAbove ? Math.max(10, anchor.y - (tab === 'toolbar' ? 52 : 170)) : Math.max(10, anchor.y + 12);

  return (
    <div
      data-floating-overlay
      dir={dir}
      role="dialog"
      aria-label={t('readerStudyActions')}
      style={{ left: `${left}px`, top: `${top}px` }}
      onMouseDown={(e) => {
        e.stopPropagation();
        if (!(e.target as HTMLElement).closest('input, textarea')) {
          e.preventDefault();
        }
      }}
      className="fixed z-[80] w-max max-w-[min(22rem,calc(100vw-1.25rem))] rounded-2xl border border-border bg-surface p-2 shadow-xl text-xs text-text animate-in fade-in zoom-in-95 duration-150"
    >
      {tab === 'toolbar' && (
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1 pe-1.5 border-e border-border">
            {HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-label={t(colorKeys[c.id])}
                title={t(colorKeys[c.id])}
                onClick={() => onHighlight(c.hex)}
                style={{ backgroundColor: c.hex }}
                className="w-4 h-4 rounded-full border border-white/50 hover:scale-125 transition-transform cursor-pointer"
              />
            ))}
          </div>

          <button
            type="button"
            aria-label={t('commentAdd')}
            title={t('commentAdd')}
            onClick={() => setTab('comment')}
            className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-surface-raised cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            aria-label={t('saveQuoteAction')}
            title={t('saveQuoteAction')}
            onClick={() => setTab('quote')}
            className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-surface-raised cursor-pointer"
          >
            <Quote className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            aria-label={t('researchAiCopy')}
            title={t('researchAiCopy')}
            onClick={() => {
              void navigator.clipboard?.writeText?.(selectedText).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              }).catch(() => {});
            }}
            className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-surface-raised cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            aria-label={t('close')}
            title={t('close')}
            onClick={onClose}
            className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-surface-raised cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {tab === 'comment' && (
        <div className="w-72 space-y-2 text-start">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setTab('toolbar')}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-text-muted hover:text-text cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3 rtl:rotate-180" />
              <span>{t('courseraBack')}</span>
            </button>
            <button
              type="button"
              aria-label={t('close')}
              onClick={onClose}
              className="p-1 rounded-md text-text-muted hover:text-text cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p dir="auto" className="text-[11px] italic text-text-muted line-clamp-2 border-s-2 border-primary ps-2">
            {selectedText}
          </p>
          <textarea
            rows={2}
            autoFocus
            dir="auto"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && commentText.trim()) {
                e.preventDefault();
                onSaveComment(commentText.trim());
              }
            }}
            placeholder={t('feedKnowledgeNotePlaceholder')}
            className="w-full rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-primary"
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={!commentText.trim()}
              onClick={() => onSaveComment(commentText.trim())}
              className="rounded-lg bg-primary px-3 py-1 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
            >
              {t('feedKnowledgeSaveNote')}
            </button>
          </div>
        </div>
      )}

      {tab === 'quote' && (
        <div className="w-72 space-y-2 text-start">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setTab('toolbar')}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-text-muted hover:text-text cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3 rtl:rotate-180" />
              <span>{t('courseraBack')}</span>
            </button>
            <button
              type="button"
              aria-label={t('close')}
              onClick={onClose}
              className="p-1 rounded-md text-text-muted hover:text-text cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p dir="auto" className="text-[11px] italic text-text-muted line-clamp-2 border-s-2 border-amber-500 ps-2">
            “{selectedText}”
          </p>
          <input
            type="text"
            autoFocus
            dir="auto"
            value={quoteContext}
            onChange={(e) => setQuoteContext(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onSaveQuote(quoteContext.trim() || undefined);
              }
            }}
            placeholder={t('zenQuotePlaceholder')}
            className="w-full rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-primary"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onSaveQuote(quoteContext.trim() || undefined)}
              className="rounded-lg bg-primary px-3 py-1 text-xs font-bold text-white cursor-pointer"
            >
              {t('zenSaveQuote')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
