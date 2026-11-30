import { translations, type TranslationKey } from '../translations';

/** A word of the interface for a component that is drawn outside the workspace's context. */
export function uiText(key: TranslationKey): string {
  return translations[typeof document !== 'undefined' && document.documentElement?.lang === 'en' ? 'en' : 'ar'][key];
}
