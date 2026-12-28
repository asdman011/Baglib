import { isUnreachable } from './errors';

/** What the catalogues window was doing when it failed. */
export type OpdsAction = 'catalogue' | 'download' | 'server';

/**
 * The words for a failure in the catalogues window. The reason arrives as a technical message
 * ("Error invoking remote method 'opds:browse-catalog': TypeError: fetch failed"), which is not for the screen.
 */
export function opdsErrorKey(reason: string, action: OpdsAction) {
  if (action === 'server') return reason.includes('EADDRINUSE') ? 'opdsErrorPort' : 'opdsErrorServer';
  if (isUnreachable(reason)) return 'opdsErrorUnreachable';
  if (/failed: 40[13]\b/.test(reason)) return 'opdsErrorSignIn';
  return action === 'download' ? 'opdsErrorDownload' : 'opdsErrorCatalogue';
}
