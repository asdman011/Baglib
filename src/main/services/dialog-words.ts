import { translations, type TranslationKey } from '../../renderer/translations';

/** A word of a native file picker, in the language of the page that opened it. */
export async function pageWord(event: { sender?: { executeJavaScript?: (code: string) => Promise<unknown> } } | null | undefined, key: TranslationKey): Promise<string> {
  let lang: unknown = 'ar';
  try { lang = await event?.sender?.executeJavaScript?.('document.documentElement.lang'); } catch { /* the page is closing */ }
  return translations[lang === 'en' ? 'en' : 'ar'][key];
}
