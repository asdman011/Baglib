import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { StartupSplash, SPLASH_EXIT_FADE_MS, SPLASH_ISSUE_HOLD_MS } from '../../src/renderer/components/StartupSplash';
import {
  getQuranReaderCatalog,
  getQuranReaderCatalogOnIdle,
  invalidateQuranCatalogCache,
} from '../../src/renderer/utils/quran-catalog';
import { calculateHijriDate } from '../../src/shared/athan-calculator';
import { formatHijriForDay } from '../../src/renderer/components/dashboard/DashboardCalendarModule';
import { addCivilDays } from '../../src/shared/study-planner';
import { defaultAddonsState, toAddonStatusList } from '../../src/shared/addons';
import { AddonsProvider } from '../../src/renderer/components/features/useAddons';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { KhatmahDashboardModule } from '../../src/renderer/components/dashboard/KhatmahDashboardModule';
import { QuickNoteScratchpad } from '../../src/renderer/components/dashboard/QuickNoteScratchpad';
import { quickNoteFrame } from '../../src/renderer/libs/quick-note-frame';

function withDom<T>(fn: (win: Window) => Promise<T>): Promise<T> {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const saved = new Map(
    ['window', 'document', 'localStorage', 'React', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ])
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

describe('KEY-594: Startup splash timing', () => {
  it('closes promptly with no fixed minimum hold when real checks pass', async () => {
    await withDom(async (win) => {
      assert.ok(SPLASH_EXIT_FADE_MS <= 150, `fade must be <= 150 ms, got ${SPLASH_EXIT_FADE_MS}`);
      Object.defineProperty(win, 'electronAPI', {
        configurable: true,
        value: {
          getSystemInfo: async () => ({ version: '0.2.0', dataLocation: 'test' }),
          getFtsStats: async () => ({ databaseReady: true, indexReady: true }),
        },
      });
      let completedAt: number | null = null;
      let completedCount = 0;
      const start = Date.now();
      const root = createRoot(win.document.getElementById('root')!);
      try {
        await act(async () => {
          root.render(
            createElement(StartupSplash, {
              onComplete: () => {
                completedCount += 1;
                completedAt = Date.now() - start;
              },
              initialLang: 'en',
              initialTheme: 'dark',
            })
          );
        });
        // Wait just enough for the <= 150 ms exit fade, well below the old 900 + 220 + 220 + 120 + 350 ms hold.
        await act(async () => {
          await new Promise(resolve => setTimeout(resolve, 450));
        });
        assert.equal(completedCount, 1, 'splash should complete once without fixed minimum hold');
        assert.ok(
          completedAt !== null && completedAt < 500,
          `expected healthy splash to finish under 500 ms, took ${completedAt} ms`
        );
      } finally {
        await act(async () => root.unmount());
      }
    });
  });

  it('keeps the issue hold when a startup check fails so the message can be read', async () => {
    await withDom(async (win) => {
      assert.ok(SPLASH_ISSUE_HOLD_MS >= 1000, 'issue hold should remain readable');
      Object.defineProperty(win, 'electronAPI', {
        configurable: true,
        value: {
          getSystemInfo: async () => ({ version: '0.2.0', dataLocation: 'test' }),
          getFtsStats: async () => ({ databaseReady: true, indexReady: false }),
        },
      });
      let completed = 0;
      const root = createRoot(win.document.getElementById('root')!);
      try {
        await act(async () => {
          root.render(
            createElement(StartupSplash, {
              onComplete: () => { completed += 1; },
              initialLang: 'ar',
              initialTheme: 'light',
            })
          );
        });
        await act(async () => {
          await new Promise(resolve => setTimeout(resolve, 450));
        });
        assert.equal(completed, 0, 'failed check should still hold splash at 450 ms');
        assert.ok(win.document.querySelector('[data-splash-issues]'), 'issue alert should be shown');

        await act(async () => {
          await new Promise(resolve => setTimeout(resolve, SPLASH_ISSUE_HOLD_MS + 350));
        });
        assert.equal(completed, 1, 'splash completes once after issue hold');
      } finally {
        await act(async () => root.unmount());
      }
    });
  });

  it('Escape key skips the splash cleanly and completes once', async () => {
    await withDom(async (win) => {
      Object.defineProperty(win, 'electronAPI', {
        configurable: true,
        value: {
          getSystemInfo: () => new Promise(() => {}),
          getFtsStats: () => new Promise(() => {}),
        },
      });
      let completed = 0;
      const root = createRoot(win.document.getElementById('root')!);
      try {
        await act(async () => {
          root.render(
            createElement(StartupSplash, {
              onComplete: () => { completed += 1; },
              initialLang: 'en',
              initialTheme: 'dark',
            })
          );
        });
        await act(async () => {
          const ev = Object.assign(new win.Event('keydown', { cancelable: true }), { key: 'Escape' });
          win.dispatchEvent(ev);
          await new Promise(resolve => setTimeout(resolve, SPLASH_EXIT_FADE_MS + 120));
        });
        assert.equal(completed, 1, 'Escape skip should complete splash exactly once');
      } finally {
        await act(async () => root.unmount());
      }
    });
  });
});

describe('KEY-594: Quran reader catalogue single-flight and Quran-off gating', () => {
  it('shares one in-flight promise between concurrent callers and caches until changed', async () => {
    await withDom(async (win) => {
      invalidateQuranCatalogCache();
      let calls = 0;
      let onChangedCb: (() => void) | null = null;
      let resolveFetch!: (val: unknown) => void;
      Object.defineProperty(win, 'electronAPI', {
        configurable: true,
        value: {
          quran: {
            readerCatalog: () => {
              calls += 1;
              return new Promise(resolve => {
                resolveFetch = resolve;
              });
            },
            onChanged: (cb: () => void) => {
              onChangedCb = cb;
              return () => { onChangedCb = null; };
            },
          },
        },
      });

      const p1 = getQuranReaderCatalog({ quranEnabled: true });
      const p2 = getQuranReaderCatalog({ quranEnabled: true });
      assert.strictEqual(p1, p2, 'concurrent callers must share the exact same in-flight promise');
      assert.equal(calls, 1, 'IPC must only be invoked once while in-flight');

      const sample = { ok: true, data: { sources: [{ id: 'quran-script/312', kind: 'script', profile: 'hafs' }] } };
      resolveFetch(sample);
      const [r1, r2] = await Promise.all([p1, p2]);
      assert.deepEqual(r1, sample);
      assert.deepEqual(r2, sample);

      // Cached hit
      const r3 = await getQuranReaderCatalog({ quranEnabled: true });
      assert.deepEqual(r3, sample);
      assert.equal(calls, 1, 'cached result should avoid duplicate IPC');

      // Invalidation via quran.onChanged triggers a fresh fetch
      onChangedCb?.();
      const p4 = getQuranReaderCatalog({ quranEnabled: true });
      assert.equal(calls, 2, 'onChanged should invalidate the cached catalog');
      resolveFetch(sample);
      await p4;
    });
  });

  it('never calls IPC when Quran add-on is off, and idle helper supports cancellation', async () => {
    await withDom(async (win) => {
      invalidateQuranCatalogCache();
      let calls = 0;
      Object.defineProperty(win, 'electronAPI', {
        configurable: true,
        value: {
          quran: {
            readerCatalog: async () => {
              calls += 1;
              return { ok: true, data: { sources: [] } };
            },
          },
        },
      });

      const res = await getQuranReaderCatalog({ quranEnabled: false });
      assert.equal(res, null);
      assert.equal(calls, 0, 'quranEnabled=false must not invoke IPC');

      const idleOff = getQuranReaderCatalogOnIdle({ quranEnabled: false });
      assert.equal(await idleOff.promise, null);
      assert.equal(calls, 0);

      const idleCancelled = getQuranReaderCatalogOnIdle({ quranEnabled: true, timeoutMs: 500 });
      idleCancelled.cancel();
      assert.equal(await idleCancelled.promise, null);
      await new Promise(resolve => setTimeout(resolve, 220));
      assert.equal(calls, 0, 'cancelled idle fetch must not invoke IPC');
    });
  });

  it('KhatmahDashboardModule skips quran:khatmah-list and quran:reader-catalog while Quran add-on is off', async () => {
    await withDom(async (win) => {
      invalidateQuranCatalogCache();
      let khatmahCalls = 0;
      let catalogCalls = 0;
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
            khatmahList: async () => { khatmahCalls += 1; return { ok: true, data: { plans: [], notificationsSupported: false } }; },
            readerCatalog: async () => { catalogCalls += 1; return { ok: true, data: { sources: [] } }; },
            onChanged: () => () => {},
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
              createElement(WorkspaceProvider, null, createElement(KhatmahDashboardModule))
            )
          );
        });
        await act(async () => {
          await new Promise(resolve => setTimeout(resolve, 250));
        });
        assert.equal(khatmahCalls, 0, 'quran:khatmah-list must not be called when Quran add-on is off');
        assert.equal(catalogCalls, 0, 'quran:reader-catalog must not be called when Quran add-on is off');
      } finally {
        await act(async () => root.unmount());
      }
    });
  });
});

