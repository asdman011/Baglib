import type { TranslationKey } from '../../translations';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

const UNITS_AR = ['بايت', 'ك.ب', 'م.ب', 'غ.ب', 'ت.ب'] as const;
const UNITS_EN = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** Formats a byte count using one consistent unit set across all Settings windows (SET-10). */
export function formatByteSize(bytes: number | undefined | null, lang: 'ar' | 'en'): string {
  const safe = typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  const units = lang === 'ar' ? UNITS_AR : UNITS_EN;
  let value = safe;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const decimals = unit === 0 ? 0 : unit >= 2 ? 1 : value < 100 ? 1 : 0;
  const formatted = new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
    maximumFractionDigits: decimals,
  }).format(value);
  return `${formatted} ${units[unit]}`;
}

/**
 * Turns a bilingual (`عربي / English`) or main-process storage reason into a single-language
 * message in the user's active language (SET-10).
 */
export function localizeStorageError(reason: string, lang: 'ar' | 'en', t: Translate): string {
  const trimmed = reason.trim();
  if (!trimmed) return '';

  if (/File is empty|0 bytes|الملف فارغ/iu.test(trimmed)) {
    return t('storageReasonEmpty');
  }
  if (/checksum differs|بصمة الملف/iu.test(trimmed)) {
    return t('storageReasonChecksum');
  }
  if (/mount point is unmounted|Drive or mount|غير متصل/iu.test(trimmed)) {
    const driveMatch = trimmed.match(/\(([^)]+)\)/u);
    return driveMatch?.[1]
      ? t('storageReasonUnmounted', { name: driveMatch[1] })
      : t('storageReasonUnmountedPlain');
  }
  if (/File not found at specified path|File does not exist at specified path|الملف غير موجود في المسار/iu.test(trimmed)) {
    return t('storageReasonNotFound');
  }
  if (/Cannot access file on disk|تعذر الوصول إلى الملف/iu.test(trimmed)) {
    return t('storageReasonCannotAccess');
  }
  if (/Invalid file path|المسار المحدد غير صالح/iu.test(trimmed)) {
    return t('storageReasonInvalidPath');
  }
  if (/not a supported ebook|غير صالح ككتاب رقمي/iu.test(trimmed)) {
    return t('storageReasonUnsupported');
  }
  if (/Cannot prune work against itself|كمكرر لنفسه/iu.test(trimmed)) {
    return t('storageReasonPruneSelf');
  }
  if (/Duplicate work not found|العمل المكرر/iu.test(trimmed)) {
    return t('storageReasonDuplicateNotFound');
  }
  if (/Failed updating database|Failed deleting duplicate|قاعدة البيانات/iu.test(trimmed)) {
    return t('storageReasonDbFailed');
  }

  // Fallback for any other bilingual "Arabic / English" string from main process
  const slashIndex = trimmed.indexOf(' / ');
  if (slashIndex > 0) {
    const left = trimmed.slice(0, slashIndex).trim();
    const right = trimmed.slice(slashIndex + 3).trim();
    if (/[\u0600-\u06ff]/u.test(left) && /[A-Za-z]/u.test(right)) {
      return lang === 'ar' ? left : right;
    }
    if (/[A-Za-z]/u.test(left) && /[\u0600-\u06ff]/u.test(right)) {
      return lang === 'ar' ? right : left;
    }
  }

  return trimmed;
}
