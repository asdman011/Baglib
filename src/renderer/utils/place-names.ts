/** Places of the prayer times: their services name them in English. */
const CITIES: Record<string, string> = {
  Makkah: 'مكة المكرمة', Mecca: 'مكة المكرمة', Medina: 'المدينة المنورة', Madinah: 'المدينة المنورة', Riyadh: 'الرياض', Jeddah: 'جدة', Dammam: 'الدمام',
  Cairo: 'القاهرة', Giza: 'الجيزة', Alexandria: 'الإسكندرية', Mansoura: 'المنصورة', Tanta: 'طنطا', Asyut: 'أسيوط', Aswan: 'أسوان', Luxor: 'الأقصر', Ismailia: 'الإسماعيلية', Suez: 'السويس', 'Port Said': 'بورسعيد', Zagazig: 'الزقازيق', Damietta: 'دمياط', Minya: 'المنيا', Sohag: 'سوهاج',
  Amman: 'عمّان', Baghdad: 'بغداد', Basra: 'البصرة', Mosul: 'الموصل', Damascus: 'دمشق', Aleppo: 'حلب', Beirut: 'بيروت', Jerusalem: 'القدس', Gaza: 'غزة', 'Kuwait City': 'مدينة الكويت', Doha: 'الدوحة', Manama: 'المنامة', Dubai: 'دبي', 'Abu Dhabi': 'أبوظبي', Sharjah: 'الشارقة', Muscat: 'مسقط', Sanaa: 'صنعاء', "Sana'a": 'صنعاء', Aden: 'عدن',
  Tunis: 'تونس', Algiers: 'الجزائر', Oran: 'وهران', Rabat: 'الرباط', Casablanca: 'الدار البيضاء', Fes: 'فاس', Marrakesh: 'مراكش', Tripoli: 'طرابلس', Benghazi: 'بنغازي', Khartoum: 'الخرطوم', Nouakchott: 'نواكشوط', Mogadishu: 'مقديشو', Istanbul: 'إسطنبول', Ankara: 'أنقرة', London: 'لندن', Paris: 'باريس', Berlin: 'برلين',
};

let countries: Map<string, string> | null = null;
function countryInArabic(name: string): string {
  if (!countries) {
    countries = new Map();
    try {
      const en = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }), ar = new Intl.DisplayNames(['ar'], { type: 'region', fallback: 'none' });
      for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b), english = en.of(code), arabic = ar.of(code);
        if (english && arabic) countries.set(english, arabic);
      }
    } catch { /* names stay as they came */ }
  }
  return countries.get(name) ?? name;
}

/** `City, Country` in the interface's language; a place that is not known keeps its name. */
export function placeName(label: string, lang: string): string {
  if (lang !== 'ar' || /[؀-ۿ]/u.test(label)) return label;
  const parts = label.split(',').map(part => part.trim()).filter(Boolean);
  return parts.map((part, index) => (index === 0 ? CITIES[part] : undefined) ?? countryInArabic(part)).join('، ');
}
