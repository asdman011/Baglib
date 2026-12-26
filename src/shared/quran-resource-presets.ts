import type { QuranReaderKind } from './types/quran';

export const readerPresets: { id: string; aliases?: string[]; title: string; kind: QuranReaderKind; filename: string; relative: string; profile: 'hafs' | 'warsh'; language?: 'ar'; importOnly?: boolean }[] = [
  { id: 'mutashabihat/73', title: 'Mutashabihat ul Quran', kind: 'mutashabihat', filename: 'Mutashabihat ul Quran.json.bz2', relative: 'Mutashabihat ul Quran', profile: 'hafs' },
  { id: 'quran-script/47', title: 'V4 Glyphs (With Tajweed)', kind: 'glyph-script', filename: 'qpc-v4.db.zip', relative: '1-Quran Script, Font & Mushaf Layouts/Hafs/Script', profile: 'hafs' },
  { id: 'mushaf-layout/19', title: 'KFGQPC V4 layout (1441H print)', kind: 'glyph-layout', filename: 'qpc-v4-tajweed-15-lines.db.zip', relative: '1-Quran Script, Font & Mushaf Layouts/Hafs/Layout', profile: 'hafs' },
  { id: 'font/240', title: 'QPC V4 Tajweed Font', kind: 'font', filename: 'woff2.zip', relative: '1-Quran Script, Font & Mushaf Layouts/Hafs/Font', profile: 'hafs' },
  { id: 'font/qpc-warsh-font', title: 'QPC Warsh font', kind: 'font', filename: 'uthmanic-warsh-v21.woff2.zip', relative: '1-Quran Script, Font & Mushaf Layouts/Warsh/Font', profile: 'warsh' },
  { id: 'morphology/quran-word-roots', title: 'Word root', kind: 'word-root', filename: 'word-root.db.zip', relative: 'Quranic Grammar and Morphology', profile: 'hafs' },
  { id: 'morphology/75', title: 'Word lemma', kind: 'word-lemma', filename: 'word-lemma.db.zip', relative: 'Quranic Grammar and Morphology', profile: 'hafs' },
  { id: 'morphology/77', title: 'Word stem', kind: 'word-stem', filename: 'word-stem.db.zip', relative: 'Quranic Grammar and Morphology', profile: 'hafs' },
  { id: 'quran-script/312', title: 'KFGQPC Hafs script', kind: 'script', filename: 'qpc-hafs-word-by-word.db.zip', relative: '1-Quran Script, Font & Mushaf Layouts/Hafs/Script', profile: 'hafs' },
  { id: 'quran-script/qpc-warsh-script-wbw', title: 'QPC Warsh script', kind: 'script', filename: 'qpc-warsh-script-wbw.db.zip', relative: '1-Quran Script, Font & Mushaf Layouts/Warsh/Script', profile: 'warsh' },
  { id: 'translation/193', title: 'Saheeh International', kind: 'translation', filename: 'en-sahih-international-inline-footnotes.db.zip', relative: '4-Translation & Transliteration/Translation', profile: 'hafs' },
  { id: 'tafsir/22', title: 'تفسير ابن كثير', kind: 'tafsir', filename: 'ar-tafsir-ibn-kathir.db.zip', relative: '2-Tafsir', profile: 'hafs' },
  // Uncommon words, ayah by ayah (King Fahd Complex); the reader parts it into words (quran-gharib.ts).
  { id: 'tafsir/519', title: 'الميسر في غريب القرآن الكريم', kind: 'tafsir', filename: 'al-muyassar-fi-al-gharib.db.zip', relative: '2-Tafsir', profile: 'hafs' },
  { id: 'translation/92', title: 'English word translation', kind: 'word-translation', filename: 'english-wbw-translation.db.zip', relative: '4-Translation & Transliteration/Translation', profile: 'hafs' },
  { id: 'transliteration/71', title: 'English word transliteration', kind: 'word-transliteration', filename: 'english-wbw-transliteration.db.zip', relative: '4-Translation & Transliteration/Transliteration', profile: 'hafs' },
  { id: 'quran-metadata/70', title: 'Quran surah metadata', kind: 'surahs', filename: 'quran-metadata-surah-name.sqlite.zip', relative: '5-Quran metadata', profile: 'hafs' },
  { id: 'mushaf-layout/569', title: 'Ligature-based SVG Mushaf', kind: 'mushaf-layout', filename: 'ligature-basd-svg.zip', relative: '1-Quran Script, Font & Mushaf Layouts/Hafs/Layout', profile: 'hafs' },
  { id: 'recitation/957', title: 'محمود خليل الحصري (مرتل)', kind: 'recitation', filename: 'ayah-recitation-mahmoud-khalil-al-husary-murattal-hafs-957 (with segments).db.zip', relative: '3-Recitations and segments data', profile: 'hafs' },
  { id: 'recitation/959', title: 'محمد صديق المنشاوي (مرتل)', kind: 'recitation', filename: 'ayah-recitation-muhammad-siddiq-al-minshawi-murattal-hafs-959.db.zip', relative: '3-Recitations and segments data', profile: 'hafs' },
  { id: 'surah-info/3', aliases: ['surah-info/en'], title: 'Surah Information (English)', kind: 'surah-info', filename: 'surah-info-en.db.zip', relative: 'Surah information', profile: 'hafs' },
  { id: 'ayah-theme/62', aliases: ['ayah-theme/default'], title: 'Ayah Themes', kind: 'ayah-theme', filename: 'ayah-themes.db.zip', relative: 'Ayah theme', profile: 'hafs' },
  { id: 'ayah-topics/45', aliases: ['ayah-topics/default'], title: 'Quran Topics & Concepts', kind: 'ayah-topics', filename: 'topics.db.zip', relative: 'Topics and concepts in the Quran', profile: 'hafs' },
  { id: 'similar-ayah/74', aliases: ['similar-ayah/matching', 'similar-ayah/default'], title: 'Similar Ayah (Mutashabihat)', kind: 'similar-ayah', filename: 'matching-ayah.db.zip', relative: 'Similiar ayahs', profile: 'hafs' },
  { id: 'tafsir/251', title: 'المختصر في تفسير القرآن الكريم', kind: 'tafsir', filename: 'arabic-mukhtasar-tafsir-sqlite.zip', relative: '../../../.baglib-data/qul-phase1', profile: 'hafs' },
  { id: 'transliteration/en-transliteration-rtf-markup', title: 'English Transliteration (RTF markup)', kind: 'ayah-transliteration', filename: 'en-transliteration-rtf.db.zip', relative: '4-Translation & Transliteration/Transliteration', profile: 'hafs' },
  { id: 'quran-metadata/68', title: 'Juz', kind: 'juz', filename: 'quran-metadata-juz.sqlite.zip', relative: '5-Quran metadata', profile: 'hafs' },
  { id: 'quran-metadata/67', title: 'Hizb', kind: 'hizb', filename: 'quran-metadata-hizb.sqlite.zip', relative: '5-Quran metadata', profile: 'hafs' },
  { id: 'quran-metadata/63', title: 'Rub', kind: 'rub', filename: 'quran-metadata-rub.sqlite.zip', relative: '5-Quran metadata', profile: 'hafs' },
  { id: 'quran-metadata/65', title: 'Ruku', kind: 'ruku', filename: 'quran-metadata-ruku.sqlite.zip', relative: '5-Quran metadata', profile: 'hafs' },
  { id: 'quran-metadata/66', title: 'Manzil', kind: 'manzil', filename: 'quran-metadata-manzil.sqlite.zip', relative: '5-Quran metadata', profile: 'hafs' },
  { id: 'quran-metadata/64', title: 'Sajda', kind: 'sajda', filename: 'quran-metadata-sajda.sqlite.zip', relative: '5-Quran metadata', profile: 'hafs' },
  // Baglib-derived Arabic copies of QUL metadata. QUL does not publish them, so they can only be imported.
  { id: 'surah-info/ar-baglib', title: 'معلومات السور (نسخة عربية مشتقة)', kind: 'surah-info', filename: 'surah-info-ar.db', relative: 'Arabic metadata - Baglib', profile: 'hafs', language: 'ar', importOnly: true },
  // The ayah themes have no Arabic copy until a scholar has read one (KEY-834); see RETIRED_RESOURCES.
  { id: 'ayah-topics/ar-baglib', title: 'موضوعات القرآن ومفاهيمه (نسخة عربية مشتقة)', kind: 'ayah-topics', filename: 'topics-ar.db', relative: 'Arabic metadata - Baglib', profile: 'hafs', language: 'ar', importOnly: true },
];

/** What BagLib supplied once and no longer does: an installed copy is taken away at the next start. */
export const RETIRED_RESOURCES = ['ayah-theme/ar-baglib'] as const;
