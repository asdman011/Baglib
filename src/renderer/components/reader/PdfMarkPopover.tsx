'use client';
import { colorKeys } from './ReaderMarkupBar';
import { ActionMenu } from '../actions/ActionMenu';
import { measurementLabel } from '../../../shared/pdf-study-tools';
import { useThemeLanguage } from '../context/WorkspaceContext';
import React, { useEffect, useState } from 'react';
import { BookmarkPlus, Copy, Layers, MessageSquarePlus, MoreHorizontal, Trash2, X } from 'lucide-react';
import type { KnowledgeItemDTO } from '../../../shared/types/knowledge';
import { isEmbeddedMarkLocation } from '../../../shared/pdf-owned-annotations';
import { patchLocation } from '../../../shared/reader-comments';
import { parseShapeMark, markKind, markPage, type ShapeKind } from '../../../shared/pdf-markup';
import { parseEpubLocation } from '../../../shared/epub-marks';
import { HIGHLIGHT_COLORS } from '../../libs/reader/highlight-manager';
import type { TranslationKey } from '../../translations';
import { CommentThreads } from '../notes/CommentThreads';
import { markKindKeys } from './PdfMarksList';

export const shapeKindKeys: Record<ShapeKind, TranslationKey> = {
  stamp: 'markupToolStamp', measure: 'markupToolMeasure', rect: 'markupToolRect', oval: 'markupToolOval', arrow: 'markupToolArrow', text: 'markupToolText', area: 'markupToolArea', pin: 'markupToolComment', marker: 'markKindMarker',
};

/**
 * A study shape, text mark, or comment pin opened on the page: its text, colour, delete and comment threads
 * (reply, resolve, reopen) through the same threads as notes (ADR-010, KEY-274).
 */
