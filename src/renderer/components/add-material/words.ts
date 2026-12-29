import type { TranslationKey } from '../../translations';
import type { BookItem } from '../../../shared/types/work';
import { materialForm } from '../../../shared/material-form';

type T = (key: TranslationKey, params?: Record<string, string | number>) => string;
/** "3 books", with the form that the number asks for in Arabic. */
export function counted(t: T, lang: string, what: 'Books' | 'Items' | 'Videos' | 'Pages', count: number): string {
  return t(`add${what}_${new Intl.PluralRules(lang).select(count)}` as TranslationKey, { count: numberWord(lang, count) });
}
/** What a series holds, by its own name: "200 videos", "7 books", or "4 items" when it is mixed. */
export function countedItems(t: T, lang: string, items: readonly BookItem[]): string {
  const forms = new Set(items.map(materialForm));
  const all = (...some: string[]) => forms.size > 0 && [...forms].every(form => some.includes(form));
  return counted(t, lang, all('video') ? 'Videos' : all('book', 'paper') ? 'Books' : 'Items', items.length);
}
export const numberWord = (lang: string, value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');

/** What went wrong with a page or a file of the web, in words. */
export function webFaultKey(error: unknown): TranslationKey {
  const said = String(error);
  return said.includes('web-refused') ? 'addWebRefused' : said.includes('web-empty') ? 'addWebEmpty' : said.includes('web-save-failed') ? 'addWebSaveFailed' : said.includes('web-not-a-file') ? 'addWebNotFile'
    : said.includes('No handler registered') || said.includes('is not a function') || said.includes('of undefined') ? 'addNeedsRestart' : 'addWebUnreachable';
}
