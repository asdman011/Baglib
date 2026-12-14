import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { SettingsDirectory } from '../../src/renderer/components/layout/SettingsDirectory';
import {
  SETTINGS_SECTIONS,
  resolveSettingsTarget,
} from '../../src/renderer/components/layout/settings-directory-model';
import {
  OPEN_SETTINGS_WINDOW_EVENT,
  SCREEN_SETTINGS_SECTION,
  openScreenSettings,
  openSettingsWindow,
  type SettingsScreenId,
} from '../../src/renderer/utils/settings-navigation';
import { TodayFocus } from '../../src/renderer/components/dashboard/TodayFocus';
import {
  TODAY_HADITH_SHARH_GROUPED_KEY,
  TODAY_HADITH_SHARH_KEY,
  loadSharhWithFallback,
} from '../../src/shared/today-focus';
import { translations } from '../../src/renderer/translations';
import type { SunnahCatalog, SunnahChapter, SunnahHadith } from '../../src/shared/types/sunnah';

function makeHadith(number: string, researchId: number, comment = ''): SunnahHadith {
  return {
    id: `bukhari-${number}`,
    number,
    bookNumber: 1,
    hadithInChapter: Number(number),
    section: { number: 1, title: { ar: 'باب', en: 'Chapter' } },
    text: {
      ar: { full: `حدثنا فلان... متن الحديث ${number}`, isnad: '', matn: `متن الحديث ${number}` },
      en: { full: `English hadith ${number}`, isnad: '', matn: `English hadith ${number}` },
    },
    grade: { ar: 'صحيح', en: 'Sahih' },
    researchId,
    comment,
  };
}

