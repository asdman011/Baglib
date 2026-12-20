'use client';

import React from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { KnowledgeItemDTO } from '../../../shared/types/knowledge';
import type { PdfEmbeddedMark } from '../../../shared/pdf-owned-annotations';
import { commentPlace } from '../../../shared/reader-comments';
import { parseShapeMark } from '../../../shared/pdf-markup';

function firstRectOfLocation(location: string): { x: number; y: number } | undefined {
  if (!location.startsWith('{')) return undefined;
  try {
    const parsed = JSON.parse(location) as { rects?: Array<{ x?: unknown; y?: unknown; width?: unknown; height?: unknown }> };
    if (Array.isArray(parsed.rects) && parsed.rects[0]) {
      const r = parsed.rects[0];
      if (typeof r.x === 'number' && typeof r.y === 'number') return { x: r.x, y: r.y };
    }
  } catch { /* ignore */ }
  return undefined;
}

/** The small yellow sign over words or external highlights that have a comment (KEY-514). */
export function PdfCommentIcons({
  items,
  embeddedMarks = [],
  onOpen,
  onOpenEmbedded,
}: {
  items: KnowledgeItemDTO[];
  embeddedMarks?: PdfEmbeddedMark[];
  onOpen?: (item: KnowledgeItemDTO, event: React.MouseEvent) => void;
  onOpenEmbedded?: (mark: PdfEmbeddedMark, event: React.MouseEvent) => void;
}) {
  const { t } = useThemeLanguage();
  return <>
    {items.map(item => {
      const place = commentPlace(item);
      let first: { x: number; y: number } | undefined = place?.kind === 'text' ? place.rects[0] : undefined;
      if (!first && item.noteContent?.trim() && !parseShapeMark(item.location)) {
        first = firstRectOfLocation(item.location);
      }
      if (!first) return null;
      return <button key={item.id} type="button" data-comment-icon data-mark-id={item.id} aria-label={item.noteContent || t('commentOne')} title={item.noteContent || t('commentOne')} onClick={event => { event.stopPropagation(); onOpen?.(item, event); }}
        className="absolute z-[26] -translate-x-1 -translate-y-[70%]" style={{ left: `${first.x}%`, top: `${first.y}%` }}>
        <CommentSign />
      </button>;
    })}
    {embeddedMarks.map(mark => {
      const hasComment = mark.kind === 'pin' || (mark.kind === 'markup' && (Boolean(mark.noteContent) || Boolean(mark.replies?.length)));
      const first = hasComment ? mark.rects[0] : undefined;
      if (!first) return null;
      return (
        <button
          key={`emb-icon-${mark.id}`}
          type="button"
          data-comment-icon
          data-embedded-comment-icon
          data-mark-id={mark.id}
          aria-label={mark.noteContent || t('commentOne')}
          title={mark.noteContent || t('commentOne')}
          onClick={event => {
            event.stopPropagation();
            onOpenEmbedded?.(mark, event);
          }}
          className="absolute z-[26] -translate-x-1 -translate-y-[70%] cursor-pointer"
          style={{ left: `${first.x}%`, top: `${first.y}%` }}
        >
          <CommentSign />
        </button>
      );
    })}
  </>;
}

export function CommentSign() {
  return <svg width="14" height="13" viewBox="0 0 14 13" aria-hidden="true"><path d="M1.5 .75h11a.75.75 0 0 1 .75.75v7a.75.75 0 0 1-.75.75H6.2L3 12.2V9.25H1.5a.75.75 0 0 1-.75-.75v-7a.75.75 0 0 1 .75-.75Z" fill="#FACC15" stroke="#A16207" strokeWidth="1" /><path d="M3.2 3.6h7.6M3.2 6.2h5.4" stroke="#713F12" strokeWidth="1" /></svg>;
}
