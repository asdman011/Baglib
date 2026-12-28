/**
 * In-memory password management for open password-protected PDFs (KEY-898).
 *
 * Passwords live ONLY in process memory for as long as at least one open reader/tab
 * holds the document, and are cleared immediately when the last holder closes.
 * Never persisted to disk, databases, settings, URLs, logs, or error strings.
 */

export type PdfPasswordReason = 'needed' | 'incorrect';

export class PdfPasswordError extends Error {
  readonly code: 1 | 2;
  readonly reason: PdfPasswordReason;

  constructor(reason: PdfPasswordReason) {
    super(reason === 'incorrect' ? 'Incorrect PDF password' : 'PDF password required');
    this.name = 'PasswordException';
    this.reason = reason;
    this.code = reason === 'incorrect' ? 2 : 1;
  }
}

/**
 * Classifies an error thrown while opening or reading a PDF.
 * Returns `'incorrect'` when a supplied password was rejected, `'needed'` when a
 * password is required, or `null` for non-password errors.
 */
export function getPdfPasswordError(error: unknown): PdfPasswordReason | null {
  if (!error) return null;
  if (error instanceof PdfPasswordError) return error.reason;
  const obj = typeof error === 'object' ? (error as { name?: unknown; code?: unknown; message?: unknown }) : null;
  const name = typeof obj?.name === 'string' ? obj.name : '';
  const code = obj?.code;
  const message = typeof error === 'string' ? error : typeof obj?.message === 'string' ? obj.message : '';

  if (name === 'PasswordException') {
    return code === 2 || /incorrect/iu.test(message) ? 'incorrect' : 'needed';
  }
  if (code === 'ENCRYPTED' || message === 'PDF_PASSWORD_REQUIRED' || message === 'encrypted') {
    return 'needed';
  }
  if (/\bPasswordException\b/u.test(message)) {
    return /incorrect/iu.test(message) ? 'incorrect' : 'needed';
  }
  if (/incorrect\s+password|wrong\s+password/iu.test(message)) {
    return 'incorrect';
  }
  if (/no\s+password\s+given|password\s+required|PDF_PASSWORD_REQUIRED/iu.test(message)) {
    return 'needed';
  }
  return null;
}

export function isPdfPasswordError(error: unknown): boolean {
  return getPdfPasswordError(error) !== null;
}

/**
 * Normalizes a local PDF path or asset URL (`baglib-asset://`, `local-pdf://`, `file://`,
 * or raw filesystem path, with or without `?query`/`#hash`) to a single canonical key.
 */
