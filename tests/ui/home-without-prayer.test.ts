// KEY-879: Home opens with the Prayer times add-on switched off, without the prayer card and the prayer lines of its menu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { AddonsProvider } from '../../src/renderer/components/features/useAddons';
import { HomeDashboardView } from '../../src/renderer/components/dashboard';
import { translations } from '../../src/renderer/translations';
import { defaultAddonsState, toAddonStatusList } from '../../src/shared/addons';
import { DEFAULT_ATHAN_SETTINGS, buildPrayerStatusSnapshot } from '../../src/shared/athan-calculator';

const GLOBALS = ['window', 'document', 'localStorage', 'IS_REACT_ACT_ENVIRONMENT'] as const;

async function withHome(lang: 'ar' | 'en', athanOn: boolean, check: (document: Document, calls: { athan: number }) => Promise<void>) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const before = GLOBALS.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  const stored = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
    clear: () => stored.clear(),
  };
  const calls = { athan: 0 };
  // The main process refuses every prayer call while the add-on is off.
  const athanCall = <T,>(value: T) => async () => {
    calls.athan += 1;
    if (!athanOn) throw new Error('addon-disabled');
    return value;
  };
  const snapshot = buildPrayerStatusSnapshot(DEFAULT_ATHAN_SETTINGS, new Date('2026-12-28T10:00:00Z'));
  Object.defineProperty(window, 'localStorage', { configurable: true, value: localStorage });
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      addons: {
        list: async () => toAddonStatusList(defaultAddonsState()).map(item => (item.id === 'athan' ? { ...item, enabled: athanOn } : item)),
        setEnabled: async () => [],
        onChanged: () => () => {},
      },
      athan: {
        getState: athanCall(snapshot),
        toggleMiniWidget: athanCall({ open: true }),
        onAlert: () => () => {},
        onStateChanged: () => () => {},
      },
    },
  });
  const values = { window, document: window.document, localStorage, IS_REACT_ACT_ENVIRONMENT: true };
  for (const key of GLOBALS) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: values[key] });

  let workspace!: ReturnType<typeof useWorkspace>;
  const Harness = () => {
    workspace = useWorkspace();
    return createElement(HomeDashboardView);
  };
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(AddonsProvider, null, createElement(WorkspaceProvider, null, createElement(Harness)))));
    if (lang === 'en') await act(async () => workspace.toggleLanguage());
    await act(async () => { await new Promise<void>(resolve => setTimeout(resolve, 120)); });
    await check(window.document as unknown as Document, calls);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

const companionButton = (document: Document, lang: 'ar' | 'en') =>
  [...document.querySelectorAll('button')].find(button => button.textContent?.includes(translations[lang].dashboardCompanionWidgetBtn));

for (const lang of ['ar', 'en'] as const) {
  test(`Home opens with the Prayer times add-on off, without anything about prayer (${lang})`, async () => {
    await withHome(lang, false, async (document, calls) => {
      assert.ok(document.querySelector('[data-dashboard-view]'), 'Home is shown, not its loading bars');
      assert.ok(document.querySelector('[data-today-focus]'));
      assert.equal(document.querySelector('[data-today-prayer]'), null);
      assert.equal(document.querySelector('[data-dashboard-snooze-btn]'), null);
      assert.equal(document.querySelector('[data-dashboard-popout-btn]'), null);

      // The small summary stays, without the next prayer.
      await act(async () => companionButton(document, lang)!.click());
      await act(async () => { await new Promise<void>(resolve => setTimeout(resolve, 120)); });
      assert.ok(document.querySelector('[data-companion-widget]'));
      assert.equal(document.querySelector('[data-companion-prayer]'), null);
      assert.equal(calls.athan, 0, 'nothing is asked of an add-on that is off');
    });
  });

  test(`Home keeps the prayer card and its menu lines with the add-on on (${lang})`, async () => {
    await withHome(lang, true, async document => {
      assert.ok(document.querySelector('[data-dashboard-view]'));
      assert.ok(document.querySelector('[data-today-prayer]'));
      assert.ok(document.querySelector('[data-dashboard-snooze-btn]'));
      assert.ok(document.querySelector('[data-dashboard-popout-btn]'));
      await act(async () => companionButton(document, lang)!.click());
      await act(async () => { await new Promise<void>(resolve => setTimeout(resolve, 120)); });
      assert.ok(document.querySelector('[data-companion-prayer]'));
    });
  });
}
