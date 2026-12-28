import { lookupArabicCityName } from '../../shared/prayer-places';

let countries: Map<string, string> | null = null;
function countryInArabic(name: string): string {
  if (!countries) {
    countries = new Map();
    try {
      const en = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }), ar = new Intl.DisplayNames(['ar'], { type: 'region', fallback: 'none' });
      for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b), english = en.of(code), arabic = ar.of(code);
        if (english && arabic) {
          countries.set(english, arabic);
          countries.set(code, arabic);
        }
      }
    } catch { /* names stay as they came */ }
  }
  return countries.get(name) ?? name;
}

/** `City, Country` in the interface's language; a place that is not known keeps its name. */
export function placeName(label: string, lang: string): string {
  if (lang !== 'ar') return label;
  const parts = label.split(',').map(part => part.trim()).filter(Boolean);
  if (parts.length === 0) return label;
  const countryPart = parts.length > 1 ? parts.slice(1).join(', ') : undefined;
  // A village written in Arabic by the person keeps its name; the country beside it is still put into Arabic (KEY-939).
  return parts.map((part, index) => /[؀-ۿ]/u.test(part) ? part : (index === 0 ? lookupArabicCityName(part, countryPart) : undefined) ?? countryInArabic(part)).join('، ');
}