describe('KEY-594: Hijri date caching and memoisation', () => {
  const sampleDates = [
    new Date(2024, 0, 1),
    new Date(2025, 2, 1),
    new Date(2025, 5, 15),
    new Date(2026, 2, 20),
    new Date(2026, 5, 16),
    new Date(2026, 10, 1),
    new Date(2026, 10, 10),
    new Date(2026, 11, 10),
    new Date(2027, 1, 14),
    new Date(2028, 7, 25),
  ];

  it('produces identical Hijri dates and labels in AR and EN on first and cached calls', () => {
    const refPartsFmt = new Intl.DateTimeFormat('en-TN-u-ca-islamic-umalqura-nu-latn', {
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    });
    const refArDay = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', { day: 'numeric' });
    const refArFull = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', { day: 'numeric', month: 'short', year: 'numeric' });
    const refEnDay = new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura', { day: 'numeric' });
    const refEnFull = new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura', { day: 'numeric', month: 'short', year: 'numeric' });

    for (const date of sampleDates) {
      for (const adj of [-1, 0, 1]) {
        const adjusted = new Date(date.getTime() + adj * 86_400_000);
        const parts = refPartsFmt.formatToParts(adjusted);
        const expectedDay = parseInt(parts.find(p => p.type === 'day')!.value, 10);
        const expectedMonth = parseInt(parts.find(p => p.type === 'month')!.value, 10);
        const expectedYear = parseInt(parts.find(p => p.type === 'year')!.value, 10);

        const first = calculateHijriDate(date, adj);
        const second = calculateHijriDate(date, adj);
        assert.equal(first.day, expectedDay);
        assert.equal(first.month, expectedMonth);
        assert.equal(first.year, expectedYear);
        assert.deepEqual(second, first);

        // Mutating the returned object must not corrupt the cache.
        first.day = 99;
        assert.equal(calculateHijriDate(date, adj).day, expectedDay);

        const civilAdj = adj ? addCivilDays(date, adj) : date;
        const ar1 = formatHijriForDay(date, 'ar', adj);
        const ar2 = formatHijriForDay(date, 'ar', adj);
        assert.equal(ar1.dayStr, refArDay.format(civilAdj));
        assert.equal(ar1.label, refArFull.format(civilAdj));
        assert.deepEqual(ar2, ar1);

        const en1 = formatHijriForDay(date, 'en', adj);
        const en2 = formatHijriForDay(date, 'en', adj);
        assert.equal(en1.dayStr, refEnDay.format(civilAdj));
        assert.equal(en1.label, refEnFull.format(civilAdj));
        assert.deepEqual(en2, en1);
      }
    }
  });

  it('formats a full month of Hijri dates well under 30 ms', () => {
    const startDate = new Date(2026, 11, 1);
    const t0 = performance.now();
    for (let render = 0; render < 5; render++) {
      for (let d = 0; d < 31; d++) {
        const day = addCivilDays(startDate, d);
        formatHijriForDay(day, 'ar', 0);
        formatHijriForDay(day, 'en', 0);
        calculateHijriDate(day, 0);
      }
    }
    const elapsed = performance.now() - t0;
    assert.ok(elapsed < 30, `expected 5 full month calendar renders under 30 ms, took ${elapsed.toFixed(2)} ms`);
  });
});

