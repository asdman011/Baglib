/**
 * Shared export filename and inner-path sanitization helpers (KEY-600, reused by KEY-598).
 *
 * Guarantees:
 * - Preserves Arabic and Unicode text in Unicode NFC form.
 * - Strips Unicode bidi control characters (U+200E, U+200F, U+202A-U+202E, U+2066-U+2069).
 * - Replaces `<>:"/\|?*` and ASCII control characters (U+0000-U+001F, U+007F).
 * - Removes leading/trailing dots and spaces.
 * - Avoids Windows DOS reserved names (CON, PRN, AUX, NUL, COM1-9, LPT1-9).
 * - Caps each path segment by UTF-8 byte length (default 100 bytes) without splitting code points.
 * - Caps the full inner path length (default 150 characters).
 * - Case-insensitively deduplicates sibling/archive paths.
 */

export const DEFAULT_MAX_SEGMENT_BYTES = 100;
export const DEFAULT_MAX_INNER_PATH_CHARS = 150;

const BIDI_CONTROL_CHARS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
const UNSAFE_FILENAME_CHARS = /[\u0000-\u001F\u007F<>:"/\\|?*]/gu;
const WINDOWS_RESERVED_BASE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/iu;

const utf8Encoder = new TextEncoder();

export function utf8ByteLength(text: string): number {
  return utf8Encoder.encode(text).length;
}

/**
 * Truncates `text` so its UTF-8 encoding fits within `maxBytes` without splitting
 * any Unicode code point, then removes any trailing dots or spaces.
 */
export function truncateUtf8Bytes(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  if (utf8ByteLength(text) <= maxBytes) {
    return text.replace(/[. ]+$/u, '');
  }
  let out = '';
  let used = 0;
  for (const cp of text) {
    const size = utf8ByteLength(cp);
    if (used + size > maxBytes) break;
    out += cp;
    used += size;
  }
  return out.replace(/[. ]+$/u, '');
}

/**
 * Produces a short, filesystem-safe ASCII identifier suffix (default 8 chars).
 */
export function shortExportId(id: string, length = 8): string {
  const cleaned = id.normalize('NFC').replace(/[^a-zA-Z0-9_-]/gu, '');
  if (!cleaned) return 'item';
  return cleaned.slice(0, Math.max(4, length));
}

/**
 * Returns true if the segment (or its stem before the first dot) is a Windows reserved device name.
 */
export function isWindowsReservedName(segment: string): boolean {
  const trimmed = segment.trim().replace(/[. ]+$/u, '');
  if (!trimmed) return false;
  if (WINDOWS_RESERVED_BASE.test(trimmed)) return true;
  const dot = trimmed.indexOf('.');
  if (dot > 0 && WINDOWS_RESERVED_BASE.test(trimmed.slice(0, dot))) {
    return true;
  }
  return false;
}

export interface SanitizeSegmentOptions {
  fallback?: string;
  maxBytes?: number;
  shortId?: string;
  reservedSuffix?: string;
  stripExtraChars?: RegExp;
}

function cleanBaseText(raw: string, stripExtraChars?: RegExp): string {
  let text = String(raw ?? '').normalize('NFC');
  text = text.replace(BIDI_CONTROL_CHARS, '');
  text = text.replace(UNSAFE_FILENAME_CHARS, ' ');
  if (stripExtraChars) {
    text = text.replace(stripExtraChars, ' ');
  }
  text = text.replace(/\s+/gu, ' ').trim();
  text = text.replace(/^[. ]+/u, '').replace(/[. ]+$/u, '');
  return text;
}

function guardReserved(stem: string, suffix: string): string {
  if (!isWindowsReservedName(stem)) return stem;
  const dot = stem.indexOf('.');
  if (dot > 0 && WINDOWS_RESERVED_BASE.test(stem.slice(0, dot))) {
    return `${stem.slice(0, dot)}${suffix}${stem.slice(dot)}`;
  }
  return `${stem}${suffix}`;
}

/**
 * Sanitizes a single folder or file stem segment (without extension) preserving Arabic/Unicode.
 */
export function sanitizeExportSegment(raw: string, options: SanitizeSegmentOptions = {}): string {
  const maxBytes = Math.max(16, options.maxBytes ?? DEFAULT_MAX_SEGMENT_BYTES);
  const reservedSuffix = options.reservedSuffix ?? '_';
  const fallbackRaw = cleanBaseText(options.fallback ?? 'item', options.stripExtraChars) || 'item';
  const safeFallback = guardReserved(fallbackRaw, reservedSuffix);

  let stem = cleanBaseText(raw, options.stripExtraChars);
  if (!stem || /^\.+$/u.test(stem)) {
    stem = safeFallback;
  }

  const idSuffix = options.shortId ? `__${shortExportId(options.shortId)}` : '';
  const idBytes = utf8ByteLength(idSuffix);

  if (idSuffix) {
    const budget = Math.max(8, maxBytes - idBytes);
    stem = truncateUtf8Bytes(stem, budget);
    if (!stem || /^\.+$/u.test(stem)) {
      stem = truncateUtf8Bytes(safeFallback, budget) || 'item';
    }
    const candidate = `${stem}${idSuffix}`;
    return isWindowsReservedName(candidate) ? guardReserved(candidate, reservedSuffix) : candidate;
  }

  stem = guardReserved(stem, reservedSuffix);
  if (utf8ByteLength(stem) > maxBytes) {
    stem = truncateUtf8Bytes(stem, maxBytes);
    if (!stem || /^\.+$/u.test(stem)) {
      stem = truncateUtf8Bytes(safeFallback, maxBytes) || 'item';
    }
    stem = guardReserved(stem, reservedSuffix);
    if (utf8ByteLength(stem) > maxBytes) {
      const suffixBytes = utf8ByteLength(reservedSuffix);
      stem = `${truncateUtf8Bytes(stem, Math.max(1, maxBytes - suffixBytes))}${reservedSuffix}`;
    }
  }
  return stem;
}

export interface SanitizeFilenameOptions {
  fallback?: string;
  extension?: string;
  maxBytes?: number;
  shortId?: string;
  reservedSuffix?: string;
  stripExtraChars?: RegExp;
}

/**
 * Sanitizes a filename including an optional extension (e.g. `.md`, `.pdf`) so the full
 * filename fits within `maxBytes` UTF-8 bytes and avoids Windows reserved device names.
 */
export function sanitizeExportFilename(rawStem: string, options: SanitizeFilenameOptions = {}): string {
  const maxBytes = Math.max(20, options.maxBytes ?? DEFAULT_MAX_SEGMENT_BYTES);
  const rawExt = (options.extension ?? '').normalize('NFC').replace(BIDI_CONTROL_CHARS, '').trim();
  const safeExt = rawExt
    ? `.${rawExt.replace(/^\.+/u, '').replace(/[^a-zA-Z0-9_-]/gu, '').slice(0, 16)}`
    : '';
  const cleanExt = safeExt === '.' ? '' : safeExt;
  const extBytes = utf8ByteLength(cleanExt);
  const stemBudget = Math.max(16, maxBytes - extBytes);

  const stem = sanitizeExportSegment(rawStem, {
    fallback: options.fallback,
    maxBytes: stemBudget,
    shortId: options.shortId,
    reservedSuffix: options.reservedSuffix,
    stripExtraChars: options.stripExtraChars,
  });
  return `${stem}${cleanExt}`;
}

function splitExtension(filename: string): { stem: string; ext: string } {
  const dot = filename.lastIndexOf('.');
  if (dot <= 0 || dot === filename.length - 1) {
    return { stem: filename, ext: '' };
  }
  const ext = filename.slice(dot);
  if (ext.length > 16 || /[^a-zA-Z0-9._-]/u.test(ext)) {
    return { stem: filename, ext: '' };
  }
  return { stem: filename.slice(0, dot), ext };
}

function shortenPreservingShortId(stem: string, targetChars: number): string {
  if ([...stem].length <= targetChars) return stem;
  const match = /^(.*)(__[a-zA-Z0-9_-]{4,12})$/u.exec(stem);
  if (match) {
    const [, base, suffix] = match;
    const baseBudget = Math.max(1, targetChars - [...suffix].length);
    const trimmed = [...base].slice(0, baseBudget).join('').replace(/[. ]+$/u, '');
    return `${trimmed || 'item'}${suffix}`;
  }
  return [...stem].slice(0, Math.max(1, targetChars)).join('').replace(/[. ]+$/u, '') || 'item';
}

/**
 * Joins sanitized directory segments and a filename into a normalized forward-slash inner path
 * capped at `maxPathChars` characters (default 150). Preserves extension and `__<shortId>` suffix.
 */
export function fitExportInnerPath(
  dirSegments: readonly string[],
  fileName: string,
  maxPathChars = DEFAULT_MAX_INNER_PATH_CHARS,
): string {
  const dirs = dirSegments.filter(Boolean).map(seg => seg.replace(/^[\\/]+|[\\/]+$/gu, ''));
  let file = fileName.replace(/^[\\/]+|[\\/]+$/gu, '');
  const joined = () => (dirs.length > 0 ? `${dirs.join('/')}/${file}` : file);

  if (joined().length <= maxPathChars) {
    return joined();
  }

  // First trim the longest directory segments (skip index 0 root folder like "notes"/"files" when possible)
  const minDirIndex = dirs.length > 1 ? 1 : 0;
  for (let guard = 0; guard < 64 && joined().length > maxPathChars; guard += 1) {
    let longestIdx = -1;
    let longestLen = 12;
    for (let i = minDirIndex; i < dirs.length; i += 1) {
      if (dirs[i].length > longestLen) {
        longestLen = dirs[i].length;
        longestIdx = i;
      }
    }
    if (longestIdx < 0) break;
    const excess = joined().length - maxPathChars;
    const targetLen = Math.max(12, dirs[longestIdx].length - excess);
    dirs[longestIdx] = [...dirs[longestIdx]].slice(0, targetLen).join('').replace(/[. ]+$/u, '') || 'dir';
  }

  // If still over cap, trim the file stem while keeping extension and __shortId
  if (joined().length > maxPathChars) {
    const prefixLen = dirs.length > 0 ? dirs.join('/').length + 1 : 0;
    const { stem, ext } = splitExtension(file);
    const stemBudget = Math.max(8, maxPathChars - prefixLen - ext.length);
    let nextStem = shortenPreservingShortId(stem, stemBudget);
    if (isWindowsReservedName(nextStem)) {
      nextStem = `${nextStem}_`;
    }
    file = `${nextStem}${ext}`;
  }

  return joined();
}

export interface DedupeExportPathOptions {
  maxSegmentBytes?: number;
  maxPathChars?: number;
  style?: 'parens' | 'dash';
}

/**
 * Ensures a normalized forward-slash inner path is globally unique (case-insensitively),
 * keeping both the final segment UTF-8 byte length and total path character length within bounds.
 */
export function dedupeExportPath(
  rawPath: string,
  usedLower: Set<string>,
  options: DedupeExportPathOptions = {},
): string {
  const maxSegmentBytes = Math.max(20, options.maxSegmentBytes ?? DEFAULT_MAX_SEGMENT_BYTES);
  const maxPathChars = Math.max(32, options.maxPathChars ?? DEFAULT_MAX_INNER_PATH_CHARS);
  const style = options.style ?? 'parens';

  const normalized = rawPath.replace(/\\/gu, '/').replace(/^\/+/u, '').replace(/\/+/gu, '/');
  const parts = normalized.split('/').filter(Boolean);
  const rawFile = parts.pop() ?? 'item';
  const fitted = fitExportInnerPath(parts, rawFile, maxPathChars);

  if (!usedLower.has(fitted.toLowerCase())) {
    usedLower.add(fitted.toLowerCase());
    return fitted;
  }

  const slash = fitted.lastIndexOf('/');
  const dir = slash >= 0 ? fitted.slice(0, slash + 1) : '';
  const base = slash >= 0 ? fitted.slice(slash + 1) : fitted;
  const { stem, ext } = splitExtension(base);

  for (let index = 2; index < 100_000; index += 1) {
    const suffix = style === 'dash' ? `-${index}` : ` (${index})`;
    const suffixBytes = utf8ByteLength(suffix);
    const extBytes = utf8ByteLength(ext);
    const stemByteBudget = Math.max(8, maxSegmentBytes - suffixBytes - extBytes);
    const stemCharBudget = Math.max(8, maxPathChars - dir.length - suffix.length - ext.length);

    let trimmedStem = truncateUtf8Bytes(stem, stemByteBudget);
    if ([...trimmedStem].length > stemCharBudget) {
      trimmedStem = shortenPreservingShortId(trimmedStem, stemCharBudget);
    }
    trimmedStem = trimmedStem.replace(/[. ]+$/u, '') || 'item';
    const candidate = `${dir}${trimmedStem}${suffix}${ext}`;
    if (!usedLower.has(candidate.toLowerCase())) {
      usedLower.add(candidate.toLowerCase());
      return candidate;
    }
  }

  const fallback = `${dir}item-${Date.now()}${ext}`;
  usedLower.add(fallback.toLowerCase());
  return fallback;
}
