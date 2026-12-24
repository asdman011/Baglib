/** Opens the search window with `{ query, scope }` as its detail. */
export const GLOBAL_SEARCH_HUB_OPEN_EVENT = 'baglib:search-hub-open';

/** KEY-807: opens "Find online", the second half of Add books. */
export function findBooksOnline(query = ''): void {
  window.dispatchEvent(new CustomEvent(GLOBAL_SEARCH_HUB_OPEN_EVENT, { detail: { query, scope: 'online' } }));
}