export function PdfMarkPopover({ item, at, initialContext, hasCard, onClose, onSaved, onDeleted, onDelete, onThreadsChanged, onComment, onMakeCard, onImportEmbedded, t }: {
  initialContext?: boolean;
  hasCard?: boolean;
  item: KnowledgeItemDTO;
  at: { x: number; y: number };
  onClose: () => void;
  onSaved: (item: KnowledgeItemDTO) => void;
  onDeleted: (id: string) => void;
  onDelete?: (id: string) => Promise<boolean>;
  onThreadsChanged: () => void;
  /** Begins a comment on the same words. */
  onComment?: (item: KnowledgeItemDTO) => void;
  /** Opens the highlight-to-card popup beside the highlight. */
  onMakeCard?: (item: KnowledgeItemDTO, at: { x: number; y: number }) => void;
  /** Saves an external PDF highlight/underline into BagLib's own database. */
  onImportEmbedded?: (item: KnowledgeItemDTO) => Promise<KnowledgeItemDTO | null>;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}) {
  const { lang } = useThemeLanguage();
  const [contextAt, setContextAt] = useState(initialContext ? at : null);
  const contextChosen = React.useRef(false);
  const embedded = isEmbeddedMarkLocation(item.location);
  const embeddedFreeText = embedded?.kind === 'freetext';
  const embeddedPin = embedded?.kind === 'pin';
  const mark = embedded ? null : parseShapeMark(item.location);
  const epubLoc = parseEpubLocation(item.location);
  const kind = markKind(item);
  const [text, setText] = useState(item.noteContent || item.questionText || '');
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [importing, setImporting] = useState(false);
  const textMark = !embeddedFreeText && (embedded !== null || kind === 'highlight' || kind === 'underline' || kind === 'strike');
  const [tab, setTab] = useState<'content' | 'comments'>(kind === 'pin' ? 'comments' : 'content');
  // KEY-651: a highlight opens as a small bar (colours, Make a card, Comment, more); "more" opens everything else.
  const [compact, setCompact] = useState(textMark && !embedded && !initialContext);

  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  useEffect(() => {
    const onScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-pdf-mark-popover], [role="menu"]')) return;
      onClose();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-pdf-mark-popover], [role="menu"]')) return;
      onClose();
    };
    document.addEventListener('scroll', onScroll, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [onClose]);

  const activeColor = mark?.color ?? epubLoc?.color ?? item.color ?? 'amber';
  const locationLabel = epubLoc?.chapter
    ? epubLoc.chapter
    : (epubLoc?.page ?? mark?.page ?? markPage(item.location))
      ? `${t('page')} ${epubLoc?.page ?? mark?.page ?? markPage(item.location)}`
      : '';

  const save = async (patch: { color?: string; text?: string }) => {
    setFailed(false);
    try {
      if (epubLoc) {
        const nextLoc = patch.color ? patchLocation(item.location, { color: patch.color }) : item.location;
        const saved: KnowledgeItemDTO = await window.electronAPI.knowledge.save({
          actor: 'reader',
          id: item.id,
          workId: item.workId,
          type: item.knowledgeType || item.type || 'highlight',
          location: nextLoc,
          quotedText: item.quotedText,
          noteContent: patch.text !== undefined ? patch.text : (item.noteContent ?? ''),
          questionText: (item.knowledgeType === 'question' || item.type === 'question')
            ? (patch.text ?? item.questionText ?? '')
            : item.questionText,
          color: patch.color ?? item.color,
        });
        onSaved(saved);
      } else if (mark) {
        const saved: KnowledgeItemDTO = await window.electronAPI.knowledge.save({
          actor: 'reader',
          id: item.id,
          workId: item.workId,
          type: 'note',
          location: patch.color ? patchLocation(item.location, { color: patch.color }) : item.location,
          noteContent: patch.text !== undefined ? patch.text : (item.noteContent ?? ''),
        });
        onSaved(saved);
      } else {
        const saved: KnowledgeItemDTO = await window.electronAPI.knowledge.save({
          actor: 'reader',
          id: item.id,
          workId: item.workId,
          type: item.knowledgeType || item.type || 'highlight',
          location: patch.color && item.location.startsWith('{') ? patchLocation(item.location, { color: patch.color }) : item.location,
          quotedText: item.quotedText,
          noteContent: patch.text !== undefined ? patch.text : (item.noteContent ?? ''),
          color: patch.color ?? item.color,
        });
        onSaved(saved);
      }
    } catch {
      setFailed(true);
    }
  };

  const remove = async () => {
    // With an undo in the message there is no question first.
    if (!onDelete && !window.confirm(t('markDeleteConfirm'))) return;
    try {
      if (onDelete) { if (!await onDelete(item.id)) return; }
      else await window.electronAPI.knowledge.delete(item.id, 'reader');
      onDeleted(item.id);
    } catch {
      setFailed(true);
    }
  };

  // Kept inside the window: opens beside the click, flipped when it would leave the screen.
  const width = 340;
  const left = Math.max(8, Math.min(at.x + 12, window.innerWidth - width - 8));
  const top = Math.max(8, Math.min(at.y + 12, window.innerHeight - 420));
  const titleKey = embeddedFreeText
    ? 'markupToolText'
    : embeddedPin
      ? 'markupToolComment'
      : mark
        ? shapeKindKeys[mark.shape]
        : markKindKeys[kind] || 'markKindNote';

  if(contextAt) return <ActionMenu portal surface="mark" t={t} anchor={contextAt} onClose={()=>{setContextAt(null);if(!contextChosen.current)onClose();}} handlers={{
    edit: () => {contextChosen.current=true;setTab('content');},
    makeCard: onMakeCard && textMark && (item.quotedText || item.noteContent) ? () => {contextChosen.current=true;onMakeCard(item, contextAt);} : undefined,
    comment: () => {contextChosen.current=true;setTab('comments');},
    colors: mark?.shape === 'stamp' ? undefined : {children:HIGHLIGHT_COLORS.map(color=>({id:color.id,label:t(colorKeys[color.id]),icon:<span className="inline-block size-3 rounded-full" style={{backgroundColor:color.hex}} />,onClick:()=>{contextChosen.current=true;return save({color:color.id});}}))},
    delete: () => {contextChosen.current=true;return remove();},
  }} />;
  if (compact) {
    const barLeft = Math.max(8, Math.min(at.x - 140, window.innerWidth - 300));
    const barTop = Math.max(8, Math.min(at.y + 14, window.innerHeight - 60));
    return <div role="toolbar" aria-label={t('highlightBarLabel')} data-pdf-mark-popover={kind} data-highlight-bar
      className="fixed z-[95] flex items-center gap-1 rounded-full border border-subtle bg-surface px-2 py-1.5 text-main shadow-xl animate-in fade-in zoom-in-95 duration-150"
      style={{ left: barLeft, top: barTop }}>
      {HIGHLIGHT_COLORS.map(swatch => <button key={swatch.id} type="button" data-mark-color={swatch.id} aria-pressed={activeColor === swatch.id} aria-label={t(colorKeys[swatch.id])} title={t(colorKeys[swatch.id])}
        onClick={() => void save({ color: swatch.id })}
        className={`size-5 rounded-full border border-black/10 transition-transform hover:scale-110 ${activeColor === swatch.id ? 'ring-2 ring-emerald-500 ring-offset-1 ring-offset-surface' : ''}`} style={{ backgroundColor: swatch.hex }} />)}
      <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />
      {onMakeCard && (item.quotedText || item.noteContent) && <button type="button" data-mark-make-card onClick={() => onMakeCard(item, at)} title={t('highlightMakeCard')}
        className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-primary-text hover:bg-primary/10"><Layers size={13} aria-hidden="true" />{t('highlightMakeCard')}</button>}
      <button type="button" data-mark-comment onClick={() => { if (onComment) onComment(item); else { setTab('comments'); setCompact(false); } }} title={t('commentAdd')}
        className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs hover:bg-canvas"><MessageSquarePlus size={13} aria-hidden="true" />{t('markKindComments')}</button>
      <button type="button" data-mark-delete aria-label={t('delete')} title={t('delete')} onClick={() => void remove()}
        className="rounded-full p-1.5 text-muted hover:bg-danger/10 hover:text-danger"><Trash2 size={14} aria-hidden="true" /></button>
      <button type="button" data-highlight-bar-more aria-label={t('highlightBarMore')} title={t('highlightBarMore')} onClick={() => setCompact(false)}
        className="rounded-full p-1.5 text-muted hover:bg-canvas hover:text-main"><MoreHorizontal size={14} aria-hidden="true" /></button>
      {failed && <span role="alert" className="sr-only">{t('studyActionFailed')}</span>}
    </div>;
  }

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={t(titleKey)}
      data-pdf-mark-popover={mark?.shape || kind}
      className="fixed z-[95] max-h-[70vh] overflow-y-auto rounded-xl border border-subtle bg-surface p-3 text-main shadow-2xl"
      style={{ left, top, width }}
    >
      <header className="mb-2 flex items-center gap-2">
        <strong className="text-sm">{t(titleKey)}</strong>
        {embedded && (
          <span
            data-mark-embedded-badge
            className="truncate max-w-[140px] rounded-full bg-canvas border border-subtle px-2 py-0.5 text-[10px] font-medium text-muted"
            title={embedded.author ? t('markFromPdfBy', { author: embedded.author }) : t('markFromPdf')}
          >
            {embedded.author || t('markFromPdf')}
          </span>
        )}
        {locationLabel && <span className="truncate max-w-[150px] text-xs text-muted" title={locationLabel}>{locationLabel}</span>}
        {hasCard && (
          <span
            data-mark-has-card
            title={t('highlightHasCard')}
            aria-label={t('highlightHasCard')}
            className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary-text"
          >
            <Layers size={10} aria-hidden="true" />
          </span>
        )}
        <button
          type="button"
          data-mark-popover-close
          aria-label={t('close')}
          title={t('close')}
          onClick={onClose}
          className="ms-auto rounded p-1 hover:bg-canvas"
        >
          <X size={14} />
        </button>
      </header>

      {!embedded && (
        <>
          <div className="mb-2 flex items-center gap-1.5" role="group" aria-label={t('markColor')}>
            {mark?.shape !== 'stamp' && HIGHLIGHT_COLORS.map(swatch => (
              <button
                key={swatch.id}
                type="button"
                data-mark-color={swatch.id}
                aria-pressed={activeColor === swatch.id}
                aria-label={swatch.id}
                onClick={() => void save({ color: swatch.id })}
                className={`size-5 rounded-full border border-black/10 ${
                  activeColor === swatch.id ? 'ring-2 ring-emerald-500 ring-offset-1' : ''
                }`}
                style={{ backgroundColor: swatch.hex }}
              />
            ))}
            <button
              type="button"
              data-mark-delete
              onClick={() => void remove()}
              className="ms-auto inline-flex items-center gap-1 rounded-lg border border-subtle px-2 py-1 text-xs text-red-600 hover:bg-red-500/10"
            >
              <Trash2 size={12} />
              {t('delete')}
            </button>
          </div>

          <div className="mb-2 flex items-center gap-1 border-b border-subtle/50 pb-1">
            <button
              type="button"
              data-mark-tab="content"
              onClick={() => setTab('content')}
              className={`rounded px-2 py-0.5 text-[11px] font-medium transition-all ${
                tab === 'content' ? 'bg-canvas font-bold text-main border border-subtle' : 'text-muted hover:text-main'
              }`}
            >
              {t('markKindDetails')}
            </button>
            <button
              type="button"
              data-mark-tab="comments"
              onClick={() => setTab('comments')}
              className={`rounded px-2 py-0.5 text-[11px] font-medium transition-all ${
                tab === 'comments' ? 'bg-canvas font-bold text-main border border-subtle' : 'text-muted hover:text-main'
              }`}
            >
              {t('markKindComments')}
            </button>
          </div>
        </>
      )}

      {!embedded && tab === 'comments' ? (
        <CommentThreads actor="reader" id={item.id} onChanged={onThreadsChanged} />
      ) : (
        <div className="space-y-2">
          {textMark && <>
            {item.noteContent && <p dir="auto" className="whitespace-pre-wrap break-words text-sm leading-relaxed">{item.noteContent}</p>}
            {embedded?.replies && embedded.replies.length > 0 && (
              <div className="space-y-1.5 border-t border-subtle/60 pt-2">
                {embedded.replies.map((reply, idx) => (
                  <div key={idx} className="rounded-lg bg-canvas/60 px-2 py-1.5 text-xs">
                    {reply.author && <div className="font-semibold text-muted mb-0.5">{reply.author}</div>}
                    <p dir="auto" className="whitespace-pre-wrap break-words leading-relaxed">{reply.content}</p>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {embedded && onImportEmbedded && (
                <button
                  type="button"
                  data-mark-import
                  disabled={importing}
                  onClick={() => {
                    setImporting(true);
                    setFailed(false);
                    void onImportEmbedded(item).then(saved => { if (!saved) setFailed(true); }, () => setFailed(true)).finally(() => setImporting(false));
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  <BookmarkPlus size={12} />
                  {t('markSaveToBaglib')}
                </button>
              )}
              {onMakeCard && (item.quotedText || item.noteContent) && (
                <button
                  type="button"
                  data-mark-make-card
                  onClick={() => onMakeCard(item, at)}
                  className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2 py-1 text-xs font-medium text-primary-text hover:bg-primary/20 cursor-pointer"
                >
                  <Layers size={12} />
                  {t('highlightMakeCard')}
                </button>
              )}
              {onComment && <button type="button" data-mark-comment onClick={() => onComment(item)} className="inline-flex items-center gap-1 rounded-lg border border-subtle px-2 py-1 text-xs hover:bg-canvas"><MessageSquarePlus size={12} />{t('commentAdd')}</button>}
              {(item.quotedText || item.noteContent) && <button type="button" data-mark-copy onClick={() => { void navigator.clipboard.writeText(item.quotedText || item.noteContent || '').then(() => setCopied(true)); }} className="inline-flex items-center gap-1 rounded-lg border border-subtle px-2 py-1 text-xs hover:bg-canvas"><Copy size={12} />{t(copied ? 'commentCopied' : 'readerHighlightCopy')}</button>}
            </div>
          </>}
          {/* A highlight has no text of its own to keep (its note is a comment). */}
          {!textMark && <form
            onSubmit={event => {
              event.preventDefault();
              if (embedded && onImportEmbedded) {
                setImporting(true);
                setFailed(false);
                void onImportEmbedded({ ...item, noteContent: text })
                  .then(saved => { if (!saved) setFailed(true); }, () => setFailed(true))
                  .finally(() => setImporting(false));
                return;
              }
              void save({ text });
            }}
            className="space-y-2"
          >
            <textarea
              readOnly={mark?.shape === 'stamp' || mark?.shape === 'measure'}
              data-mark-text
              dir="auto"
              autoFocus={embeddedFreeText || mark?.shape === 'text' || !item.noteContent}
              value={mark?.shape === 'measure' ? measurementLabel(mark, lang) : text}
              maxLength={4000}
              onChange={event => setText(event.target.value)}
              placeholder={t(embeddedFreeText || mark?.shape === 'text' ? 'markTextPlaceholder' : 'markNotePlaceholder')}
              className="block min-h-20 w-full rounded-lg border border-subtle bg-canvas p-2 text-sm leading-relaxed"
            />
            <button
              type="submit"
              data-mark-save
              disabled={importing}
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {t('save')}
            </button>
          </form>}
        </div>
      )}

      {failed && <p role="alert" className="mt-2 text-xs text-red-600">{t('studyActionFailed')}</p>}
    </div>
  );
}
