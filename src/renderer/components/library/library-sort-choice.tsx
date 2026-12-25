import { ArrowDown, ArrowUp } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import type { LibrarySortField } from '../../../shared/types/library-views';
import { GROUPED_SORTS, SORT_FIELDS, defaultDirection } from '../../../shared/library-groups';
import type { FilterChoice } from '../ui/FilterMenu';
import type { LibrarySortState } from './library-filter-model';

const LABEL: Partial<Record<LibrarySortField, TranslationKey>> = {
  newest: 'sortRecentlyAdded', opened: 'sortRecentlyRead', title: 'sortTitle', author: 'sortAuthor', category: 'sortTopics', tags: 'sortTags', status: 'sortStatus', progress: 'sortReadingProgress',
  workType: 'sortWorkType', format: 'sortFormat', language: 'sortLanguage', publisher: 'sortPublisher', year: 'sortYear', location: 'sortLocation', pages: 'sortPages',
};

/** The one sort of the library: what to sort by, and which way (KEY-530), in the menu of its bar (KEY-820). */
export function librarySortChoice(sort: LibrarySortState, onChange: (sort: LibrarySortState) => void, t: (key: TranslationKey) => string): FilterChoice {
  const way = t(sort.direction === 'asc' ? 'sortDirectionAsc' : 'sortDirectionDesc');
  const option = (group: TranslationKey) => (field: LibrarySortField) => ({ value: field, label: t(LABEL[field]!), group: t(group) });
  return {
    id: 'sort', label: t('notesSortBy'), value: sort.field,
    options: [...SORT_FIELDS.filter(field => !GROUPED_SORTS.includes(field)).map(option('sortFlat')), ...GROUPED_SORTS.map(option('sortGrouped'))],
    onChange: value => { const field = value as LibrarySortField; onChange({ field, direction: defaultDirection(field) }); },
    after: <button type="button" data-library-sort-direction={sort.direction} title={way} aria-label={way} onClick={() => onChange({ field: sort.field, direction: sort.direction === 'asc' ? 'desc' : 'asc' })} className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-text-muted hover:bg-text/6 hover:text-text focus-visible:outline-2 focus-visible:outline-focus">
      {sort.direction === 'asc' ? <ArrowUp className="size-4" aria-hidden="true" /> : <ArrowDown className="size-4" aria-hidden="true" />}</button>,
  };
}
