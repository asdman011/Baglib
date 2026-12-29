import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { translations, type TranslationKey } from '../../src/renderer/translations';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui/Toast';
import { SettingsDirectory } from '../../src/renderer/components/layout/SettingsDirectory';
import { QuranTopicDrawer } from '../../src/renderer/components/quran/QuranTopicDrawer';
import { QuranSideList } from '../../src/renderer/components/quran/QuranSideList';
import { QuranOptions } from '../../src/renderer/components/quran/QuranOptions';
import { QuranFrequencyPanel } from '../../src/renderer/components/quran/QuranFrequencyPanel';
import { QuranMushafWorkspace } from '../../src/renderer/components/quran/QuranMushafWorkspace';
import { QuranReaderView } from '../../src/renderer/components/quran/QuranReaderView';
import { useAyahActions } from '../../src/renderer/components/quran/useAyahActions';
import { quranChoiceLabel } from '../../src/renderer/components/quran/quran-choice-labels';
import { quranReferenceLabel } from '../../src/renderer/utils/quran-reference-label';
import type { KhatmahPlan } from '../../src/shared/types/khatmah';
import type { QuranTopic } from '../../src/shared/types/quran';

function makeTranslate(lang: 'ar' | 'en') {
  return (key: TranslationKey, params?: Record<string, string | number>) =>
    Object.entries(params || {}).reduce(
      (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
      translations[lang][key],
    );
}

function setupDom() {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const globals: Record<string, unknown> = {
    window,
    document: window.document,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    ResizeObserver: class { observe() {} disconnect() {} },
  };
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const cleanup = () => {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  };
  return { window, cleanup };
}

test('QRN-20: quranChoiceLabel maps technical file names to plain reader names in ar and en without changing ids', () => {
  assert.equal(quranChoiceLabel({ resourceId: 'mushaf-layout/569', title: 'Ligature Basd SVG Mushaf' }, 'en'), 'Madinah Mushaf');
  assert.equal(quranChoiceLabel({ resourceId: 'mushaf-layout/569', title: 'Ligature Basd SVG Mushaf' }, 'ar'), 'مصحف المدينة');
  assert.equal(quranChoiceLabel({ resourceId: 'recitation/957', title: 'محمود خليل الحصري (مرتل)' }, 'en'), 'Al-Husary');
  assert.equal(quranChoiceLabel({ resourceId: 'recitation/957', title: 'محمود خليل الحصري (مرتل)' }, 'ar'), 'الحصري');
  assert.equal(quranChoiceLabel({ resourceId: 'translation/92', title: 'English Word by Word' }, 'en'), 'English');
  assert.equal(quranChoiceLabel({ resourceId: 'transliteration/71', title: 'English wbw transliteration' }, 'en'), 'Shown under words');
  assert.equal(quranChoiceLabel({ resourceId: 'transliteration/71', title: 'English wbw transliteration' }, 'ar'), 'تحت الكلمات');
  // Fallback cleans file-like titles without touching ids
  assert.equal(quranChoiceLabel({ id: 'custom-1', title: 'Ligature Basd SVG Mushaf' }, 'en'), 'Madinah Mushaf');
});

for (const lang of ['ar', 'en'] as const) {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const t = makeTranslate(lang);

  test(`QRN-05: QuranTopicDrawer lists all subjects with counts before typing in ${lang}`, async () => {
    const { window, cleanup } = setupDom();
    const loadedTopic: QuranTopic = {
      topicId: 10, name: 'Belief', arabicName: 'الإيمان', parentId: null, thematicParentId: null, ontologyParentId: null,
      description: 'Faith in Allah', wikiLink: null, thematic: true, ontology: false, ayahs: [{ surah: 2, ayah: 3 }], relatedTopics: [],
    };
    let selected: QuranTopic | null = null;
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(createElement(QuranTopicDrawer, {
          topics: [],
          activeTopic: null,
          onSelectTopic: topic => { selected = topic; },
          onClearTopic() {},
          onSelectAyah() {},
          onClose() {},
          t,
          lang,
          dir,
          onListTopics: async () => ({ topics: [{ topicId: 10, name: 'Belief', arabicName: 'الإيمان', count: 728 }], total: 1 }),
          onLoadTopics: async () => [loadedTopic],
        }));
      });
      await act(async () => new Promise(r => setTimeout(r, 30)));
      const heading = window.document.querySelector('h2')?.textContent;
      assert.equal(heading, t('quranAllSubjects'));
      const btn = window.document.querySelector<HTMLButtonElement>('[data-quran-all-subject="10"]');
      assert.ok(btn, 'expected subject row before typing');
      assert.ok(btn.textContent?.includes(lang === 'ar' ? 'الإيمان' : 'Belief'));
      assert.ok(!window.document.body.textContent?.includes(t('quranNoTopics')));
      await act(async () => btn.click());
      await act(async () => new Promise(r => setTimeout(r, 10)));
      assert.equal((selected as QuranTopic | null)?.topicId, 10);
    } finally {
      await act(async () => root.unmount());
      cleanup();
    }
  });

  test(`QRN-14: QuranSideList offers searching the text of the Quran when no surah matches in ${lang}`, async () => {
    const { window, cleanup } = setupDom();
    let searched = '';
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(createElement(QuranSideList, {
          side: 'surahs',
          onSide() {},
          onClose() {},
          surahs: [{ number: 1, count: 7, arabic: 'الفاتحة', name: 'Al-Fatihah' }],
          surahPages: [1],
          juzPages: [1],
          now: 1,
          page: 1,
          onGo() {},
          onSearchText: q => { searched = q; },
          lang,
          t,
        }));
      });
      const input = window.document.querySelector<HTMLInputElement>('[data-quran-surah-search]')!;
      const propsKey = Object.keys(input).find(k => k.startsWith('__reactProps$'))!;
      await act(async () => {
        (input as unknown as Record<string, { onChange: (e: unknown) => void }>)[propsKey].onChange({ target: { value: 'zzz' } });
      });
      const empty = window.document.querySelector('[data-quran-surah-empty]');
      assert.ok(empty?.textContent?.includes(t('quranNoSurahMatch', { query: 'zzz' })));
      const action = window.document.querySelector<HTMLButtonElement>('[data-quran-search-text-instead]')!;
      assert.equal(action.textContent, t('quranSearchTextInstead'));
      await act(async () => action.click());
      assert.equal(searched, 'zzz');
    } finally {
      await act(async () => root.unmount());
      cleanup();
    }
  });

  test(`QRN-11: QuranMushafWorkspace shows readable error card with retry when page fails in ${lang}`, async () => {
    const { window, cleanup } = setupDom();
    let retried = 0;
    let openedBooks = false;
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(createElement(QuranMushafWorkspace, {
          pages: new Map(),
          failedPages: new Set([1]),
          onRetryPage: p => { retried = p; },
          onGetMushaf: () => { openedBooks = true; },
          page: 1,
          onPage() {},
          total: 604,
          layout: 'mushaf-1',
          selection: { script: 's', translation: '', tafsir: '', transliteration: '', meanings: '', ayahTransliteration: '' },
          metadata: { derived: false },
          surahs: [{ number: 1, count: 7, arabic: 'الفاتحة', name: 'Al-Fatihah' }],
          t,
          lang,
          dir,
          view: { themes: false, zoom: 100, floating: false },
          onZoom() {},
          selected: null,
          onSelect() {},
          actions: { more() {}, lists() {}, place() {}, highlight() {}, note() {}, comment() {}, copy() {}, extra() {}, extras: [], isSaved: () => false, marked: () => false },
          menu: () => [],
          onMenu() {},
          word: { show() {}, release() {}, clear() {} },
          highlights: [],
          notes: [],
          onOpenNotes() {},
          places: [],
          onOpenPlaces() {},
          labelOf: () => '',
          onOpenVerse() {},
        }));
      });
      const errCard = window.document.querySelector('[data-quran-page-error="1"]');
      assert.ok(errCard, 'expected error card instead of infinite skeleton');
      assert.equal(window.document.querySelector('[data-quran-page-skeleton]'), null);
      assert.ok(errCard.textContent?.includes(t('quranPageErrorTitle')));
      assert.ok(errCard.textContent?.includes(t('quranPageErrorBody')));
      await act(async () => window.document.querySelector<HTMLButtonElement>('[data-quran-page-retry]')!.click());
      assert.equal(retried, 1);
      await act(async () => window.document.querySelector<HTMLButtonElement>('[data-quran-page-get-mushaf]')!.click());
      assert.equal(openedBooks, true);
    } finally {
      await act(async () => root.unmount());
      cleanup();
    }
  });

  test(`QRN-19: QuranOptions shows plain themes note and removes greyed Arabic radio in ${lang}`, async () => {
    const { window, cleanup } = setupDom();
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(createElement(QuranOptions, {
          themes: false,
          onThemes() {},
          floating: true,
          onFloating() {},
          onLists() {},
          meaning: 'off',
          onMeaning() {},
          gharib: null,
          fullscreen: false,
          onFullscreen() {},
          onIntro() {},
          onPlace() {},
          onSettings() {},
          choices: [],
          t,
        }));
      });
      await act(async () => window.document.querySelector<HTMLButtonElement>('[data-quran-options]')!.click());
      assert.equal(window.document.querySelector('[data-quran-themes-in-choice]'), null);
      const note = window.document.querySelector('[data-quran-themes-note]');
      assert.equal(note?.textContent, t('quranThemesEnglishNote'));
    } finally {
      await act(async () => root.unmount());
      cleanup();
    }
  });

  test(`QRN-18: QuranFrequencyPanel renders one tool row with dir="auto" search in ${lang}`, async () => {
    const { window, cleanup } = setupDom();
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [], getAllNotes: async () => [], getCategoryTree: async () => [],
        quran: { frequency: async () => ({ ok: true, data: { family: 'root', total: 10, distinct: 1, rows: [{ text: 'ر ب ب', count: 10 }] } }) },
      },
    });
    let workspace!: ReturnType<typeof useWorkspace>;
    function Harness() { workspace = useWorkspace(); return createElement(QuranFrequencyPanel); }
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness))));
      if (lang === 'en') await act(async () => workspace.toggleLanguage());
      const bar = window.document.querySelector('[data-quran-frequency-bar]');
      assert.ok(bar);
      const input = bar.querySelector('input');
      assert.equal(input?.getAttribute('dir'), 'auto');
      assert.ok(bar.querySelector('[data-open-root-deck-dialog]'));
    } finally {
      await act(async () => root.unmount());
      cleanup();
    }
  });

  test(`QRN-16 & QRN-22: making a card shows named toast with Show, and failed share offers Copy instead in ${lang}`, async () => {
    const { window, cleanup } = setupDom();
    let shownCards = false;
    let copiedText = '';
    let errorCount = 0;
    let genericDoneFired = false;
    window.addEventListener('baglib:context-action-done', () => { genericDoneFired = true; });
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [], getAllNotes: async () => [], getCategoryTree: async () => [],
        knowledgeCards: {
          save: async () => ({ id: 'c1' }),
          setMemorizing: async () => true,
        },
        sunnah: {
          share: async () => ({ ok: false, error: 'share-failed' }),
        },
        personalLists: {
          list: async () => [],
          memberships: async () => ({}),
        },
        passageHighlights: {
          list: async () => [],
        },
      },
    });
    let hook!: ReturnType<typeof useAyahActions>;
    let workspace!: ReturnType<typeof useWorkspace>;
    function Harness() {
      workspace = useWorkspace();
      hook = useAyahActions({
        profile: 'hafs',
        script: 'script-1',
        tafsir: 'tafsir-1',
        surahs: [{ number: 2, count: 286, arabic: 'البقرة', name: 'Al-Baqarah' }],
        visible: [{ surah: 2, ayah: 11 }],
        highlights: [],
        places: { places: [], put() {}, remove() {}, ready: true } as unknown as Parameters<typeof useAyahActions>[0]['places'],
        canPlay: false,
        onRecite() {},
        onMore() {},
        onCopied: text => { copiedText = text; },
        onShowCards: () => { shownCards = true; },
        onError: () => { errorCount++; },
        lang,
        dir,
        t,
      });
      return null;
    }
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(Harness)))));
      if (lang === 'en') await act(async () => workspace.toggleLanguage());

      // QRN-16: create card -> named toast with Show action, no generic Action completed
      await act(async () => {
        await hook.actions.extra({ surah: 2, ayah: 11, text: 'وَإِذَا قِيلَ لَهُمْ' }, 'cards');
      });
      assert.equal(genericDoneFired, false);
      const digits = new Intl.NumberFormat(lang, { useGrouping: false });
      const expectedName = quranReferenceLabel({ surah: 2, from: 11, to: 11 }, lang);
      assert.ok(window.document.body.textContent?.includes(t('quranCardCreated', { ayah: expectedName })));
      assert.ok(window.document.body.textContent?.includes(t('quranCardInReview')));
      const showBtn = window.document.querySelector<HTMLButtonElement>('[data-message-action]');
      assert.equal(showBtn?.textContent, t('quranCardShow'));
      await act(async () => showBtn!.click());
      assert.equal(shownCards, true);

      // QRN-22: failed share -> warning toast with Copy instead, no onError()
      await act(async () => {
        await hook.actions.extra({ surah: 2, ayah: 11, text: 'وَإِذَا قِيلَ لَهُمْ' }, 'share');
      });
      assert.equal(errorCount, 0);
      assert.ok(window.document.body.textContent?.includes(t('quranShareFailedTitle')));
      assert.ok(window.document.body.textContent?.includes(t('quranShareFailedDetail')));
      const copyBtn = window.document.querySelector<HTMLButtonElement>('[data-message-action]');
      assert.equal(copyBtn?.textContent, t('quranShareCopyInstead'));
      await act(async () => copyBtn!.click());
      assert.ok(copiedText.includes('وَإِذَا قِيلَ لَهُمْ'));
    } finally {
      await act(async () => root.unmount());
      cleanup();
    }
  });

  test(`QRN-10: QuranReaderView without Mushaf shows Quran title and Get the Mushaf button in ${lang}`, async () => {
    const { window, cleanup } = setupDom();
    let getMushafClicked = false;
    let openedPlace = '';
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [], getAllNotes: async () => [], getCategoryTree: async () => [],
        settings: { get: async () => undefined, set: async () => true },
        quran: {
          readerCatalog: async () => ({ ok: true, data: { sources: [], presets: [] } }),
          onChanged: () => () => {},
          khatmahList: async () => ({ ok: true, data: { plans: [], notificationsSupported: true } }),
        },
        personalLists: { list: async () => [], memberships: async () => ({}) },
        passageHighlights: { list: async () => [] },
        studyNotes: { list: async () => [], onChanged: () => () => {} },
        knowledgeHistory: { comments: async () => [] },
      },
    });
    let workspace!: ReturnType<typeof useWorkspace>;
    function Harness() {
      workspace = useWorkspace();
      return createElement(QuranReaderView, {
        visible: true,
        onPlace: p => { openedPlace = p; },
        onGetMushaf: () => { getMushafClicked = true; },
      });
    }
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness))));
      if (lang === 'en') await act(async () => workspace.toggleLanguage());
      await act(async () => new Promise(r => setTimeout(r, 30)));
      assert.equal(window.document.querySelector('[data-quran-contents]')?.textContent, t('navQuran'));
      assert.ok(window.document.querySelector('[data-quran-no-mushaf]')?.textContent?.includes(t('quranMushafNotInstalledTitle')));
      await act(async () => window.document.querySelector<HTMLButtonElement>('[data-quran-get-mushaf]')!.click());
      assert.equal(getMushafClicked, true);
      await act(async () => window.document.querySelector<HTMLButtonElement>('[data-quran-have-file]')!.click());
      assert.equal(openedPlace, 'resources');
    } finally {
      await act(async () => root.unmount());
      cleanup();
    }
  });

  test(`QRN-09: Settings > Quran shows live wird summary, Books of the Quran, and inline quran.ai switch in ${lang}`, async () => {
    const { window, cleanup } = setupDom();
    let onlineEnabled = false;
    const dailyPlan: KhatmahPlan = {
      id: 'w1', title: 'Wird', script: 's', layout: 'l', startDate: '2026-12-01', targetDate: '2026-12-30',
      mode: 'duration', durationDays: 30, goal: 30, daily: true, pagesPerSession: 2, sessionsPerDay: 5, juzPerDay: 1,
      automatic: true, reminder: { enabled: true, time: '06:00', language: lang, prayer: 'fajr' },
      binding: { script: 's', layout: 'l', profile: 'hafs', adapted: false, totalPages: 604, juzPages: [], juzEndPages: [] },
      paused: false, reads: [],
    };
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [], getAllNotes: async () => [], getCategoryTree: async () => [],
        settings: { get: async () => undefined, set: async () => true },
        quran: { khatmahList: async () => ({ ok: true, data: { plans: [dailyPlan], notificationsSupported: true } }) },
        quranOnline: {
          state: async () => ({ ok: true, data: onlineEnabled }),
          setEnabled: async (next: boolean) => { onlineEnabled = next; return { ok: true, data: onlineEnabled }; },
        },
      },
    });
    let workspace!: ReturnType<typeof useWorkspace>;
    function Harness() { workspace = useWorkspace(); return createElement(SettingsDirectory, { initialSection: 'quran' }); }
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness))));
      if (lang === 'en') await act(async () => workspace.toggleLanguage());
      await act(async () => new Promise(r => setTimeout(r, 30)));
      const rows = [...window.document.querySelectorAll('[data-settings-row]')].map(el => el.getAttribute('data-settings-row'));
      assert.deepEqual(rows, ['wird', 'quran', 'quranOnline']);
      const wirdRow = window.document.querySelector('[data-settings-row="wird"]')!;
      const days = new Intl.NumberFormat(lang).format(30);
      assert.ok(wirdRow.textContent?.includes(t('settingWirdSummary', { duration: t('settingWirdDaysMany', { days }), reminder: t('settingWirdReminderFajr') })));
      assert.ok(wirdRow.textContent?.includes(t('settingWirdChange')));
      const booksRow = window.document.querySelector('[data-settings-row="quran"]')!;
      assert.ok(booksRow.textContent?.includes(t('settingBooksOpen')));
      const sw = window.document.querySelector<HTMLButtonElement>('[data-settings-entry="quranOnline"]')!;
      assert.equal(sw.getAttribute('role'), 'switch');
      assert.equal(sw.getAttribute('aria-checked'), 'false');
      await act(async () => sw.click());
      await act(async () => new Promise(r => setTimeout(r, 15)));
      assert.equal(onlineEnabled, true);
      assert.equal(sw.getAttribute('aria-checked'), 'true');
    } finally {
      await act(async () => root.unmount());
      cleanup();
    }
  });
}
