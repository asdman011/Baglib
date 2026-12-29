import { quranResourceName } from '../../../shared/quran-resource-names';

type ChoiceResource = { id?: string; resourceId?: string; title?: string | null; kind?: string };

/**
 * QRN-20: plain, reader-friendly names for the options in "What the page uses" and the player.
 * Changes only what is shown to the reader; never changes stored ids or Quran text.
 */
const FRIENDLY: Record<string, { en: string; ar: string }> = {
  // Mushaf layouts
  'mushaf-layout/569': { en: 'Madinah Mushaf', ar: 'مصحف المدينة' },
  'mushaf-layout/19': { en: 'Madinah Mushaf (Tajweed)', ar: 'مصحف المدينة (بالتجويد)' },
  'mushaf-layout/10': { en: 'Madinah Mushaf (1421)', ar: 'مصحف المدينة (1421هـ)' },
  'mushaf-layout/15': { en: 'Madinah Mushaf (1405)', ar: 'مصحف المدينة (1405هـ)' },
  'mushaf-layout/21': { en: 'Madinah Mushaf (DigitalKhatt)', ar: 'مصحف المدينة (ديجيتال خط)' },
  'mushaf-layout/570': { en: 'Qatar Mushaf', ar: 'مصحف قطر' },
  'mushaf-layout/11': { en: 'IndoPak (16 lines)', ar: 'الهندي الباكستاني (16 سطرًا)' },
  'mushaf-layout/12': { en: 'IndoPak (15 lines)', ar: 'الهندي الباكستاني (15 سطرًا)' },
  'mushaf-layout/236': { en: 'IndoPak (13 lines)', ar: 'الهندي الباكستاني (13 سطرًا)' },
  'mushaf-layout/313': { en: 'IndoPak (13 lines)', ar: 'الهندي الباكستاني (13 سطرًا)' },
  'mushaf-layout/571': { en: 'IndoPak (9 lines)', ar: 'الهندي الباكستاني (9 أسطر)' },
  'mushaf-layout/8': { en: 'Nastaleeq (15 lines)', ar: 'نستعليق (15 سطرًا)' },

  // Reciters
  'recitation/957': { en: 'Al-Husary', ar: 'الحصري' },
  'recitation/110': { en: 'Al-Husary', ar: 'الحصري' },
  'recitation/111': { en: 'Al-Husary', ar: 'الحصري' },
  'recitation/112': { en: 'Al-Husary', ar: 'الحصري' },
  'recitation/316': { en: 'Al-Husary', ar: 'الحصري' },
  'recitation/368': { en: 'Al-Husary', ar: 'الحصري' },
  'recitation/334': { en: 'Al-Husary (Teacher)', ar: 'الحصري (المعلّم)' },
  'recitation/381': { en: 'Al-Husary (Teacher)', ar: 'الحصري (المعلّم)' },
  'recitation/567': { en: 'Al-Husary (Mujawwad)', ar: 'الحصري (مجوّد)' },
  'recitation/959': { en: 'Al-Minshawi', ar: 'المنشاوي' },
  'recitation/108': { en: 'Al-Minshawi', ar: 'المنشاوي' },
  'recitation/395': { en: 'Al-Minshawi', ar: 'المنشاوي' },
  'recitation/396': { en: 'Al-Minshawi', ar: 'المنشاوي' },
  'recitation/314': { en: 'Al-Minshawi (Children)', ar: 'المنشاوي (مع الأطفال)' },
  'recitation/118': { en: 'Al-Afasy', ar: 'العفاسي' },
  'recitation/mishari-al-afasy-murattal-recitation': { en: 'Al-Afasy', ar: 'العفاسي' },
  'recitation/102': { en: 'As-Sudais', ar: 'السديس' },
  'recitation/116': { en: 'As-Sudais', ar: 'السديس' },
  'recitation/407': { en: 'As-Sudais', ar: 'السديس' },
  'recitation/107': { en: 'Ash-Shuraim', ar: 'الشريم' },
  'recitation/317': { en: 'Ash-Shuraim', ar: 'الشريم' },
  'recitation/113': { en: 'Al-Muaiqly', ar: 'المعيقلي' },
  'recitation/405': { en: 'Al-Muaiqly', ar: 'المعيقلي' },
  'recitation/562': { en: 'Al-Muaiqly', ar: 'المعيقلي' },
  'recitation/114': { en: 'Abdul Basit', ar: 'عبد الباسط' },
  'recitation/115': { en: 'Abdul Basit', ar: 'عبد الباسط' },
  'recitation/408': { en: 'Abdul Basit', ar: 'عبد الباسط' },
  'recitation/abdul-basit-mujawwad-recitation': { en: 'Abdul Basit (Mujawwad)', ar: 'عبد الباسط (مجوّد)' },
  'recitation/119': { en: 'Al-Ghamdi', ar: 'الغامدي' },
  'recitation/335': { en: 'Al-Ghamdi', ar: 'الغامدي' },
  'recitation/103': { en: 'Ad-Dosari', ar: 'الدوسري' },
  'recitation/351': { en: 'Ad-Dosari', ar: 'الدوسري' },
  'recitation/422': { en: 'Ad-Dosari', ar: 'الدوسري' },
  'recitation/117': { en: 'Ash-Shatri', ar: 'الشاطري' },
  'recitation/315': { en: 'Ash-Shatri', ar: 'الشاطري' },
  'recitation/418': { en: 'Al-Hudhaify', ar: 'الحذيفي' },
  'recitation/383': { en: 'Muhammad Ayyub', ar: 'محمد أيوب' },
  'recitation/471': { en: 'Ahmad An-Nufais', ar: 'أحمد النفيس' },
  'recitation/ahmad-alnufais-gapless': { en: 'Ahmad An-Nufais', ar: 'أحمد النفيس' },

  // Word meanings
  'translation/92': { en: 'English', ar: 'الإنجليزية' },
  'translation/564': { en: 'English (coloured)', ar: 'الإنجليزية (ملوّنة)' },
  'translation/91': { en: 'Persian', ar: 'الفارسية' },
  'translation/93': { en: 'Urdu', ar: 'الأردية' },
  'translation/94': { en: 'Bengali', ar: 'البنغالية' },
  'translation/95': { en: 'French', ar: 'الفرنسية' },
  'translation/96': { en: 'Indonesian', ar: 'الإندونيسية' },
  'translation/97': { en: 'Russian', ar: 'الروسية' },
  'translation/98': { en: 'Tamil', ar: 'التاميلية' },
  'translation/99': { en: 'Turkish', ar: 'التركية' },
  'translation/100': { en: 'Ingush', ar: 'الإنغوشية' },
  'translation/44': { en: 'Hindi', ar: 'الهندية' },
  'translation/472': { en: 'German', ar: 'الألمانية' },
  'tafsir/519': { en: 'Al-Muyassar (Gharib)', ar: 'الميسر في الغريب' },
  'tafsir/250': { en: 'As-Siraj (Gharib)', ar: 'السراج في الغريب' },

  // Transliteration
  'transliteration/71': { en: 'Shown under words', ar: 'تحت الكلمات' },
  'transliteration/72': { en: 'Under each ayah', ar: 'تحت كل آية' },
  'transliteration/en-transliteration-rtf-markup': { en: 'Under each ayah', ar: 'تحت كل آية' },
  'transliteration/478': { en: 'Under each ayah', ar: 'تحت كل آية' },
  'transliteration/469': { en: 'English (Tajweed)', ar: 'بالإنجليزية (تجويد)' },
  'transliteration/468': { en: 'Turkish', ar: 'بالتركية' },
};

