/**
 * BagLib — Offline Prayer Places Directory
 *
 * Curated offline list of world cities and towns (all Arab countries' major cities,
 * all Egyptian governorate capitals, all Saudi regional capitals, world capitals,
 * and cities with large Muslim communities) with coordinates, IANA timezones,
 * English & Arabic names, and common alternative spellings.
 *
 * Country names are resolved through `Intl.DisplayNames` in both Arabic and English.
 */

export interface PrayerPlace {
  en: string;
  ar: string;
  country: string;
  lat: number;
  lon: number;
  tz: string;
  aliases?: readonly string[];
}

type PlaceTuple = readonly [
  en: string,
  ar: string,
  country: string,
  lat: number,
  lon: number,
  tz: string,
  aliases?: readonly string[],
];

const RAW_PLACES: readonly PlaceTuple[] = [
  // =========================================================================
  // EGYPT (all 27 governorate capitals + major cities)
  // =========================================================================
  ['Cairo', 'القاهرة', 'EG', 30.0444, 31.2357, 'Africa/Cairo', ['Al-Qahirah', 'Le Caire']],
  ['Giza', 'الجيزة', 'EG', 30.0131, 31.2089, 'Africa/Cairo', ['Al-Jizah']],
  ['Alexandria', 'الإسكندرية', 'EG', 31.2001, 29.9187, 'Africa/Cairo', ['Alexandrie', 'Al-Iskandariyyah', 'اسكندرية']],
  ['Banha', 'بنها', 'EG', 30.4660, 31.1848, 'Africa/Cairo'],
  ['Damanhur', 'دمنهور', 'EG', 31.0341, 30.4682, 'Africa/Cairo', ['Damanhour']],
  ['Marsa Matruh', 'مرسى مطروح', 'EG', 31.3543, 27.2373, 'Africa/Cairo', ['Mersa Matruh', 'Matrouh', 'مطروح']],
  ['Kafr El-Sheikh', 'كفر الشيخ', 'EG', 31.1107, 30.9388, 'Africa/Cairo', ['Kafr ash-Shaykh']],
  ['Tanta', 'طنطا', 'EG', 30.7865, 31.0004, 'Africa/Cairo'],
  ['Shibin El Kom', 'شبين الكوم', 'EG', 30.5526, 31.0101, 'Africa/Cairo', ['Shebin El Kom']],
  ['Mansoura', 'المنصورة', 'EG', 31.0409, 31.3785, 'Africa/Cairo', ['Al-Mansurah', 'El Mansoura']],
  ['Damietta', 'دمياط', 'EG', 31.4175, 31.8144, 'Africa/Cairo', ['Dumyat']],
  ['Zagazig', 'الزقازيق', 'EG', 30.5877, 31.5020, 'Africa/Cairo', ['Az-Zaqaziq']],
  ['Port Said', 'بورسعيد', 'EG', 31.2653, 32.3019, 'Africa/Cairo', ['Bur Said']],
  ['Ismailia', 'الإسماعيلية', 'EG', 30.5965, 32.2715, 'Africa/Cairo', ['Al-Ismailiyyah']],
  ['Suez', 'السويس', 'EG', 29.9668, 32.5498, 'Africa/Cairo', ['As-Suways']],
  ['Arish', 'العريش', 'EG', 31.1321, 33.8033, 'Africa/Cairo', ['El Arish', 'Al-Arish']],
  ['El Tor', 'الطور', 'EG', 28.2417, 33.6222, 'Africa/Cairo', ['At-Tur', 'Tor Sinai']],
  ['Faiyum', 'الفيوم', 'EG', 29.3084, 30.8428, 'Africa/Cairo', ['Fayoum', 'El Faiyum']],
  ['Beni Suef', 'بني سويف', 'EG', 29.0661, 31.0994, 'Africa/Cairo', ['Bani Suwayf']],
  ['Minya', 'المنيا', 'EG', 28.1099, 30.7503, 'Africa/Cairo', ['El Minya', 'Al-Minya']],
  ['Asyut', 'أسيوط', 'EG', 27.1809, 31.1837, 'Africa/Cairo', ['Assiut']],
  ['Sohag', 'سوهاج', 'EG', 26.5569, 31.6948, 'Africa/Cairo', ['Suhaj']],
  ['Qena', 'قنا', 'EG', 26.1551, 32.7160, 'Africa/Cairo', ['Qina']],
  ['Luxor', 'الأقصر', 'EG', 25.6872, 32.6396, 'Africa/Cairo', ['Al-Uqsur']],
  ['Aswan', 'أسوان', 'EG', 24.0889, 32.8998, 'Africa/Cairo', ['Assouan']],
  ['Hurghada', 'الغردقة', 'EG', 27.2579, 33.8116, 'Africa/Cairo', ['Al-Ghardaqah']],
  ['Kharga', 'الخارجة', 'EG', 25.4514, 30.5464, 'Africa/Cairo', ['El Kharga', 'New Valley']],
  ['Sharm El Sheikh', 'شرم الشيخ', 'EG', 27.9158, 34.3300, 'Africa/Cairo'],
  ['El-Mahalla El-Kubra', 'المحلة الكبرى', 'EG', 30.9706, 31.1669, 'Africa/Cairo', ['Mahalla', 'المحلة']],
  ['10th of Ramadan', 'العاشر من رمضان', 'EG', 30.2994, 31.7410, 'Africa/Cairo', ['Tenth of Ramadan']],
  ['6th of October', 'السادس من أكتوبر', 'EG', 29.9285, 30.9188, 'Africa/Cairo', ['Sixth of October', 'أكتوبر']],

  // =========================================================================
  // SAUDI ARABIA (all 13 region capitals + major cities)
  // =========================================================================
  ['Makkah', 'مكة المكرمة', 'SA', 21.4225, 39.8262, 'Asia/Riyadh', ['Mecca', 'Mekka', 'Makkah al-Mukarramah', 'مكة']],
  ['Medina', 'المدينة المنورة', 'SA', 24.4672, 39.6111, 'Asia/Riyadh', ['Madinah', 'Al-Madinah', 'Medine', 'المدينة']],
  ['Riyadh', 'الرياض', 'SA', 24.7136, 46.6753, 'Asia/Riyadh', ['Ar-Riyad', 'Riad']],
  ['Jeddah', 'جدة', 'SA', 21.5433, 39.1728, 'Asia/Riyadh', ['Jiddah', 'Djeddah']],
  ['Dammam', 'الدمام', 'SA', 26.4207, 50.0888, 'Asia/Riyadh', ['Ad-Dammam']],
  ['Buraidah', 'بريدة', 'SA', 26.3260, 43.9750, 'Asia/Riyadh', ['Buraydah', 'Qassim', 'القصيم']],
  ['Abha', 'أبها', 'SA', 18.2164, 42.5053, 'Asia/Riyadh'],
  ['Tabuk', 'تبوك', 'SA', 28.3838, 36.5550, 'Asia/Riyadh', ['Tabouk']],
  ['Hail', 'حائل', 'SA', 27.5114, 41.7208, 'Asia/Riyadh', ["Ha'il"]],
  ['Arar', 'عرعر', 'SA', 30.9753, 41.0381, 'Asia/Riyadh'],
  ['Jazan', 'جازان', 'SA', 16.8892, 42.5511, 'Asia/Riyadh', ['Jizan', 'Gizan', 'جيزان']],
  ['Najran', 'نجران', 'SA', 17.4933, 44.1277, 'Asia/Riyadh'],
  ['Al Bahah', 'الباحة', 'SA', 20.0129, 41.4677, 'Asia/Riyadh', ['Al-Baha', 'Baha']],
  ['Sakaka', 'سكاكا', 'SA', 29.9697, 40.2064, 'Asia/Riyadh', ['Al-Jawf', 'الجوف']],
  ['Taif', 'الطائف', 'SA', 21.2703, 40.4158, 'Asia/Riyadh', ['At-Taif']],
  ['Khobar', 'الخبر', 'SA', 26.2172, 50.1971, 'Asia/Riyadh', ['Al-Khobar']],
  ['Dhahran', 'الظهران', 'SA', 26.2361, 50.0393, 'Asia/Riyadh'],
  ['Al-Hofuf', 'الهفوف', 'SA', 25.3800, 49.5888, 'Asia/Riyadh', ['Hofuf', 'Al-Ahsa', 'الأحساء']],
  ['Jubail', 'الجبيل', 'SA', 27.0174, 49.6225, 'Asia/Riyadh', ['Al-Jubail']],
  ['Yanbu', 'ينبع', 'SA', 24.0895, 38.0618, 'Asia/Riyadh'],
  ['Khamis Mushait', 'خميس مشيط', 'SA', 18.3000, 42.7333, 'Asia/Riyadh'],
  ['Qatif', 'القطيف', 'SA', 26.5196, 50.0115, 'Asia/Riyadh', ['Al-Qatif']],
  ['Unaizah', 'عنيزة', 'SA', 26.0840, 43.9935, 'Asia/Riyadh', ['Onaizah']],

  // =========================================================================
  // GULF & ARABIAN PENINSULA (AE, QA, KW, BH, OM, YE)
  // =========================================================================
  ['Abu Dhabi', 'أبوظبي', 'AE', 24.4539, 54.3773, 'Asia/Dubai', ['أبو ظبي']],
  ['Dubai', 'دبي', 'AE', 25.2048, 55.2708, 'Asia/Dubai', ['Dubaï']],
  ['Sharjah', 'الشارقة', 'AE', 25.3463, 55.4209, 'Asia/Dubai', ['Ash-Shariqah']],
  ['Ajman', 'عجمان', 'AE', 25.4052, 55.5136, 'Asia/Dubai'],
  ['Ras Al Khaimah', 'رأس الخيمة', 'AE', 25.7895, 55.9432, 'Asia/Dubai'],
  ['Fujairah', 'الفجيرة', 'AE', 25.1288, 56.3265, 'Asia/Dubai'],
  ['Al Ain', 'العين', 'AE', 24.1917, 55.7606, 'Asia/Dubai'],
  ['Umm Al Quwain', 'أم القيوين', 'AE', 25.5647, 55.5552, 'Asia/Dubai'],

  ['Doha', 'الدوحة', 'QA', 25.2854, 51.5310, 'Asia/Qatar', ['Ad-Dawhah']],
  ['Al Wakrah', 'الوكرة', 'QA', 25.1715, 51.6034, 'Asia/Qatar'],
  ['Al Khor', 'الخور', 'QA', 25.6804, 51.4969, 'Asia/Qatar'],
  ['Al Rayyan', 'الريان', 'QA', 25.2919, 51.4244, 'Asia/Qatar'],

  ['Kuwait City', 'مدينة الكويت', 'KW', 29.3759, 47.9774, 'Asia/Kuwait', ['Kuwait', 'الكويت']],
  ['Hawalli', 'حولي', 'KW', 29.3328, 48.0286, 'Asia/Kuwait'],
  ['Salmiya', 'السالمية', 'KW', 29.3339, 48.0761, 'Asia/Kuwait'],
  ['Al Ahmadi', 'الأحمدي', 'KW', 29.0769, 48.0839, 'Asia/Kuwait'],
  ['Al Jahra', 'الجهراء', 'KW', 29.3375, 47.6581, 'Asia/Kuwait'],

  ['Manama', 'المنامة', 'BH', 26.2285, 50.5860, 'Asia/Bahrain', ['Al-Manamah']],
  ['Muharraq', 'المحرق', 'BH', 26.2572, 50.6119, 'Asia/Bahrain'],
  ['Riffa', 'الرفاع', 'BH', 26.1300, 50.5550, 'Asia/Bahrain'],

  ['Muscat', 'مسقط', 'OM', 23.5880, 58.3829, 'Asia/Muscat', ['Masqat']],
  ['Salalah', 'صلالة', 'OM', 17.0151, 54.0924, 'Asia/Muscat'],
  ['Sohar', 'صحار', 'OM', 24.3461, 56.7075, 'Asia/Muscat'],
  ['Nizwa', 'نزوى', 'OM', 22.9333, 57.5333, 'Asia/Muscat'],
  ['Sur', 'صور', 'OM', 22.5667, 59.5289, 'Asia/Muscat'],
  ['Ibri', 'عبري', 'OM', 23.2257, 56.5157, 'Asia/Muscat'],

  ['Sanaa', 'صنعاء', 'YE', 15.3694, 44.1910, 'Asia/Aden', ["Sana'a"]],
  ['Aden', 'عدن', 'YE', 12.7855, 45.0187, 'Asia/Aden'],
  ['Taiz', 'تعز', 'YE', 13.5795, 44.0209, 'Asia/Aden', ["Ta'izz"]],
  ['Al Hudaydah', 'الحديدة', 'YE', 14.7978, 42.9545, 'Asia/Aden', ['Hodeidah', 'Hodeida']],
  ['Ibb', 'إب', 'YE', 13.9667, 44.1667, 'Asia/Aden'],
  ['Mukalla', 'المكلا', 'YE', 14.5425, 49.1242, 'Asia/Aden', ['Al-Mukalla']],
  ['Dhamar', 'ذمار', 'YE', 14.5426, 44.4051, 'Asia/Aden'],
  ['Marib', 'مأرب', 'YE', 15.4620, 45.3258, 'Asia/Aden', ["Ma'rib"]],

  // =========================================================================
  // LEVANT & IRAQ (JO, PS, LB, SY, IQ)
  // =========================================================================
  ['Amman', 'عمّان', 'JO', 31.9454, 35.9284, 'Asia/Amman', ['عمان']],
  ['Zarqa', 'الزرقاء', 'JO', 32.0728, 36.0880, 'Asia/Amman'],
  ['Irbid', 'إربد', 'JO', 32.5568, 35.8469, 'Asia/Amman'],
  ['Aqaba', 'العقبة', 'JO', 29.5321, 35.0063, 'Asia/Amman'],
  ['Madaba', 'مأدبا', 'JO', 31.7197, 35.7956, 'Asia/Amman', ['مادبا']],
  ['Karak', 'الكرك', 'JO', 31.1853, 35.7048, 'Asia/Amman', ['Al-Karak']],
  ['Salt', 'السلط', 'JO', 32.0392, 35.7272, 'Asia/Amman', ['As-Salt']],
  ['Mafraq', 'المفرق', 'JO', 32.3429, 36.2080, 'Asia/Amman'],

  ['Jerusalem', 'القدس', 'PS', 31.7683, 35.2137, 'Asia/Jerusalem', ['Al-Quds', 'Quds', 'بيت المقدس']],
  ['Gaza', 'غزة', 'PS', 31.5017, 34.4668, 'Asia/Gaza', ['Gaza City']],
  ['Hebron', 'الخليل', 'PS', 31.5326, 35.0998, 'Asia/Hebron', ['Al-Khalil']],
  ['Nablus', 'نابلس', 'PS', 32.2211, 35.2544, 'Asia/Hebron'],
  ['Ramallah', 'رام الله', 'PS', 31.9038, 35.2034, 'Asia/Hebron'],
  ['Bethlehem', 'بيت لحم', 'PS', 31.7054, 35.2024, 'Asia/Hebron'],
  ['Jenin', 'جنين', 'PS', 32.4607, 35.3000, 'Asia/Hebron'],
  ['Khan Yunis', 'خان يونس', 'PS', 31.3462, 34.3063, 'Asia/Gaza'],
  ['Tulkarm', 'طولكرم', 'PS', 32.3104, 35.0286, 'Asia/Hebron'],
  ['Rafah', 'رفح', 'PS', 31.2969, 34.2436, 'Asia/Gaza'],

  ['Beirut', 'بيروت', 'LB', 33.8938, 35.5018, 'Asia/Beirut', ['Beyrouth']],
  ['Tripoli', 'طرابلس', 'LB', 34.4367, 35.8497, 'Asia/Beirut', ['Tarabulus']],
  ['Sidon', 'صيدا', 'LB', 33.5606, 35.3758, 'Asia/Beirut', ['Saida']],
  ['Tyre', 'صور', 'LB', 33.2705, 35.2038, 'Asia/Beirut', ['Sour']],
  ['Zahle', 'زحلة', 'LB', 33.8463, 35.9020, 'Asia/Beirut', ['Zahlé']],
  ['Baalbek', 'بعلبك', 'LB', 34.0058, 36.2181, 'Asia/Beirut'],

  ['Damascus', 'دمشق', 'SY', 33.5138, 36.2765, 'Asia/Damascus', ['Damas', 'الشام']],
  ['Aleppo', 'حلب', 'SY', 36.2021, 37.1343, 'Asia/Damascus', ['Alep', 'Halab']],
  ['Homs', 'حمص', 'SY', 34.7324, 36.7137, 'Asia/Damascus'],
  ['Hama', 'حماة', 'SY', 35.1318, 36.7578, 'Asia/Damascus'],
  ['Latakia', 'اللاذقية', 'SY', 35.5317, 35.7901, 'Asia/Damascus', ['Lattakia']],
  ['Tartus', 'طرطوس', 'SY', 34.8959, 35.8867, 'Asia/Damascus'],
  ['Deir ez-Zor', 'دير الزور', 'SY', 35.3359, 40.1408, 'Asia/Damascus'],
  ['Raqqa', 'الرقة', 'SY', 35.9506, 39.0079, 'Asia/Damascus'],
  ['Idlib', 'إدلب', 'SY', 35.9306, 36.6339, 'Asia/Damascus'],
  ['Daraa', 'درعا', 'SY', 32.6189, 36.1021, 'Asia/Damascus'],
  ['Qamishli', 'القامشلي', 'SY', 37.0522, 41.2314, 'Asia/Damascus'],

  ['Baghdad', 'بغداد', 'IQ', 33.3152, 44.3661, 'Asia/Baghdad', ['Bagdad']],
  ['Basra', 'البصرة', 'IQ', 30.5085, 47.7804, 'Asia/Baghdad', ['Al-Basrah']],
  ['Mosul', 'الموصل', 'IQ', 36.3489, 43.1577, 'Asia/Baghdad', ['Al-Mawsil']],
  ['Erbil', 'أربيل', 'IQ', 36.1911, 44.0092, 'Asia/Baghdad', ['Irbil', 'Arbil']],
  ['Najaf', 'النجف', 'IQ', 31.9950, 44.3148, 'Asia/Baghdad', ['An-Najaf']],
  ['Karbala', 'كربلاء', 'IQ', 32.6160, 44.0249, 'Asia/Baghdad'],
  ['Kirkuk', 'كركوك', 'IQ', 35.4681, 44.3922, 'Asia/Baghdad'],
  ['Sulaymaniyah', 'السليمانية', 'IQ', 35.5558, 45.4351, 'Asia/Baghdad'],
  ['Hillah', 'الحلة', 'IQ', 32.4637, 44.4196, 'Asia/Baghdad', ['Al-Hillah', 'Babylon']],
  ['Nasiriyah', 'الناصرية', 'IQ', 31.0439, 46.2573, 'Asia/Baghdad'],
  ['Ramadi', 'الرمادي', 'IQ', 33.4258, 43.2992, 'Asia/Baghdad'],
  ['Fallujah', 'الفلوجة', 'IQ', 33.3491, 43.7860, 'Asia/Baghdad'],
  ['Samarra', 'سامراء', 'IQ', 34.1959, 43.8850, 'Asia/Baghdad'],
  ['Baqubah', 'بعقوبة', 'IQ', 33.7481, 44.6436, 'Asia/Baghdad'],
  ['Dohuk', 'دهوك', 'IQ', 36.8669, 42.9885, 'Asia/Baghdad', ['Duhok']],

  // =========================================================================
  // NORTH AFRICA & ARAB AFRICA (LY, TN, DZ, MA, MR, SD, SO, DJ, KM)
  // =========================================================================
  ['Tripoli', 'طرابلس', 'LY', 32.8872, 13.1913, 'Africa/Tripoli', ['Tarabulus']],
  ['Benghazi', 'بنغازي', 'LY', 32.1167, 20.0667, 'Africa/Tripoli'],
  ['Misrata', 'مصراتة', 'LY', 32.3754, 15.0925, 'Africa/Tripoli', ['Misurata']],
  ['Zawiya', 'الزاوية', 'LY', 32.7571, 12.7276, 'Africa/Tripoli'],
  ['Sabha', 'سبها', 'LY', 27.0377, 14.4283, 'Africa/Tripoli', ['Sebha']],
  ['Tobruk', 'طبرق', 'LY', 32.0836, 23.9764, 'Africa/Tripoli'],
  ['Bayda', 'البيضاء', 'LY', 32.7627, 21.7551, 'Africa/Tripoli', ['Al-Bayda']],
  ['Derna', 'درنة', 'LY', 32.7648, 22.6367, 'Africa/Tripoli'],

  ['Tunis', 'تونس', 'TN', 36.8065, 10.1815, 'Africa/Tunis'],
  ['Sfax', 'صفاقس', 'TN', 34.7406, 10.7603, 'Africa/Tunis'],
  ['Sousse', 'سوسة', 'TN', 35.8256, 10.6369, 'Africa/Tunis'],
  ['Kairouan', 'القيروان', 'TN', 35.6781, 10.0963, 'Africa/Tunis', ['Qayrawan']],
  ['Bizerte', 'بنزرت', 'TN', 37.2744, 9.8739, 'Africa/Tunis'],
  ['Gabes', 'قابس', 'TN', 33.8815, 10.0982, 'Africa/Tunis', ['Gabès']],
  ['Monastir', 'المنستير', 'TN', 35.7643, 10.8113, 'Africa/Tunis'],
  ['Gafsa', 'قفصة', 'TN', 34.4250, 8.7842, 'Africa/Tunis'],
  ['Nabeul', 'نابل', 'TN', 36.4561, 10.7376, 'Africa/Tunis'],

  ['Algiers', 'الجزائر', 'DZ', 36.7538, 3.0588, 'Africa/Algiers', ['Alger', 'El Djazair', 'Al-Jazair']],
  ['Oran', 'وهران', 'DZ', 35.6969, -0.6331, 'Africa/Algiers', ['Wahran']],
  ['Constantine', 'قسنطينة', 'DZ', 36.3650, 6.6147, 'Africa/Algiers'],
  ['Annaba', 'عنابة', 'DZ', 36.9000, 7.7667, 'Africa/Algiers'],
  ['Blida', 'البليدة', 'DZ', 36.4700, 2.8300, 'Africa/Algiers'],
  ['Batna', 'باتنة', 'DZ', 35.5559, 6.1741, 'Africa/Algiers'],
  ['Setif', 'سطيف', 'DZ', 36.1911, 5.4137, 'Africa/Algiers', ['Sétif']],
  ['Tlemcen', 'تلمسان', 'DZ', 34.8783, -1.3150, 'Africa/Algiers'],
  ['Bejaia', 'بجاية', 'DZ', 36.7525, 5.0556, 'Africa/Algiers', ['Béjaïa']],
  ['Biskra', 'بسكرة', 'DZ', 34.8504, 5.7281, 'Africa/Algiers'],
  ['Ghardaia', 'غرداية', 'DZ', 32.4909, 3.6735, 'Africa/Algiers', ['Ghardaïa']],
  ['Tamanrasset', 'تمنراست', 'DZ', 22.7850, 5.5228, 'Africa/Algiers'],
  ['Chlef', 'الشلف', 'DZ', 36.1653, 1.3345, 'Africa/Algiers'],
  ['Skikda', 'سكيكدة', 'DZ', 36.8762, 6.9092, 'Africa/Algiers'],

  ['Rabat', 'الرباط', 'MA', 34.0209, -6.8416, 'Africa/Casablanca', ['Ar-Ribat']],
  ['Casablanca', 'الدار البيضاء', 'MA', 33.5731, -7.5898, 'Africa/Casablanca', ['Ad-Dar al-Bayda', 'كازابلانكا']],
  ['Fes', 'فاس', 'MA', 34.0181, -5.0078, 'Africa/Casablanca', ['Fès', 'Fez']],
  ['Marrakesh', 'مراكش', 'MA', 31.6295, -7.9811, 'Africa/Casablanca', ['Marrakech']],
  ['Tangier', 'طنجة', 'MA', 35.7595, -5.8340, 'Africa/Casablanca', ['Tanger', 'Tanjah']],
  ['Agadir', 'أكادير', 'MA', 30.4278, -9.5981, 'Africa/Casablanca', ['أغادير']],
  ['Meknes', 'مكناس', 'MA', 33.8935, -5.5473, 'Africa/Casablanca', ['Meknès']],
  ['Oujda', 'وجدة', 'MA', 34.6814, -1.9086, 'Africa/Casablanca'],
  ['Kenitra', 'القنيطرة', 'MA', 34.2610, -6.5802, 'Africa/Casablanca', ['Kénitra']],
  ['Tetouan', 'تطوان', 'MA', 35.5889, -5.3626, 'Africa/Casablanca', ['Tétouan']],
  ['Safi', 'آسفي', 'MA', 32.2994, -9.2372, 'Africa/Casablanca'],
  ['El Jadida', 'الجديدة', 'MA', 33.2316, -8.5007, 'Africa/Casablanca'],
  ['Essaouira', 'الصويرة', 'MA', 31.5085, -9.7595, 'Africa/Casablanca'],
  ['Ouarzazate', 'ورزازات', 'MA', 30.9335, -6.9370, 'Africa/Casablanca'],

  ['Nouakchott', 'نواكشوط', 'MR', 18.0735, -15.9582, 'Africa/Nouakchott', ['انواكشوط']],
  ['Nouadhibou', 'نواذيبو', 'MR', 20.9310, -17.0347, 'Africa/Nouakchott'],
  ['Kiffa', 'كيفة', 'MR', 16.6166, -11.4045, 'Africa/Nouakchott'],
  ['Kaedi', 'كيهيدي', 'MR', 16.1503, -13.5037, 'Africa/Nouakchott', ['Kaédi']],
  ['Atar', 'أطار', 'MR', 20.5169, -13.0499, 'Africa/Nouakchott'],

  ['Khartoum', 'الخرطوم', 'SD', 15.5007, 32.5599, 'Africa/Khartoum'],
  ['Omdurman', 'أم درمان', 'SD', 15.6445, 32.4777, 'Africa/Khartoum'],
  ['Port Sudan', 'بورتسودان', 'SD', 19.6158, 37.2164, 'Africa/Khartoum'],
  ['Kassala', 'كسلا', 'SD', 15.4510, 36.4000, 'Africa/Khartoum'],
  ['El-Obeid', 'الأبيض', 'SD', 13.1842, 30.2167, 'Africa/Khartoum', ['Al-Ubayyid']],
  ['Nyala', 'نيالا', 'SD', 12.0489, 24.8807, 'Africa/Khartoum'],
  ['Wad Madani', 'ود مدني', 'SD', 14.4012, 33.5199, 'Africa/Khartoum'],
  ['Atbara', 'عطبرة', 'SD', 17.7022, 33.9864, 'Africa/Khartoum'],
  ['Al-Fashir', 'الفاشر', 'SD', 13.6279, 25.3494, 'Africa/Khartoum', ['El Fasher']],

  ['Mogadishu', 'مقديشو', 'SO', 2.0469, 45.3182, 'Africa/Mogadishu', ['Muqdisho']],
  ['Hargeisa', 'هرجيسا', 'SO', 9.5600, 44.0650, 'Africa/Mogadishu'],
  ['Kismayo', 'كيسمايو', 'SO', -0.3582, 42.5454, 'Africa/Mogadishu'],
  ['Bosaso', 'بوصاصو', 'SO', 11.2842, 49.1816, 'Africa/Mogadishu'],

  ['Djibouti', 'جيبوتي', 'DJ', 11.5886, 43.1456, 'Africa/Djibouti'],
  ['Moroni', 'موروني', 'KM', -11.7022, 43.2551, 'Indian/Comoro'],

  // =========================================================================
  // TURKEY
  // =========================================================================
  ['Istanbul', 'إسطنبول', 'TR', 41.0082, 28.9784, 'Europe/Istanbul', ['İstanbul', 'اسطنبول']],
  ['Ankara', 'أنقرة', 'TR', 39.9334, 32.8597, 'Europe/Istanbul'],
  ['Izmir', 'إزمير', 'TR', 38.4237, 27.1428, 'Europe/Istanbul', ['İzmir']],
  ['Bursa', 'بورصة', 'TR', 40.1885, 29.0610, 'Europe/Istanbul'],
  ['Antalya', 'أنطاليا', 'TR', 36.8969, 30.7133, 'Europe/Istanbul'],
  ['Adana', 'أضنة', 'TR', 37.0000, 35.3213, 'Europe/Istanbul'],
  ['Konya', 'قونية', 'TR', 37.8746, 32.4932, 'Europe/Istanbul'],
  ['Gaziantep', 'غازي عنتاب', 'TR', 37.0662, 37.3833, 'Europe/Istanbul'],
  ['Kayseri', 'قيصري', 'TR', 38.7312, 35.4787, 'Europe/Istanbul'],
  ['Mersin', 'مرسين', 'TR', 36.8121, 34.6415, 'Europe/Istanbul'],
  ['Diyarbakir', 'ديار بكر', 'TR', 37.9144, 40.2306, 'Europe/Istanbul', ['Diyarbakır']],
  ['Sanliurfa', 'شانلي أورفة', 'TR', 37.1591, 38.7969, 'Europe/Istanbul', ['Şanlıurfa', 'Urfa']],
  ['Trabzon', 'طرابزون', 'TR', 41.0027, 39.7168, 'Europe/Istanbul'],
  ['Eskisehir', 'إسكي شهير', 'TR', 39.7767, 30.5206, 'Europe/Istanbul', ['Eskişehir']],
  ['Samsun', 'سامسون', 'TR', 41.2867, 36.3300, 'Europe/Istanbul'],
  ['Erzurum', 'أرضروم', 'TR', 39.9043, 41.2679, 'Europe/Istanbul'],
  ['Edirne', 'أدرنة', 'TR', 41.6772, 26.5557, 'Europe/Istanbul'],

  // =========================================================================
  // PAKISTAN, INDIA, BANGLADESH, AFGHANISTAN, IRAN
  // =========================================================================
  ['Islamabad', 'إسلام آباد', 'PK', 33.6844, 73.0479, 'Asia/Karachi'],
  ['Karachi', 'كراتشي', 'PK', 24.8607, 67.0011, 'Asia/Karachi'],
  ['Lahore', 'لاهور', 'PK', 31.5204, 74.3587, 'Asia/Karachi'],
  ['Faisalabad', 'فيصل آباد', 'PK', 31.4504, 73.1350, 'Asia/Karachi'],
  ['Rawalpindi', 'راولبندي', 'PK', 33.5651, 73.0169, 'Asia/Karachi'],
  ['Multan', 'ملتان', 'PK', 30.1575, 71.5249, 'Asia/Karachi'],
  ['Peshawar', 'بيشاور', 'PK', 34.0151, 71.5249, 'Asia/Karachi'],
  ['Quetta', 'كويته', 'PK', 30.1798, 66.9750, 'Asia/Karachi'],
  ['Hyderabad', 'حيدر آباد', 'PK', 25.3960, 68.3578, 'Asia/Karachi'],
  ['Gujranwala', 'غوجرانوالا', 'PK', 32.1877, 74.1945, 'Asia/Karachi'],
  ['Sialkot', 'سيالكوت', 'PK', 32.4945, 74.5229, 'Asia/Karachi'],
  ['Bahawalpur', 'بهاولبور', 'PK', 29.3956, 71.6836, 'Asia/Karachi'],

  ['New Delhi', 'نيودلهي', 'IN', 28.6139, 77.2090, 'Asia/Kolkata', ['Delhi', 'دلهي']],
  ['Mumbai', 'مومباي', 'IN', 19.0760, 72.8777, 'Asia/Kolkata', ['Bombay', 'بومباي']],
  ['Hyderabad', 'حيدر آباد', 'IN', 17.3850, 78.4867, 'Asia/Kolkata'],
  ['Bengaluru', 'بنغالور', 'IN', 12.9716, 77.5946, 'Asia/Kolkata', ['Bangalore']],
  ['Kolkata', 'كلكتا', 'IN', 22.5726, 88.3639, 'Asia/Kolkata', ['Calcutta']],
  ['Chennai', 'تشيناي', 'IN', 13.0827, 80.2707, 'Asia/Kolkata', ['Madras']],
  ['Lucknow', 'لكنو', 'IN', 26.8467, 80.9462, 'Asia/Kolkata', ['لكهنؤ']],
  ['Ahmedabad', 'أحمد آباد', 'IN', 23.0225, 72.5714, 'Asia/Kolkata'],
  ['Jaipur', 'جايبور', 'IN', 26.9124, 75.7873, 'Asia/Kolkata'],
  ['Srinagar', 'سريناغار', 'IN', 34.0837, 74.7973, 'Asia/Kolkata'],
  ['Bhopal', 'بوبال', 'IN', 23.2599, 77.4126, 'Asia/Kolkata'],
  ['Patna', 'باتنا', 'IN', 25.5941, 85.1376, 'Asia/Kolkata'],
  ['Pune', 'بونه', 'IN', 18.5204, 73.8567, 'Asia/Kolkata'],
  ['Aligarh', 'عليكره', 'IN', 27.8974, 78.0880, 'Asia/Kolkata'],
  ['Kozhikode', 'كوزيكود', 'IN', 11.2588, 75.7804, 'Asia/Kolkata', ['Calicut']],
  ['Surat', 'سورات', 'IN', 21.1702, 72.8311, 'Asia/Kolkata'],
  ['Kanpur', 'كانبور', 'IN', 26.4499, 80.3319, 'Asia/Kolkata'],
  ['Agra', 'أغرا', 'IN', 27.1767, 78.0081, 'Asia/Kolkata'],

  ['Dhaka', 'دكا', 'BD', 23.8103, 90.4125, 'Asia/Dhaka', ['Dacca']],
  ['Chattogram', 'شيتاغونغ', 'BD', 22.3569, 91.7832, 'Asia/Dhaka', ['Chittagong']],
  ['Khulna', 'خولنا', 'BD', 22.8456, 89.5403, 'Asia/Dhaka'],
  ['Rajshahi', 'راجشاهي', 'BD', 24.3745, 88.6042, 'Asia/Dhaka'],
  ['Sylhet', 'سيلهت', 'BD', 24.8949, 91.8687, 'Asia/Dhaka'],
  ['Barishal', 'باريسال', 'BD', 22.7010, 90.3535, 'Asia/Dhaka', ['Barisal']],
  ['Rangpur', 'رانغبور', 'BD', 25.7439, 89.2752, 'Asia/Dhaka'],

  ['Kabul', 'كابل', 'AF', 34.5553, 69.2075, 'Asia/Kabul'],
  ['Kandahar', 'قندهار', 'AF', 31.6289, 65.7372, 'Asia/Kabul'],
  ['Herat', 'هرات', 'AF', 34.3529, 62.2040, 'Asia/Kabul'],
  ['Mazar-i-Sharif', 'مزار شريف', 'AF', 36.7090, 67.1109, 'Asia/Kabul'],

  ['Tehran', 'طهران', 'IR', 35.6892, 51.3890, 'Asia/Tehran'],
  ['Mashhad', 'مشهد', 'IR', 36.2605, 59.6168, 'Asia/Tehran'],
  ['Isfahan', 'أصفهان', 'IR', 32.6546, 51.6680, 'Asia/Tehran'],
  ['Shiraz', 'شيراز', 'IR', 29.5918, 52.5837, 'Asia/Tehran'],
  ['Tabriz', 'تبريز', 'IR', 38.0962, 46.2738, 'Asia/Tehran'],
  ['Qom', 'قم', 'IR', 34.6416, 50.8746, 'Asia/Tehran'],
  ['Ahvaz', 'الأحواز', 'IR', 31.3183, 48.6706, 'Asia/Tehran', ['الأهواز']],
  ['Yazd', 'يزد', 'IR', 31.8974, 54.3569, 'Asia/Tehran'],
  ['Bandar Abbas', 'بندر عباس', 'IR', 27.1865, 56.2808, 'Asia/Tehran'],

  // =========================================================================
  // SOUTHEAST ASIA (ID, MY, SG, BN)
  // =========================================================================
  ['Jakarta', 'جاكرتا', 'ID', -6.2088, 106.8456, 'Asia/Jakarta'],
  ['Surabaya', 'سورابايا', 'ID', -7.2575, 112.7521, 'Asia/Jakarta'],
  ['Bandung', 'باندونغ', 'ID', -6.9175, 107.6191, 'Asia/Jakarta'],
  ['Medan', 'ميدان', 'ID', 3.5952, 98.6722, 'Asia/Jakarta'],
  ['Semarang', 'سمارانغ', 'ID', -6.9667, 110.4167, 'Asia/Jakarta'],
  ['Makassar', 'ماكاسار', 'ID', -5.1477, 119.4327, 'Asia/Makassar'],
  ['Palembang', 'فلمبان', 'ID', -2.9761, 104.7754, 'Asia/Jakarta'],
  ['Yogyakarta', 'يوغياكارتا', 'ID', -7.7956, 110.3695, 'Asia/Jakarta'],
  ['Banda Aceh', 'باندا آتشيه', 'ID', 5.5483, 95.3238, 'Asia/Jakarta', ['Aceh']],
  ['Padang', 'بادانغ', 'ID', -0.9471, 100.4172, 'Asia/Jakarta'],
  ['Pekanbaru', 'بيكانبارو', 'ID', 0.5071, 101.4478, 'Asia/Jakarta'],
  ['Banjarmasin', 'بنجرماسين', 'ID', -3.3186, 114.5944, 'Asia/Makassar'],
  ['Samarinda', 'ساماريندا', 'ID', -0.5022, 117.1536, 'Asia/Makassar'],
  ['Mataram', 'ماتارام', 'ID', -8.5833, 116.1167, 'Asia/Makassar'],
  ['Malang', 'مالانغ', 'ID', -7.9666, 112.6326, 'Asia/Jakarta'],
  ['Pontianak', 'بونتياناك', 'ID', -0.0263, 109.3425, 'Asia/Pontianak'],
  ['Denpasar', 'دينباسار', 'ID', -8.6705, 115.2126, 'Asia/Makassar', ['Bali']],

  ['Kuala Lumpur', 'كوالالمبور', 'MY', 3.1390, 101.6869, 'Asia/Kuala_Lumpur'],
  ['George Town', 'جورج تاون', 'MY', 5.4141, 100.3288, 'Asia/Kuala_Lumpur', ['Penang']],
  ['Johor Bahru', 'جوهر بهرو', 'MY', 1.4927, 103.7414, 'Asia/Kuala_Lumpur'],
  ['Ipoh', 'إيبوه', 'MY', 4.5975, 101.0901, 'Asia/Kuala_Lumpur'],
  ['Shah Alam', 'شاه عالم', 'MY', 3.0738, 101.5183, 'Asia/Kuala_Lumpur'],
  ['Kota Bharu', 'كوتا بارو', 'MY', 6.1254, 102.2381, 'Asia/Kuala_Lumpur'],
  ['Kuantan', 'كوانتان', 'MY', 3.8077, 103.3260, 'Asia/Kuala_Lumpur'],
  ['Malacca', 'ملقا', 'MY', 2.1896, 102.2501, 'Asia/Kuala_Lumpur', ['Melaka']],
  ['Kuching', 'كوتشينغ', 'MY', 1.5533, 110.3592, 'Asia/Kuching'],
  ['Kota Kinabalu', 'كوتا كينابالو', 'MY', 5.9804, 116.0735, 'Asia/Kuching'],
  ['Kuala Terengganu', 'كوالا ترغكانو', 'MY', 5.3296, 103.1370, 'Asia/Kuala_Lumpur'],
  ['Alor Setar', 'ألور ستار', 'MY', 6.1248, 100.3678, 'Asia/Kuala_Lumpur'],

  ['Singapore', 'سنغافورة', 'SG', 1.3521, 103.8198, 'Asia/Singapore'],
  ['Bandar Seri Begawan', 'بندر سري بكاوان', 'BN', 4.9031, 114.9398, 'Asia/Brunei'],

  // =========================================================================
  // CENTRAL ASIA & CAUCASUS & MUSLIM RUSSIA
  // =========================================================================
  ['Tashkent', 'طشقند', 'UZ', 41.2995, 69.2401, 'Asia/Tashkent'],
  ['Samarkand', 'سمرقند', 'UZ', 39.6542, 66.9597, 'Asia/Samarkand'],
  ['Bukhara', 'بخارى', 'UZ', 39.7747, 64.4286, 'Asia/Samarkand'],
  ['Namangan', 'نمنغان', 'UZ', 40.9983, 71.6726, 'Asia/Tashkent'],
  ['Astana', 'أستانا', 'KZ', 51.1694, 71.4491, 'Asia/Almaty', ['Nur-Sultan']],
  ['Almaty', 'ألماتي', 'KZ', 43.2220, 76.8512, 'Asia/Almaty'],
  ['Shymkent', 'شيمكنت', 'KZ', 42.3417, 69.5901, 'Asia/Almaty'],
  ['Bishkek', 'بشكيك', 'KG', 42.8746, 74.5698, 'Asia/Bishkek'],
  ['Osh', 'أوش', 'KG', 40.5283, 72.7985, 'Asia/Bishkek'],
  ['Dushanbe', 'دوشنبه', 'TJ', 38.5598, 68.7870, 'Asia/Dushanbe'],
  ['Ashgabat', 'عشق آباد', 'TM', 37.9601, 58.3261, 'Asia/Ashgabat'],
  ['Baku', 'باكو', 'AZ', 40.4093, 49.8671, 'Asia/Baku'],
  ['Ganja', 'كنجه', 'AZ', 40.6828, 46.3606, 'Asia/Baku'],
  ['Moscow', 'موسكو', 'RU', 55.7558, 37.6173, 'Europe/Moscow'],
  ['Saint Petersburg', 'سانت بطرسبرغ', 'RU', 59.9343, 30.3351, 'Europe/Moscow', ['St. Petersburg']],
  ['Kazan', 'قازان', 'RU', 55.7961, 49.1064, 'Europe/Moscow'],
  ['Grozny', 'غروزني', 'RU', 43.3180, 45.6986, 'Europe/Moscow'],
  ['Makhachkala', 'محج قلعة', 'RU', 42.9849, 47.5047, 'Europe/Moscow'],
  ['Ufa', 'أوفا', 'RU', 54.7388, 55.9721, 'Asia/Yekaterinburg'],

  // =========================================================================
  // SUB-SAHARAN AFRICA (Nigeria, West/East/Southern Africa + all capitals)
  // =========================================================================
  ['Abuja', 'أبوجا', 'NG', 9.0765, 7.3986, 'Africa/Lagos'],
  ['Lagos', 'لاغوس', 'NG', 6.5244, 3.3792, 'Africa/Lagos'],
  ['Kano', 'كانو', 'NG', 12.0022, 8.5920, 'Africa/Lagos'],
  ['Ibadan', 'إبادان', 'NG', 7.3775, 3.9470, 'Africa/Lagos'],
  ['Kaduna', 'كادونا', 'NG', 10.5105, 7.4165, 'Africa/Lagos'],
  ['Maiduguri', 'مايدوغوري', 'NG', 11.8311, 13.1510, 'Africa/Lagos'],
  ['Sokoto', 'صكتو', 'NG', 13.0622, 5.2339, 'Africa/Lagos', ['سوكوتو']],
  ['Zaria', 'زاريا', 'NG', 11.0855, 7.7199, 'Africa/Lagos'],
  ['Katsina', 'كاتسينا', 'NG', 12.9908, 7.6018, 'Africa/Lagos'],
  ['Ilorin', 'إلورين', 'NG', 8.4966, 4.5421, 'Africa/Lagos'],
  ['Port Harcourt', 'بورت هاركورت', 'NG', 4.8156, 7.0498, 'Africa/Lagos'],

  ['Pretoria', 'بريتوريا', 'ZA', -25.7479, 28.2293, 'Africa/Johannesburg'],
  ['Johannesburg', 'جوهانسبرغ', 'ZA', -26.2041, 28.0473, 'Africa/Johannesburg'],
  ['Cape Town', 'كيب تاون', 'ZA', -33.9249, 18.4241, 'Africa/Johannesburg'],
  ['Durban', 'ديربان', 'ZA', -29.8587, 31.0218, 'Africa/Johannesburg'],

  ['Dakar', 'داكار', 'SN', 14.7167, -17.4677, 'Africa/Dakar'],
  ['Touba', 'طوبى', 'SN', 14.8500, -15.8833, 'Africa/Dakar'],
  ['Bamako', 'باماكو', 'ML', 12.6392, -8.0029, 'Africa/Bamako'],
  ['Niamey', 'نيامي', 'NE', 13.5116, 2.1254, 'Africa/Niamey'],
  ['Ouagadougou', 'واغادوغو', 'BF', 12.3714, -1.5197, 'Africa/Ouagadougou'],
  ['Conakry', 'كوناكري', 'GN', 9.6412, -13.5784, 'Africa/Conakry'],
  ['Banjul', 'بانجول', 'GM', 13.4549, -16.5790, 'Africa/Banjul'],
  ['Freetown', 'فريتاون', 'SL', 8.4657, -13.2317, 'Africa/Freetown'],
  ['Accra', 'أكرا', 'GH', 5.6037, -0.1870, 'Africa/Accra'],
  ['Abidjan', 'أبيدجان', 'CI', 5.3600, -4.0083, 'Africa/Abidjan'],
  ['Yamoussoukro', 'ياموسوكرو', 'CI', 6.8276, -5.2893, 'Africa/Abidjan'],
  ['Yaounde', 'ياوندي', 'CM', 3.8480, 11.5021, 'Africa/Douala', ['Yaoundé']],
  ['Douala', 'دوالا', 'CM', 4.0511, 9.7679, 'Africa/Douala'],
  ["N'Djamena", 'نجامينا', 'TD', 12.1348, 15.0557, 'Africa/Ndjamena', ['Ndjamena']],
  ['Addis Ababa', 'أديس أبابا', 'ET', 9.0320, 38.7469, 'Africa/Addis_Ababa'],
  ['Asmara', 'أسمرة', 'ER', 15.3229, 38.9251, 'Africa/Asmara'],
  ['Nairobi', 'نيروبي', 'KE', -1.2921, 36.8219, 'Africa/Nairobi'],
  ['Mombasa', 'مومباسا', 'KE', -4.0435, 39.6682, 'Africa/Nairobi'],
  ['Dodoma', 'دودوما', 'TZ', -6.1630, 35.7516, 'Africa/Dar_es_Salaam'],
  ['Dar es Salaam', 'دار السلام', 'TZ', -6.7924, 39.2083, 'Africa/Dar_es_Salaam'],
  ['Zanzibar', 'زنجبار', 'TZ', -6.1659, 39.2026, 'Africa/Dar_es_Salaam'],
  ['Kampala', 'كمبالا', 'UG', 0.3476, 32.5825, 'Africa/Kampala'],
  ['Kigali', 'كيغالي', 'RW', -1.9441, 30.0619, 'Africa/Kigali'],
  ['Gitega', 'غيتيغا', 'BI', -3.4271, 29.9246, 'Africa/Bujumbura'],
  ['Bujumbura', 'بوجومبورا', 'BI', -3.3614, 29.3599, 'Africa/Bujumbura'],
  ['Kinshasa', 'كينشاسا', 'CD', -4.4419, 15.2663, 'Africa/Kinshasa'],
  ['Brazzaville', 'برازافيل', 'CG', -4.2634, 15.2429, 'Africa/Brazzaville'],
  ['Libreville', 'ليبرفيل', 'GA', 0.4162, 9.4673, 'Africa/Libreville'],
  ['Malabo', 'مالابو', 'GQ', 3.7504, 8.7371, 'Africa/Malabo'],
  ['Bangui', 'بانغي', 'CF', 4.3947, 18.5582, 'Africa/Bangui'],
  ['Juba', 'جوبا', 'SS', 4.8594, 31.5713, 'Africa/Juba'],
  ['Luanda', 'لواندا', 'AO', -8.8390, 13.2894, 'Africa/Luanda'],
  ['Lusaka', 'لوساكا', 'ZM', -15.3875, 28.3228, 'Africa/Lusaka'],
  ['Harare', 'هراري', 'ZW', -17.8252, 31.0335, 'Africa/Harare'],
  ['Lilongwe', 'ليلونغوي', 'MW', -13.9626, 33.7741, 'Africa/Blantyre'],
  ['Maputo', 'مابوتو', 'MZ', -25.9692, 32.5732, 'Africa/Maputo'],
  ['Antananarivo', 'أنتاناناريفو', 'MG', -18.8792, 47.5079, 'Indian/Antananarivo'],
  ['Port Louis', 'بورت لويس', 'MU', -20.1609, 57.5012, 'Indian/Mauritius'],
  ['Victoria', 'فيكتوريا', 'SC', -4.6191, 55.4513, 'Indian/Mahe'],
  ['Windhoek', 'ويندهوك', 'NA', -22.5609, 17.0658, 'Africa/Windhoek'],
  ['Gaborone', 'غابورون', 'BW', -24.6282, 25.9231, 'Africa/Gaborone'],
  ['Maseru', 'ماسيرو', 'LS', -29.3167, 27.4833, 'Africa/Maseru'],
  ['Mbabane', 'مبابان', 'SZ', -26.3054, 31.1367, 'Africa/Mbabane'],
  ['Monrovia', 'مونروفيا', 'LR', 6.3156, -10.8074, 'Africa/Monrovia'],
  ['Bissau', 'بيساو', 'GW', 11.8636, -15.5977, 'Africa/Bissau'],
  ['Praia', 'برايا', 'CV', 14.9330, -23.5133, 'Atlantic/Cape_Verde'],
  ['Lome', 'لومي', 'TG', 6.1375, 1.2123, 'Africa/Lome', ['Lomé']],
  ['Porto-Novo', 'بورتو نوفو', 'BJ', 6.4969, 2.6289, 'Africa/Porto-Novo'],
  ['Cotonou', 'كوتونو', 'BJ', 6.3703, 2.3912, 'Africa/Porto-Novo'],
  ['Sao Tome', 'ساو تومي', 'ST', 0.3365, 6.7273, 'Africa/Sao_Tome', ['São Tomé']],

  // =========================================================================
  // UK, FRANCE, GERMANY, NETHERLANDS, BELGIUM, SWEDEN & BALKANS
  // =========================================================================
  ['London', 'لندن', 'GB', 51.5074, -0.1278, 'Europe/London'],
  ['Birmingham', 'برمنغهام', 'GB', 52.4862, -1.8904, 'Europe/London'],
  ['Manchester', 'مانشستر', 'GB', 53.4808, -2.2426, 'Europe/London'],
  ['Bradford', 'برادفورد', 'GB', 53.7960, -1.7594, 'Europe/London'],
  ['Leeds', 'ليدز', 'GB', 53.8008, -1.5491, 'Europe/London'],
  ['Leicester', 'ليستر', 'GB', 52.6369, -1.1398, 'Europe/London'],
  ['Luton', 'لوتون', 'GB', 51.8787, -0.4200, 'Europe/London'],
  ['Blackburn', 'بلاكبيرن', 'GB', 53.7486, -2.4820, 'Europe/London'],
  ['Glasgow', 'غلاسكو', 'GB', 55.8642, -4.2518, 'Europe/London'],
  ['Edinburgh', 'إدنبرة', 'GB', 55.9533, -3.1883, 'Europe/London'],
  ['Cardiff', 'كارديف', 'GB', 51.4816, -3.1791, 'Europe/London'],
  ['Sheffield', 'شفيلد', 'GB', 53.3811, -1.4701, 'Europe/London'],
  ['Liverpool', 'ليفربول', 'GB', 53.4084, -2.9916, 'Europe/London'],
  ['Bristol', 'بريستول', 'GB', 51.4545, -2.5879, 'Europe/London'],
  ['Oxford', 'أكسفورد', 'GB', 51.7520, -1.2577, 'Europe/London'],
  ['Cambridge', 'كامبريدج', 'GB', 52.2053, 0.1218, 'Europe/London'],
  ['Newcastle', 'نيوكاسل', 'GB', 54.9783, -1.6178, 'Europe/London', ['Newcastle upon Tyne']],
  ['Belfast', 'بلفاست', 'GB', 54.5973, -5.9301, 'Europe/London'],

  ['Paris', 'باريس', 'FR', 48.8566, 2.3522, 'Europe/Paris'],
  ['Marseille', 'مرسيليا', 'FR', 43.2965, 5.3698, 'Europe/Paris'],
  ['Lyon', 'ليون', 'FR', 45.7640, 4.8357, 'Europe/Paris'],
  ['Toulouse', 'تولوز', 'FR', 43.6047, 1.4442, 'Europe/Paris'],
  ['Nice', 'نيس', 'FR', 43.7102, 7.2620, 'Europe/Paris'],
  ['Lille', 'ليل', 'FR', 50.6292, 3.0573, 'Europe/Paris'],
  ['Strasbourg', 'ستراسبورغ', 'FR', 48.5734, 7.7521, 'Europe/Paris'],
  ['Bordeaux', 'بوردو', 'FR', 44.8378, -0.5792, 'Europe/Paris'],
  ['Nantes', 'نانت', 'FR', 47.2184, -1.5536, 'Europe/Paris'],
  ['Montpellier', 'مونبلييه', 'FR', 43.6108, 3.8767, 'Europe/Paris'],
  ['Roubaix', 'روبيه', 'FR', 50.6927, 3.1778, 'Europe/Paris'],

  ['Berlin', 'برلين', 'DE', 52.5200, 13.4050, 'Europe/Berlin'],
  ['Munich', 'ميونخ', 'DE', 48.1351, 11.5820, 'Europe/Berlin', ['München', 'Muenchen']],
  ['Hamburg', 'هامبورغ', 'DE', 53.5511, 9.9937, 'Europe/Berlin'],
  ['Frankfurt', 'فرانكفورت', 'DE', 50.1109, 8.6821, 'Europe/Berlin', ['Frankfurt am Main']],
  ['Cologne', 'كولونيا', 'DE', 50.9375, 6.9603, 'Europe/Berlin', ['Köln', 'Koeln']],
  ['Stuttgart', 'شتوتغارت', 'DE', 48.7758, 9.1829, 'Europe/Berlin'],
  ['Dusseldorf', 'دوسلدورف', 'DE', 51.2277, 6.7735, 'Europe/Berlin', ['Düsseldorf']],
  ['Dortmund', 'دورتموند', 'DE', 51.5136, 7.4653, 'Europe/Berlin'],
  ['Essen', 'إسن', 'DE', 51.4556, 7.0116, 'Europe/Berlin'],
  ['Duisburg', 'دويسبورغ', 'DE', 51.4344, 6.7623, 'Europe/Berlin'],
  ['Hanover', 'هانوفر', 'DE', 52.3759, 9.7320, 'Europe/Berlin', ['Hannover']],
  ['Nuremberg', 'نورنبرغ', 'DE', 49.4521, 11.0767, 'Europe/Berlin', ['Nürnberg']],
  ['Leipzig', 'لايبزيغ', 'DE', 51.3397, 12.3731, 'Europe/Berlin'],
  ['Bremen', 'بريمن', 'DE', 53.0793, 8.8017, 'Europe/Berlin'],

  ['Amsterdam', 'أمستردام', 'NL', 52.3676, 4.9041, 'Europe/Amsterdam'],
  ['Rotterdam', 'روتردام', 'NL', 51.9244, 4.4777, 'Europe/Amsterdam'],
  ['The Hague', 'لاهاي', 'NL', 52.0705, 4.3007, 'Europe/Amsterdam', ['Den Haag']],
  ['Utrecht', 'أوتريخت', 'NL', 52.0907, 5.1214, 'Europe/Amsterdam'],
  ['Eindhoven', 'أيندهوفن', 'NL', 51.4416, 5.4697, 'Europe/Amsterdam'],

  ['Brussels', 'بروكسل', 'BE', 50.8503, 4.3517, 'Europe/Brussels', ['Bruxelles', 'Brussel']],
  ['Antwerp', 'أنتويرب', 'BE', 51.2194, 4.4025, 'Europe/Brussels', ['Antwerpen', 'Anvers']],
  ['Ghent', 'غنت', 'BE', 51.0543, 3.7174, 'Europe/Brussels', ['Gent', 'Gand']],
  ['Liege', 'لييج', 'BE', 50.6326, 5.5797, 'Europe/Brussels', ['Liège']],
  ['Charleroi', 'شارلروا', 'BE', 50.4108, 4.4446, 'Europe/Brussels'],

  ['Stockholm', 'ستوكهولم', 'SE', 59.3293, 18.0686, 'Europe/Stockholm'],
  ['Gothenburg', 'غوتنبرغ', 'SE', 57.7089, 11.9746, 'Europe/Stockholm', ['Göteborg']],
  ['Malmo', 'مالمو', 'SE', 55.6050, 13.0038, 'Europe/Stockholm', ['Malmö']],
  ['Uppsala', 'أوبسالا', 'SE', 59.8586, 17.6389, 'Europe/Stockholm'],

  ['Sarajevo', 'سراييفو', 'BA', 43.8563, 18.4131, 'Europe/Sarajevo'],
  ['Mostar', 'موستار', 'BA', 43.3438, 17.8078, 'Europe/Sarajevo'],
  ['Pristina', 'بريشتينا', 'XK', 42.6629, 21.1655, 'Europe/Belgrade', ['Prishtina']],
  ['Tirana', 'تيرانا', 'AL', 41.3275, 19.8187, 'Europe/Tirane', ['Tiranë']],
  ['Shkoder', 'شكودر', 'AL', 42.0693, 19.5033, 'Europe/Tirane', ['Shkodër']],
  ['Skopje', 'سكوبيه', 'MK', 41.9981, 21.4254, 'Europe/Skopje'],
  ['Tetovo', 'تيتوفو', 'MK', 42.0097, 20.9715, 'Europe/Skopje'],
  ['Belgrade', 'بلغراد', 'RS', 44.7866, 20.4489, 'Europe/Belgrade', ['Beograd']],
  ['Novi Pazar', 'نوفي بازار', 'RS', 43.1367, 20.5122, 'Europe/Belgrade'],
  ['Podgorica', 'بودغوريتسا', 'ME', 42.4304, 19.2594, 'Europe/Podgorica'],
  ['Zagreb', 'زغرب', 'HR', 45.8150, 15.9819, 'Europe/Zagreb'],
  ['Ljubljana', 'ليوبليانا', 'SI', 46.0569, 14.5058, 'Europe/Ljubljana'],
  ['Sofia', 'صوفيا', 'BG', 42.6977, 23.3219, 'Europe/Sofia'],
  ['Plovdiv', 'بلوفديف', 'BG', 42.1354, 24.7453, 'Europe/Sofia'],
  ['Bucharest', 'بوخارست', 'RO', 44.4268, 26.1025, 'Europe/Bucharest', ['București']],
  ['Athens', 'أثينا', 'GR', 37.9838, 23.7275, 'Europe/Athens'],
  ['Thessaloniki', 'سالونيك', 'GR', 40.6401, 22.9444, 'Europe/Athens'],
  ['Nicosia', 'نيقوسيا', 'CY', 35.1856, 33.3823, 'Asia/Nicosia'],

  // =========================================================================
  // REST OF EUROPE (all remaining capitals + major cities)
  // =========================================================================
  ['Oslo', 'أوسلو', 'NO', 59.9139, 10.7522, 'Europe/Oslo'],
  ['Copenhagen', 'كوبنهاغن', 'DK', 55.6761, 12.5683, 'Europe/Copenhagen', ['København']],
  ['Helsinki', 'هلسنكي', 'FI', 60.1699, 24.9384, 'Europe/Helsinki'],
  ['Reykjavik', 'ريكيافيك', 'IS', 64.1466, -21.9426, 'Atlantic/Reykjavik', ['Reykjavík']],
  ['Dublin', 'دبلن', 'IE', 53.3498, -6.2603, 'Europe/Dublin'],
  ['Vienna', 'فيينا', 'AT', 48.2082, 16.3738, 'Europe/Vienna', ['Wien']],
  ['Bern', 'برن', 'CH', 46.9480, 7.4474, 'Europe/Zurich', ['Berne']],
  ['Zurich', 'زيورخ', 'CH', 47.3769, 8.5417, 'Europe/Zurich', ['Zürich']],
  ['Geneva', 'جنيف', 'CH', 46.2044, 6.1432, 'Europe/Zurich', ['Genève']],
  ['Luxembourg', 'لوكسمبورغ', 'LU', 49.6116, 6.1319, 'Europe/Luxembourg'],
  ['Madrid', 'مدريد', 'ES', 40.4168, -3.7038, 'Europe/Madrid'],
  ['Barcelona', 'برشلونة', 'ES', 41.3874, 2.1686, 'Europe/Madrid'],
  ['Valencia', 'بلنسية', 'ES', 39.4699, -0.3763, 'Europe/Madrid', ['فالنسيا']],
  ['Seville', 'إشبيلية', 'ES', 37.3891, -5.9845, 'Europe/Madrid', ['Sevilla']],
  ['Granada', 'غرناطة', 'ES', 37.1773, -3.5986, 'Europe/Madrid'],
  ['Cordoba', 'قرطبة', 'ES', 37.8882, -4.7794, 'Europe/Madrid', ['Córdoba']],
  ['Lisbon', 'لشبونة', 'PT', 38.7223, -9.1393, 'Europe/Lisbon', ['Lisboa']],
  ['Rome', 'روما', 'IT', 41.9028, 12.4964, 'Europe/Rome', ['Roma']],
  ['Milan', 'ميلانو', 'IT', 45.4642, 9.1900, 'Europe/Rome', ['Milano']],
  ['Naples', 'نابولي', 'IT', 40.8518, 14.2681, 'Europe/Rome', ['Napoli']],
  ['Turin', 'تورينو', 'IT', 45.0703, 7.6869, 'Europe/Rome', ['Torino']],
  ['Palermo', 'باليرمو', 'IT', 38.1157, 13.3615, 'Europe/Rome'],
  ['Valletta', 'فاليتا', 'MT', 35.8989, 14.5146, 'Europe/Malta'],
  ['Warsaw', 'وارسو', 'PL', 52.2297, 21.0122, 'Europe/Warsaw', ['Warszawa']],
  ['Prague', 'براغ', 'CZ', 50.0755, 14.4378, 'Europe/Prague', ['Praha']],
  ['Bratislava', 'براتيسلافا', 'SK', 48.1486, 17.1077, 'Europe/Bratislava'],
  ['Budapest', 'بودابست', 'HU', 47.4979, 19.0402, 'Europe/Budapest'],
  ['Kyiv', 'كييف', 'UA', 50.4501, 30.5234, 'Europe/Kyiv', ['Kiev']],
  ['Minsk', 'مينسك', 'BY', 53.9006, 27.5590, 'Europe/Minsk'],
  ['Chisinau', 'كيشيناو', 'MD', 47.0105, 28.8638, 'Europe/Chisinau', ['Chișinău']],
  ['Vilnius', 'فيلنيوس', 'LT', 54.6872, 25.2797, 'Europe/Vilnius'],
  ['Riga', 'ريغا', 'LV', 56.9496, 24.1052, 'Europe/Riga'],
  ['Tallinn', 'تالين', 'EE', 59.4370, 24.7536, 'Europe/Tallinn'],
  ['Tbilisi', 'تبليسي', 'GE', 41.7151, 44.8271, 'Asia/Tbilisi'],
  ['Yerevan', 'يريفان', 'AM', 40.1792, 44.4991, 'Asia/Yerevan'],
  ['Andorra la Vella', 'أندورا لا فيلا', 'AD', 42.5063, 1.5218, 'Europe/Andorra'],
  ['Monaco', 'موناكو', 'MC', 43.7384, 7.4246, 'Europe/Monaco'],
  ['San Marino', 'سان مارينو', 'SM', 43.9356, 12.4473, 'Europe/San_Marino'],
  ['Vaduz', 'فادوتس', 'LI', 47.1410, 9.5209, 'Europe/Vaduz'],

  // =========================================================================
  // USA, CANADA, AUSTRALIA & NEW ZEALAND
  // =========================================================================
  ['Washington', 'واشنطن', 'US', 38.9072, -77.0369, 'America/New_York', ['Washington DC', 'Washington, D.C.']],
  ['New York', 'نيويورك', 'US', 40.7128, -74.0060, 'America/New_York', ['New York City', 'NYC']],
  ['Chicago', 'شيكاغو', 'US', 41.8781, -87.6298, 'America/Chicago'],
  ['Los Angeles', 'لوس أنجلوس', 'US', 34.0522, -118.2437, 'America/Los_Angeles'],
  ['Houston', 'هيوستن', 'US', 29.7604, -95.3698, 'America/Chicago'],
  ['Dallas', 'دالاس', 'US', 32.7767, -96.7970, 'America/Chicago'],
  ['Dearborn', 'ديربورن', 'US', 42.3223, -83.1763, 'America/Detroit'],
  ['Detroit', 'ديترويت', 'US', 42.3314, -83.0458, 'America/Detroit'],
  ['Philadelphia', 'فيلادلفيا', 'US', 39.9526, -75.1652, 'America/New_York'],
  ['Atlanta', 'أتلانتا', 'US', 33.7490, -84.3880, 'America/New_York'],
  ['Boston', 'بوسطن', 'US', 42.3601, -71.0589, 'America/New_York'],
  ['Minneapolis', 'مينيابوليس', 'US', 44.9778, -93.2650, 'America/Chicago'],
  ['San Francisco', 'سان فرانسيسكو', 'US', 37.7749, -122.4194, 'America/Los_Angeles'],
  ['San Jose', 'سان خوسيه', 'US', 37.3382, -121.8863, 'America/Los_Angeles'],
  ['Seattle', 'سياتل', 'US', 47.6062, -122.3321, 'America/Los_Angeles'],
  ['Miami', 'ميامي', 'US', 25.7617, -80.1918, 'America/New_York'],
  ['Phoenix', 'فينيكس', 'US', 33.4484, -112.0740, 'America/Phoenix'],
  ['Austin', 'أوستن', 'US', 30.2672, -97.7431, 'America/Chicago'],
  ['San Diego', 'سان دييغو', 'US', 32.7157, -117.1611, 'America/Los_Angeles'],
  ['Paterson', 'باترسون', 'US', 40.9168, -74.1718, 'America/New_York'],
  ['Columbus', 'كولومبوس', 'US', 39.9612, -82.9988, 'America/New_York'],
  ['Indianapolis', 'إنديانابوليس', 'US', 39.7684, -86.1581, 'America/Indiana/Indianapolis'],
  ['Denver', 'دنفر', 'US', 39.7392, -104.9903, 'America/Denver'],
  ['Orlando', 'أورلاندو', 'US', 28.5383, -81.3792, 'America/New_York'],
  ['Raleigh', 'رالي', 'US', 35.7796, -78.6382, 'America/New_York'],

  ['Ottawa', 'أوتاوا', 'CA', 45.4215, -75.6972, 'America/Toronto'],
  ['Toronto', 'تورونتو', 'CA', 43.6532, -79.3832, 'America/Toronto'],
  ['Montreal', 'مونتريال', 'CA', 45.5017, -73.5673, 'America/Toronto', ['Montréal']],
  ['Mississauga', 'ميسيساغا', 'CA', 43.5890, -79.6441, 'America/Toronto'],
  ['Calgary', 'كالغاري', 'CA', 51.0447, -114.0719, 'America/Edmonton'],
  ['Edmonton', 'إدمونتون', 'CA', 53.5461, -113.4938, 'America/Edmonton'],
  ['Vancouver', 'فانكوفر', 'CA', 49.2827, -123.1207, 'America/Vancouver'],
  ['Winnipeg', 'وينيبيغ', 'CA', 49.8951, -97.1384, 'America/Winnipeg'],
  ['Halifax', 'هاليفاكس', 'CA', 44.6488, -63.5752, 'America/Halifax'],

  ['Canberra', 'كانبرا', 'AU', -35.2809, 149.1300, 'Australia/Sydney'],
  ['Sydney', 'سيدني', 'AU', -33.8688, 151.2093, 'Australia/Sydney'],
  ['Melbourne', 'ملبورن', 'AU', -37.8136, 144.9631, 'Australia/Melbourne'],
  ['Brisbane', 'بريزبان', 'AU', -27.4705, 153.0260, 'Australia/Brisbane'],
  ['Perth', 'بيرث', 'AU', -31.9505, 115.8605, 'Australia/Perth'],
  ['Adelaide', 'أديلايد', 'AU', -34.9285, 138.6007, 'Australia/Adelaide'],
  ['Wellington', 'ويلينغتون', 'NZ', -41.2865, 174.7762, 'Pacific/Auckland'],
  ['Auckland', 'أوكلاند', 'NZ', -36.8485, 174.7633, 'Pacific/Auckland'],

  // =========================================================================
  // REST OF ASIA & OCEANIA (all remaining capitals + key Muslim-community cities)
  // =========================================================================
  ['Beijing', 'بكين', 'CN', 39.9042, 116.4074, 'Asia/Shanghai', ['Peking']],
  ['Shanghai', 'شنغهاي', 'CN', 31.2304, 121.4737, 'Asia/Shanghai'],
  ['Guangzhou', 'غوانغتشو', 'CN', 23.1291, 113.2644, 'Asia/Shanghai'],
  ['Urumqi', 'أورومتشي', 'CN', 43.8256, 87.6168, 'Asia/Shanghai', ['Ürümqi']],
  ['Hong Kong', 'هونغ كونغ', 'HK', 22.3193, 114.1694, 'Asia/Hong_Kong'],
  ['Taipei', 'تايبيه', 'TW', 25.0330, 121.5654, 'Asia/Taipei'],
  ['Tokyo', 'طوكيو', 'JP', 35.6762, 139.6503, 'Asia/Tokyo'],
  ['Osaka', 'أوساكا', 'JP', 34.6937, 135.5023, 'Asia/Tokyo'],
  ['Seoul', 'سيول', 'KR', 37.5665, 126.9780, 'Asia/Seoul'],
  ['Pyongyang', 'بيونغيانغ', 'KP', 39.0392, 125.7625, 'Asia/Pyongyang'],
  ['Ulaanbaatar', 'أولان باتور', 'MN', 47.8864, 106.9057, 'Asia/Ulaanbaatar'],
  ['Kathmandu', 'كاتماندو', 'NP', 27.7172, 85.3240, 'Asia/Kathmandu'],
  ['Thimphu', 'تيمفو', 'BT', 27.4728, 89.6390, 'Asia/Thimphu'],
  ['Colombo', 'كولومبو', 'LK', 6.9271, 79.8612, 'Asia/Colombo'],
  ['Male', 'ماليه', 'MV', 4.1755, 73.5093, 'Indian/Maldives', ['Malé']],
  ['Naypyidaw', 'نايبيداو', 'MM', 19.7633, 96.0785, 'Asia/Yangon'],
  ['Yangon', 'يانغون', 'MM', 16.8661, 96.1951, 'Asia/Yangon', ['Rangoon']],
  ['Bangkok', 'بانكوك', 'TH', 13.7563, 100.5018, 'Asia/Bangkok'],
  ['Hanoi', 'هانوي', 'VN', 21.0285, 105.8542, 'Asia/Ho_Chi_Minh'],
  ['Ho Chi Minh City', 'مدينة هو تشي منه', 'VN', 10.8231, 106.6297, 'Asia/Ho_Chi_Minh', ['Saigon']],
  ['Phnom Penh', 'بنوم بنه', 'KH', 11.5564, 104.9282, 'Asia/Phnom_Penh'],
  ['Vientiane', 'فيينتيان', 'LA', 17.9757, 102.6331, 'Asia/Vientiane'],
  ['Manila', 'مانيلا', 'PH', 14.5995, 120.9842, 'Asia/Manila'],
  ['Dili', 'ديلي', 'TL', -8.5569, 125.5603, 'Asia/Dili'],
  ['Port Moresby', 'بورت مورسبي', 'PG', -9.4438, 147.1803, 'Pacific/Port_Moresby'],
  ['Suva', 'سوفا', 'FJ', -18.1416, 178.4419, 'Pacific/Fiji'],
  ['Honiara', 'هونيارا', 'SB', -9.4456, 159.9729, 'Pacific/Guadalcanal'],
  ['Port Vila', 'بورت فيلا', 'VU', -17.7333, 168.3273, 'Pacific/Efate'],
  ['Apia', 'أبيا', 'WS', -13.8333, -171.7667, 'Pacific/Apia'],
  ["Nuku'alofa", 'نوكو ألوفا', 'TO', -21.1393, -175.2049, 'Pacific/Tongatapu', ['Nukualofa']],
  ['South Tarawa', 'تاراوا', 'KI', 1.3291, 172.9790, 'Pacific/Tarawa', ['Tarawa']],
  ['Funafuti', 'فونافوتي', 'TV', -8.5211, 179.1962, 'Pacific/Funafuti'],
  ['Majuro', 'ماجورو', 'MH', 7.0897, 171.3803, 'Pacific/Majuro'],
  ['Palikir', 'باليكير', 'FM', 6.9248, 158.1611, 'Pacific/Pohnpei'],
  ['Ngerulmud', 'نغيرولمود', 'PW', 7.5006, 134.6242, 'Pacific/Palau'],
  ['Yaren', 'يارين', 'NR', -0.5477, 166.9209, 'Pacific/Nauru'],

  // =========================================================================
  // LATIN AMERICA & CARIBBEAN (all remaining capitals + major cities)
  // =========================================================================
  ['Mexico City', 'مكسيكو سيتي', 'MX', 19.4326, -99.1332, 'America/Mexico_City', ['Ciudad de México']],
  ['Guatemala City', 'غواتيمالا', 'GT', 14.6349, -90.5069, 'America/Guatemala'],
  ['Belmopan', 'بلموبان', 'BZ', 17.2510, -88.7590, 'America/Belize'],
  ['San Salvador', 'سان سلفادور', 'SV', 13.6929, -89.2182, 'America/El_Salvador'],
  ['Tegucigalpa', 'تيغوسيغالبا', 'HN', 14.0723, -87.1921, 'America/Tegucigalpa'],
  ['Managua', 'ماناغوا', 'NI', 12.1150, -86.2362, 'America/Managua'],
  ['San Jose', 'سان خوسيه', 'CR', 9.9281, -84.0907, 'America/Costa_Rica', ['San José']],
  ['Panama City', 'بنما', 'PA', 8.9824, -79.5199, 'America/Panama'],
  ['Havana', 'هافانا', 'CU', 23.1136, -82.3666, 'America/Havana', ['La Habana']],
  ['Kingston', 'كينغستون', 'JM', 17.9712, -76.7936, 'America/Jamaica'],
  ['Port-au-Prince', 'بورت أو برانس', 'HT', 18.5944, -72.3074, 'America/Port-au-Prince'],
  ['Santo Domingo', 'سانتو دومينغو', 'DO', 18.4861, -69.9312, 'America/Santo_Domingo'],
  ['Nassau', 'ناسو', 'BS', 25.0343, -77.3963, 'America/Nassau'],
  ['Bridgetown', 'بريدجتاون', 'BB', 13.0969, -59.6145, 'America/Barbados'],
  ['Port of Spain', 'بورت أوف سبين', 'TT', 10.6596, -61.5086, 'America/Port_of_Spain'],
  ["St. George's", 'سانت جورج', 'GD', 12.0561, -61.7488, 'America/Grenada'],
  ['Castries', 'كاستريس', 'LC', 14.0101, -60.9875, 'America/St_Lucia'],
  ['Kingstown', 'كينغستاون', 'VC', 13.1587, -61.2248, 'America/St_Vincent'],
  ['Roseau', 'روسو', 'DM', 15.3010, -61.3870, 'America/Dominica'],
  ["St. John's", 'سانت جونز', 'AG', 17.1274, -61.8468, 'America/Antigua'],
  ['Basseterre', 'باستير', 'KN', 17.3026, -62.7177, 'America/St_Kitts'],

  ['Bogota', 'بوغوتا', 'CO', 4.7110, -74.0721, 'America/Bogota', ['Bogotá']],
  ['Caracas', 'كاراكاس', 'VE', 10.4806, -66.9036, 'America/Caracas'],
  ['Georgetown', 'جورجتاون', 'GY', 6.8013, -58.1551, 'America/Guyana'],
  ['Paramaribo', 'باراماريبو', 'SR', 5.8520, -55.2038, 'America/Paramaribo'],
  ['Quito', 'كيتو', 'EC', -0.1807, -78.4678, 'America/Guayaquil'],
  ['Lima', 'ليما', 'PE', -12.0464, -77.0428, 'America/Lima'],
  ['La Paz', 'لاباز', 'BO', -16.4897, -68.1193, 'America/La_Paz'],
  ['Sucre', 'سوكري', 'BO', -19.0196, -65.2619, 'America/La_Paz'],
  ['Brasilia', 'برازيليا', 'BR', -15.7975, -47.8919, 'America/Sao_Paulo', ['Brasília']],
  ['Sao Paulo', 'ساو باولو', 'BR', -23.5505, -46.6333, 'America/Sao_Paulo', ['São Paulo']],
  ['Rio de Janeiro', 'ريو دي جانيرو', 'BR', -22.9068, -43.1729, 'America/Sao_Paulo'],
  ['Asuncion', 'أسونسيون', 'PY', -25.2637, -57.5759, 'America/Asuncion', ['Asunción']],
  ['Santiago', 'سانتياغو', 'CL', -33.4489, -70.6693, 'America/Santiago'],
  ['Buenos Aires', 'بوينس آيرس', 'AR', -34.6037, -58.3816, 'America/Argentina/Buenos_Aires'],
  ['Montevideo', 'مونتيفيديو', 'UY', -34.9011, -56.1645, 'America/Montevideo'],
];

