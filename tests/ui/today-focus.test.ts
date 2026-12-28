import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import {
  dayHash,
  moveInOrder,
  orderTodayBooks,
  pickHadithOfDay,
  summarizeDue,
} from '../../src/shared/today-focus';
import { sharhExplanation } from '../../src/shared/today-focus';
import { formatRemaining, resumePage, TodayFocus } from '../../src/renderer/components/dashboard/TodayFocus';
import { buildPrayerStatusSnapshot, DEFAULT_ATHAN_SETTINGS } from '../../src/shared/athan-calculator';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { translations } from '../../src/renderer/translations';
import type { SunnahCatalog } from '../../src/shared/types/sunnah';
import type { BookItem } from '../../src/shared/types/work';

const catalog = (collections: SunnahCatalog['collections']): SunnahCatalog => ({
  version: 1, sha256: 'x', importedAt: '', hadithCount: 0, collections,
});

test('hadith of the day is stable for a date, changes across days and walks into the right chapter', () => {
  const cat = catalog([
    { id: 'Bukhari', hadithCount: 10, chapters: [
      { number: 1, title: { ar: 'أ', en: 'A' }, hadithCount: 4 },
      { number: 2, title: { ar: 'ب', en: 'B' }, hadithCount: 0 },
      { number: 3, title: { ar: 'ج', en: 'C' }, hadithCount: 6 },
    ] },
  ]);
  const a = pickHadithOfDay(cat, '2026-12-14');
  assert.deepEqual(a, pickHadithOfDay(cat, '2026-12-14'));
  assert.ok(a && a.collection === 'Bukhari' && [1, 3].includes(a.chapter));
  assert.ok(a && a.offset < (a.chapter === 1 ? 4 : 6));
  const days = new Set(Array.from({ length: 20 }, (_, i) => JSON.stringify(pickHadithOfDay(cat, `2026-12-${String(i + 1).padStart(2, '0')}`))));
  assert.ok(days.size > 3, 'different days should give different hadith');
  assert.equal(dayHash('2026-12-14'), dayHash('2026-12-14'));
});

test('hadith of the day falls back to Muslim and is null without an authenticated collection', () => {
  assert.equal(pickHadithOfDay(null, '2026-12-14'), null);
  assert.equal(pickHadithOfDay(catalog([{ id: 'AbuDaud', hadithCount: 5, chapters: [{ number: 1, title: { ar: '', en: '' }, hadithCount: 5 }] }]), '2026-12-14'), null);
  const muslim = pickHadithOfDay(catalog([{ id: 'Muslim', hadithCount: 2, chapters: [{ number: 7, title: { ar: '', en: '' }, hadithCount: 2 }] }]), '2026-12-14');
  assert.equal(muslim?.collection, 'Muslim');
  assert.equal(muslim?.chapter, 7);
});

test('today books follow the saved order first, then the most recently opened, and skip unread books', () => {
  const ids = orderTodayBooks([
    { id: 'a', active: true, lastOpenMs: 100 },
    { id: 'b', active: true, lastOpenMs: 300 },
    { id: 'c', active: false, lastOpenMs: 999 },
    { id: 'd', active: true, lastOpenMs: 200 },
  ], ['d', 'gone', 'c']);
  assert.deepEqual(ids, ['d', 'b', 'a']);
  assert.deepEqual(moveInOrder(ids, 'a', -1), ['d', 'a', 'b']);
  assert.deepEqual(moveInOrder(ids, 'd', -1), ids);
  assert.deepEqual(moveInOrder(ids, 'missing', 1), ids);
});

test('due summary stays calm and hides on day one', () => {
  assert.equal(summarizeDue(null).noCardsYet, true);
  assert.equal(summarizeDue({ due: 0, nextDue: null, reviewedToday: 0 }).noCardsYet, true);
  const caughtUp = summarizeDue({ due: 0, nextDue: '2026-12-15', reviewedToday: 4 });
  assert.equal(caughtUp.noCardsYet, false);
  assert.equal(caughtUp.total, 0);
  const s = summarizeDue({ due: 12, newCount: 4, nextDue: null, reviewedToday: 0 });
  assert.deepEqual([s.total, s.newCount, s.reviewCount, s.minutes], [12, 4, 8, 2]);
  assert.equal(summarizeDue({ due: 1, nextDue: null, reviewedToday: 0 }).minutes, 1);
});