test('KEY-679: every screen maps to a valid settings section and openScreenSettings invokes IPC + event', () => {
  const validSections = new Set(SETTINGS_SECTIONS.map(s => s.id));
  const { window } = parseHTML('<html><body></body></html>');
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: window });

  const calls: Array<{ section?: string; panel?: string; query?: string }> = [];
  const events: Array<{ section?: string; panel?: string; query?: string }> = [];
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      settingsWindow: {
        open: async (opts?: { section?: string; panel?: string; query?: string }) => {
          calls.push(opts ?? {});
          return { open: true, reused: false };
        },
      },
    },
  });
  window.addEventListener(OPEN_SETTINGS_WINDOW_EVENT, (ev: Event) => {
    events.push((ev as CustomEvent).detail);
  });

  try {
    const screens = Object.keys(SCREEN_SETTINGS_SECTION) as SettingsScreenId[];
    assert.ok(screens.length >= 12);
    for (const screen of screens) {
      const expectedSection = SCREEN_SETTINGS_SECTION[screen];
      assert.ok(validSections.has(expectedSection), `${screen} -> ${expectedSection} must be a valid section`);
      openScreenSettings(screen);
    }
    assert.equal(calls.length, screens.length);
    assert.equal(events.length, screens.length);
    assert.equal(calls[screens.indexOf('today')].section, 'today');
    assert.equal(calls[screens.indexOf('library')].section, 'library');
    assert.equal(calls[screens.indexOf('reader')].section, 'reader');
    assert.equal(calls[screens.indexOf('quran')].section, 'quran');
    assert.equal(calls[screens.indexOf('sunnah')].section, 'sunnah');
    assert.equal(calls[screens.indexOf('notes-editor')].section, 'notes');
    assert.equal(calls[screens.indexOf('cards')].section, 'cards');
    assert.equal(calls[screens.indexOf('courses')].section, 'courses');
    assert.equal(calls[screens.indexOf('feed')].section, 'feed');

    openSettingsWindow({ panel: 'modestyFilter' });
    assert.equal(calls.at(-1)?.panel, 'modestyFilter');
    assert.deepEqual(resolveSettingsTarget({ panel: 'modestyFilter' }), { section: 'general', panel: 'modestyFilter' });
    assert.deepEqual(resolveSettingsTarget({ panel: 'feedCleanup' }), { section: 'feed', panel: 'feedCleanup' });
    assert.deepEqual(resolveSettingsTarget({ panel: 'saving' }), { section: 'reader', panel: 'saving' });
  } finally {
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('KEY-679: loadSharhWithFallback respects both Today sharh switches and labels grouped fallback', async () => {
  const h1 = makeHadith('2338', 101);
  const h2 = makeHadith('2339', 102);
  const h3 = makeHadith('2340', 103);
  const commentaryById: Record<number, { commentary: string; title: string; author: string }> = {
    101: {
      commentary: '2338 - حدثنا فلان عن فلان. قوله: (من أحيا أرضا ميتة) أي عمّرها بالزرع والبناء فهي له، وهو شرح وافٍ للحديثين معا.',
      title: 'فتح الباري',
      author: 'ابن حجر',
    },
    102: { commentary: '2339 - حدثنا فلان عن فلان.', title: 'فتح الباري', author: 'ابن حجر' },
    103: { commentary: '2340 - حدثنا فلان عن فلان.', title: 'فتح الباري', author: 'ابن حجر' },
  };
  const api = {
    research: async (id: number) => ({ ok: true, data: commentaryById[id] }),
  };

  // Own sharh when showSharh is true
  const own = await loadSharhWithFallback([h1, h2, h3], 0, { showSharh: true, fallbackGrouped: false }, api);
  assert.ok(own?.text.includes('قوله: (من أحيا أرضا ميتة)'));
  assert.equal(own?.sharedFromNumber, undefined);

  // Off hides the sharh even when hadith has its own sharh
  const hidden = await loadSharhWithFallback([h1, h2, h3], 0, { showSharh: false, fallbackGrouped: true }, api);
  assert.equal(hidden, null);

  // Hadith #2340 has no sharh of its own -> empty when fallbackGrouped is off
  const noFallback = await loadSharhWithFallback([h1, h2, h3], 2, { showSharh: true, fallbackGrouped: false }, api);
  assert.equal(noFallback, null);

  // Hadith #2340 with fallbackGrouped on -> walks back past #2339 (empty) to #2338 and tags sharedFromNumber
  const grouped = await loadSharhWithFallback([h1, h2, h3], 2, { showSharh: true, fallbackGrouped: true }, api);
  assert.ok(grouped?.text.includes('قوله: (من أحيا أرضا ميتة)'));
  assert.equal(grouped?.sharedFromNumber, '2338');
  assert.equal(grouped?.title, 'فتح الباري · ابن حجر');
});

test('KEY-679: SettingsDirectory sidebar groups, open-at-section, and legacy baglib:open-settings-panel event work in ar and en', async () => {
  for (const language of ['ar', 'en'] as const) {
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    const prev = new Map(['window', 'document', 'React', 'IS_REACT_ACT_ENVIRONMENT'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
    for (const [k, v] of Object.entries({ window, document: window.document, React, IS_REACT_ACT_ENVIRONMENT: true })) {
      Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
    }
    const store = new Map<string, unknown>([
      [TODAY_HADITH_SHARH_KEY, true],
      [TODAY_HADITH_SHARH_GROUPED_KEY, false],
    ]);
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [],
        getAllNotes: async () => [],
        getCategoryTree: async () => [],
        settings: {
          get: async (key: string, def?: unknown) => (store.has(key) ? store.get(key) : def),
          set: async (key: string, val: unknown) => { store.set(key, val); return true; },
        },
      },
    });
    let workspace!: ReturnType<typeof useWorkspace>;
    function Harness() {
      workspace = useWorkspace();
      return createElement(SettingsDirectory, { initialSection: 'today' });
    }
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness))));
      await act(async () => new Promise(r => setTimeout(r, 20)));
      if (language === 'en') await act(async () => workspace.toggleLanguage());

      const dirRoot = window.document.querySelector('[data-settings-directory]');
      assert.equal(dirRoot?.getAttribute('dir'), language === 'ar' ? 'rtl' : 'ltr');
      assert.equal(dirRoot?.getAttribute('data-settings-active-section'), 'today');
      assert.ok(window.document.querySelector('[data-settings-sidebar-group="options"]'));
      assert.ok(window.document.querySelector('[data-settings-sidebar-group="apps"]'));

      // Both Today sharh switches are rendered inline in the Today section
      const sharhSwitch = window.document.querySelector(`[data-settings-switch="${TODAY_HADITH_SHARH_KEY}"]`) as HTMLButtonElement | null;
      const groupedSwitch = window.document.querySelector(`[data-settings-switch="${TODAY_HADITH_SHARH_GROUPED_KEY}"]`) as HTMLButtonElement | null;
      assert.ok(sharhSwitch && groupedSwitch);
      assert.equal(sharhSwitch.getAttribute('aria-checked'), 'true');
      assert.equal(groupedSwitch.getAttribute('aria-checked'), 'false');

      await act(async () => groupedSwitch.click());
      await act(async () => new Promise(r => setTimeout(r, 15)));
      assert.equal(store.get(TODAY_HADITH_SHARH_GROUPED_KEY), true);
      assert.equal(groupedSwitch.getAttribute('aria-checked'), 'true');

      // Legacy baglib:open-settings-panel event switches to the right section
      await act(async () => {
        window.dispatchEvent(new window.CustomEvent('baglib:open-settings-panel', { detail: 'feedCleanup' }));
      });
      await act(async () => new Promise(r => setTimeout(r, 15)));
      assert.equal(dirRoot?.getAttribute('data-settings-active-section'), 'feed');
    } finally {
      await act(async () => root.unmount());
      for (const [k, d] of prev) {
        if (d) Object.defineProperty(globalThis, k, d);
        else Reflect.deleteProperty(globalThis, k);
      }
    }
  }
});

