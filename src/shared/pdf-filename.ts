/**
 * PDF-16: Builds safe, readable proposed filenames for saved PDF tool outputs.
 * Strips Windows-forbidden characters, preserves Arabic titles, handles reserved
 * device names, and keeps the full filename (including extension) under 120 chars.
 */

export const MAX_PROPOSED_FILENAME_LENGTH = 119;

const FORBIDDEN_CHARS = /[\u0000-\u001f\\/:*?"<>|]/gu;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/iu;
const UUID_STEM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const KNOWN_DOC_EXT = /\.(?:pdf|docx?|odt|xlsx?|pptx?|ppt|odp|html?|json|txt|md|markdown|csv|zip|xml|rtf|png|jpe?g|epub)$/iu;

/** Removes characters Windows forbids and collapses whitespace. Preserves Arabic letters and diacritics. */
export function sanitizeFilenameSegment(value: string): string {
  return value
    .replace(FORBIDDEN_CHARS, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/[. ]+$/u, '');
}

function stripExtension(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const base = trimmed.split(/[/\\]/u).pop() ?? trimmed;
  return base.replace(KNOWN_DOC_EXT, '');
}

function isGenericStem(stem: string): boolean {
  const lower = stem.toLowerCase();
  return !lower || lower === 'document' || UUID_STEM.test(lower);
}

/** Slices a string to at most `maxChars` UTF-16 code units without breaking surrogate pairs or leaving trailing dots/spaces. */
function trimToLength(value: string, maxChars: number): string {
  if (maxChars <= 0) return '';
  if (value.length <= maxChars) return value.replace(/[. ]+$/u, '');
  let cut = value.slice(0, maxChars);
  // Avoid cutting in the middle of a surrogate pair.
  if (cut.length > 0) {
    const lastCode = cut.charCodeAt(cut.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      cut = cut.slice(0, -1);
    }
  }
  return cut.replace(/[\s.\-–]+$/u, '');
}

function cleanExtension(format: string): string {
  const ext = format.replace(/^\.+/, '').toLowerCase().replace(/[^a-z0-9]/gu, '');
  return ext || 'pdf';
}

function safeStem(stem: string, budget: number): string {
  const trimmed = trimToLength(sanitizeFilenameSegment(stem), budget);
  if (!trimmed) return 'document';
  if (WINDOWS_RESERVED.test(trimmed)) {
    const prefixed = `_${trimmed}`;
    return prefixed.length <= budget ? prefixed : trimToLength(prefixed, budget) || 'document';
  }
  return trimmed;
}

export interface ProposePdfFilenameInput {
  bookTitle?: string | null;
  sourceFilename?: string | null;
  actionLabel?: string | null;
  format: string;
  fallbackStem?: string | null;
}

/**
 * Proposes `<book> – <action>.<ext>` (or `<book>.<ext>` when no action suffix is given),
 * strictly under 120 characters total and valid on Windows with full Arabic support.
 */
export function proposePdfSaveFilename(input: ProposePdfFilenameInput): string {
  const ext = cleanExtension(input.format);
  const budget = Math.max(16, MAX_PROPOSED_FILENAME_LENGTH - 1 - ext.length);

  const fromTitle = input.bookTitle ? sanitizeFilenameSegment(stripExtension(input.bookTitle)) : '';
  const fromSource = input.sourceFilename ? sanitizeFilenameSegment(stripExtension(input.sourceFilename)) : '';
  const fromFallback = input.fallbackStem ? sanitizeFilenameSegment(stripExtension(input.fallbackStem)) : '';

  const bookStem = fromTitle
    || (!isGenericStem(fromSource) ? fromSource : '')
    || (!isGenericStem(fromFallback) ? fromFallback : '');
  const actionStem = input.actionLabel ? sanitizeFilenameSegment(input.actionLabel) : '';

  const separator = ' - ';
  let combined: string;
  if (bookStem && actionStem) {
    const maxAction = Math.min(actionStem.length, Math.max(12, Math.floor(budget * 0.4)));
    const keptAction = trimToLength(actionStem, maxAction);
    const maxBook = Math.max(10, budget - separator.length - keptAction.length);
    const keptBook = trimToLength(bookStem, maxBook);
    combined = keptBook && keptAction ? `${keptBook}${separator}${keptAction}` : (keptBook || keptAction);
  } else {
    combined = bookStem || actionStem || 'document';
  }

  return `${safeStem(combined, budget)}.${ext}`;
}

/** Sanitizes an already-proposed filename (with or without extension) to match `format` and stay under 120 characters. */
export function sanitizeProposedFilename(filename: string, format: string): string {
  const ext = cleanExtension(format);
  const budget = Math.max(16, MAX_PROPOSED_FILENAME_LENGTH - 1 - ext.length);
  const base = filename.split(/[/\\]/u).pop() ?? filename;
  const stemWithoutExt = base.toLowerCase().endsWith(`.${ext}`)
    ? base.slice(0, -(ext.length + 1))
    : base.replace(KNOWN_DOC_EXT, '');
  return `${safeStem(stemWithoutExt, budget)}.${ext}`;
}
