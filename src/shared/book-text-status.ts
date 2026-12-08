/**
 * BagLib — Per-Book Searchable Text Status Classifier (KEY-582)
 *
 * Pure, dependency-free classifier shared across the main process (BookIndexer,
 * PDF text extraction, OCR updates) and renderer (search footer notice, library
 * details badge).
 *
 * Design notes:
 * - Preserves BagLib's Work → Edition → Source model; keyed by `work_id` (matching
 *   `book_content_fts.book_id` and `BookIndexer`).
 * - Real-world thresholds were calibrated against `tests/real-files/`:
 *   - Clean English & Arabic text-layer PDFs: letterRatio ~0.89–0.95, cleanWordRatio ~0.71–0.97
 *   - Decorative PUA brackets in valid Arabic PDFs: strangeRatio ~0.056
 *   - Broken font-map / Latin-OCR-on-Arabic PDF (`مآلات الخطاب المدني`):
 *     letterRatio ~0.287, cleanWordRatio ~0.199, arabicRatio 0.000
 *   - Image-only scanned Arabic PDFs: 0 letters, `isScannedImagePdf: true`
 * - OCR pages (`ocrPage:*` settings) always count as valid searchable text and can
 *   lift a book out of `needs_ocr` or `corrupt_text` into `partial` or `searchable`.
 * - Safety invariant: never offer or run OCR on a book whose status is `searchable`.
 */

export type BookTextStatus =
  | 'searchable'
  | 'partial'
  | 'needs_ocr'
  | 'corrupt_text'
  | 'encrypted'
  | 'unreadable'
  | 'not_indexed';

export const BOOK_TEXT_STATUSES: readonly BookTextStatus[] = [
  'searchable',
  'partial',
  'needs_ocr',
  'corrupt_text',
  'encrypted',
  'unreadable',
  'not_indexed',
] as const;

/** Statuses representing books that have NO searchable text and were skipped by "Inside books". */
export const UNSEARCHED_BOOK_STATUSES: readonly BookTextStatus[] = [
  'needs_ocr',
  'corrupt_text',
  'not_indexed',
  'encrypted',
  'unreadable',
] as const;

/** Bump whenever classifier heuristics change so previously stored statuses are re-checked. */
export const TEXT_STATUS_CLASSIFIER_VERSION = 1;

/** Minimum Unicode letters on a page for it to count as having meaningful text (skips lone page numbers/marks). */
export const MIN_PAGE_LETTERS = 8;

/** Fraction of pages that must have real text for the whole book to be classified as `searchable` (otherwise `partial`). */
export const SEARCHABLE_PAGE_RATIO = 0.6;

/** Minimum non-whitespace characters across extracted pages before applying statistical corrupt-text ratios. */
export const MIN_CORRUPT_SAMPLE_CHARS = 80;

/** Below this letter-to-non-whitespace ratio, extracted text is mostly punctuation/symbols (broken font map / bad OCR). */
export const MIN_LETTER_RATIO = 0.45;

/** Below this ratio of clean multi-letter words to non-numeric tokens, text is garbled symbol soup. */
export const MIN_CLEAN_WORD_RATIO = 0.35;

/** At or above this ratio of control/PUA/replacement chars to (letters + strange), the font map is broken. */
export const MAX_STRANGE_CHAR_RATIO = 0.3;

/** For a book whose language or title is Arabic, having fewer than 5% Arabic letters signals a script mismatch when text looks noisy. */
export const ARABIC_SCRIPT_MIN_RATIO = 0.05;

/** Secondary thresholds applied only when an expected-Arabic book extracts almost zero Arabic letters. */
export const SCRIPT_MISMATCH_MAX_LETTER_RATIO = 0.72;
export const SCRIPT_MISMATCH_MAX_CLEAN_WORD_RATIO = 0.72;
export const SCRIPT_MISMATCH_MIN_LATIN_VOWEL_RATIO = 0.22;
export const SCRIPT_MISMATCH_MAX_WEIRD_CASE_RATIO = 0.12;

export type CorruptTextReason =
  | 'unreadable_pages'
  | 'strange_glyphs'
  | 'low_letter_ratio'
  | 'low_word_ratio'
  | 'arabic_script_mismatch';

