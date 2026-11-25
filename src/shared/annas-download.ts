/** Anna's Archive downloads (KEY-462): shared between the main process and the renderer. */

/** One browser session for Anna's Archive search and downloads, apart from the rest of BagLib. */
export const ANNAS_PARTITION = 'persist:annas';

/** `no-wait`: free servers without a waitlist first (no timer, slower transfer). `waitlist`: the faster free servers first. */
export type AnnasDownloadPreference = 'no-wait' | 'waitlist';

export type AnnasDownloadStatus =
  | { md5: string; phase: 'connecting' }
  | { md5: string; phase: 'waiting'; server: string; seconds: number; until: number }
  | { md5: string; phase: 'downloading'; server: string; received: number; total: number; percent: number; bytesPerSecond: number }
  | { md5: string; phase: 'verifying'; server: string }
  | { md5: string; phase: 'retrying'; server: string; reason: string };

/** A status before the md5 is attached (distributes over the union). */
export type AnnasStatusUpdate = AnnasDownloadStatus extends infer S ? (S extends AnnasDownloadStatus ? Omit<S, 'md5'> : never) : never;

export interface AnnasDownloadRequest {
  md5: string;
  filename: string;
  preference?: AnnasDownloadPreference;
}

export interface AnnasDownloadResult {
  success: boolean;
  filePath?: string;
  filename?: string;
  byteSize?: number;
  md5?: string;
  sha256?: string;
  mimeType?: string;
  server?: string;
  /** `cancelled`, `challenge` (a check page only a person can pass), `not-found`, `no-free-server`, `checksum-mismatch`, … */
  error?: string;
}

/** Whole seconds left on a wait timer, never below zero. */
export function secondsLeft(until: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((until - now) / 1000));
}

/** "1.4 MB" style size for progress text; the renderer localises digits. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
