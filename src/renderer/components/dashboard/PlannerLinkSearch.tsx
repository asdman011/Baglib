'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FileText, BookMarked } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useAddonEnabled } from '../features/useAddons';
import { parseQuranReference } from '../../../shared/quran-reference';
import { quranReferenceLabel } from '../../utils/quran-reference-label';
import { bookStudyTarget, matchesStudyQuery, type StudyNote } from '../../../shared/study-notes';

export interface PlannerLinkMatch {
  target: string;
  label: string;
  kind: 'book' | 'note' | 'quran';
}

/**
 * KEY-733: Compact single-line study-link search input for PlannerTaskDetails.
 * Searches books, notes, and direct Quran references as you type and displays matches in a small dropdown.
 */
export function PlannerLinkSearch({
  notes,
  onSelect,
}: {
  notes: StudyNote[];
  onSelect: (match: { target: string; label: string }) => void;
}) {
  const { books, t, lang } = useWorkspace();
  const quranEnabled = useAddonEnabled('quran');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const keyword = query.trim();

  const matches = useMemo<PlannerLinkMatch[]>(() => {
    if (!keyword) return [];
    const results: PlannerLinkMatch[] = [];
    if (quranEnabled) {
      const ref = parseQuranReference(keyword, 'hafs');
      if (ref) {
        const target = `quran:hafs:${ref.surah}:${ref.from}${ref.to === ref.from ? '' : '-' + ref.to}`;
        results.push({
          target,
          label: quranReferenceLabel(ref, lang),
          kind: 'quran',
        });
      }
    }
    for (const book of books) {
      if (matchesStudyQuery(`${book.title} ${book.author}`, keyword)) {
        results.push({ target: bookStudyTarget(book), label: book.title, kind: 'book' });
        if (results.length >= 6) break;
      }
    }
    for (const note of notes) {
      if (matchesStudyQuery(`${note.title} ${note.content} ${note.aliases.join(' ')} ${note.tags.join(' ')}`, keyword)) {
        results.push({ target: `note:${note.id}`, label: note.title || note.content.slice(0, 70), kind: 'note' });
        if (results.length >= 10) break;
      }
    }
    return results.slice(0, 8);
  }, [keyword, books, notes, quranEnabled, lang]);

  return (
    <div ref={wrapRef} className="relative" data-planner-link-search>
      <input
        type="search"
        dir="auto"
        maxLength={200}
        data-planner-link-input
        aria-label={t('plannerLinks')}
        placeholder={t('plannerLinkPlaceholder')}
        value={query}
        onFocus={() => setOpen(true)}
        onChange={event => { setQuery(event.target.value); setOpen(true); }}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            setOpen(false);
          } else if (event.key === 'Enter' && open && matches.length > 0) {
            event.preventDefault();
            onSelect({ target: matches[0].target, label: matches[0].label });
            setQuery('');
            setOpen(false);
          }
        }}
        className="block w-full rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-sm text-main outline-none focus:border-pale-sky-500"
      />
      {open && keyword.length > 0 && (
        <div
          role="listbox"
          data-planner-link-results
          className="absolute start-0 end-0 top-full z-40 mt-1 max-h-48 overflow-y-auto rounded-lg border border-subtle bg-surface p-1 shadow-xl space-y-0.5"
        >
          {matches.length > 0 ? matches.map(item => (
            <button
              key={item.target}
              type="button"
              role="option"
              aria-selected={false}
              data-planner-link-option={item.target}
              dir="auto"
              onClick={() => {
                onSelect({ target: item.target, label: item.label });
                setQuery('');
                setOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs leading-relaxed hover:bg-surface-hover"
            >
              {item.kind === 'book' && <BookOpen size={13} aria-hidden="true" className="shrink-0 text-muted" />}
              {item.kind === 'note' && <FileText size={13} aria-hidden="true" className="shrink-0 text-muted" />}
              {item.kind === 'quran' && <BookMarked size={13} aria-hidden="true" className="shrink-0 text-muted" />}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
            </button>
          )) : (
            <p className="px-2 py-1.5 text-xs text-muted">{t('studyNoResults')}</p>
          )}
        </div>
      )}
    </div>
  );
}