function cleanFallback(title: string, kind: string | undefined, lang: 'ar' | 'en'): string {
  const trimmed = title.trim();
  if (!trimmed) return '';
  if (lang === 'en') {
    if (/ligature[\s-]*bas(?:e)?d[\s-]*svg/i.test(trimmed)) return 'Madinah Mushaf';
    if (/الحصري/.test(trimmed)) return 'Al-Husary';
    if (/المنشاوي/.test(trimmed)) return 'Al-Minshawi';
    if (/العفاسي/.test(trimmed)) return 'Al-Afasy';
    if (/السديس/.test(trimmed)) return 'As-Sudais';
    if (/الشريم/.test(trimmed)) return 'Ash-Shuraim';
    if (/المعيقلي/.test(trimmed)) return 'Al-Muaiqly';
    if (/عبد\s*الباسط/.test(trimmed)) return 'Abdul Basit';
    if (kind === 'word-translation' && /^english\b/i.test(trimmed)) return 'English';
    if (kind === 'word-transliteration' && /english|wbw/i.test(trimmed)) return 'Shown under words';
    if (kind === 'ayah-transliteration' && /english|rtf/i.test(trimmed)) return 'Under each ayah';
    return trimmed
      .replace(/\s*\(RTF markup\)/gi, '')
      .replace(/\bwbw\b/gi, '')
      .replace(/\bword[- ]by[- ]word\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (/ligature[\s-]*bas(?:e)?d[\s-]*svg/i.test(trimmed) || /مصحف مبني على الوصلات/u.test(trimmed)) return 'مصحف المدينة';
  return trimmed;
}

export function quranChoiceLabel(resource: ChoiceResource | null | undefined, lang: 'ar' | 'en'): string {
  if (!resource) return '';
  const byResourceId = resource.resourceId ? FRIENDLY[resource.resourceId] : undefined;
  if (byResourceId) return byResourceId[lang];
  const byId = resource.id ? FRIENDLY[resource.id] : undefined;
  if (byId) return byId[lang];
  const base = quranResourceName(resource, lang);
  return cleanFallback(base, resource.kind, lang);
}