test('resume page reads numbers and JSON positions, and ignores EPUB positions', () => {
  assert.equal(resumePage('45'), 45);
  assert.equal(resumePage(JSON.stringify({ page: 12 })), 12);
  assert.equal(resumePage('epubcfi(/6/4)'), 0);
  assert.equal(resumePage(undefined), 0);
});

async function renderToday(lang: 'ar' | 'en', books: BookItem[], extra: Record<string, unknown>, props: Record<string, unknown> = {}) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const store = new Map<string, unknown>();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: window });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: window.document });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: true });
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => books,
      getAllNotes: async () => [],
      categories: { getTree: async () => [] },
      tags: { getAll: async () => [] },
      settings: { get: async (k: string, d: unknown) => (store.has(k) ? store.get(k) : d), set: async (k: string, v: unknown) => { store.set(k, v); } },
      ...extra,
    },
  });
  let workspace!: ReturnType<typeof useWorkspace>;
  let added = 0;
  function Harness() {
    workspace = useWorkspace();
    return createElement(TodayFocus, { onAddBooks: () => { added++; }, ...props });
  }
  const root = createRoot(window.document.getElementById('root')!);
  await act(async () => { root.render(createElement(WorkspaceProvider, null, createElement(Harness))); });
  if (lang === 'en') await act(async () => workspace.toggleLanguage());
  await act(async () => { await new Promise(r => setTimeout(r, 60)); });
  return { window, root, store, workspace: () => workspace, added: () => added };
}

