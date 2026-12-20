import type { TranslationKey } from '../translations';

export type LocaleCode = 'ar' | 'en';
export type TranslationDictionary = Record<TranslationKey, string>;

const cache: Partial<Record<LocaleCode, TranslationDictionary>> = {};
const inflight: Partial<Record<LocaleCode, Promise<TranslationDictionary>>> = {};
const listeners = new Set<() => void>();

function syncGlobalDebug(): void {
  if (typeof window !== 'undefined') {
    (window as unknown as { __baglibLoadedLocales?: LocaleCode[] }).__baglibLoadedLocales = getLoadedLocaleCodes();
  }
}

export function registerLoadedLocale(lang: LocaleCode, dict: TranslationDictionary): void {
  const alreadyLoaded = Boolean(cache[lang]);
  cache[lang] = dict;
  syncGlobalDebug();
  if (!alreadyLoaded) {
    for (const listener of listeners) listener();
  }
}

export function detectInitialLocale(): LocaleCode {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage?.getItem('baglib-lang');
      if (saved === 'en' || saved === 'ar') return saved;
    } catch { /* ignore storage errors */ }
  }
  return 'ar';
}

export function getLoadedLocale(lang: LocaleCode): TranslationDictionary | undefined {
  return cache[lang];
}

export function isLocaleLoaded(lang: LocaleCode): boolean {
  return Boolean(cache[lang]);
}

export function getLoadedLocaleCodes(): LocaleCode[] {
  const out: LocaleCode[] = [];
  if (cache.ar) out.push('ar');
  if (cache.en) out.push('en');
  return out;
}

export function loadLocale(lang: LocaleCode): Promise<TranslationDictionary> {
  if (cache[lang]) {
    syncGlobalDebug();
    return Promise.resolve(cache[lang]!);
  }
  if (inflight[lang]) return inflight[lang]!;
  const pending = (
    lang === 'ar'
      ? import('./ar').then((m) => m.arTranslations as TranslationDictionary)
      : import('./en').then((m) => m.enTranslations as TranslationDictionary)
  ).then((dict) => {
    cache[lang] = dict;
    delete inflight[lang];
    syncGlobalDebug();
    for (const listener of listeners) listener();
    return dict;
  });
  inflight[lang] = pending;
  return pending;
}

export function subscribeLocaleLoaded(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function translateLoaded(
  lang: LocaleCode,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const dict = cache[lang] ?? cache[lang === 'ar' ? 'en' : 'ar'];
  let text = dict?.[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}

const makeLocaleProxy = (lang: LocaleCode): TranslationDictionary =>
  new Proxy({} as TranslationDictionary, {
    get(_target, prop) {
      if (typeof prop !== 'string') return undefined;
      return translateLoaded(lang, prop as TranslationKey);
    },
  });

/**
 * Lazy proxy view of the active loaded locale dictionaries.
 * Never statically imports `locales/ar.ts` or `locales/en.ts`, so each window only loads
 * its active language chunk until the user switches languages.
 */
export const loadedTranslations: { ar: TranslationDictionary; en: TranslationDictionary } = {
  ar: makeLocaleProxy('ar'),
  en: makeLocaleProxy('en'),
};