export function normalizePdfPasswordKey(pathOrUrl: string | null | undefined): string {
  if (!pathOrUrl) return '';
  let value = pathOrUrl.trim();
  if (!value) return '';

  // Strip query string and fragment before decoding (e.g. ?v=sha256 or ?view=key).
  const queryIdx = value.search(/[?#]/u);
  if (queryIdx !== -1) value = value.slice(0, queryIdx);

  if (/^baglib-asset:\/\//iu.test(value)) {
    value = value.replace(/^baglib-asset:\/\/local\/?/iu, '').replace(/^baglib-asset:\/\/+/iu, '');
  } else if (/^local-pdf:\/\//iu.test(value)) {
    value = value.replace(/^local-pdf:\/\/+/iu, '');
  } else if (/^file:\/\//iu.test(value)) {
    value = value.replace(/^file:\/\/+/iu, '');
  }

  try {
    value = decodeURIComponent(value);
  } catch {
    // Keep partially encoded string as-is rather than throwing.
  }

  // Strip leading slash before Windows drive letter (e.g. /D:/Books/a.pdf -> D:/Books/a.pdf).
  if (/^\/[a-zA-Z]:[\\/]/u.test(value)) {
    value = value.slice(1);
  }

  value = value.replace(/\\/gu, '/');

  // Windows filesystem paths are case-insensitive.
  if (/^[a-zA-Z]:\//u.test(value)) {
    value = value.toLowerCase();
  }

  return value;
}

export class PdfPasswordStore {
  private passwords = new Map<string, string>();
  private keyHolders = new Map<string, Set<string>>();
  private holderKeys = new Map<string, Set<string>>();

  /** Prevents accidental JSON serialization of passwords. */
  toJSON(): Record<string, never> {
    return {};
  }

  private attachHolder(key: string, holderId: string): void {
    let holders = this.keyHolders.get(key);
    if (!holders) {
      holders = new Set();
      this.keyHolders.set(key, holders);
    }
    holders.add(holderId);

    let keys = this.holderKeys.get(holderId);
    if (!keys) {
      keys = new Set();
      this.holderKeys.set(holderId, keys);
    }
    keys.add(key);
  }

  /** Stores an unlocked PDF password in memory and binds its lifetime to `holderId`. */
  set(pathOrUrl: string, password: string, holderId: string): void {
    const key = normalizePdfPasswordKey(pathOrUrl);
    if (!key || !password || !holderId) return;
    this.passwords.set(key, password);
    this.attachHolder(key, holderId);
  }

  /** Registers an open tab/pane as a holder for a document key so closing another tab does not drop it early. */
  retain(pathOrUrl: string, holderId: string): void {
    const key = normalizePdfPasswordKey(pathOrUrl);
    if (!key || !holderId) return;
    this.attachHolder(key, holderId);
  }

  /** Reads the in-memory password for a document, or `undefined` if none is held. */
  get(pathOrUrl: string | null | undefined): string | undefined {
    const key = normalizePdfPasswordKey(pathOrUrl);
    return key ? this.passwords.get(key) : undefined;
  }

  has(pathOrUrl: string | null | undefined): boolean {
    const key = normalizePdfPasswordKey(pathOrUrl);
    return Boolean(key && this.passwords.has(key));
  }

  /** Removes the password for a specific document immediately (e.g. after unlocking/removing lock). */
  clear(pathOrUrl: string | null | undefined): void {
    const key = normalizePdfPasswordKey(pathOrUrl);
    if (!key) return;
    this.passwords.delete(key);
  }

  /**
   * Releases a holder's lease on one document (if `pathOrUrl` is provided) or all documents
   * it held. When the last holder for a key releases, its password is wiped from memory immediately.
   */
  release(holderId: string, pathOrUrl?: string | null): void {
    if (!holderId) return;
    const keys = this.holderKeys.get(holderId);
    if (!keys) return;

    const targets = pathOrUrl ? [normalizePdfPasswordKey(pathOrUrl)].filter(Boolean) : [...keys];
    for (const key of targets) {
      keys.delete(key);
      const holders = this.keyHolders.get(key);
      if (holders) {
        holders.delete(holderId);
        if (holders.size === 0) {
          this.keyHolders.delete(key);
          this.passwords.delete(key);
        }
      }
    }
    if (keys.size === 0) {
      this.holderKeys.delete(holderId);
    }
  }

  /** Clears all entries (for tests or full session teardown). */
  clearAll(): void {
    this.passwords.clear();
    this.keyHolders.clear();
    this.holderKeys.clear();
  }
}

const defaultStore = new PdfPasswordStore();

let holderCounter = 0;
export function createPdfPasswordHolderId(prefix = 'reader'): string {
  holderCounter += 1;
  return `${prefix}-${holderCounter}`;
}

export const getPdfPassword = (pathOrUrl: string | null | undefined): string | undefined =>
  defaultStore.get(pathOrUrl);
export const hasPdfPassword = (pathOrUrl: string | null | undefined): boolean =>
  defaultStore.has(pathOrUrl);
export const setPdfPassword = (pathOrUrl: string, password: string, holderId: string): void =>
  defaultStore.set(pathOrUrl, password, holderId);
export const retainPdfPassword = (pathOrUrl: string, holderId: string): void =>
  defaultStore.retain(pathOrUrl, holderId);
export const releasePdfPassword = (holderId: string, pathOrUrl?: string | null): void =>
  defaultStore.release(holderId, pathOrUrl);
export const clearPdfPassword = (pathOrUrl: string | null | undefined): void =>
  defaultStore.clear(pathOrUrl);
export const clearAllPdfPasswords = (): void => defaultStore.clearAll();