for (const lang of ['ar', 'en'] as const) {
  test(`Today focus shows hadith, ordered books and due cards in ${lang}`, async () => {
    const book = (id: string, title: string, page: number): BookItem => ({
      id, title, author: 'مؤلف', format: 'digital', digitalFormat: 'pdf', filePath: `D:\\${id}.pdf`,
      readingStatus: 'reading', readingProgress: 10, lastReadLocation: JSON.stringify({ page }), categories: [],
    } as BookItem);
    const books = [book('b1', 'الموافقات', 114), book('b2', 'Fath al-Bari', 3), book('b3', 'المغني', 7), book('b4', 'الرسالة', 2)];
    const env = await renderToday(lang, books, {
      sunnah: {
        catalog: async () => ({ ok: true, data: catalog([{ id: 'Bukhari', hadithCount: 1, chapters: [{ number: 1, title: { ar: 'بدء الوحي', en: 'Revelation' }, hadithCount: 1 }] }]) }),
        chapter: async () => ({ ok: true, data: { number: 1, title: { ar: 'بدء الوحي', en: 'Revelation' }, hadithCount: 1, collection: 'Bukhari', hadiths: [{
          id: 'h1', number: '1', section: { number: '1', title: { ar: '', en: '' } }, comment: '', grade: { ar: '', en: '' }, researchId: 7,
          text: { ar: { full: '', isnad: '', matn: 'إنما الأعمال بالنيات' }, en: { full: '', isnad: '', matn: 'Actions are by intentions' } },
        }] } }),
        research: async () => ({ ok: true, data: { commentary: 'أي إنما صحة الأعمال بالنيات', title: 'فتح الباري', author: 'ابن حجر' } }),
      },
      knowledgeCards: { reviewQueue: async () => ({ cards: [], due: 12, newCount: 4, nextDue: null, reviewedToday: 0 }) },
    }, {
      quran: createElement('div', { 'data-fake-quran': '' }, 'Quran'),
      prayer: buildPrayerStatusSnapshot(DEFAULT_ATHAN_SETTINGS, new Date('2026-03-20T10:00:00Z')),
    });
    const doc = env.window.document;
    try {
      const hadith = doc.querySelector('[data-today-hadith]');
      assert.ok(hadith, 'hadith card');
      assert.ok(hadith.textContent?.includes('إنما الأعمال بالنيات'));
      assert.equal(hadith.textContent?.includes('Actions are by intentions'), lang === 'en');
      // Arabic shows the sharh under the hadith; English shows the translation instead.
      const sharh = doc.querySelector('[data-today-hadith-sharh]');
      assert.equal(Boolean(sharh), lang === 'ar');
      if (sharh) assert.ok(sharh.textContent?.includes('أي إنما صحة الأعمال بالنيات') && sharh.textContent.includes('فتح الباري'));
      // The grid always runs right to left so the Quran sits on the right; cards keep the interface direction.
      assert.equal(doc.querySelector('[data-today-grid]')?.getAttribute('dir'), 'rtl');
      assert.equal(hadith.getAttribute('dir'), lang === 'ar' ? 'rtl' : 'ltr');
      assert.ok(doc.querySelector('[data-today-hadith-source]')?.textContent?.includes(translations[lang].sunnahBukhari));

      // KEY-720: the main view shows only the book to read now; the others are behind "more".
      assert.equal(doc.querySelectorAll('[data-today-book]').length, 1, 'one book in the main view');
      assert.ok(doc.querySelector('[data-today-book-spotlight]'));
      assert.ok(doc.querySelector('[data-today-books-more]')?.textContent?.includes(lang === 'ar' ? '٣' : '3'));
      await act(async () => { (doc.querySelector('[data-today-books-more]') as HTMLButtonElement).click(); });
      const listed = [...doc.querySelectorAll('[data-today-book]')].map(el => el.getAttribute('data-today-book'));
      assert.equal(listed.length, 4, 'the full list after "more"');

      // Move the second book to the top; the order is saved in settings.
      await act(async () => { (doc.querySelector(`[data-today-book-up="${listed[1]}"]`) as HTMLButtonElement).click(); });
      const after = [...doc.querySelectorAll('[data-today-book]')].map(el => el.getAttribute('data-today-book'));
      assert.equal(after[0], listed[1]);
      assert.equal((env.store.get('today.bookOrder.v1') as string[])[0], listed[1]);

      // Compact grid: Quran tall at the start, then hadith, prayer, books and cards; courses sit in their own row (KEY-720).
      const order = [...doc.querySelectorAll('[data-today-grid] > *')].map(el => el.hasAttribute('data-today-quran-slot') ? 'quran' : ['hadith', 'prayer', 'books', 'cards', 'courses'].find(k => el.hasAttribute(`data-today-${k}`)));
      assert.deepEqual(order, ['quran', 'hadith', 'prayer', 'books', 'cards']);
      assert.ok(doc.querySelector('[data-today-courses-row] [data-today-courses]'));
      assert.match(doc.querySelector('[data-today-quran-slot]')!.className, /row-span-2/);
      const prayerCard = doc.querySelector('[data-today-prayer]');
      assert.ok(prayerCard);
      assert.equal(prayerCard.querySelectorAll('[data-today-prayer-slot]').length, 5);
      assert.ok(doc.querySelector('[data-today-prayer-countdown]')?.textContent?.startsWith(translations[lang].todayPrayerIn.split(' ')[0]));
      assert.equal(prayerCard.querySelectorAll('[aria-current="time"]').length <= 1, true);
      assert.ok(doc.querySelector('[data-today-cards-summary]')?.textContent?.includes(lang === 'ar' ? '١٢' : '12'));
      assert.equal(doc.querySelector('[data-today-empty-library]'), null);

      await act(async () => { (doc.querySelector(`[data-today-book-open="b1"]`) as HTMLButtonElement).click(); });
      assert.equal(env.workspace().viewMode, 'reader');
      assert.equal(env.workspace().readingPage, 114);
    } finally {
      await act(async () => env.root.unmount());
    }
  });

  test(`Today focus on day one shows the add-books prompt and no empty boxes in ${lang}`, async () => {
    const paperOnly = { id: 'seed-1', title: 'المقدمة', author: 'ابن خلدون', format: 'physical', categories: [] } as unknown as BookItem;
    const env = await renderToday(lang, [paperOnly], {
      knowledgeCards: { reviewQueue: async () => ({ cards: [], due: 0, nextDue: null, reviewedToday: 0 }) },
    });
    const doc = env.window.document;
    try {
      const empty = doc.querySelector('[data-today-empty-library]');
      assert.ok(empty);
      assert.ok(empty.textContent?.includes(translations[lang].todayEmptyLibraryTitle));
      assert.equal(doc.querySelector('[data-today-cards]'), null, 'no cards panel before the first card');
      assert.equal(doc.querySelector('[data-today-hadith]'), null, 'no hadith card without the Sunnah pack');
      await act(async () => { (doc.querySelector('[data-today-add-first-book]') as HTMLButtonElement).click(); });
      assert.equal(env.added(), 1);
    } finally {
      await act(async () => env.root.unmount());
    }
  });
}

