/**
 * One name per language, written in that language (2026-12-04, user request): "English", "العربية", "Français"…
 * Codes and other spellings that metadata, filenames, online catalogues or the user may give (AR, ara, Arabic,
 * عربي, EN, ENG, en-US, الإنجليزية…) all become that name, so the library groups each language once.
 */
const NATIVE: Record<string, { name: string; aliases: readonly string[] }> = {
  ar: { name: 'العربية', aliases: ['ara', 'arb', 'arabic', 'arabe', 'arabisch', 'عربي', 'عربية', 'العربيه', 'اللغة العربية', 'al arabiya', 'al-arabiya', 'arabiya'] },
  en: { name: 'English', aliases: ['eng', 'english', 'anglais', 'englisch', 'الإنجليزية', 'الانجليزية', 'الإنكليزية', 'الانكليزية', 'إنجليزي', 'انجليزي', 'إنجليزية', 'انجليزية', 'اللغة الإنجليزية'] },
  fr: { name: 'Français', aliases: ['fra', 'fre', 'french', 'francais', 'français', 'الفرنسية', 'فرنسي', 'فرنسية'] },
  fa: { name: 'فارسی', aliases: ['fas', 'per', 'farsi', 'persian', 'فارسي', 'الفارسية', 'فارسية'] },
  tr: { name: 'Türkçe', aliases: ['tur', 'turkish', 'turkce', 'türkçe', 'التركية', 'تركي', 'تركية'] },
  de: { name: 'Deutsch', aliases: ['deu', 'ger', 'german', 'deutsch', 'الألمانية', 'الالمانية', 'ألماني', 'الماني'] },
  es: { name: 'Español', aliases: ['spa', 'spanish', 'espanol', 'español', 'castellano', 'الإسبانية', 'الاسبانية', 'إسباني', 'اسباني'] },
  ru: { name: 'Русский', aliases: ['rus', 'russian', 'русский', 'الروسية', 'روسي'] },
  ur: { name: 'اردو', aliases: ['urd', 'urdu', 'الأردية', 'الاردية', 'أردو', 'اردية'] },
  it: { name: 'Italiano', aliases: ['ita', 'italian', 'italiano', 'الإيطالية', 'الايطالية', 'إيطالي', 'ايطالي'] },
};

/** The languages offered by name in a list. */
export const LANGUAGE_CODES: readonly string[] = Object.keys(NATIVE);

/** ISO 639 codes for no language, several, or undetermined. */
const NOT_A_LANGUAGE = new Set(['und', 'mul', 'zxx', 'mis', 'root', 'xx', 'qaa']);

const key = (value: string) => value.normalize('NFC').replace(/ـ/gu, '').replace(/[ً-ْ]/gu, '').replace(/\s+/gu, ' ').trim().toLowerCase();

const LOOKUP = new Map<string, { name: string; code: string }>();
for (const [code, { name, aliases }] of Object.entries(NATIVE)) {
  for (const alias of [code, name, ...aliases]) LOOKUP.set(key(alias), { name, code });
}

/** The language's own name and its two-letter code, or undefined when the value is not a language BagLib knows. */
export function knownLanguage(raw: unknown): { name: string; code: string } | undefined {
  if (typeof raw !== 'string') return undefined;
  const value = key(raw);
  if (!value) return undefined;
  const found = LOOKUP.get(value);
  if (found) return found;
  // A locale tag such as en-US, fr_CA or ar-EG.
  const tag = /^([a-z]{2,3})(?:[-_][a-z0-9]{2,8})+$/u.exec(value);
  if (tag && LOOKUP.has(tag[1])) return LOOKUP.get(tag[1]);
  // Any other ISO 639 code: the platform knows its own name for it (日本語, Bahasa Indonesia…).
  if (/^[a-z]{2,3}$/u.test(value) && !NOT_A_LANGUAGE.has(value)) {
    try {
      const own = new Intl.DisplayNames([value], { type: 'language' }).of(value);
      if (own && key(own) !== value) return { name: own.charAt(0).toLocaleUpperCase(value) + own.slice(1), code: value };
    } catch { /* not a language code */ }
  }
  return undefined;
}

/** The name to store and show: the language's own name, or the value as given (trimmed) when it is not recognised. */
export function languageName(raw: unknown): string {
  const known = knownLanguage(raw);
  if (known) return known.name;
  return typeof raw === 'string' ? raw.normalize('NFC').replace(/\s+/gu, ' ').trim() : '';
}
