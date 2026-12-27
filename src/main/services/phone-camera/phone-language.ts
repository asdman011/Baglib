export type PhoneLanguage = 'ar' | 'en';

/** The phone's first language that BagLib speaks, from Accept-Language; English otherwise. */
export function phoneLanguage(acceptLanguage: string | undefined): PhoneLanguage {
  for (const part of (acceptLanguage ?? '').split(',')) {
    const tag = part.split(';')[0].trim().toLowerCase();
    if (tag.startsWith('ar')) return 'ar';
    if (tag.startsWith('en')) return 'en';
  }
  return 'en';
}
