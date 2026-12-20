'use client';

import React, { useEffect, useRef } from 'react';
import { Check, Lock, Trash2, X } from 'lucide-react';
import {
  SCHOLARLY_DISCIPLINES,
  type FeedItem,
  type FeedItemSubject,
  type ScholarlyInterestTag,
} from '../../../shared/feed';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { TranslationKey } from '../../translations';

interface FeedSubjectPopoverProps {
  item: FeedItem;
  /** The clicked subject pill, or null when assigning a subject to an Unsorted item. */
  activeSubject: FeedItemSubject | null;
  onSaveSubjects: (itemId: string, nextSubjects: ScholarlyInterestTag[]) => void;
  onClose: () => void;
}

export function formatSubjectReason(
  subject: FeedItemSubject,
  t: (key: TranslationKey) => string,
): string {
  const ev = subject.evidence || '';
  switch (subject.origin) {
    case 'feed_tag':
      return t('feedSubjectReasonFeedTag').replace('{evidence}', ev);
    case 'keyword':
      return t('feedSubjectReasonKeyword').replace('{evidence}', ev);
    case 'url':
      return t('feedSubjectReasonUrl').replace('{evidence}', ev);
    case 'source':
      return t('feedSubjectReasonSource').replace('{evidence}', ev);
    case 'user':
      return t('feedSubjectReasonUser');
    case 'model':
    default:
      return t('feedSubjectReasonModel');
  }
}

export const FeedSubjectPopover: React.FC<FeedSubjectPopoverProps> = ({
  item,
  activeSubject,
  onSaveSubjects,
  onClose,
}) => {
  const { t, dir } = useThemeLanguage();
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [onClose]);

  const currentTags = (item.subjects ?? []).map((s) => s.subject);

  const handlePick = (tag: ScholarlyInterestTag) => {
    let next: ScholarlyInterestTag[];
    if (activeSubject) {
      // Replace the clicked subject with the newly selected one (deduped, max 2)
      next = currentTags.map((existing) => (existing === activeSubject.subject ? tag : existing));
      next = Array.from(new Set(next)).slice(0, 2);
    } else {
      next = Array.from(new Set([...currentTags, tag])).slice(0, 2);
    }
    onSaveSubjects(item.id, next);
    onClose();
  };

  const handleRemove = () => {
    if (!activeSubject) return;
    const next = currentTags.filter((tag) => tag !== activeSubject.subject);
    onSaveSubjects(item.id, next);
    onClose();
  };

  return (
    <div
      ref={ref}
      dir={dir}
      role="dialog"
      data-feed-subject-popover
      onClick={(e) => e.stopPropagation()}
      className="absolute z-40 top-full mt-1 start-0 w-64 rounded-xl border border-border bg-surface shadow-lg p-2.5 space-y-2 text-start"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="text-[11px] font-bold text-text">
            {activeSubject ? t('feedSubjectChangeLabel') : t('feedSubjectAssignLabel')}
          </div>
          {activeSubject && (
            <div
              data-feed-subject-reason
              className="flex items-center gap-1 text-[11px] text-text-muted leading-snug break-words"
            >
              {activeSubject.locked && <Lock className="w-3 h-3 shrink-0 text-primary-text" />}
              <span>{formatSubjectReason(activeSubject, t)}</span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="rounded p-0.5 text-text-muted hover:text-text cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="max-h-48 overflow-y-auto grid grid-cols-1 gap-0.5 pe-0.5">
        {SCHOLARLY_DISCIPLINES.map((disc) => {
          const isCurrent = activeSubject?.subject === disc.tag;
          const isOtherAssigned = !isCurrent && currentTags.includes(disc.tag);
          return (
            <button
              key={disc.tag}
              type="button"
              data-feed-subject-option={disc.tag}
              onClick={() => handlePick(disc.tag)}
              className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-[11px] text-start transition-colors cursor-pointer ${
                isCurrent
                  ? 'bg-primary/15 text-primary-text font-bold'
                  : 'text-text hover:bg-surface-raised'
              }`}
            >
              <span className="truncate">{t(disc.titleKey as TranslationKey)}</span>
              {(isCurrent || isOtherAssigned) && <Check className="w-3 h-3 shrink-0 text-primary-text" />}
            </button>
          );
        })}
      </div>

      {activeSubject && (
        <button
          type="button"
          data-feed-subject-remove
          onClick={handleRemove}
          className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/5 px-2 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-500/10 cursor-pointer"
        >
          <Trash2 className="w-3 h-3" />
          <span>{t('feedSubjectRemove')}</span>
        </button>
      )}

      <p className="text-[10px] text-text-muted leading-snug">
        {t('feedSubjectLockedHint')}
      </p>
    </div>
  );
};