describe('KEY-594: QuickNoteScratchpad lazy placeholder', () => {
  it('renders a read-only placeholder with saved text at mount without demanding the editor frame', async () => {
    await withDom(async (win) => {
      const savedDraft = 'فائدة علمية محفوظة مسبقاً';
      Object.defineProperty(win, 'electronAPI', {
        configurable: true,
        value: {
          getAllBooks: async () => [],
          getAllNotes: async () => [],
          categories: { getTree: async () => [] },
          tags: { getAll: async () => [] },
          studyNotes: { list: async () => [], onChanged: () => () => {} },
          personalLists: { all: async () => [] },
          researchEditor: { available: async () => true },
          settings: {
            get: async (key: string) =>
              key === 'dashboard.scratchpad.draft.v1' ? { content: savedDraft } : null,
            set: async () => true,
          },
        },
      });
      const root = createRoot(win.document.getElementById('root')!);
      try {
        await act(async () => {
          root.render(createElement(WorkspaceProvider, null, createElement(QuickNoteScratchpad)));
        });
        await act(async () => {
          await new Promise(resolve => setTimeout(resolve, 80));
        });
        const placeholder = win.document.querySelector('[data-quicknote-placeholder]') as HTMLElement | null;
        assert.ok(placeholder, 'placeholder must render before user clicks/focuses');
        assert.equal(placeholder.getAttribute('aria-readonly'), 'true');
        assert.ok(placeholder.textContent?.includes(savedDraft), 'saved text must be visible in placeholder');
        assert.equal(quickNoteFrame.hasDemand(), false, 'editor iframe must not be demanded before interaction');

        await act(async () => {
          placeholder.click();
        });
        assert.equal(win.document.querySelector('[data-quicknote-placeholder]'), null, 'placeholder should turn into editor on click');
        assert.equal(quickNoteFrame.hasDemand(), true, 'clicking placeholder should engage editor frame');
      } finally {
        await act(async () => root.unmount());
      }
    });
  });
});
