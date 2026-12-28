import type { PdfNotice } from '../../../shared/types/pdf-editor';
import type { TranslationKey } from '../../translations';

/** Why a PDF tool could not do its work, in words that say what to do next. */
export const PDF_REASONS: Record<string, TranslationKey> = {
  'no-output': 'pdfPipelineNoOutput', 'engine-missing': 'pdfEngineComponentMissing', 'no-tables': 'pdfNoTablesFound', 'no-bookmarks': 'pdfNoBookmarksFound',
  'no-pictures': 'pdfNoPicturesFound', 'no-text': 'pdfNoTextFound', 'words-not-found': 'pdfWordsNotFound', 'no-title': 'pdfNoTitleFound', 'redaction-unverified': 'pdfAutoRedactUnverified',
  'certificate-invalid': 'pdfPrivateKeyFormat', 'certificate-password': 'pdfCertificatePasswordWrong', 'password-characters': 'pdfPasswordCharacters', unsupported: 'pdfOneScriptOnly', 'letters-missing': 'pdfLettersMissing',
  'owner-password-required': 'pdfPermissionsPasswordRequired', 'permission-denied': 'pdfPermissionsPasswordRequired', encrypted: 'pdfFileLocked', 'invalid-request': 'pdfToolNeedsInput', 'document-too-large': 'pdfDocumentTooLarge',
};

/** Page numbers as ranges: 1-3, 7. */
export function pageRanges(pages: readonly number[], lang: 'ar' | 'en'): string {
  const ranges: [number, number][] = [];
  for (const page of pages) { const last = ranges.at(-1); if (last && page === last[1] + 1) last[1] = page; else ranges.push([page, page]); }
  return ranges.slice(0, 12).map(([first, last]) => first === last ? String(first) : `${first}–${last}`).join(lang === 'ar' ? '، ' : ', ') + (ranges.length > 12 ? '…' : '');
}

const NOTICES: Record<PdfNotice, TranslationKey> = { 'limits-remain': 'pdfNoticeLimits', 'already-small': 'pdfToolAlreadySmall', 'words-unsure': 'pdfWordsUnsure', 'words-left': 'pdfWordsLeft' };

/** What a finished tool has to add, with the pages it is about. */
export function pdfNotice(t: (key: TranslationKey, params?: Record<string, string | number>) => string, lang: 'ar' | 'en', notice: PdfNotice, pages: readonly number[] = []): string {
  return t(NOTICES[notice], { pages: pageRanges(pages, lang) });
}
