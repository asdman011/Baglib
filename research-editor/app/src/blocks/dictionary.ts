const dictionaries = {
  ar: { ayah: 'آية قرآنية', hadith: 'حديث نبوي', verse: 'أبيات شعرية', 'book-quote': 'اقتباس كتاب', dictionary: 'المعجم', people: 'الأعلام والرواة', wikipedia: 'ويكيبيديا', scholar: 'عالم', narrator: 'راوٍ', wikiAr: 'العربية', wikiEn: 'English', offline: 'لا يوجد اتصال بالإنترنت', noDictionaries: 'لا توجد معاجم مثبَّتة بعد. افتح «المعجم» من أعلى النافذة لاستيراد حزمة المعاجم.', search: 'ابحث في مصادر مكتبتك', loading: 'جارٍ البحث…', empty: 'لا توجد نتائج', error: 'تعذر البحث', close: 'إغلاق', insert: 'إدراج', open: 'فتح المصدر', group: 'مصادر BagLib', placeholder: 'اكتب «/» لعرض الأوامر', heading: 'عنوان', toText: 'ضعه داخل النص' },
  en: { ayah: 'Quran ayah', hadith: 'Hadith', verse: 'Poetry passage', 'book-quote': 'Book quote', dictionary: 'Dictionary', people: 'People', wikipedia: 'Wikipedia', scholar: 'Scholar', narrator: 'Narrator', wikiAr: 'Arabic', wikiEn: 'English', offline: 'No internet connection', noDictionaries: 'No dictionaries are installed yet. Open Dictionary at the top of the window to import the pack.', search: 'Search your library sources', loading: 'Searching…', empty: 'No results', error: 'Search failed', close: 'Close', insert: 'Insert', open: 'Open source', group: 'BagLib sources', placeholder: "Type '/' for commands", heading: 'Heading', toText: 'Put it in the text' },
};
export const sourceLabels = () => dictionaries[document.documentElement.lang === 'ar' ? 'ar' : 'en'];
export const sourceAliases = {
  ayah: ['ayah', 'quran', 'آية', 'اية', 'قرآن', 'قران'],
  hadith: ['hadith', 'sunnah', 'حديث', 'سنة', 'سنه'],
  verse: ['poetry', 'verse', 'poem', 'شعر', 'أبيات', 'ابيات', 'قصيدة'],
  'book-quote': ['book', 'quote', 'library', 'كتاب', 'اقتباس', 'مكتبة'],
  dictionary: ['dictionary', 'dict', 'معجم', 'قاموس', 'المعجم', 'القاموس'],
  people: ['people', 'person', 'scholars', 'scholar', 'narrators', 'narrator', 'علماء', 'عالم', 'رواة', 'راوي', 'رجال', 'أعلام', 'اعلام'],
  wikipedia: ['wikipedia', 'wiki', 'ويكيبيديا', 'ويكي'],
};
