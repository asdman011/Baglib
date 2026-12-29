import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui/Toast';
import { PrayerReminderSettings } from '../../src/renderer/components/layout/PrayerReminderSettings';
import { IslamicStudiesHub } from '../../src/renderer/components/islamic/IslamicStudiesHub';
import { QuietLockGate } from '../../src/renderer/components/security/QuietLockGate';
import { NotificationCenter } from '../../src/renderer/components/layout/NotificationCenter';
import { FeedSidebar } from '../../src/renderer/components/feed/FeedSidebar';
import { FeedStream } from '../../src/renderer/components/feed/FeedStream';
import { FeedHealthModal } from '../../src/renderer/components/feed/FeedHealthModal';
import {
  describeFeedSourceProblem,
  formatFeedHealthTitle,
  formatFeedItemTime,
} from '../../src/renderer/components/feed/feed-ui-helpers';
import {
  DEFAULT_ATHAN_SETTINGS,
  buildPrayerStatusSnapshot,
  calculateAstronomicalPrayerTimes,
} from '../../src/shared/athan-calculator';
import { validateReminderSettings, type NotificationRecord } from '../../src/shared/notifications';
import type { LockStatus } from '../../src/shared/quiet-times';
import type { AthanSettings, PrayerStatusSnapshot } from '../../src/shared/types/athan';
import type { FeedItem, FeedSource } from '../../src/shared/feed';
import type { useAthan } from '../../src/renderer/hooks/useAthan';
import { translations, type TranslationKey } from '../../src/renderer/translations';

const DOM_GLOBALS = [
  'React',
  'window',
  'document',
  'localStorage',
  'HTMLElement',
  'Element',
  'Node',
  'Event',
  'CustomEvent',
  'KeyboardEvent',
  'MouseEvent',
  'MutationObserver',
  'IS_REACT_ACT_ENVIRONMENT',
] as const;

function translate(lang: 'ar' | 'en') {
  return (key: TranslationKey, params?: Record<string, string | number>): string => {
    let text = translations[lang][key] as string;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replaceAll(`{${k}}`, String(v));
      }
    }
    return text;
  };
}