export interface TextQualityMetrics {
  nonSpaceChars: number;
  letters: number;
  arabicLetters: number;
  latinLetters: number;
  strangeChars: number;
  letterRatio: number;
  cleanWordRatio: number;
  arabicRatio: number;
  latinVowelRatio: number;
  weirdCaseRatio: number;
  strangeRatio: number;
  expectedArabic: boolean;
  isCorrupt: boolean;
  corruptReason: CorruptTextReason | null;
}

export interface ClassifyPdfTextInput {
  /** Per-page extracted text strings (0-indexed; empty string for image-only or stripped pages). */
  pages: readonly string[];
  /** Total page count of the PDF. */
  pageCount: number;
  /** Heuristic flag from `pdf-text.ts` / `pdf-text-worker.ts`. */
  isScannedImagePdf?: boolean;
  /** Number of pages whose text was stripped by `isReadableText()` due to PUA/control/replacement glyphs. */
  unreadablePageCount?: number;
  /** Total non-whitespace characters before stripping unreadable pages. */
  rawTotalChars?: number;
  /** 1-based page numbers that have saved OCR text (`ocrPage:*` settings). */
  ocrPageNumbers?: readonly number[];
  /** Canonical work title (used for Arabic script-mismatch detection, never modified). */
  bookTitle?: string | null;
  /** Edition or work language name/code (used for Arabic script-mismatch detection). */
  bookLanguage?: string | null;
}

export interface BookTextClassification {
  status: BookTextStatus;
  pagesWithText: number;
  pageCount: number;
  /** True when the PDF's native embedded text layer is corrupt (so native pages must NOT be indexed into FTS). */
  nativeTextCorrupt: boolean;
  corruptReason: CorruptTextReason | null;
  metrics: TextQualityMetrics;
}

export interface BookTextStatusRecord {
  workId: string;
  status: BookTextStatus;
  pagesWithText: number;
  pageCount: number;
  fileFingerprint: string;
  checkedAt: string;
}

export interface UnsearchedBookItem {
  workId: string;
  title: string;
  author: string | null;
  format: string | null;
  status: BookTextStatus;
  pagesWithText: number;
  pageCount: number;
  checkedAt: string | null;
}

export interface BookTextStatusSummary {
  unsearchedCount: number;
  unsearchedBooks: UnsearchedBookItem[];
  counts: Record<BookTextStatus, number>;
  running: boolean;
}

