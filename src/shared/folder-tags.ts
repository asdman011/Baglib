import { normalizeArabicText } from './utils/text-normalizer';

/**
 * Settings store key remembering the user's "Add folder names as tags" choice
 * in the library import wizard (on by default).
 */
export const IMPORT_FOLDER_TAGS_SETTING = 'library.importFolderTags.v1';

/**
 * Normalizes a tag or folder name for reuse comparison without altering
 * canonical stored spelling.
 *
 * Uses BagLib's shared Arabic normalizer while keeping ة and ه distinct
 * (`normalizeTaaMarbuta: false`) to avoid false-positive tag collisions.
 */
export function normalizeTagMatchKey(name: string): string {
  return normalizeArabicText(String(name ?? '').trim(), {
    normalizeAlefs: true,
    normalizeTaaMarbuta: false,
    normalizeAlefMaksura: true,
    normalizeWawHamza: true,
    normalizeYaaHamza: true,
    stripDiacritics: true,
    stripTatweel: true,
    lowercase: true,
  })
    .replace(/\s+/g, ' ')
    .trim();
}

const SKIPPED_SYSTEM_FOLDER_KEYS = new Set<string>([
  'users',
  'desktop',
  'downloads',
  'documents',
  'onedrive',
  normalizeTagMatchKey('سطح المكتب'),
  normalizeTagMatchKey('التنزيلات'),
  normalizeTagMatchKey('المستندات'),
  normalizeTagMatchKey('المستخدمون'),
]);

const GENERIC_NEW_FOLDER_EN = /^new folder(?:\s*(?:\(\s*[\d\u0660-\u0669\u06F0-\u06F9]+\s*\)|[\d\u0660-\u0669\u06F0-\u06F9]+))?$/i;
const GENERIC_NEW_FOLDER_AR = /^مجلد جديد(?:\s*(?:\(\s*[\d\u0660-\u0669\u06F0-\u06F9]+\s*\)|[\d\u0660-\u0669\u06F0-\u06F9]+))?$/;
const DRIVE_ROOT_PATTERN = /^[a-zA-Z]:[\\/]*$/;

/**
 * Returns true if a single path segment must not become a tag:
 * - empty or whitespace-only
 * - drive roots (e.g. `C:`, `D:\`)
 * - hidden folders starting with `.` or `$`
 * - system folders (Users, Desktop, Downloads, Documents, OneDrive and Arabic Windows names)
 * - generic "New folder" / "مجلد جديد" names and their numbered copies
 */
export function isSkippedFolderName(segment: string): boolean {
  const trimmed = String(segment ?? '').trim();
  if (!trimmed) return true;
  if (DRIVE_ROOT_PATTERN.test(trimmed)) return true;
  if (trimmed === '/' || trimmed === '\\') return true;
  if (trimmed.startsWith('.') || trimmed.startsWith('$')) return true;

  const key = normalizeTagMatchKey(trimmed);
  if (!key) return true;
  if (SKIPPED_SYSTEM_FOLDER_KEYS.has(key)) return true;
  if (GENERIC_NEW_FOLDER_EN.test(key) || GENERIC_NEW_FOLDER_AR.test(key)) return true;
  return false;
}

interface ParsedPath {
  prefix: string;
  caseInsensitivePrefix: boolean;
  segments: string[];
}

function parsePath(raw: string): ParsedPath | null {
  const input = String(raw ?? '').trim();
  if (!input) return null;

  let prefix = 'rel:';
  let caseInsensitivePrefix = false;
  let rest = input;

  if (/^(?:\\\\|\/\/)/.test(input)) {
    // UNC path: \\server\share\folder\file
    const parts = input.replace(/^[\\/]+/, '').split(/[\\/]+/).filter(Boolean);
    if (parts.length < 2) return null;
    prefix = `unc:${parts[0].toLowerCase()}/${parts[1].toLowerCase()}`;
    caseInsensitivePrefix = true;
    rest = parts.slice(2).join('/');
  } else if (/^[a-zA-Z]:(?:[\\/]|$)/.test(input)) {
    prefix = `drive:${input.slice(0, 2).toLowerCase()}`;
    caseInsensitivePrefix = true;
    rest = input.slice(2);
  } else if (input.startsWith('/') || input.startsWith('\\')) {
    prefix = 'posix:/';
    rest = input;
  }

  const resolved: string[] = [];
  for (const part of rest.split(/[\\/]+/)) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (resolved.length === 0) return null;
      resolved.pop();
      continue;
    }
    resolved.push(part);
  }

  return { prefix, caseInsensitivePrefix, segments: resolved };
}

/**
 * Extracts flat folder tag names for a file imported from `folderRoot`:
 * includes `folderRoot` itself plus every folder below it down to the file's
 * parent folder, skipping drive/system/hidden/generic names and deduplicating
 * by normalized match key while keeping each folder's original spelling.
 */
export function extractFolderTags(filePath: string, folderRoot?: string | null): string[] {
  if (!filePath || !folderRoot) return [];

  const fileParsed = parsePath(filePath);
  const rootParsed = parsePath(folderRoot);
  if (!fileParsed || !rootParsed) return [];
  if (fileParsed.prefix !== rootParsed.prefix) return [];

  // A file strictly inside folderRoot must have at least one segment after rootParts (the filename itself).
  if (fileParsed.segments.length <= rootParsed.segments.length) return [];

  for (let i = 0; i < rootParsed.segments.length; i++) {
    const rootSeg = rootParsed.segments[i];
    const fileSeg = fileParsed.segments[i];
    const matches = rootParsed.caseInsensitivePrefix
      ? rootSeg.toLowerCase() === fileSeg.toLowerCase()
      : rootSeg === fileSeg;
    if (!matches) return [];
  }

  const fileDirSegments = fileParsed.segments.slice(0, -1);
  const startIndex = rootParsed.segments.length > 0 ? rootParsed.segments.length - 1 : 0;
  const candidateFolders = fileDirSegments.slice(startIndex);

  const tags: string[] = [];
  const seenKeys = new Set<string>();
  for (const folder of candidateFolders) {
    const trimmed = folder.trim();
    if (isSkippedFolderName(trimmed)) continue;
    const key = normalizeTagMatchKey(trimmed);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    tags.push(trimmed);
  }

  return tags;
}

export interface FolderTagPreviewSummary {
  all: string[];
  shown: string[];
  extraCount: number;
}

/**
 * Summarizes unique folder tags across a batch of staged files for preview UI,
 * deduplicating by normalized match key while preserving first spelling.
 */
export function summarizeFolderTags(
  items: readonly { path: string; folderRoot?: string | null }[],
  maxVisible = 5
): FolderTagPreviewSummary {
  const all: string[] = [];
  const seenKeys = new Set<string>();
  for (const item of items) {
    if (!item.folderRoot) continue;
    for (const tag of extractFolderTags(item.path, item.folderRoot)) {
      const key = normalizeTagMatchKey(tag);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      all.push(tag);
    }
  }
  const limit = Math.max(0, maxVisible);
  const shown = all.slice(0, limit);
  return {
    all,
    shown,
    extraCount: Math.max(0, all.length - shown.length),
  };
}
