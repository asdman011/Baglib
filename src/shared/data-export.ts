import { formatLocalExportDate } from './writing-export';

/**
 * KEY-600: Shared contract, defaults, size formatting, and bilingual README builder for
 * "Export my data" (human-readable portable export to a ZIP or folder, separate from restorable backups).
 */

export interface DataExportParts {
  settings: boolean;
  writing: boolean;
  books: boolean;
  highlights: boolean;
  bookFiles: boolean;
}

export const DEFAULT_DATA_EXPORT_PARTS: Readonly<DataExportParts> = {
  settings: true,
  writing: true,
  books: true,
  highlights: true,
  bookFiles: false,
};

export type DataExportOutputFormat = 'zip' | 'folder';

/** Folder output is recommended and pre-selected above ~2 GB or when digital book copies are ticked. */
export const DATA_EXPORT_RECOMMEND_FOLDER_BYTES = 2 * 1024 * 1024 * 1024;

/**
 * Independent Google-Takeout-style ZIP part cap (strictly under 4 GB / 4 GiB ZIP32 limit,
 * leaving headroom for central directory + EOCD so every part opens standalone without ZIP64).
 */
export const DATA_EXPORT_MAX_ZIP_PART_BYTES = 4_000_000_000;

export interface DataExportPartEstimate {
  count: number;
  bytes: number;
}

export interface DataExportEstimate {
  settings: DataExportPartEstimate;
  writing: DataExportPartEstimate & {
    notesCount: number;
    manuscriptsCount: number;
    documentsCount: number;
    picturesCount: number;
  };
  books: DataExportPartEstimate;
  highlights: DataExportPartEstimate;
  bookFiles: DataExportPartEstimate & {
    missingCount: number;
  };
}

export type DataExportStage =
  | 'preparing'
  | 'settings'
  | 'writing'
  | 'books'
  | 'highlights'
  | 'bookFiles'
  | 'writingOutput'
  | 'done';

export interface DataExportProgress {
  stage: DataExportStage;
  item?: string;
  bytesDone: number;
  bytesTotal: number;
  itemsDone: number;
  itemsTotal: number;
}

export type DataExportWarningCode =
  | 'missing-book-file'
  | 'unreadable-book-file'
  | 'book-file-too-large-for-zip'
  /** KEY-605: a PDF's newest marks could not be written into its exported copy. */
  | 'marks-not-in-file-signed'
  | 'marks-not-in-file-failed'
  /** KEY-605: an EPUB was copied unchanged, so its marks are only in the highlights folder. */
  | 'epub-marks-protected'
  | 'epub-marks-failed'
  /** KEY-605: some of an EPUB's marks are only in the added notes chapter, not coloured in the text. */
  | 'epub-marks-partial';

export interface DataExportWarning {
  code: DataExportWarningCode;
  message: string;
  workId?: string;
  title?: string;
  path?: string;
  /** How many marks a warning is about (KEY-605). */
  count?: number;
}

export interface DataExportCounts {
  settings: number;
  settingsExcluded: number;
  notes: number;
  manuscripts: number;
  documents: number;
  pictures: number;
  books: number;
  highlights: number;
  bookFiles: number;
}

export interface DataExportManifestFile {
  path: string;
  bytes: number;
  sha256: string;
  part?: string;
}

export interface DataExportManifest {
  format: 'baglib-data-export';
  version: 1;
  exportedAt: string;
  appVersion: string;
  outputFormat: DataExportOutputFormat;
  parts: DataExportParts;
  counts: DataExportCounts;
  archiveParts?: string[];
  files: DataExportManifestFile[];
  warnings: DataExportWarning[];
}

export interface DataExportSummary {
  outputFormat: DataExportOutputFormat;
  outputPaths: string[];
  primaryPath: string;
  totalBytes: number;
  filesCount: number;
  counts: DataExportCounts;
  warnings: DataExportWarning[];
}

export type DataExportErrorCode =
  | 'cancelled'
  | 'busy'
  | 'empty-selection'
  | 'insufficient-space'
  | 'too-large'
  | 'failed';

export type DataExportResult =
  | { ok: true; canceled: true }
  | ({ ok: true; canceled: false } & DataExportSummary)
  | {
      ok: false;
      cancelled?: boolean;
      error: DataExportErrorCode;
      requiredBytes?: number;
      availableBytes?: number;
    };