test('the Quran card takes the whole row when no hadith or prayer card stands beside it (KEY-879)', async () => {
  for (const alone of [true, false]) {
    const env = await renderToday('en', [], {}, {
      quran: createElement('div', null, 'Quran'),
      prayer: alone ? null : buildPrayerStatusSnapshot(DEFAULT_ATHAN_SETTINGS, new Date('2026-03-20T10:00:00Z')),
    });
    try {
      const place = env.window.document.querySelector('[data-today-quran-slot]')!.className;
      assert.equal(place.includes('@min-[38rem]:col-span-2'), alone);
      assert.equal(place.includes('@min-[38rem]:row-span-2'), !alone);
    } finally {
      await act(async () => env.root.unmount());
    }
  }
});

test('time to the next prayer reads calmly in both languages', () => {
  assert.equal(formatRemaining(25 * 60, 'en'), '25 min');
  assert.equal(formatRemaining(65 * 60, 'en'), '1 hr 5 min');
  assert.equal(formatRemaining(120 * 60, 'en'), '2 hr');
  assert.equal(formatRemaining(10, 'en'), '1 min');
  assert.match(formatRemaining(25 * 60, 'ar'), /٢٥/);
});

test('the sharh on Today skips the hadith the commentary quotes first', () => {
  const quoted = '2340 - حَدَّثَنَا عُبَيْدُ اللَّهِ بْنُ مُوسَى أَخْبَرَنَا الْأَوْزَاعِيُّ قَالَ النَّبِيُّ: مَنْ كَانَتْ لَهُ أَرْضٌ فَلْيَزْرَعْهَا [الحديث 2340 - طرفه في: 2632]';
  const chain = 'قَوْلُهُ: (حَدَّثَنَا الْحُمَيْدِيُّ) هُوَ أَبُو بَكْرٍ عَبْدُ اللَّهِ بْنُ الزُّبَيْرِ. قَوْلُهُ: (بَابُ) سَقَطَ مِنْ رِوَايَةِ الْأَصِيلِيِّ. ';
  const explanation = 'قَوْلُهُ: (كَانُوا يَزْرَعُونَهَا بِالثُّلُثِ) أَيْ يُكْرُونَ الْأَرْضَ بِجُزْءٍ مِمَّا يَخْرُجُ مِنْهَا.';
  // Starts at the first phrase about the hadith's own words, past the notes on narrators and chapter.
  assert.equal(sharhExplanation(`${quoted}\n${chain}${explanation}`), explanation);
  // Only notes on the chain: start at the first "قوله" anyway (without tashkeel too).
  assert.ok(sharhExplanation(`12 - حدثنا فلان عن فلان قوله: (حدثنا فلان) ${'هو ابن فلان الثقة '.repeat(3)}`).startsWith('قوله:'));
  // Only the quoted hadith (with or without the closing bracket): no sharh shown.
  assert.equal(sharhExplanation(quoted), '');
  assert.equal(sharhExplanation('2783 - حَدَّثَنَا عَلِيُّ بْنُ عَبْدِ اللَّهِ قَالَ: لَا هِجْرَةَ بَعْدَ الْفَتْحِ وَلَكِنْ جِهَادٌ وَنِيَّةٌ.'), '');
  // A short comment that does not quote the hadith stays as it is.
  assert.equal(sharhExplanation('شرح قصير بلا اقتباس للحديث في أوله، يبقى كما هو تماما.'), 'شرح قصير بلا اقتباس للحديث في أوله، يبقى كما هو تماما.');
  assert.equal(sharhExplanation(''), '');
});
