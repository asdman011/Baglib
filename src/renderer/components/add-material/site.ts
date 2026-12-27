import type { OnlineSiteId } from '../../../shared/online-search';
import type { AddRequest } from './open';

/** KEY-858: a site that opens inside BagLib, from the online results. */
export interface SiteRequest { url: string; /** Where its "back" goes. */ from: 'online'; request: AddRequest }
export const OPEN_SITE_EVENT = 'baglib:open-site';
export function openSite(site: SiteRequest): void { window.dispatchEvent(new CustomEvent<SiteRequest>(OPEN_SITE_EVENT, { detail: site })); }

/** The site's own search with these words; its first page when there are none. */
const SEARCH: Partial<Record<OnlineSiteId, (words: string) => string>> = {
  islamweb: words => `https://www.islamweb.net/ar/articles/index.php?page=websearch&stxt=${words}`,
  islamway: words => `https://ar.islamway.net/search?domain=default&query=${words}`,
  dorar: words => `https://dorar.net/site/search?q=${words}`,
  alukah: words => `https://www.alukah.net/Content/Search.aspx?q=${words}&CategoryAlias=Home`,
  hindawi: words => `https://www.hindawi.org/search/keyword/${words}/`,
};
export const siteAddress = (site: { id: OnlineSiteId; home: string }, words: string) => { const about = words.trim(); return about ? SEARCH[site.id]?.(encodeURIComponent(about)) ?? site.home : site.home; };
