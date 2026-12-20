'use client';

import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { TranslationKey } from '../../translations';
import type { LibrarySortField } from '../../../shared/types/library-views';
import { GROUPED_SORTS, SORT_FIELDS, defaultDirection } from '../../../shared/library-groups';
import type { LibrarySortState } from './library-filter-model';

const LABEL: Partial<Record<LibrarySortField, TranslationKey>> = {
  newest: 'sortRecentlyAdded', opened: 'sortRecentlyRead', title: 'sortTitle', author: 'sortAuthor', category: 'sortTopics', tags: 'sortTags', status: 'sortStatus', progress: 'sortReadingProgress',
  workType: 'sortWorkType', format: 'sortFormat', language: 'sortLanguage', publisher: 'sortPublisher', year: 'sortYear', location: 'sortLocation', pages: 'sortPages',
};

/** The one sort of the library: what to sort by, and which way (KEY-530). */
export function LibrarySortSelect({ sort, onChange, className = '' }: { sort: LibrarySortState; onChange: (sort: LibrarySortState) => void; className?: string }) {
  const { t } = useThemeLanguage();
  const way = t(sort.direction === 'asc' ? 'sortDirectionAsc' : 'sortDirectionDesc');
  const option = (field: LibrarySortField) => <option key={field} value={field}>{t(LABEL[field]!)}</option>;
  return <div data-library-sort className={'flex items-center gap-1 rounded-xl border border-border bg-canvas px-2 py-1 text-xs ' + className}>
    <ArrowUpDown className="size-3.5 shrink-0 text-primary-text" aria-hidden="true" />
    <select value={sort.field} aria-label={t('sortLabel')} onChange={event => { const field = event.target.value as LibrarySortField; onChange({ field, direction: defaultDirection(field) }); }} className="min-w-0 flex-1 cursor-pointer bg-transparent text-xs text-text outline-none">
      <optgroup label={t('sortFlat')}>{SORT_FIELDS.filter(field => !GROUPED_SORTS.includes(field)).map(option)}</optgroup>
      <optgroup label={t('sortGrouped')}>{GROUPED_SORTS.map(option)}</optgroup>
    </select>
    <button type="button" data-library-sort-direction={sort.direction} title={way} aria-label={way} onClick={() => onChange({ field: sort.field, direction: sort.direction === 'asc' ? 'desc' : 'asc' })} className="shrink-0 rounded p-0.5 text-primary-text hover:bg-surface">{sort.direction === 'asc' ? <ArrowUp className="size-3.5" aria-hidden="true" /> : <ArrowDown className="size-3.5" aria-hidden="true" />}</button>
  </div>;
}
