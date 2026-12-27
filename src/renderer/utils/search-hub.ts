import { openAddMaterial } from '../components/add-material/open';

/** Opens the search window with `{ query, scope }` as its detail. */
export const GLOBAL_SEARCH_HUB_OPEN_EVENT = 'baglib:search-hub-open';

/** KEY-852: opens the search in the online libraries, in the window everything is added in. */
export function findBooksOnline(query = ''): void {
  openAddMaterial({ view: 'online', text: query });
}
