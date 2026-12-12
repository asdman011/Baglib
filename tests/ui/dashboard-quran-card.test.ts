import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import {
  nextMushafPageAfter,
  resolveDashboardQuranPage,
  selectDashboardMushafSource,
} from '../../src/shared/dashboard-quran';
import { DEFAULT_QURAN_WIRD_CONFIG, QURAN_WIRD_SETTINGS_KEY } from '../../src/shared/quran-wird';
import { defaultAddonsState, toAddonStatusList } from '../../src/shared/addons';
import { AddonsProvider } from '../../src/renderer/components/features/useAddons';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { DashboardQuranCard } from '../../src/renderer/components/dashboard/DashboardQuranCard';
import { DEFAULT_DASHBOARD_MODULES } from '../../src/renderer/components/dashboard/dashboard-layout-config';
import { invalidateQuranCatalogCache } from '../../src/renderer/utils/quran-catalog';
import { consumeQuranAyah } from '../../src/renderer/utils/quran-navigation';
import type { KhatmahPlan } from '../../src/shared/types/khatmah';
import type { QuranMushafPage, QuranReaderSource } from '../../src/shared/types/quran';

function makeKhatmahPlan(reads: { page: number; date: string }[], paused = false): KhatmahPlan {
  return {
    id: 'khatmah-1',
    title: 'Daily Khatmah',
    script: 'quran-script/312',
    layout: 'mushaf-layout/v4',
    startDate: '2026-12-01',
    mode: 'pages',
    durationDays: 30,
    targetDate: '2026-12-30',
    pagesPerSession: 20,
    sessionsPerDay: 1,
    juzPerDay: 1,
    automatic: false,
    reminder: { enabled: false, time: '06:00', language: 'ar' },
    binding: {
      script: 'quran-script/312',
      layout: 'mushaf-layout/v4',
      profile: 'hafs',
      adapted: false,
      totalPages: 604,
      juzPages: Array.from({ length: 30 }, (_, i) => i * 20 + 1),
      juzEndPages: Array.from({ length: 30 }, (_, i) => (i === 29 ? 604 : (i + 1) * 20)),
    },
    paused,
    reads,
  };
}

function makeMushafPage(pageNumber: number): QuranMushafPage {
  return {
    pack: 'mushaf-layout/v4',
    script: 'quran-script/312',
    profile: 'hafs',
    pageNumber,
    totalPages: 604,
    surahStart: 2,
    ayahStart: 1,
    surahEnd: 2,
    ayahEnd: 5,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 382 547"><g data-surah="2" data-aya="1"><text x="190" y="60">الم</text></g></svg>',
    words: [
      {
        surah: 2,
        ayah: 1,
        wordIndex: 1,
        canonicalText: 'الم',
        textHafs: 'الم',
        type: 'word',
      },
    ],
  };
}

