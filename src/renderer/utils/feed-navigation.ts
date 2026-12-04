import { FEED_OPEN_URL_EVENT, isValidHttpUrl } from '../../shared/feed';

let pendingFeedUrl: string | null = null;

/** Consumes any queued external URL handed off when switching tabs to Feed. */
export function consumePendingFeedUrl(): string | null {
  const next = pendingFeedUrl;
  pendingFeedUrl = null;
  return next && isValidHttpUrl(next) ? next : null;
}

/** Routes an external http/https link inside Baglib's Integrated Browser tab rather than launching an OS browser. */
export function openUrlInFeedBrowser(url: string): void {
  if (typeof window === 'undefined' || !isValidHttpUrl(url)) return;
  pendingFeedUrl = url;
  window.dispatchEvent(new CustomEvent<{ url: string }>(FEED_OPEN_URL_EVENT, { detail: { url } }));
}
