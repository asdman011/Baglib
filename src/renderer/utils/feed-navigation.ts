import { FEED_OPEN_URL_EVENT, isValidHttpUrl, type FeedItem } from '../../shared/feed';
import type { FeedSelectionScope } from '../components/feed/FeedSidebar';

export const FEED_OPEN_SCOPE_EVENT = 'baglib:feed-open-scope';

export interface FeedScopeNavigationPayload {
  scope: FeedSelectionScope;
  item?: FeedItem | null;
}

let pendingFeedUrl: string | null = null;
let pendingFeedScope: FeedScopeNavigationPayload | null = null;

/** Consumes any queued external URL handed off when switching tabs to Feed. */
export function consumePendingFeedUrl(): string | null {
  const next = pendingFeedUrl;
  pendingFeedUrl = null;
  return next && isValidHttpUrl(next) ? next : null;
}

/** Queues a Feed scope (and optional target item) for FeedView to open on mount. */
export function queuePendingFeedScope(payload: FeedScopeNavigationPayload): void {
  pendingFeedScope = payload;
}

/** Consumes any queued Feed scope/item handed off when switching tabs to Feed. */
export function consumePendingFeedScope(): FeedScopeNavigationPayload | null {
  const next = pendingFeedScope;
  pendingFeedScope = null;
  return next;
}

/** Routes an external http/https link inside Baglib's Integrated Browser tab rather than launching an OS browser. */
export function openUrlInFeedBrowser(url: string): void {
  if (typeof window === 'undefined' || !isValidHttpUrl(url)) return;
  pendingFeedUrl = url;
  window.dispatchEvent(new CustomEvent<{ url: string }>(FEED_OPEN_URL_EVENT, { detail: { url } }));
}