export const PRAYER_PLACES: readonly PrayerPlace[] = RAW_PLACES.map(
  ([en, ar, country, lat, lon, tz, aliases]) =>
    aliases && aliases.length > 0
      ? { en, ar, country, lat, lon, tz, aliases }
      : { en, ar, country, lat, lon, tz }
);

const regionDisplayCache: Record<'en' | 'ar', Map<string, string>> = {
  en: new Map(),
  ar: new Map(),
};

let regionDisplayNames: Record<'en' | 'ar', Intl.DisplayNames | null> | null = null;

function getRegionDisplayNames(lang: 'en' | 'ar'): Intl.DisplayNames | null {
  if (!regionDisplayNames) {
    try {
      regionDisplayNames = {
        en: new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }),
        ar: new Intl.DisplayNames(['ar'], { type: 'region', fallback: 'none' }),
      };
    } catch {
      regionDisplayNames = { en: null, ar: null };
    }
  }
  return regionDisplayNames[lang];
}

/** Country name for an ISO 3166-1 alpha-2 code via Intl.DisplayNames. */
export function prayerPlaceCountryName(countryCode: string, lang: 'ar' | 'en'): string {
  const code = (countryCode || '').trim().toUpperCase();
  if (!code) return '';
  const cache = regionDisplayCache[lang];
  const cached = cache.get(code);
  if (cached !== undefined) return cached;
  let resolved = code;
  try {
    const name = getRegionDisplayNames(lang)?.of(code);
    if (name) resolved = name;
  } catch {
    // keep code fallback
  }
  cache.set(code, resolved);
  return resolved;
}

