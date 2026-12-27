import type { TranslationKey } from '../../translations';

type T = (key: TranslationKey, params?: Record<string, string | number>) => string;
/** "3 books", with the form that the number asks for in Arabic. */
export function counted(t: T, lang: string, what: 'Books' | 'Items' | 'Videos' | 'Pages', count: number): string {
  return t(`add${what}_${new Intl.PluralRules(lang).select(count)}` as TranslationKey, { count: numberWord(lang, count) });
}
export const numberWord = (lang: string, value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');

/** What went wrong with a page or a file of the web, in words. */
export function webFaultKey(error: unknown): TranslationKey {
  const said = String(error);
  return said.includes('web-refused') ? 'addWebRefused' : said.includes('web-empty') ? 'addWebEmpty' : said.includes('web-not-a-file') ? 'addWebNotFile'
    : said.includes('No handler registered') || said.includes('is not a function') || said.includes('of undefined') ? 'addNeedsRestart' : 'addWebUnreachable';
}
