import { selectPluralCategory } from '../../../shared/count-format';
import type { TranslationKey } from '../../translations';

/** "One verse", "7 verses", in the right form of the language. */
export function versesText(t: (key: TranslationKey, params?: Record<string, string | number>) => string, lang: string, count: number): string {
  const form = selectPluralCategory(count, lang === 'ar' ? 'ar' : 'en');
  return t(`bayanVerses${form === 'zero' ? 'Other' : form[0].toUpperCase() + form.slice(1)}` as TranslationKey, { count: count.toLocaleString(lang) });
}