/** Formats a place as "Cairo, Egypt" (en) or "القاهرة، مصر" (ar). */
export function formatPrayerPlace(place: PrayerPlace, lang: 'ar' | 'en'): string {
  const city = lang === 'ar' ? place.ar : place.en;
  const country = prayerPlaceCountryName(place.country, lang);
  if (!country) return city;
  return lang === 'ar' ? `${city}، ${country}` : `${city}, ${country}`;
}

/**
 * Normalizes a place name or query for search:
 * ignores case, Latin accents, Arabic tashkeel/tatweel, ا/أ/إ/آ, ى/ي, ة/ه,
 * punctuation, and a leading Arabic ال.
 */
export function normalizePrayerPlaceText(input: string): string {
  let s = (input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/['’`\-_.,،/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Strip leading Arabic definite article ال when at least 2 characters remain
  s = s.replace(/^ال(?=\S{2})/, '');
  return s;
}

interface IndexedPlace {
  place: PrayerPlace;
  names: string[]; // normalized en, ar, aliases (unique)
  enCountry: string;
  arCountry: string;
  fullEn: string;
  fullAr: string;
}

let indexedPlacesCache: IndexedPlace[] | null = null;

function getIndexedPlaces(): IndexedPlace[] {
  if (indexedPlacesCache) return indexedPlacesCache;
  indexedPlacesCache = PRAYER_PLACES.map((place) => {
    const rawNames = [place.en, place.ar, ...(place.aliases ?? [])];
    const names = Array.from(new Set(rawNames.map(normalizePrayerPlaceText).filter(Boolean)));
    const enCountry = normalizePrayerPlaceText(prayerPlaceCountryName(place.country, 'en'));
    const arCountry = normalizePrayerPlaceText(prayerPlaceCountryName(place.country, 'ar'));
    const enNorm = normalizePrayerPlaceText(place.en);
    const arNorm = normalizePrayerPlaceText(place.ar);
    return {
      place,
      names,
      enCountry,
      arCountry,
      fullEn: `${enNorm} ${enCountry}`.trim(),
      fullAr: `${arNorm} ${arCountry}`.trim(),
    };
  });
  return indexedPlacesCache;
}

/**
 * Searches the offline place list. Prefers exact matches, then names beginning with
 * the query, then word-prefix matches, then substring/country matches.
 */
export function searchPrayerPlaces(query: string, limit = 8): PrayerPlace[] {
  const q = normalizePrayerPlaceText(query);
  if (!q) return [];

  const tokens = q.split(' ').filter(Boolean);
  const scored: Array<{ place: PrayerPlace; tier: number; length: number }> = [];

  for (const item of getIndexedPlaces()) {
    let tier = 99;

    // Tier 0: exact match on a town name or "town country"
    if (
      item.names.includes(q) ||
      item.fullEn === q ||
      item.fullAr === q
    ) {
      tier = 0;
    }
    // Tier 1: a town name begins with the query
    else if (item.names.some((name) => name.startsWith(q))) {
      tier = 1;
    }
    // Tier 2: full label begins with query, or a word inside a town name begins with query
    else if (
      item.fullEn.startsWith(q) ||
      item.fullAr.startsWith(q) ||
      item.names.some((name) => name.split(' ').some((word) => word.startsWith(q)))
    ) {
      tier = 2;
    }
    // Tier 3: substring in town name or country begins with query
    else if (
      item.names.some((name) => name.includes(q)) ||
      item.enCountry.startsWith(q) ||
      item.arCountry.startsWith(q)
    ) {
      tier = 3;
    }
    // Tier 4: multi-token match across names + country (e.g. "tripoli lib" or "القاهرة مصر")
    else if (tokens.length > 1) {
      const hay = [...item.names, item.enCountry, item.arCountry, item.place.country.toLowerCase()].join(' ');
      if (tokens.every((tok) => hay.includes(tok))) {
        tier = 4;
      }
    }

    if (tier < 99) {
      scored.push({ place: item.place, tier, length: item.place.en.length });
    }
  }

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.length !== b.length) return a.length - b.length;
    return a.place.en.localeCompare(b.place.en);
  });

  return scored.slice(0, Math.max(0, limit)).map((entry) => entry.place);
}

