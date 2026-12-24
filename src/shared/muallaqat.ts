/**
 * KEY-811: the ten Mu'allaqat in the poetry collection, in their usual order. A poem is known by its poet and its page at the
 * source, not by its number, which can differ from one pack to another. The collection holds some of them more than once;
 * these are the vowelled texts.
 */
const at = 'https://www.aldiwan.net/';
export const MUALLAQAT: readonly { poet: string; poem: string }[] = [
  { poet: `${at}cat-poet-imru-alqays`, poem: `${at}poem50.html` }, // امرؤ القيس: قفا نبك
  { poet: `${at}cat-poet-tarafa-ibn-al-abd`, poem: `${at}poem20973.html` }, // طرفة: لخولة أطلال
  { poet: `${at}cat-poet-zuhair-bin-abi-salma`, poem: `${at}poem25065.html` }, // زهير: أمن أم أوفى
  { poet: `${at}cat-poet-labid-ibn-rabiah`, poem: `${at}poem21196.html` }, // لبيد: عفت الديار
  { poet: `${at}cat-poet-amr-ibn-kulthum`, poem: `${at}poem311.html` }, // عمرو بن كلثوم: ألا هبي بصحنك
  { poet: `${at}cat-poet-antar-bin-shaddad`, poem: `${at}poem85.html` }, // عنترة: هل غادر الشعراء
  { poet: `${at}cat-poet-harith-bin-halzh`, poem: `${at}poem375.html` }, // الحارث بن حلزة: آذنتنا ببينها أسماء
  { poet: `${at}cat-poet-al-asha`, poem: `${at}poem21969.html` }, // الأعشى: ودع هريرة
  { poet: `${at}cat-poet-nabgh-alzpiani`, poem: `${at}poem2003.html` }, // النابغة: يا دار مية
  { poet: `${at}cat-poet-abid-ibn-al-abras`, poem: `${at}poem45286.html` }, // عبيد بن الأبرص: أقفر من أهله ملحوب
];