const ARABIC_LETTER_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/gu;
const LATIN_LETTER_RE = /[A-Za-z]/g;
const LATIN_VOWEL_RE = /[AEIOUYaeiouy]/g;
const UNICODE_LETTER_RE = /\p{L}/gu;
const STRANGE_CHAR_RE = /[\u0000-\u0008\u000e-\u001f\uE000-\uF8FF\uFFFD]/gu;
const CLEAN_WORD_RE = /^[\p{L}\p{M}]{2,}$|^[\p{L}]+(?:['’-][\p{L}]+)+$/u;
const PURE_NUMBER_TOKEN_RE = /^\p{N}+(?:[.,:/-]\p{N}+)*$/u;
const WEIRD_CASE_RE = /[a-z][A-Z]|[A-Z]{2,}[a-z]/;
const ARABIC_LANGUAGE_VALUES = new Set(['ar', 'ara', 'arb', 'arabic', 'العربية', 'العربيه', 'عربي', 'عربية', 'عربيه']);
const ENCRYPTED_ERROR_RE = /password|encrypt|decryption|requires\s+a\s+password/i;

export function isValidBookTextStatus(value: unknown): value is BookTextStatus {
  return typeof value === 'string' && (BOOK_TEXT_STATUSES as readonly string[]).includes(value);
}

export function isUnsearchedBookStatus(status: BookTextStatus): boolean {
  return (UNSEARCHED_BOOK_STATUSES as readonly string[]).includes(status);
}

/**
 * Safety guard: OCR may only be offered/run when a book lacks a complete valid text layer.
 * Never OCR a book whose status is `searchable`.
 */
export function canRunOcrForTextStatus(status: BookTextStatus): boolean {
  return status === 'needs_ocr' || status === 'corrupt_text' || status === 'partial';
}

/**
 * Builds a deterministic fingerprint for the file on which text status was measured.
 * Uses file size + mtime (plus optional file hash and path) so any file modification invalidates it.
 */
export function buildBookFileFingerprint(params: {
  filePath?: string | null;
  size?: number | null;
  mtimeMs?: number | null;
  fileHash?: string | null;
  version?: number;
}): string {
  const version = params.version ?? TEXT_STATUS_CLASSIFIER_VERSION;
  const hashPart = params.fileHash ? `h:${params.fileHash}` : '';
  const hasStat = typeof params.size === 'number' && Number.isFinite(params.size) &&
    typeof params.mtimeMs === 'number' && Number.isFinite(params.mtimeMs);
  const statPart = hasStat ? `s:${Math.max(0, Math.round(params.size!))}:${Math.round(params.mtimeMs!)}` : '';
  const pathPart = params.filePath ? params.filePath.trim() : '';
  return [`v${version}`, statPart, hashPart, pathPart].filter(Boolean).join('|');
}

/**
 * Detects whether a book is expected to contain Arabic prose based on its language metadata or title.
 */
export function isArabicExpected(bookTitle?: string | null, bookLanguage?: string | null): boolean {
  const lang = (bookLanguage ?? '').trim().toLowerCase();
  if (lang && (ARABIC_LANGUAGE_VALUES.has(lang) || lang.startsWith('ar-') || lang.startsWith('ar_'))) {
    return true;
  }
  const title = (bookTitle ?? '').trim();
  if (!title) return false;
  const arabicCount = title.match(ARABIC_LETTER_RE)?.length ?? 0;
  const latinCount = title.match(LATIN_LETTER_RE)?.length ?? 0;
  return arabicCount >= 3 && arabicCount > latinCount;
}

/**
 * Classifies an extraction error string into `encrypted` (password-protected) vs `unreadable`.
 */
export function classifyExtractionError(errorMessage: string | null | undefined): 'encrypted' | 'unreadable' {
  if (errorMessage && ENCRYPTED_ERROR_RE.test(errorMessage)) {
    return 'encrypted';
  }
  return 'unreadable';
}

/**
 * Computes text-quality metrics over extracted PDF pages to detect broken font maps,
 * PUA/control-character garbage, and wrong-script OCR junk.
 */
export function analyzeTextQuality(
  pages: readonly string[],
  options: {
    bookTitle?: string | null;
    bookLanguage?: string | null;
    unreadablePageCount?: number;
    rawTotalChars?: number;
  } = {}
): TextQualityMetrics {
  const expectedArabic = isArabicExpected(options.bookTitle, options.bookLanguage);
  const unreadablePageCount = Math.max(0, Math.floor(options.unreadablePageCount ?? 0));
  const rawTotalChars = Math.max(0, Math.floor(options.rawTotalChars ?? 0));

  let nonSpaceChars = 0;
  let letters = 0;
  let arabicLetters = 0;
  let latinLetters = 0;
  let latinVowels = 0;
  let strangeChars = 0;
  let totalTokens = 0;
  let cleanWords = 0;
  let weirdCaseTokens = 0;
  let readablePages = 0;

  // Cap inspected characters across very large books so classification stays <10ms.
  const MAX_INSPECTED_CHARS = 120_000;
  let inspectedChars = 0;

  for (const page of pages) {
    if (!page) continue;
    const pageLetters = page.match(UNICODE_LETTER_RE)?.length ?? 0;
    if (pageLetters >= MIN_PAGE_LETTERS) readablePages++;

    if (inspectedChars >= MAX_INSPECTED_CHARS) continue;
    const slice = page.length > MAX_INSPECTED_CHARS - inspectedChars
      ? page.slice(0, MAX_INSPECTED_CHARS - inspectedChars)
      : page;
    inspectedChars += slice.length;

    const normalized = slice.normalize('NFKC');
    nonSpaceChars += normalized.replace(/\s+/gu, '').length;
    letters += normalized.match(UNICODE_LETTER_RE)?.length ?? 0;
    arabicLetters += normalized.match(ARABIC_LETTER_RE)?.length ?? 0;
    latinLetters += normalized.match(LATIN_LETTER_RE)?.length ?? 0;
    latinVowels += normalized.match(LATIN_VOWEL_RE)?.length ?? 0;
    strangeChars += normalized.match(STRANGE_CHAR_RE)?.length ?? 0;

    const tokens = normalized.split(/\s+/u);
    for (const rawToken of tokens) {
      if (!rawToken) continue;
      const stripped = rawToken.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      if (!stripped) continue;
      if (PURE_NUMBER_TOKEN_RE.test(stripped)) continue;
      totalTokens++;
      if (CLEAN_WORD_RE.test(stripped)) cleanWords++;
      if (WEIRD_CASE_RE.test(stripped)) weirdCaseTokens++;
    }
  }

  const letterRatio = nonSpaceChars > 0 ? letters / nonSpaceChars : 0;
  const cleanWordRatio = totalTokens > 0 ? cleanWords / totalTokens : 0;
  const arabicRatio = letters > 0 ? arabicLetters / letters : 0;
  const latinVowelRatio = latinLetters > 0 ? latinVowels / latinLetters : 0;
  const weirdCaseRatio = totalTokens > 0 ? weirdCaseTokens / totalTokens : 0;
  const strangeRatio = letters + strangeChars > 0 ? strangeChars / (letters + strangeChars) : 0;

  let corruptReason: CorruptTextReason | null = null;

  // 1. Worker already detected unreadable pages (PUA/control/replacement glyphs) dominating the book
  if (unreadablePageCount > 0 && (readablePages === 0 || unreadablePageCount >= readablePages) && (rawTotalChars >= 40 || unreadablePageCount >= 2)) {
    corruptReason = 'unreadable_pages';
  }
  // 2. High ratio of PUA / control / replacement chars directly in the text
  else if (nonSpaceChars >= MIN_CORRUPT_SAMPLE_CHARS && strangeRatio >= MAX_STRANGE_CHAR_RATIO) {
    corruptReason = 'strange_glyphs';
  }
  // 3. Language-independent broken font map / symbol soup: too few letters or too few clean words
  else if (nonSpaceChars >= MIN_CORRUPT_SAMPLE_CHARS && letterRatio < MIN_LETTER_RATIO) {
    corruptReason = 'low_letter_ratio';
  } else if (nonSpaceChars >= MIN_CORRUPT_SAMPLE_CHARS && totalTokens >= 15 && cleanWordRatio < MIN_CLEAN_WORD_RATIO) {
    corruptReason = 'low_word_ratio';
  }
  // 4. Arabic script mismatch: book title/language is Arabic, text has almost no Arabic letters,
  //    AND text quality fails clean-prose checks (avoids false positives on genuinely English books with Arabic titles)
  else if (
    expectedArabic &&
    nonSpaceChars >= MIN_CORRUPT_SAMPLE_CHARS &&
    arabicRatio < ARABIC_SCRIPT_MIN_RATIO &&
    (
      letterRatio < SCRIPT_MISMATCH_MAX_LETTER_RATIO ||
      (totalTokens >= 15 && cleanWordRatio < SCRIPT_MISMATCH_MAX_CLEAN_WORD_RATIO) ||
      (latinLetters >= 40 && latinVowelRatio < SCRIPT_MISMATCH_MIN_LATIN_VOWEL_RATIO) ||
      (totalTokens >= 15 && weirdCaseRatio > SCRIPT_MISMATCH_MAX_WEIRD_CASE_RATIO)
    )
  ) {
    corruptReason = 'arabic_script_mismatch';
  }

  return {
    nonSpaceChars,
    letters,
    arabicLetters,
    latinLetters,
    strangeChars,
    letterRatio,
    cleanWordRatio,
    arabicRatio,
    latinVowelRatio,
    weirdCaseRatio,
    strangeRatio,
    expectedArabic,
    isCorrupt: corruptReason !== null,
    corruptReason,
  };
}

/**
 * Classifies a PDF book's searchable text status from extracted pages, worker flags,
 * existing OCR pages (`ocrPage:*`), and book metadata.
 */
export function classifyPdfTextStatus(input: ClassifyPdfTextInput): BookTextClassification {
  const metrics = analyzeTextQuality(input.pages, {
    bookTitle: input.bookTitle,
    bookLanguage: input.bookLanguage,
    unreadablePageCount: input.unreadablePageCount,
    rawTotalChars: input.rawTotalChars,
  });

  const ocrSet = new Set<number>();
  let maxOcrPage = 0;
  for (const pageNum of input.ocrPageNumbers ?? []) {
    if (Number.isInteger(pageNum) && pageNum >= 1) {
      ocrSet.add(pageNum);
      if (pageNum > maxOcrPage) maxOcrPage = pageNum;
    }
  }

  const pageCount = Math.max(
    Math.floor(input.pageCount || 0),
    input.pages.length,
    maxOcrPage
  );

  const validNativePages = new Set<number>();
  if (!metrics.isCorrupt) {
    for (let i = 0; i < input.pages.length; i++) {
      const pageLetters = input.pages[i]?.match(UNICODE_LETTER_RE)?.length ?? 0;
      if (pageLetters >= MIN_PAGE_LETTERS) {
        validNativePages.add(i + 1);
      }
    }
  }

  // Merge native text pages (when not corrupt) with OCR pages (always valid text).
  const coveredPages = new Set<number>([...validNativePages, ...ocrSet]);
  const pagesWithText = pageCount > 0 ? Math.min(coveredPages.size, pageCount) : coveredPages.size;

  let status: BookTextStatus;
  if (pagesWithText > 0) {
    const ratio = pageCount > 0 ? pagesWithText / pageCount : 1;
    status = ratio >= SEARCHABLE_PAGE_RATIO ? 'searchable' : 'partial';
  } else if (metrics.isCorrupt) {
    status = 'corrupt_text';
  } else if (input.isScannedImagePdf || pageCount > 0) {
    status = 'needs_ocr';
  } else {
    status = 'unreadable';
  }

  return {
    status,
    pagesWithText,
    pageCount,
    nativeTextCorrupt: metrics.isCorrupt,
    corruptReason: metrics.corruptReason,
    metrics,
  };
}

/**
 * Recomputes a book's text status after OCR pages are added or updated.
 * OCR pages lift a book out of `needs_ocr` or `corrupt_text` into `partial` or `searchable`.
 */
export function classifyWithOcrPages(params: {
  previousStatus: BookTextStatus | null;
  previousPagesWithText: number;
  pageCount: number;
  ocrPageNumbers: readonly number[];
  ftsPageCount?: number;
}): { status: BookTextStatus; pagesWithText: number; pageCount: number } {
  const uniqueOcr = new Set<number>();
  let maxOcrPage = 0;
  for (const pageNum of params.ocrPageNumbers) {
    if (Number.isInteger(pageNum) && pageNum >= 1) {
      uniqueOcr.add(pageNum);
      if (pageNum > maxOcrPage) maxOcrPage = pageNum;
    }
  }

  const baseNative =
    params.previousStatus === 'searchable' || params.previousStatus === 'partial'
      ? Math.max(0, Math.floor(params.previousPagesWithText || 0))
      : 0;
  const effectivePageCount = Math.max(
    Math.floor(params.pageCount || 0),
    baseNative,
    uniqueOcr.size,
    maxOcrPage,
    Math.floor(params.ftsPageCount || 0)
  );
  const effectivePages = Math.min(
    effectivePageCount,
    Math.max(baseNative, uniqueOcr.size, Math.floor(params.ftsPageCount || 0))
  );

  if (effectivePages <= 0) {
    return {
      status: params.previousStatus ?? 'needs_ocr',
      pagesWithText: 0,
      pageCount: effectivePageCount,
    };
  }

  const ratio = effectivePageCount > 0 ? effectivePages / effectivePageCount : 1;
  return {
    status: ratio >= SEARCHABLE_PAGE_RATIO ? 'searchable' : 'partial',
    pagesWithText: effectivePages,
    pageCount: effectivePageCount,
  };
}

/** Non-document media formats excluded from digital book text-status checks. */
export const NON_TEXT_MEDIA_FORMATS = new Set([
  'MP3', 'WMA', 'M4A', 'M4B', 'WAV', 'OGG', 'OPUS', 'FLAC', 'AAC',
  'MP4', 'MKV', 'WEBM', 'MOV', 'AVI', 'WMV', 'FLV',
]);

/** Creates an empty status counter map covering every valid `BookTextStatus`. */
export function emptyBookTextStatusCounts(): Record<BookTextStatus, number> {
  return {
    searchable: 0,
    partial: 0,
    needs_ocr: 0,
    corrupt_text: 0,
    encrypted: 0,
    unreadable: 0,
    not_indexed: 0,
  };
}
