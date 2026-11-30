'use client';

import React from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { KnowledgeItemDTO } from '../../../shared/types/knowledge';
import { commentPlace } from '../../../shared/reader-comments';

/** The small yellow sign over words that have a comment (KEY-514). */
export function PdfCommentIcons({ items, onOpen }: { items: KnowledgeItemDTO[]; onOpen?: (item: KnowledgeItemDTO, event: React.MouseEvent) => void }) {
  const { t } = useWorkspace();
  return <>{items.map(item => {
    const place = commentPlace(item);
    const first = place?.kind === 'text' ? place.rects[0] : undefined;
    if (!first) return null;
    return <button key={item.id} type="button" data-comment-icon data-mark-id={item.id} aria-label={t('commentOne')} onClick={event => { event.stopPropagation(); onOpen?.(item, event); }}
      className="absolute z-[26] -translate-x-1 -translate-y-[70%]" style={{ left: `${first.x}%`, top: `${first.y}%` }}>
      <CommentSign />
    </button>;
  })}</>;
}

export function CommentSign() {
  return <svg width="14" height="13" viewBox="0 0 14 13" aria-hidden="true"><path d="M1.5 .75h11a.75.75 0 0 1 .75.75v7a.75.75 0 0 1-.75.75H6.2L3 12.2V9.25H1.5a.75.75 0 0 1-.75-.75v-7a.75.75 0 0 1 .75-.75Z" fill="#FACC15" stroke="#A16207" strokeWidth="1" /><path d="M3.2 3.6h7.6M3.2 6.2h5.4" stroke="#713F12" strokeWidth="1" /></svg>;
}
