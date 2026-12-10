import { safeFileStem } from './markdown-export';
import { safeFolderName } from './note-import';

/**
 * KEY-598: Shared contract and pure path/README helpers for exporting all non-deleted
 * study notes and research documents into a single Markdown ZIP archive.
 */

export type WritingExportStage = 'preparing' | 'notes' | 'documents' | 'zipping' | 'done';

export interface WritingExportProgress {
  stage: WritingExportStage;
  done: number;
  total: number;
}

export interface WritingExportSummary {
  filePath: string;
  notesCount: number;
  manuscriptsCount: number;
  documentsCount: number;
  picturesCount: number;
  entriesCount: number;
}

export type WritingExportErrorCode = 'cancelled' | 'busy' | 'too-large' | 'failed';

export type WritingExportResult =
  | { ok: true; canceled: true }
  | ({ ok: true; canceled: false } & WritingExportSummary)
  | { ok: false; cancelled?: boolean; error: WritingExportErrorCode };

export interface WritingExportAPI {
  exportZip(lang?: 'ar' | 'en'): Promise<WritingExportResult>;
  cancel(): Promise<void>;
  onProgress(callback: (progress: WritingExportProgress) => void): () => void;
}

/** Local calendar day as YYYY-MM-DD (matches `exportFolderName` in markdown-export.ts). */
export function formatLocalExportDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Default save-dialog filename for the combined notes + research documents ZIP. */
export function defaultWritingExportFilename(date: Date, lang: 'ar' | 'en' = 'en'): string {
  const day = formatLocalExportDate(date);
  return lang === 'ar'
    ? `ملاحظات ومستندات بغلب ${day}.zip`
    : `BagLib notes and documents ${day}.zip`;
}

const RESERVED_WINDOWS_NAME = /^(con|prn|aux|nul|com\d|lpt\d)$/iu;

/**
 * Produces a safe, unique folder segment (case-insensitively) preserving Arabic and Unicode.
 * Avoids trailing dots/spaces, path separators, control chars, and Windows reserved names.
 */
export function uniqueSafeFolderSegment(
  raw: string,
  fallback: string,
  usedLower: Set<string>,
): string {
  let base = safeFolderName(raw);
  if (base === '_') {
    const alt = safeFolderName(fallback);
    base = alt === '_' ? 'folder' : alt;
  }
  if (RESERVED_WINDOWS_NAME.test(base)) {
    base = `${base} folder`;
  }
  let candidate = base;
  for (let index = 2; usedLower.has(candidate.toLowerCase()); index += 1) {
    candidate = `${base} (${index})`;
  }
  usedLower.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Produces a safe, unique file stem (without `.md`) preserving Arabic and Unicode.
 */
export function uniqueSafeFileStem(
  raw: string,
  fallback: string,
  usedLower: Set<string>,
): string {
  const base = safeFileStem(raw, fallback);
  let candidate = base;
  for (let index = 2; usedLower.has(candidate.toLowerCase()); index += 1) {
    candidate = `${base} (${index})`;
  }
  usedLower.add(candidate.toLowerCase());
  return candidate;
}

export interface ManuscriptDocTreeInput {
  id: string;
  parent_id: string | null;
  title: string;
  position: number;
}

/**
 * Computes relative path segments (ending in `<stem>.md`) for every active document
 * in a manuscript, preserving parent -> child nesting without filename collisions.
 *
 * Example:
 * - Root doc "الفصل الأول" -> `["الفصل الأول.md"]`
 * - Child doc "المبحث الأول" -> `["الفصل الأول", "المبحث الأول.md"]`
 */
export function buildManuscriptDocumentPaths(
  docs: readonly ManuscriptDocTreeInput[],
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  const byId = new Map(docs.map(doc => [doc.id, doc]));
  const childrenByParent = new Map<string | null, ManuscriptDocTreeInput[]>();

  for (const doc of docs) {
    const parentKey = doc.parent_id && byId.has(doc.parent_id) ? doc.parent_id : null;
    const list = childrenByParent.get(parentKey) ?? [];
    list.push(doc);
    childrenByParent.set(parentKey, list);
  }

  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  }

  const visited = new Set<string>();

  const walk = (parentId: string | null, prefix: readonly string[], depth: number) => {
    const siblings = childrenByParent.get(parentId);
    if (!siblings || siblings.length === 0) return;

    const usedStems = new Set<string>();
    const usedDirs = new Set<string>();

    siblings.forEach((doc, idx) => {
      if (visited.has(doc.id)) return;
      visited.add(doc.id);

      const fallback = `Document ${idx + 1}`;
      const stem = uniqueSafeFileStem(doc.title, fallback, usedStems);
      result.set(doc.id, [...prefix, `${stem}.md`]);

      const kids = childrenByParent.get(doc.id);
      if (kids && kids.length > 0 && depth < 12) {
        const dirName = uniqueSafeFolderSegment(stem, fallback, usedDirs);
        walk(doc.id, [...prefix, dirName], depth + 1);
      }
    });
  };

  walk(null, [], 0);

  // Defensive fallback for any disconnected cyclic entries.
  const fallbackUsed = new Set<string>();
  for (const doc of docs) {
    if (result.has(doc.id)) continue;
    const stem = uniqueSafeFileStem(doc.title, doc.id, fallbackUsed);
    result.set(doc.id, [`${stem}.md`]);
  }

  return result;
}