/**
 * Finds all towns whose name (English, Arabic, or alias) matches the typed text exactly.
 * Also supports "Town, Country" / "المدينة، البلد" disambiguation.
 */
export function findExactPrayerPlaces(query: string): PrayerPlace[] {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];

  const commaParts = trimmed.split(/[,،]/).map((part) => part.trim()).filter(Boolean);
  if (commaParts.length >= 2) {
    const cityQ = normalizePrayerPlaceText(commaParts[0]);
    const countryQ = normalizePrayerPlaceText(commaParts.slice(1).join(' '));
    if (!cityQ) return [];
    return getIndexedPlaces()
      .filter(
        (item) =>
          item.names.includes(cityQ) &&
          (item.enCountry === countryQ ||
            item.arCountry === countryQ ||
            item.place.country.toLowerCase() === countryQ)
      )
      .map((item) => item.place);
  }

  const q = normalizePrayerPlaceText(trimmed);
  if (!q) return [];
  return getIndexedPlaces()
    .filter((item) => item.names.includes(q) || item.fullEn === q || item.fullAr === q)
    .map((item) => item.place);
}

/** Returns true if the given name refers to Makkah (Makkah, Mecca, مكة, مكة المكرمة, etc.). */
export function isMakkahName(name: string | undefined): boolean {
  if (!name || !name.trim()) return false;
  return findExactPrayerPlaces(name).some((place) => place.en === 'Makkah' && place.country === 'SA');
}

