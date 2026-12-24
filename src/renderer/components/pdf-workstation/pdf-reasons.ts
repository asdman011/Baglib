import type { TranslationKey } from '../../translations';

/** Why a PDF tool could not do its work, in words that say what to do next. */
export const PDF_REASONS: Record<string, TranslationKey> = {
  'no-output': 'pdfPipelineNoOutput', 'engine-missing': 'pdfEngineComponentMissing', 'no-tables': 'pdfNoTablesFound', 'no-bookmarks': 'pdfNoBookmarksFound',
  'no-pictures': 'pdfNoPicturesFound', 'no-text': 'pdfNoTextFound', 'words-not-found': 'pdfWordsNotFound', 'no-title': 'pdfNoTitleFound', 'redaction-unverified': 'pdfAutoRedactUnverified',
  'certificate-invalid': 'pdfPrivateKeyFormat', 'certificate-password': 'pdfCertificatePasswordWrong', 'password-characters': 'pdfPasswordCharacters', unsupported: 'pdfOneScriptOnly',
  'owner-password-required': 'pdfPermissionsPasswordRequired', 'permission-denied': 'pdfPermissionsPasswordRequired', encrypted: 'pdfFileLocked', 'invalid-request': 'pdfToolNeedsInput', 'document-too-large': 'pdfDocumentTooLarge',
};