async function withDom(
  lang: 'ar' | 'en',
  electronAPI: Record<string, unknown>,
  renderNode: () => React.ReactNode,
  run: (win: Window & typeof globalThis) => Promise<void>,
) {
  const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
  const stored = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
    clear: () => stored.clear(),
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: localStorage });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  if (typeof (window.document as unknown as { hasFocus?: () => boolean }).hasFocus !== 'function') {
    Object.defineProperty(window.document, 'hasFocus', { configurable: true, value: () => true });
  }
  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query?: string) => ({
        matches: Boolean(query && query.includes('prefers-reduced-motion')),
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
  }
  class NoopObserver {
    observe() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      ...electronAPI,
    },
  });

  const nextGlobals: Record<string, unknown> = {
    React,
    window,
    document: window.document,
    localStorage,
    HTMLElement: window.HTMLElement,
    Element: window.Element,
    Node: window.Node,
    Event: window.Event,
    CustomEvent: window.CustomEvent ?? window.Event,
    KeyboardEvent: window.KeyboardEvent,
    MouseEvent: window.MouseEvent,
    MutationObserver: window.MutationObserver ?? NoopObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = DOM_GLOBALS.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  for (const key of DOM_GLOBALS) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: nextGlobals[key] });
  }

  let workspace!: ReturnType<typeof useWorkspace>;
  function Harness() {
    workspace = useWorkspace();
    return createElement(ToastProvider, null, renderNode());
  }

  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => {
      root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
    });
    if (lang === 'en') {
      await act(async () => {
        workspace.toggleLanguage();
      });
    }
    await run(window as unknown as Window & typeof globalThis);
  } finally {
    await act(async () => root.unmount());
    for (const [key, desc] of previous) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

async function setControlValue(
  win: Window & typeof globalThis,
  el: HTMLInputElement | HTMLSelectElement,
  value: string,
) {
  await act(async () => {
    const isSelect = el.tagName === 'SELECT';
    if (isSelect) {
      for (const opt of Array.from(el.querySelectorAll('option'))) {
        opt.selected = opt.value === value;
      }
      el.value = value;
    } else {
      const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')?.set;
      const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
      if (tracker) tracker.setValue(el.value === value ? `${value}\u0000` : el.value);
      if (setter) setter.call(el, value);
      else el.value = value;
    }
    const propsKey = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
    const onChange = propsKey
      ? (el as unknown as Record<string, { onChange?: (e: { target: { value: string }; currentTarget: { value: string } }) => void }>)[propsKey]?.onChange
      : undefined;
    if (onChange) onChange({ target: { value }, currentTarget: { value } });
    else el.dispatchEvent(new win.Event('change', { bubbles: true }));
  });
}

test('PRA-07: Custom angles show two fields defaulting to 18.5/17 with live preview, enforce 9..21, and never change non-Custom times', async () => {
  const fixedDate = new Date('2026-12-28T10:00:00Z');
  const makkahBefore = calculateAstronomicalPrayerTimes(fixedDate, DEFAULT_ATHAN_SETTINGS.manualLocation, {
    ...DEFAULT_ATHAN_SETTINGS,
    calculationMethod: 'Makkah',
    customFajrAngle: 15,
    customIshaAngle: 15,
  });
  const makkahDefault = calculateAstronomicalPrayerTimes(fixedDate, DEFAULT_ATHAN_SETTINGS.manualLocation, {
    ...DEFAULT_ATHAN_SETTINGS,
    calculationMethod: 'Makkah',
  });
  assert.deepEqual(makkahBefore, makkahDefault, 'non-Custom methods must ignore customFajrAngle/customIshaAngle');

  // validateReminderSettings only enforces 9..21 when calculationMethod === 'Custom'
  assert.doesNotThrow(() =>
    validateReminderSettings({
      ...structuredClone(DEFAULT_ATHAN_SETTINGS),
      calculationMethod: 'Makkah',
      customFajrAngle: 25,
      customIshaAngle: 5,
    }),
  );
  assert.throws(
    () =>
      validateReminderSettings({
        ...structuredClone(DEFAULT_ATHAN_SETTINGS),
        calculationMethod: 'Custom',
        customFajrAngle: 8.5,
        customIshaAngle: 17,
      }),
    /invalid-angles/,
  );
  assert.doesNotThrow(() =>
    validateReminderSettings({
      ...structuredClone(DEFAULT_ATHAN_SETTINGS),
      calculationMethod: 'Custom',
      customFajrAngle: 9,
      customIshaAngle: 21,
    }),
  );

  const saved: Array<Partial<AthanSettings>> = [];
  let snapshot: PrayerStatusSnapshot = buildPrayerStatusSnapshot(structuredClone(DEFAULT_ATHAN_SETTINGS), fixedDate);
  const mockAthan = {
    ready: true,
    snapshot,
    activeAlert: null,
    isPlayingAudio: false,
    audioFailed: false,
    retryAudio: () => {},
    syncing: false,
    statusMessage: null,
    updateSettings: async (partial: Partial<AthanSettings>) => {
      saved.push(structuredClone(partial));
      snapshot = buildPrayerStatusSnapshot({ ...snapshot.settings, ...partial }, fixedDate);
      return snapshot;
    },
    detectLocation: async () => ({ ok: false, state: snapshot }),
    syncMawaqit: async () => ({ ok: false, state: snapshot }),
    triggerTestAlert: async () => ({
      id: 't',
      type: 'athan' as const,
      prayer: 'fajr' as const,
      scheduledTime: '05:00',
      timestamp: fixedDate.toISOString(),
    }),
    toggleMiniWidget: async () => ({ open: false }),
    dismissAlert: () => {},
    stopAudio: () => {},
  } as unknown as ReturnType<typeof useAthan>;

  await withDom(
    'en',
    {},
    () => createElement(PrayerReminderSettings, { athan: mockAthan }),
    async (win) => {
      assert.equal(win.document.querySelector('[data-prayer-custom-angles]'), null, 'hidden when method is not Custom');

      const methodSelect = win.document.querySelector('[data-prayer-method]') as HTMLSelectElement;
      await setControlValue(win, methodSelect, 'Custom');

      const fajrInput = win.document.querySelector('[data-prayer-custom-fajr]') as HTMLInputElement;
      const ishaInput = win.document.querySelector('[data-prayer-custom-isha]') as HTMLInputElement;
      assert.ok(fajrInput && ishaInput, 'custom angle fields must appear when Custom is selected');
      assert.equal(fajrInput.value, '18.5');
      assert.equal(ishaInput.value, '17');

      const previewBefore = win.document.querySelector('[data-prayer-custom-angles-preview]')?.textContent ?? '';
      assert.ok(previewBefore.includes('Fajr') && previewBefore.includes('Isha'));

      // Out-of-range angle blocks save and shows plain inline error
      await setControlValue(win, fajrInput, '24');
      assert.ok(win.document.querySelector('[data-prayer-angles-error]'), 'out-of-range angle must show inline error');
      const form = win.document.querySelector('[data-prayer-reminder-settings]') as HTMLFormElement;
      await act(async () => {
        form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
      });
      assert.equal(saved.length, 0, 'invalid custom angles must not save');

      // Sensible values (between 9 and 21) clear error, update preview, and save
      await setControlValue(win, fajrInput, '15');
      await setControlValue(win, ishaInput, '15');
      assert.equal(win.document.querySelector('[data-prayer-angles-error]'), null);
      const previewAfter = win.document.querySelector('[data-prayer-custom-angles-preview]')?.textContent ?? '';
      assert.notEqual(previewAfter, previewBefore, 'live preview must reflect new angles');

      await act(async () => {
        form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
      });
      assert.equal(saved.length, 1);
      assert.equal(saved[0].calculationMethod, 'Custom');
      assert.equal(saved[0].customFajrAngle, 15);
      assert.equal(saved[0].customIshaAngle, 15);
    },
  );
});

test('PRA-09: IslamicStudiesHub uses BagLib-styled progressbar and consistent Arabic digits in Arabic', async () => {
  await withDom(
    'ar',
    {
      settings: {
        get: async (key: string) => {
          if (key === 'islamic.continue.v1.quran.active-profile') return 'hafs';
          if (key === 'islamic.continue.v1.quran.hafs') return { target: 'quran:hafs:2:142', label: 'البقرة 142' };
          return null;
        },
      },
      studyWird: {
        getConfig: async () => ({
          profile: 'hafs',
          currentPosition: { surah: 1, ayah: 1 },
          lastCompletedDate: null,
        }),
      },
      quran: {
        onChanged: () => () => {},
        khatmahList: async () => ({
          ok: true,
          data: {
            plans: [
              {
                id: 'plan-1',
                daily: true,
                title: 'وردي اليومي',
                script: 'script',
                layout: 'layout',
                startDate: '2026-12-28',
                targetDate: '2027-01-26',
                mode: 'duration',
                durationDays: 30,
                pagesPerSession: 2,
                sessionsPerDay: 5,
                juzPerDay: 1,
                automatic: false,
                reminder: { enabled: false, time: '06:00', language: 'ar' },
                binding: { script: 'script', layout: 'layout', profile: 'hafs', adapted: false, totalPages: 604, juzPages: [], juzEndPages: [] },
                paused: false,
                reads: [],
              },
            ],
            notificationsSupported: true,
          },
        }),
      },
    },
    () => createElement(IslamicStudiesHub),
    async (win) => {
      await act(async () => new Promise((r) => setTimeout(r, 30)));
      assert.equal(win.document.querySelector('progress'), null, 'must not render native grey <progress>');
      const bar = win.document.querySelector('[role="progressbar"]');
      assert.ok(bar, 'must render custom BagLib progressbar');
      assert.ok(bar!.className.includes('bg-border'));
      assert.ok(bar!.firstElementChild?.className.includes('bg-primary'));

      const hubText = win.document.querySelector('[data-islamic-hub]')?.textContent ?? '';
      assert.ok(hubText.includes('٠ من ٦٠٤'), `expected Arabic-Indic digits for 0 of 604, got: ${hubText}`);
      assert.ok(!/[0-9]/.test(hubText), `Arabic IslamicStudiesHub must not mix Western digits: ${hubText}`);
    },
  );
});

test('PRA-10: QuietLockGate formats lock end time the same way as Home in EN and AR and respects 24h without playing audio', async () => {
  const lockStatus: LockStatus = {
    lock: { key: 'prayer:fajr:2026-12-28', reason: 'prayer', prayer: 'fajr', until: '01:48', minutesLeft: 36 },
    bypassed: false,
    allowBypass: true,
  };

  for (const [lang, timeFormat, expectedUntil, expectedMins] of [
    ['en', '12h', '1:48 AM', '36'],
    ['ar', '12h', '١:٤٨ ص', '٣٦'],
    ['en', '24h', '01:48', '36'],
    ['ar', '24h', '٠١:٤٨', '٣٦'],
  ] as const) {
    const snap = buildPrayerStatusSnapshot(
      { ...structuredClone(DEFAULT_ATHAN_SETTINGS), localization: { forceArabicWidgets: false, timeFormat } },
      new Date('2026-12-28T10:00:00Z'),
    );
    await withDom(
      lang,
      {
        notifications: {
          lockState: async () => lockStatus,
          onLockChanged: () => () => {},
          lockBypass: async () => ({ ...lockStatus, bypassed: true }),
        },
        athan: {
          getState: async () => snap,
          onStateChanged: () => () => {},
        },
      },
      () => createElement(QuietLockGate),
      async (win) => {
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        const dialog = win.document.querySelector('[data-quiet-lock="prayer"]');
        assert.ok(dialog);
        const text = dialog!.textContent ?? '';
        assert.ok(text.includes(expectedUntil), `expected ${expectedUntil} in ${lang}/${timeFormat}, got: ${text}`);
        assert.ok(
          win.document.querySelector('[data-quiet-lock-left]')?.textContent?.includes(expectedMins),
          `expected ${expectedMins} minutes in ${lang}`,
        );
      },
    );
  }
});

test('PRA-11: Stop the athan button renders inside the prayer notification popup and stops playback on press', async () => {
  let receivedCb: ((record: NotificationRecord) => void) | null = null;
  let stopped = 0;

  for (const lang of ['en', 'ar'] as const) {
    stopped = 0;
    receivedCb = null;
    await withDom(
      lang,
      {
        addons: { list: async () => [] },
        settings: { get: async () => null },
        notifications: {
          history: async () => [],
          seenAt: async () => null,
          setContext: async () => {},
          onReceived: (cb: (record: NotificationRecord) => void) => {
            receivedCb = cb;
            return () => {};
          },
          onOpen: () => () => {},
          action: async () => [],
          clear: async () => [],
          markSeen: async () => new Date().toISOString(),
          systemSound: async () => {},
        },
      },
      () =>
        createElement(NotificationCenter, {
          athanAudio: {
            isPlaying: true,
            audioFailed: false,
            prayer: 'maghrib',
            scheduledTime: '17:51',
            timeFormat: '12h',
            onStop: () => {
              stopped += 1;
            },
            onRetry: () => {},
          },
        }),
      async (win) => {
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        // Before a prayer popup arrives, standalone athan card is in the top-start notification stack
        assert.ok(win.document.querySelector('[data-notification-popups] [data-athan-audio-popup]'));

        // Pre-prayer reminder must NOT get a Stop the athan button
        await act(async () => {
          receivedCb?.({
            id: `notif-pre-${lang}`,
            key: `2026-12-28:maghrib:pre-reminder`,
            kind: 'prayer',
            title: lang === 'ar' ? 'تبقّى ١٥ دقيقة على المغرب' : 'Maghrib in 15 minutes',
            body: lang === 'ar' ? '٥:٥١ م' : '5:51 PM',
            createdAt: new Date().toISOString(),
            status: 'new',
            target: 'dashboard',
          });
        });
        const prePopup = win.document.querySelector(`[data-notification-popup="notif-pre-${lang}"]`);
        assert.ok(prePopup);
        assert.equal(prePopup!.querySelector('[data-athan-stop-button]'), null, 'pre-reminder must not show Stop the athan');

        // Deliver a prayer athan notification: Stop button stands inside the notification card itself
        await act(async () => {
          receivedCb?.({
            id: `notif-maghrib-${lang}`,
            key: '2026-12-28:maghrib:athan',
            kind: 'prayer',
            title: lang === 'ar' ? 'حان وقت صلاة المغرب' : 'Time for Maghrib prayer',
            body: lang === 'ar' ? '٥:٥١ م' : '5:51 PM',
            createdAt: new Date().toISOString(),
            status: 'new',
            target: 'dashboard',
          });
        });

        const popup = win.document.querySelector(`[data-notification-popup="notif-maghrib-${lang}"]`);
        assert.ok(popup, 'prayer notification popup must render');
        assert.equal(win.document.querySelector('[data-athan-audio-popup]'), null, 'no duplicate standalone card when prayer popup is shown');
        const stopBtn = popup!.querySelector<HTMLButtonElement>('[data-athan-stop-button]');
        assert.ok(stopBtn, 'Stop the athan button must be inside the prayer notification popup');
        assert.equal(stopBtn!.textContent?.trim(), translations[lang].athanStopAudio);

        await act(async () => stopBtn!.click());
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        assert.equal(stopped, 1, 'pressing Stop the athan must stop playback immediately');
        // Dismiss pre-reminder popup before next iteration
        const preClose = win.document.querySelector<HTMLButtonElement>(`[data-notification-popup="notif-pre-${lang}"] [data-notification-popup-close]`);
        if (preClose) {
          await act(async () => preClose.click());
          await act(async () => new Promise((r) => setTimeout(r, 20)));
        }
      },
    );
  }
});

test('FED-09, FED-10, FED-11: Feed sidebar header stays calm with Arabic digits, stream shows relative times, and source health speaks plain language', async () => {
  const nowMs = Date.parse('2026-12-29T18:00:00Z');
  assert.equal(formatFeedItemTime('2026-12-29T16:00:00Z', 'en', nowMs), '2 hours ago');
  assert.equal(formatFeedItemTime('2026-12-29T16:00:00Z', 'ar', nowMs), 'قبل ساعتين');
  assert.equal(formatFeedItemTime('2026-12-29T13:00:00Z', 'ar', nowMs), 'قبل ٥ ساعات');
  assert.equal(formatFeedItemTime('2026-12-28T10:00:00Z', 'en', nowMs), 'Yesterday');
  assert.equal(formatFeedItemTime('2026-12-28T10:00:00Z', 'ar', nowMs), 'أمس');

  assert.equal(formatFeedHealthTitle(1, 'en', translate('en')), 'One source does not answer');
  assert.equal(formatFeedHealthTitle(2, 'en', translate('en')), '2 sources do not answer');
  assert.equal(formatFeedHealthTitle(2, 'ar', translate('ar')), 'مصدران لا يستجيبان');
  assert.equal(formatFeedHealthTitle(3, 'ar', translate('ar')), '٣ مصادر لا تستجيب');

  const notFound = describeFeedSourceProblem(
    { lastError: 'HTTP 404 Not Found', healthStatus: 'error', consecutiveFailures: 6 },
    translate('en'),
  );
  assert.equal(notFound.action, 'edit');
  assert.equal(notFound.transient, false);
  assert.ok(!/404/i.test(notFound.reason));

  const dnsErr = describeFeedSourceProblem(
    { lastError: 'net::ERR_NAME_NOT_RESOLVED', healthStatus: 'warning', consecutiveFailures: 2 },
    translate('ar'),
  );
  assert.equal(dnsErr.action, 'retry');
  assert.equal(dnsErr.transient, true);
  assert.ok(!/ERR_NAME/i.test(dnsErr.reason));

  const problemSources: FeedSource[] = [
    {
      id: 'src-404',
      title: 'Journal of Manuscript Studies',
      url: 'https://example.org/jms',
      feedUrl: 'https://example.org/jms-feed.xml',
      sourceType: 'rss',
      domainPillar: 'dunya',
      categorySlug: 'history',
      selectorConfigJson: null,
      etag: null,
      lastModified: null,
      lastFetchedAt: '2026-12-28T10:00:00Z',
      enabled: true,
      isRaqaiqWird: false,
      bypassExtensions: false,
      catalogId: null,
      origin: 'user_custom',
      recipeId: null,
      recipeVersion: 0,
      isDismissed: false,
      healthStatus: 'error',
      lastError: 'HTTP 404',
      consecutiveFailures: 6,
      createdAt: '2026-12-20T00:00:00Z',
      updatedAt: '2026-12-28T10:00:00Z',
      unreadCount: 2,
    },
    {
      id: 'src-dns',
      title: 'The Night Sky',
      url: 'https://example.org/sky',
      feedUrl: 'https://example.org/sky-feed.xml',
      sourceType: 'rss',
      domainPillar: 'dunya',
      categorySlug: 'physics',
      selectorConfigJson: null,
      etag: null,
      lastModified: null,
      lastFetchedAt: '2026-12-28T10:00:00Z',
      enabled: true,
      isRaqaiqWird: false,
      bypassExtensions: false,
      catalogId: null,
      origin: 'user_custom',
      recipeId: null,
      recipeVersion: 0,
      isDismissed: false,
      healthStatus: 'warning',
      lastError: 'net::ERR_NAME_NOT_RESOLVED',
      consecutiveFailures: 2,
      createdAt: '2026-12-20T00:00:00Z',
      updatedAt: '2026-12-28T10:00:00Z',
      unreadCount: 2,
    },
  ];

  const recentItem: FeedItem = {
    id: 'item-recent',
    sourceId: 'src-dns',
    guid: 'g1',
    title: 'كيف كان الورّاقون ينسخون الكتب',
    author: null,
    publishedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    url: 'https://example.org/1',
    summary: 'ملخص',
    contentHtml: null,
    contentMarkdown: null,
    mediaUrl: null,
    mediaType: 'article',
    thumbnailUrl: null,
    isRead: false,
    isFavorite: false,
    isSavedLater: false,
    isHidden: false,
    fetchedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    sourceTitle: 'مجلة الورّاق',
    subjects: [{ subject: 'history', origin: 'source', evidence: '', locked: false }],
  };

  let editedId: string | null = null;
  let retriedId: string | null = null;

  await withDom(
    'ar',
    {
      feed: {
        getReaderBlur: async () => ({ mode: 'auto', extensionOn: false, active: false, smart: false }),
      },
    },
    () =>
      createElement(
        React.Fragment,
        null,
        createElement(FeedSidebar, {
          sources: problemSources,
          lists: [{ id: 'l1', name: 'بحث المكتبات', createdAt: '2026-12-20T00:00:00Z', itemCount: 2 }],
          counts: {
            totalUnread: 7,
            raqaiqUnread: 1,
            savedCount: 1,
            favoritesCount: 1,
            bySource: { 'src-404': 2, 'src-dns': 2 },
            byPillar: { akhirah: 3, dunya: 4, raqaiq: 0 },
          },
          selection: { smartView: 'all_unread' },
          syncing: false,
          onSelect: () => {},
          onRefreshScope: () => {},
          onOpenSubscribe: () => {},
          onOpenRules: () => {},
          onOpenHealth: () => {},
          onCreateList: async () => {},
          onDeleteList: () => {},
          onRemoveSource: () => {},
        }),
        createElement(FeedStream, {
          items: [recentItem],
          selectedItemId: null,
          selection: { smartView: 'all_unread' },
          activeSourceCount: 2,
          hasAnyItemsInScope: true,
          searchQuery: '',
          mediaFilter: 'all',
          subjectFilter: 'all',
          subjectCounts: { history: 2 },
          unsortedUnread: 1,
          unreadOnly: false,
          syncing: false,
          syncBanner: null,
          onSearchChange: () => {},
          onMediaFilterChange: () => {},
          onSubjectFilterChange: () => {},
          onUnreadOnlyChange: () => {},
          onClearFilters: () => {},
          onShowEverything: () => {},
          onOpenSubscribe: () => {},
          onSelectItem: () => {},
          onToggleFavorite: () => {},
          onToggleSavedLater: () => {},
          onUpdateItemSubjects: () => {},
          onRefreshAll: () => {},
          onMarkAllRead: () => {},
        }),
        createElement(FeedHealthModal, {
          open: true,
          sources: problemSources,
          syncing: false,
          onClose: () => {},
          onRetry: (id) => {
            retriedId = id;
          },
          onEdit: (src) => {
            editedId = src.id;
          },
        }),
      ),
    async (win) => {
      // FED-09: title does not truncate; add button is compact plus icon with accessible label
      const titleEl = win.document.querySelector('[data-feed-sidebar-title]');
      assert.ok(titleEl);
      assert.equal(titleEl!.textContent?.trim(), translations.ar.navFeed);
      assert.ok(titleEl!.className.includes('whitespace-nowrap') && titleEl!.className.includes('shrink-0'));
      assert.ok(!titleEl!.className.includes('truncate'));

      const addBtn = win.document.querySelector('[data-feed-add-source]');
      assert.ok(addBtn);
      assert.equal(addBtn!.getAttribute('aria-label'), translations.ar.feedAddSource);
      assert.equal(addBtn!.textContent?.trim(), '', 'Add button should be a compact plus icon without wrapping text');

      // FED-10: Arabic digits in sidebar and stream, relative time on article row
      const sidebarText = win.document.querySelector('[data-feed-sidebar-pane]')?.textContent ?? '';
      assert.ok(sidebarText.includes('٧') && sidebarText.includes('٢'), `Sidebar counts should use Arabic digits: ${sidebarText}`);
      assert.ok(!/[0-9]/.test(sidebarText), `Arabic sidebar must not contain Western digits: ${sidebarText}`);

      const itemTime = win.document.querySelector('[data-feed-item-time]')?.textContent?.trim() ?? '';
      assert.equal(itemTime, 'قبل ساعتين');

      // FED-11: plain language health modal with no machine codes, no raw URLs, one action per card
      const healthEl = win.document.querySelector('[data-feed-health]');
      assert.ok(healthEl);
      const modalText = healthEl!.closest('[role="dialog"]')?.textContent ?? '';
      assert.ok(modalText.includes('مصدران لا يستجيبان'), `Expected Arabic plural title in modal: ${modalText}`);
      assert.ok(!modalText.includes('ERR_NAME_NOT_RESOLVED'), 'must not expose raw Chromium error code');
      assert.ok(!modalText.includes('HTTP 404'), 'must not expose raw HTTP 404');
      assert.ok(!modalText.includes('jms-feed.xml'), 'must not expose raw feed URL');

      const card404 = win.document.querySelector('[data-feed-health-source="src-404"]');
      const editBtn = card404?.querySelector<HTMLButtonElement>('[data-feed-health-edit]');
      assert.ok(editBtn, '404 source should offer Find it again (edit) action');
      assert.equal(card404?.querySelector('[data-feed-health-retry]'), null, '404 card should show one helpful action');
      await act(async () => editBtn!.click());
      assert.equal(editedId, 'src-404');

      const cardDns = win.document.querySelector('[data-feed-health-source="src-dns"]');
      const retryBtn = cardDns?.querySelector<HTMLButtonElement>('[data-feed-health-retry]');
      assert.ok(retryBtn, 'DNS error source should offer Try now (retry) action');
      assert.equal(cardDns?.querySelector('[data-feed-health-edit]'), null, 'DNS card should show one helpful action');
      await act(async () => retryBtn!.click());
      assert.equal(retriedId, 'src-dns');
    },
  );
});