/** Haversine distance in kilometers between two WGS-84 coordinates. */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Finds the nearest town in the offline list within `maxDistanceKm` (default 30 km).
 */
export function findNearestPrayerPlace(
  lat: number,
  lon: number,
  maxDistanceKm = 30
): { place: PrayerPlace; distanceKm: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best: { place: PrayerPlace; distanceKm: number } | null = null;
  for (const place of PRAYER_PLACES) {
    const d = distanceKm(lat, lon, place.lat, place.lon);
    if (d <= maxDistanceKm && (!best || d < best.distanceKm)) {
      best = { place, distanceKm: d };
    }
  }
  return best;
}

/**
 * Looks up a place's Arabic name from an English city name (and optional English country name).
 */
export function lookupArabicCityName(cityEn: string, countryEn?: string): string | undefined {
  const trimmed = (cityEn || '').trim();
  if (!trimmed) return undefined;
  const cityQ = normalizePrayerPlaceText(trimmed);
  if (!cityQ) return undefined;
  const countryQ = countryEn ? normalizePrayerPlaceText(countryEn) : '';

  const indexed = getIndexedPlaces();
  if (countryQ) {
    const exactBoth = indexed.find(
      (item) =>
        item.names.includes(cityQ) &&
        (item.enCountry === countryQ || item.place.country.toLowerCase() === countryQ)
    );
    if (exactBoth) return exactBoth.place.ar;
  }
  const exactCity = indexed.find((item) => item.names.includes(cityQ));
  return exactCity?.place.ar;
}