function withDom<T>(fn: (win: Window) => Promise<T>): Promise<T> {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const saved = new Map(
    ['window', 'document', 'localStorage', 'React', 'IS_REACT_ACT_ENVIRONMENT', 'CustomEvent', 'Event'].map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: mockStorage });
  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    localStorage: mockStorage,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
  })) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  return fn(window as unknown as Window).finally(() => {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
}

test('KEY-644: nextMushafPageAfter advances N -> N+1 and wraps 604 -> 1', () => {
  assert.equal(nextMushafPageAfter(1), 2);
  assert.equal(nextMushafPageAfter(20), 21);
  assert.equal(nextMushafPageAfter(603), 604);
  assert.equal(nextMushafPageAfter(604), 1);
  assert.equal(nextMushafPageAfter(700), 1);
  assert.equal(nextMushafPageAfter(0), 1);
  assert.equal(nextMushafPageAfter(Number.NaN), 1);
});

test('KEY-644: resolveDashboardQuranPage follows plan -> last-read -> 1 priority with 604 wrap', () => {
  // 1. Explicit plan last finished page N -> N+1
  assert.deepEqual(resolveDashboardQuranPage({ planLastFinishedPage: 20, lastReadPage: 5 }), {
    page: 21,
    source: 'wird',
    lastFinishedPage: 20,
  });

  // 2. Wrap after page 604 -> page 1
  assert.deepEqual(resolveDashboardQuranPage({ planLastFinishedPage: 604, lastReadPage: 50 }), {
    page: 1,
    source: 'wird',
    lastFinishedPage: 604,
  });

  // 3. Active Khatmah finished yesterday up to page 20 -> opens on page 21
  const khatmah20 = makeKhatmahPlan(
    Array.from({ length: 20 }, (_, i) => ({ page: i + 1, date: '2026-12-11' })),
  );
  assert.deepEqual(resolveDashboardQuranPage({ khatmahPlan: khatmah20, lastReadPage: 3 }), {
    page: 21,
    source: 'khatmah',
    lastFinishedPage: 20,
  });

  // 4. Active Khatmah finished page 604 -> wraps to page 1
  const khatmah604 = makeKhatmahPlan([{ page: 604, date: '2026-12-11' }]);
  assert.deepEqual(resolveDashboardQuranPage({ khatmahPlan: khatmah604 }), {
    page: 1,
    source: 'khatmah',
    lastFinishedPage: 604,
  });

  // 5. Saved daily Wird after completing 20 pages (currentPosition already advanced to 21) -> page 21
  const wirdAt21 = {
    ...DEFAULT_QURAN_WIRD_CONFIG,
    dailyAmount: 20,
    currentPosition: { surah: 2, ayah: 135, page: 21, juz: 2 },
    lastCompletedDate: '2026-12-11',
  };
  assert.deepEqual(resolveDashboardQuranPage({ wirdConfig: wirdAt21, lastReadPage: 4 }), {
    page: 21,
    source: 'wird',
    lastFinishedPage: 20,
  });

  // 6. Saved daily Wird that wrapped after page 604 -> page 1
  const wirdWrapped = {
    ...DEFAULT_QURAN_WIRD_CONFIG,
    dailyAmount: 20,
    currentPosition: { surah: 1, ayah: 1, page: 1, juz: 1 },
    lastCompletedDate: '2026-12-11',
  };
  assert.deepEqual(resolveDashboardQuranPage({ wirdConfig: wirdWrapped, lastReadPage: 500 }), {
    page: 1,
    source: 'wird',
    lastFinishedPage: 604,
  });

  // 7. Paused Khatmah is ignored -> falls back to lastReadPage
  const pausedPlan = makeKhatmahPlan([{ page: 40, date: '2026-12-11' }], true);
  assert.deepEqual(resolveDashboardQuranPage({ khatmahPlan: pausedPlan, lastReadPage: 87 }), {
    page: 87,
    source: 'last-read',
  });

  // 8. No plan -> last page read in Quran reader
  assert.deepEqual(resolveDashboardQuranPage({ lastReadPage: 142 }), {
    page: 142,
    source: 'last-read',
  });

  // 9. Nothing at all -> page 1
  assert.deepEqual(resolveDashboardQuranPage({}), {
    page: 1,
    source: 'default',
  });

  // 10. Both Khatmah and Wird active -> more recently completed plan wins
  const olderKhatmah = makeKhatmahPlan([{ page: 15, date: '2026-12-09' }]);
  assert.deepEqual(resolveDashboardQuranPage({ khatmahPlan: olderKhatmah, wirdConfig: wirdAt21 }), {
    page: 21,
    source: 'wird',
    lastFinishedPage: 20,
  });
});

test('KEY-644: selectDashboardMushafSource picks exact Khatmah pair or profile-matched script+layout', () => {
  const sources: QuranReaderSource[] = [
    { id: 'quran-script/312', kind: 'script', name: 'Hafs', language: 'ar', profile: 'hafs' },
    { id: 'mushaf-layout/v4', kind: 'mushaf-layout', name: 'Madani V4', language: 'ar', profile: 'hafs' },
  ];
  assert.deepEqual(selectDashboardMushafSource(sources), {
    script: 'quran-script/312',
    layout: 'mushaf-layout/v4',
    profile: 'hafs',
  });
  assert.equal(selectDashboardMushafSource([]), null);
});

test('KEY-644: fixed Quran card is not a removable module in dashboard layout config', () => {
  assert.equal(
    DEFAULT_DASHBOARD_MODULES.some((m) => (m.id as string) === 'quran'),
    false,
    'fixed Quran card must not be toggleable/removable in dashboard customize list',
  );
});

for (const lang of ['ar', 'en'] as const) {
  test(`KEY-644: DashboardQuranCard renders expected plan page and click opens Quran reader (${lang})`, async () => {
    await withDom(async (win) => {
      invalidateQuranCatalogCache();
      consumeQuranAyah(); // clear any leftover target

      const statuses = toAddonStatusList(defaultAddonsState());
      const requestedPages: number[] = [];
      const khatmah20 = makeKhatmahPlan(
        Array.from({ length: 20 }, (_, i) => ({ page: i + 1, date: '2026-12-11' })),
      );

      Object.defineProperty(win, 'electronAPI', {
        configurable: true,
        value: {
          getAllBooks: async () => [],
          getAllNotes: async () => [],
          categories: { getTree: async () => [] },
          tags: { getAll: async () => [] },
          settings: {
            get: async (key: string) => (key === QURAN_WIRD_SETTINGS_KEY ? null : null),
            set: async () => true,
          },
          addons: {
            list: async () => statuses,
            setEnabled: async () => statuses,
            onChanged: () => () => {},
          },
          quran: {
            readerCatalog: async () => ({
              ok: true,
              data: {
                sources: [
                  { id: 'quran-script/312', kind: 'script', name: 'Hafs', language: 'ar', profile: 'hafs' },
                  { id: 'mushaf-layout/v4', kind: 'mushaf-layout', name: 'V4', language: 'ar', profile: 'hafs' },
                ],
                presets: [],
              },
            }),
            khatmahList: async () => ({ ok: true, data: { plans: [khatmah20], notificationsSupported: true } }),
            mushafPage: async (q: { page: number }) => {
              requestedPages.push(q.page);
              return { ok: true, data: makeMushafPage(q.page) };
            },
            onChanged: () => () => {},
          },
        },
      });

      let workspace!: ReturnType<typeof useWorkspace>;
      function Harness() {
        workspace = useWorkspace();
        return createElement(DashboardQuranCard);
      }

      const root = createRoot(win.document.getElementById('root')!);
      try {
        await act(async () => {
          root.render(
            createElement(
              AddonsProvider,
              null,
              createElement(WorkspaceProvider, null, createElement(Harness)),
            ),
          );
        });
        if (lang === 'en') {
          await act(async () => workspace.toggleLanguage());
        }
        await act(async () => {
          await new Promise((r) => setTimeout(r, 80));
        });

        const card = win.document.querySelector('[data-dashboard-quran-card]');
        assert.ok(card, 'fixed Quran card must render when Quran add-on is on');
        assert.equal(card.getAttribute('dir'), lang === 'ar' ? 'rtl' : 'ltr');
        assert.equal(card.getAttribute('data-dashboard-quran-page'), '21');
        assert.deepEqual(requestedPages, [21]);
        assert.ok(
          win.document.querySelector('[data-quran-mushaf-preview="true"]'),
          'reuses QuranMushafView in preview mode',
        );

        const openBtn = win.document.querySelector('[data-dashboard-quran-open]') as HTMLButtonElement | null;
        assert.ok(openBtn, 'one-click open button must exist');
        await act(async () => {
          openBtn.click();
        });
        assert.equal(workspace.viewMode, 'quran', 'click switches to full Quran reader');
        const target = consumeQuranAyah();
        assert.ok(target && 'page' in target, 'queues exact Mushaf page target for Quran reader');
        assert.equal(target.page, 21);
      } finally {
        await act(async () => root.unmount());
      }
    });
  });
}

test('KEY-644: DashboardQuranCard renders nothing and calls zero Quran IPC when Quran add-on is off', async () => {
  await withDom(async (win) => {
    invalidateQuranCatalogCache();
    let quranIpcCalls = 0;
    const state = { ...defaultAddonsState(), quran: { enabled: false } };
    const statuses = toAddonStatusList(state);

    Object.defineProperty(win, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [],
        getAllNotes: async () => [],
        categories: { getTree: async () => [] },
        tags: { getAll: async () => [] },
        settings: { get: async () => null, set: async () => true },
        addons: {
          list: async () => statuses,
          setEnabled: async () => statuses,
          onChanged: () => () => {},
        },
        quran: {
          readerCatalog: async () => { quranIpcCalls += 1; return { ok: true, data: { sources: [], presets: [] } }; },
          khatmahList: async () => { quranIpcCalls += 1; return { ok: true, data: { plans: [], notificationsSupported: false } }; },
          mushafPage: async () => { quranIpcCalls += 1; return { ok: true, data: makeMushafPage(1) }; },
          onChanged: () => { quranIpcCalls += 1; return () => {}; },
        },
      },
    });

    const root = createRoot(win.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(
          createElement(
            AddonsProvider,
            null,
            createElement(WorkspaceProvider, null, createElement(DashboardQuranCard)),
          ),
        );
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 120));
      });
      assert.equal(win.document.querySelector('[data-dashboard-quran-card]'), null, 'must render nothing when Quran add-on is off');
      assert.equal(quranIpcCalls, 0, 'must make zero Quran IPC calls when Quran add-on is off');
    } finally {
      await act(async () => root.unmount());
    }
  });
});
