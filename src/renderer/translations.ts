import { arTranslations } from './locales/ar';
import { enTranslations } from './locales/en';
import { registerLoadedLocale } from './locales/loader';

registerLoadedLocale('ar', arTranslations);
registerLoadedLocale('en', enTranslations);

export const translations = {
  ar: arTranslations,
  en: enTranslations,
};

export type TranslationKey = keyof typeof translations.ar;