test('KEY-679: TodayFocus HadithCard renders shared sharh label when grouped switch is on and hides when off', async () => {
  const h1 = makeHadith('100', 100);
  const h2 = makeHadith('101', 101);
  const catalog: SunnahCatalog = {
    hadithCount: 2,
    research: true,
    collections: [{ id: 'Bukhari', hadithCount: 2, chapters: [{ number: 1, hadithCount: 2, title: { ar: 'باب المزارعة', en: 'Agriculture' } }] }],
  };
  const chapter: SunnahChapter = {
    collection: 'Bukhari',
    number: 1,
    title: { ar: 'باب المزارعة', en: 'Agriculture' },
    hadiths: [h1, h2],
  };

  for (const scenario of ['grouped-off', 'grouped-on', 'sharh-off'] as const) {
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    const prev = new Map(['window', 'document', 'React', 'IS_REACT_ACT_ENVIRONMENT'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
    for (const [k, v] of Object.entries({ window, document: window.document, React, IS_REACT_ACT_ENVIRONMENT: true })) {
      Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
    }
    const store = new Map<string, unknown>([
      [TODAY_HADITH_SHARH_KEY, scenario !== 'sharh-off'],
      [TODAY_HADITH_SHARH_GROUPED_KEY, scenario === 'grouped-on'],
    ]);
    // Put the hadith without its own sharh at both index 0 (only if single) or ensure whichever index pickHadithOfDay chooses has no own sharh unless index 0
    // Make chapter have 2 hadiths where index 0 has sharh and index 1 has no sharh; force pick to index 1 by using a 2-hadith chapter?
    // Even simpler: mock chapter.hadiths so index 0 has sharh and every other index has empty sharh, OR check which index pickHadithOfDay picks for today!
    const { pickHadithOfDay } = await import('../../src/shared/today-focus');
    const { civilDate } = await import('../../src/shared/study-planner');
    const todayPick = pickHadithOfDay(catalog, civilDate(new Date()))!;
    const hadiths = todayPick.offset === 0
      ? [makeHadith('99', 99), makeHadith('100', 100)]
      : [h1, h2];
    const targetChapter: SunnahChapter = {
      ...chapter,
      hadiths: todayPick.offset === 0 ? [makeHadith('99', 99)] : hadiths,
    };
    const resMap: Record<number, string> = {
      99: '99 - حدثنا فلان. قوله: (الكلمة) هذا شرح مفصل واضح للحديث الشريف يفي بالغرض المطلوب.',
      100: '100 - حدثنا فلان. قوله: (الكلمة) هذا شرح مفصل واضح للحديث المشترك بين الحديثين.',
      101: '101 - حدثنا فلان.',
    };

    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [],
        getAllNotes: async () => [],
        getCategoryTree: async () => [],
        settings: {
          get: async (key: string, def?: unknown) => (store.has(key) ? store.get(key) : def),
          set: async (key: string, val: unknown) => { store.set(key, val); return true; },
        },
        sunnah: {
          catalog: async () => ({ ok: true, data: catalog }),
          chapter: async () => ({ ok: true, data: targetChapter }),
          research: async (id: number) => ({
            ok: true,
            data: { commentary: resMap[id] || '', title: 'فتح الباري', author: 'ابن حجر' },
          }),
        },
      },
    });

    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(TodayFocus, { onAddBook: () => {} }))));
      await act(async () => new Promise(r => setTimeout(r, 30)));

      const sharhBox = window.document.querySelector('[data-today-hadith-sharh]');
      if (scenario === 'sharh-off') {
        assert.equal(sharhBox, null, 'sharh box must be hidden when showSharh is off');
      } else if (todayPick.offset === 1) {
        if (scenario === 'grouped-off') {
          assert.equal(sharhBox, null, 'sharh box must stay empty when grouped fallback is off');
        } else {
          assert.ok(sharhBox, 'sharh box must appear when grouped fallback is on');
          assert.equal(sharhBox.getAttribute('data-today-hadith-sharh-shared'), '100');
          assert.ok(sharhBox.textContent?.includes('100'));
        }
      } else {
        // When todayPick.offset === 0, hadith #99 has its own sharh
        assert.ok(sharhBox, 'own sharh must appear when showSharh is on');
      }
    } finally {
      await act(async () => root.unmount());
      for (const [k, d] of prev) {
        if (d) Object.defineProperty(globalThis, k, d);
        else Reflect.deleteProperty(globalThis, k);
      }
    }
  }
});