export interface DataExportRequest {
  parts: DataExportParts;
  format: DataExportOutputFormat;
  lang?: 'ar' | 'en';
}

export interface DataExportAPI {
  estimate(): Promise<DataExportEstimate>;
  run(request: DataExportRequest): Promise<DataExportResult>;
  cancel(): Promise<void>;
  openOutput(targetPath: string): Promise<void>;
  onProgress(callback: (progress: DataExportProgress) => void): () => void;
}

export function hasAnySelectedExportPart(parts: DataExportParts): boolean {
  return Boolean(
    parts.settings || parts.writing || parts.books || parts.highlights || parts.bookFiles,
  );
}

export function estimateSelectedExportBytes(
  parts: DataExportParts,
  estimate: DataExportEstimate | null,
): number {
  if (!estimate) return 0;
  let total = 0;
  if (parts.settings) total += estimate.settings.bytes;
  if (parts.writing) total += estimate.writing.bytes;
  if (parts.books) total += estimate.books.bytes;
  if (parts.highlights) total += estimate.highlights.bytes;
  if (parts.bookFiles) total += estimate.bookFiles.bytes;
  return total;
}

export function recommendedDataExportFormat(
  parts: DataExportParts,
  estimate: DataExportEstimate | null,
): DataExportOutputFormat {
  if (parts.bookFiles) return 'folder';
  if (estimateSelectedExportBytes(parts, estimate) > DATA_EXPORT_RECOMMEND_FOLDER_BYTES) {
    return 'folder';
  }
  return 'zip';
}

export function defaultDataExportBaseName(date: Date, lang: 'ar' | 'en' = 'en'): string {
  const day = formatLocalExportDate(date);
  return lang === 'ar' ? `تصدير بيانات بغلب ${day}` : `BagLib data export ${day}`;
}

export function defaultDataExportZipFilename(date: Date, lang: 'ar' | 'en' = 'en'): string {
  return `${defaultDataExportBaseName(date, lang)}.zip`;
}

export function pickUniqueDataExportFolderName(
  date: Date,
  lang: 'ar' | 'en',
  exists: (name: string) => boolean,
): string {
  const base = defaultDataExportBaseName(date, lang);
  let candidate = base;
  for (let index = 2; exists(candidate); index += 1) {
    candidate = `${base} (${index})`;
  }
  return candidate;
}

/** Formats byte sizes cleanly for both Arabic and English displays. */
export function formatExportBytes(bytes: number, lang: 'ar' | 'en'): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  const units =
    lang === 'ar' ? ['بايت', 'ك.ب', 'م.ب', 'غ.ب'] : ['B', 'KB', 'MB', 'GB'];
  if (safe < 1024) {
    return `${Math.round(safe)} ${units[0]}`;
  }
  let value = safe;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const rounded = value >= 100 ? value.toFixed(0) : value.toFixed(1);
  return `${rounded} ${units[idx]}`;
}

/** File extensions that are already compressed and should use ZIP store (method 0). */
const ALREADY_COMPRESSED_EXTS = new Set([
  '.pdf',
  '.epub',
  '.docx',
  '.xlsx',
  '.pptx',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.avif',
  '.mp3',
  '.mp4',
  '.m4a',
  '.m4b',
  '.wma',
  '.aac',
  '.ogg',
  '.flac',
  '.mkv',
  '.webm',
  '.zip',
  '.7z',
  '.rar',
  '.gz',
  '.bz2',
  '.xz',
  '.cbz',
  '.cbr',
]);

export function shouldStoreInZip(filePathOrName: string): boolean {
  const dot = filePathOrName.lastIndexOf('.');
  if (dot < 0) return false;
  return ALREADY_COMPRESSED_EXTS.has(filePathOrName.slice(dot).toLowerCase());
}

export interface DataExportReadmeInput {
  exportedAt: Date;
  appVersion: string;
  outputFormat: DataExportOutputFormat;
  parts: DataExportParts;
  counts: DataExportCounts;
  archiveParts?: readonly string[];
  warnings: readonly DataExportWarning[];
}

/**
 * Generates a bilingual (Arabic + English) README.md describing what is inside, counts,
 * how to open the files in Obsidian / Excel / Zotero, and what was intentionally excluded.
 */
