/**
 * Pluralization helper built on Intl.PluralRules without external dependencies.
 * Supports all six Arabic plural categories (zero, one, two, few, many, other)
 * as well as English (one, other, plus optional zero).
 */
export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

export interface ArabicCountForms {
  zero: string;
  one: string;
  two: string;
  few: string;
  many: string;
  other: string;
}

export interface EnglishCountForms {
  zero?: string;
  one: string;
  other: string;
}

const rulesCache = new Map<string, Intl.PluralRules>();

function getPluralRules(locale: 'ar' | 'en'): Intl.PluralRules {
  let rules = rulesCache.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    rulesCache.set(locale, rules);
  }
  return rules;
}

/**
 * Selects the grammatical category for `count` in `locale` ('ar' or 'en').
 * Note: Intl.PluralRules('ar').select(0) returns 'zero', 1 -> 'one', 2 -> 'two',
 * 3..10 (mod 100) -> 'few', 11..99 (mod 100) -> 'many', 100/101/102... -> 'other'.
 */
export function selectPluralCategory(count: number, locale: 'ar' | 'en'): PluralCategory {
  if (!Number.isFinite(count)) return 'other';
  if (count === 0) return 'zero';
  return getPluralRules(locale).select(count) as PluralCategory;
}

/**
 * Formats a count using the 6 Arabic plural forms or 2/3 English plural forms.
 * Replaces `{count}` in the selected template with the formatted number.
 */
export function formatCountText(
  count: number,
  locale: 'ar' | 'en',
  forms: { ar: ArabicCountForms; en: EnglishCountForms },
  options?: { localizeDigits?: boolean }
): string {
  const safeCount = Number.isFinite(count) ? count : 0;
  const category = selectPluralCategory(safeCount, locale);
  const formattedNumber = options?.localizeDigits
    ? new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-US').format(safeCount)
    : String(safeCount);

  if (locale === 'ar') {
    const template = forms.ar[category] ?? forms.ar.other;
    return template.replace(/\{count\}/g, formattedNumber);
  }
  const enForms = forms.en;
  const template =
    category === 'zero' && enForms.zero !== undefined
      ? enForms.zero
      : category === 'one'
        ? enForms.one
        : enForms.other;
  return template.replace(/\{count\}/g, formattedNumber);
}