test('KEY-679: every new translation key exists in both Arabic and English', () => {
  const newKeys = [
    'todayHadithSharhShared',
    'settingsSidebarGroupOptions',
    'settingsSidebarGroupApps',
    'settingsSectionGeneral',
    'settingsSectionAppearance',
    'settingsSectionWorkspace',
    'settingsSectionNotifications',
    'settingsSectionStorage',
    'settingsSectionPrivacy',
    'settingsSectionSync',
    'settingsSectionAi',
    'settingsSectionAdvanced',
    'settingsSectionToday',
    'settingsSectionLibrary',
    'settingsSectionReader',
    'settingsSectionQuran',
    'settingsSectionSunnah',
    'settingsSectionNotes',
    'settingsSectionCards',
    'settingsSectionCourses',
    'settingsSectionFeed',
    'settingsSectionPrayer',
    'settingsForThisScreen',
    'settingsConfigureAction',
    'settingsSearchResults',
    'settingTodayHadithSharh',
    'settingTodayHadithSharhDescription',
    'settingTodayHadithSharhGrouped',
    'settingTodayHadithSharhGroupedDescription',
    'settingSunnah',
    'settingSunnahDescription',
  ] as const;

  for (const key of newKeys) {
    assert.ok(translations.en[key]?.trim().length > 0, `Missing EN key: ${key}`);
    assert.ok(translations.ar[key]?.trim().length > 0, `Missing AR key: ${key}`);
  }
});