export function buildDataExportReadme(input: DataExportReadmeInput): string {
  const day = formatLocalExportDate(input.exportedAt);
  const iso = input.exportedAt.toISOString();
  const { parts, counts, warnings, archiveParts } = input;

  const arIncluded: string[] = [];
  const enIncluded: string[] = [];
  const arOmitted: string[] = [];
  const enOmitted: string[] = [];

  if (parts.settings) {
    arIncluded.push(
      `- \`settings/settings.json\`: التفضيلات المحمولة فقط (العدد: ${counts.settings}؛ استُبعدت ${counts.settingsExcluded} قيمة مرتبطة بالجهاز أو سرّية).`,
    );
    enIncluded.push(
      `- \`settings/settings.json\`: Portable preferences only (${counts.settings} exported; ${counts.settingsExcluded} secret or device-only entries excluded).`,
    );
  } else {
    arOmitted.push('- الإعدادات: غير محددة عند التصدير.');
    enOmitted.push('- Settings: not selected for this export.');
  }

  if (parts.writing) {
    arIncluded.push(
      `- \`notes/\` و \`documents/\`: الملاحظات الدراسية (${counts.notes}) والمستندات البحثية (${counts.documents} في ${counts.manuscripts} مخطوط) مع الصور المرفقة (${counts.pictures}).`,
    );
    enIncluded.push(
      `- \`notes/\` and \`documents/\`: Study notes (${counts.notes}) and research documents (${counts.documents} across ${counts.manuscripts} manuscripts) with attached images (${counts.pictures}).`,
    );
  } else {
    arOmitted.push('- الملاحظات والمستندات البحثية: غير محددة عند التصدير.');
    enOmitted.push('- Notes and research documents: not selected for this export.');
  }

  if (parts.books) {
    arIncluded.push(
      `- \`library/\`: قائمة الكتب بصيغة \`books.csv\` (UTF-8 مع BOM لفتح العربية في Excel)، و \`books.json\` (بيانات كاملة بمعرّفات ثابتة)، و \`books.bib\` (صيغة BibTeX لبرامج المراجع) — عدد الأعمال: ${counts.books}.`,
    );
    enIncluded.push(
      `- \`library/\`: Book catalog as \`books.csv\` (UTF-8 with BOM so Excel renders Arabic cleanly), \`books.json\` (lossless records with stable IDs), and \`books.bib\` (BibTeX) — total works: ${counts.books}.`,
    );
  } else {
    arOmitted.push('- قائمة الكتب: غير محددة عند التصدير.');
    enOmitted.push('- Book list: not selected for this export.');
  }

  if (parts.highlights) {
    arIncluded.push(
      `- \`highlights/\`: التظليلات والتعليقات مرتّبة حسب الكتاب في \`highlights/by-book/\` بالإضافة إلى \`highlights/highlights.json\` — العدد: ${counts.highlights}.`,
    );
    enIncluded.push(
      `- \`highlights/\`: Highlights and annotations grouped per book in \`highlights/by-book/\` plus \`highlights/highlights.json\` — total: ${counts.highlights}.`,
    );
  } else {
    arOmitted.push('- التظليلات والتعليقات: غير محددة عند التصدير.');
    enOmitted.push('- Highlights and annotations: not selected for this export.');
  }

  if (parts.bookFiles) {
    arIncluded.push(
      `- \`files/\`: النسخ الرقمية للكتب كما هي على القرص (العدد: ${counts.bookFiles}).`,
    );
    enIncluded.push(
      `- \`files/\`: Digital book copies copied verbatim (count: ${counts.bookFiles}).`,
    );
  } else {
    arOmitted.push('- النسخ الرقمية للكتب: غير محددة عند التصدير (لتقليل الحجم، وتبقى محفوظة على جهازك).');
    enOmitted.push('- Digital book copies: not selected (off by default to keep exports compact; your files remain on disk).');
  }

  arOmitted.push(
    '- كلمات المرور ومفاتيح API ورموز تسجيل الدخول وقفل التطبيق ومسارات الملفات المحلية ومواضع النوافذ وقوائم الملفات الأخيرة: لا تُصدَّر أبدًا حفاظًا على خصوصيتك ولقابلية النقل.',
    '- العناصر المحذوفة أو الموجودة في سلة المهملات: مستبعدة من هذا التصدير.',
    '- هذا التصدير قابل للقراءة في التطبيقات الأخرى وليس نسخة احتياطية قابلة للاستعادة داخل بَغْلِب؛ للاستعادة استخدم صفحة النسخ الاحتياطي.',
  );
  enOmitted.push(
    '- Sign-ins, API keys, passwords, app-lock hashes, device-only settings, local absolute file paths, window/layout state, and recent-file lists: never exported for security and portability.',
    '- Deleted or trashed items: excluded from this export.',
    '- This export is human-readable and portable to other apps; it is separate from BagLib’s restorable backup archives.',
  );

  const lines: string[] = [
    '# تصدير بياناتك من بَغْلِب',
    '',
    `- **تاريخ التصدير:** ${day} (${iso})`,
    `- **إصدار بَغْلِب:** ${input.appVersion}`,
    `- **الصيغة:** ${input.outputFormat === 'zip' ? 'ملف مضغوط (ZIP)' : 'مجلد'}`,
    '',
    '## ما يتضمنه هذا التصدير',
    '',
    '- `README.md`: هذا الدليل.',
    '- `manifest.json`: فهرس كامل بالملفات والأحجام وبصمات SHA-256 وأي تنبيهات.',
    ...arIncluded,
    '',
  ];

  if (archiveParts && archiveParts.length > 1) {
    lines.push(
      '## أجزاء الأرشيف المستقلة',
      '',
      'قُسِّم الأرشيف إلى أجزاء مستقلة لا يتجاوز كل منها 4 غيغابايت، ويمكن فتح كل جزء بمفرده:',
      ...archiveParts.map(part => `- \`${part}\``),
      '',
    );
  }

  lines.push(
    '## كيفية فتح الملفات في التطبيقات الأخرى',
    '',
    '- **Obsidian أو أي محرر Markdown:** افتح مجلدات `notes/` و `documents/` و `highlights/by-book/` مباشرة؛ ستعمل الروابط والصور المحلية بصيغة Markdown القياسية.',
    '- **Microsoft Excel / LibreOffice Calc:** افتح `library/books.csv` مباشرة؛ الملف بترميز UTF-8 مع BOM لعرض النص العربي دون تشويه.',
    '- **Zotero / JabRef / LaTeX:** استورد `library/books.bib` عبر ميزة Import (BibTeX).',
    '',
    '## ما لم يُضمَّن ولماذا',
    '',
    ...arOmitted,
    '',
  );

  if (warnings.length > 0) {
    lines.push(
      '## تنبيهات أثناء التصدير',
      '',
      ...warnings.map(w => `- [${w.code}] ${w.title ? `${w.title}: ` : ''}${w.message}`),
      '',
    );
  }

  lines.push(
    '---',
    '',
    '# Your BagLib Data Export',
    '',
    `- **Exported on:** ${day} (${iso})`,
    `- **BagLib version:** ${input.appVersion}`,
    `- **Output:** ${input.outputFormat === 'zip' ? 'ZIP archive' : 'Folder'}`,
    '',
    '## What is inside',
    '',
    '- `README.md`: This guide.',
    '- `manifest.json`: Format version, chosen parts, complete file list with byte sizes and SHA-256 checksums, and any warnings.',
    ...enIncluded,
    '',
  );

  if (archiveParts && archiveParts.length > 1) {
    lines.push(
      '## Independent archive parts',
      '',
      'This export was split into independent ZIP parts (each at most 4 GB). Every part can be opened on its own; part 001 holds this README, the manifest, and all text:',
      ...archiveParts.map(part => `- \`${part}\``),
      '',
    );
  }

  lines.push(
    '## How to open in other apps',
    '',
    '- **Obsidian or any Markdown editor:** Open `notes/`, `documents/`, and `highlights/by-book/` as a vault or folder; links and attached images use standard relative paths.',
    '- **Excel / Google Sheets / LibreOffice Calc:** Open `library/books.csv` directly; it begins with a UTF-8 BOM so Arabic text renders properly.',
    '- **Zotero / JabRef / LaTeX:** Import `library/books.bib` via BibTeX import.',
    '',
    '## What was left out and why',
    '',
    ...enOmitted,
    '',
  );

  if (warnings.length > 0) {
    lines.push(
      '## Warnings',
      '',
      ...warnings.map(w => `- [${w.code}] ${w.title ? `${w.title}: ` : ''}${w.message}`),
      '',
    );
  }

  return lines.join('\n');
}