/**
 * Ensures a normalized forward-slash ZIP entry path is globally unique (case-insensitively).
 */
export function ensureUniqueZipEntryPath(rawPath: string, usedLower: Set<string>): string {
  const normalized = rawPath.replace(/\\/gu, '/').replace(/^\/+/u, '');
  if (!usedLower.has(normalized.toLowerCase())) {
    usedLower.add(normalized.toLowerCase());
    return normalized;
  }
  const slash = normalized.lastIndexOf('/');
  const dir = slash >= 0 ? normalized.slice(0, slash + 1) : '';
  const base = slash >= 0 ? normalized.slice(slash + 1) : normalized;
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : '';

  let candidate = normalized;
  for (let index = 2; usedLower.has(candidate.toLowerCase()); index += 1) {
    candidate = `${dir}${stem} (${index})${ext}`;
  }
  usedLower.add(candidate.toLowerCase());
  return candidate;
}

export interface WritingExportReadmeInput {
  exportedAt: Date;
  notesCount: number;
  manuscriptsCount: number;
  documentsCount: number;
  notesPicturesCount: number;
  documentsPicturesCount: number;
}

/**
 * Generates a short bilingual (Arabic + English) README.md explaining the ZIP contents,
 * export date, and exact counts.
 */
export function buildWritingExportReadme(input: WritingExportReadmeInput): string {
  const day = formatLocalExportDate(input.exportedAt);
  const iso = input.exportedAt.toISOString();
  const totalPictures = input.notesPicturesCount + input.documentsPicturesCount;

  const lines = [
    '# نسخة من ملاحظاتك ومستنداتك في بَغْلِب',
    '',
    `تاريخ التصدير: ${day} (${iso})`,
    '',
    'هذا الملف المضغوط نسخة مستقلة بصيغة Markdown من جميع ملاحظاتك الدراسية ومستنداتك البحثية غير المحذوفة. تبقى بياناتك الأصلية محفوظة داخل بَغْلِب.',
    '',
    '## المحتويات',
    '',
    `- \`notes/\`: الملاحظات الدراسية مرتّبة في مجلدات مطابقة لتبويب الملاحظات (العدد: ${input.notesCount}).`,
    `- \`notes/images/\`: الصور المرفقة بالملاحظات (العدد: ${input.notesPicturesCount}).`,
    `- \`documents/\`: المستندات البحثية والكتب مرتّبة حسب المخطوط (المخطوطات: ${input.manuscriptsCount} · المستندات: ${input.documentsCount}).`,
    `- \`documents/images/\`: الصور المرفقة بالمستندات البحثية (العدد: ${input.documentsPicturesCount}).`,
    `- إجمالي الصور: ${totalPictures}.`,
    '',
    '---',
    '',
    '# Copy of your BagLib notes and research documents',
    '',
    `Exported on: ${day} (${iso})`,
    '',
    'This ZIP archive contains a standalone Markdown copy of all your non-deleted study notes and research documents. Your originals remain safely stored inside BagLib.',
    '',
    '## What is inside',
    '',
    `- \`notes/\`: Study notes organized into folders mirroring the Notes tab (${input.notesCount} ${input.notesCount === 1 ? 'note' : 'notes'}).`,
    `- \`notes/images/\`: Pictures attached to study notes (${input.notesPicturesCount} ${input.notesPicturesCount === 1 ? 'picture' : 'pictures'}).`,
    `- \`documents/\`: Research documents grouped by manuscript (${input.manuscriptsCount} ${input.manuscriptsCount === 1 ? 'manuscript' : 'manuscripts'}, ${input.documentsCount} ${input.documentsCount === 1 ? 'document' : 'documents'}).`,
    `- \`documents/images/\`: Pictures embedded in research documents (${input.documentsPicturesCount} ${input.documentsPicturesCount === 1 ? 'picture' : 'pictures'}).`,
    `- Total pictures: ${totalPictures}.`,
    '',
  ];

  return lines.join('\n');
}
