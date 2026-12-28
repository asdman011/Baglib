import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui/Toast';
import { PrayerReminderSettings } from '../../src/renderer/components/layout/PrayerReminderSettings';
import { DEFAULT_ATHAN_SETTINGS, buildPrayerStatusSnapshot } from '../../src/shared/athan-calculator';
import type { AthanSettings, CoordinatesConfig, PrayerStatusSnapshot } from '../../src/shared/types/athan';
import type { useAthan } from '../../src/renderer/hooks/useAthan';

const GLOBALS = ['window', 'document', 'localStorage', 'IS_REACT_ACT_ENVIRONMENT', 'HTMLElement', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent'] as const;

interface HarnessContext {
  document: Document;
  saved: Array<Partial<AthanSettings>>;
  setInput: (el: HTMLInputElement, value: string) => Promise<void>;
  submit: () => Promise<void>;
  dispatchKey: (el: HTMLElement, key: string) => Promise<void>;
}

async function withPrayerSettings(
  options: {
    lang: 'ar' | 'en';
    initialSettings?: Partial<AthanSettings>;
    detectResult?: { ok: boolean; location?: CoordinatesConfig; error?: string };
  },
  run: (ctx: HarnessContext) => Promise<void>
) {
  const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
  const before = GLOBALS.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  const stored = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
    clear: () => stored.clear(),
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: localStorage });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 900 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 700 });

  const envValues: Record<string, unknown> = {
    window,
    document: window.document,
    localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    Event: window.Event,
    KeyboardEvent: window.KeyboardEvent,
    MouseEvent: window.MouseEvent,
  };
  for (const key of GLOBALS) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: envValues[key] });
  }

  const initial: AthanSettings = {
    ...structuredClone(DEFAULT_ATHAN_SETTINGS),
    ...options.initialSettings,
    manualLocation: {
      ...DEFAULT_ATHAN_SETTINGS.manualLocation,
      ...(options.initialSettings?.manualLocation || {}),
    },
  };
  let snapshot: PrayerStatusSnapshot = buildPrayerStatusSnapshot(initial, new Date('2026-12-28T10:00:00Z'));
  const saved: Array<Partial<AthanSettings>> = [];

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
      snapshot = buildPrayerStatusSnapshot(
        { ...snapshot.settings, ...partial, manualLocation: { ...snapshot.settings.manualLocation, ...(partial.manualLocation || {}) } },
        new Date('2026-12-28T10:00:00Z')
      );
      return snapshot;
    },
    detectLocation: async () => ({
      ...(options.detectResult ?? { ok: false, error: 'offline' }),
      state: snapshot,
    }),
    syncMawaqit: async () => ({ ok: false, state: snapshot }),
    triggerTestAlert: async () => ({
      id: 't',
      type: 'athan' as const,
      prayer: 'dhuhr' as const,
      scheduledTime: '12:00',
      timestamp: '2026-12-28T10:00:00Z',
    }),
    toggleMiniWidget: async () => ({ open: false }),
    dismissAlert: () => {},
    stopAudio: () => {},
  } as unknown as ReturnType<typeof useAthan>;

  let workspace!: ReturnType<typeof useWorkspace>;
  const Harness = () => {
    workspace = useWorkspace();
    return React.createElement(PrayerReminderSettings, { athan: mockAthan });
  };

  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => {
      root.render(
        React.createElement(
          WorkspaceProvider,
          null,
          React.createElement(ToastProvider, null, React.createElement(Harness))
        )
      );
    });
    if (options.lang === 'en') {
      await act(async () => {
        workspace.toggleLanguage();
      });
    }

    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value'
    )?.set;

    const setInput = async (el: HTMLInputElement, value: string) => {
      await act(async () => {
        const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
        if (tracker) tracker.setValue(el.value === value ? `${value}\u0000` : el.value);
        if (nativeInputValueSetter) nativeInputValueSetter.call(el, value);
        else el.value = value;
        const propsKey = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
        const onChange = propsKey
          ? (el as unknown as Record<string, { onChange?: (e: { target: HTMLInputElement; currentTarget: HTMLInputElement }) => void }>)[propsKey]?.onChange
          : undefined;
        if (onChange) {
          onChange({ target: el, currentTarget: el });
        } else {
          el.dispatchEvent(new window.Event('input', { bubbles: true }));
          el.dispatchEvent(new window.Event('change', { bubbles: true }));
        }
      });
    };

    const submit = async () => {
      const form = window.document.querySelector('[data-prayer-reminder-settings]') as HTMLFormElement;
      await act(async () => {
        form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      });
    };

    const dispatchKey = async (el: HTMLElement, key: string) => {
      await act(async () => {
        const propsKey = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
        const onKeyDown = propsKey
          ? (el as unknown as Record<string, { onKeyDown?: (e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => void }>)[propsKey]?.onKeyDown
          : undefined;
        let stopped = false;
        if (onKeyDown) {
          onKeyDown({
            key,
            preventDefault: () => {},
            stopPropagation: () => {
              stopped = true;
            },
          });
        }
        if (!stopped) {
          const ev = Object.assign(new window.Event('keydown', { bubbles: true, cancelable: true }), { key });
          window.document.dispatchEvent(ev);
        }
      });
    };

    await run({
      document: window.document as unknown as Document,
      saved,
      setInput,
      submit,
      dispatchKey,
    });
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

test('KEY-939 UI: choosing a suggestion via keyboard updates coords, method, preview and saves cleanly (EN)', async () => {
  await withPrayerSettings({ lang: 'en' }, async ({ document, saved, setInput, submit, dispatchKey }) => {
    const cityInput = document.querySelector('[data-prayer-city]') as HTMLInputElement;
    assert.equal(cityInput.getAttribute('role'), 'combobox');

    // Manual details start closed
    const details = document.querySelector('[data-prayer-manual-details]') as HTMLDetailsElement;
    assert.equal(details.hasAttribute('open'), false);

    // No lost '?' signs anywhere in the form
    const formText = document.querySelector('[data-prayer-reminder-settings]')?.textContent ?? '';
    assert.ok(!formText.includes(' ? '), `Found lost sign '?' in form: ${formText}`);
    assert.ok(!formText.includes('(?)'), `Found '(?)' in form: ${formText}`);
    assert.ok(formText.includes('After-prayer adhkar · Dhuhr'));

    // Type "Cai" -> listbox opens with Cairo, Egypt (<= 8 suggestions)
    await setInput(cityInput, 'Cai');
    const listbox = document.querySelector('[role="listbox"]');
    assert.ok(listbox, 'Suggestions listbox should appear');
    const options = [...listbox!.querySelectorAll('[role="option"]')];
    assert.ok(options.length >= 1 && options.length <= 8);
    assert.ok(options[0].textContent?.includes('Cairo, Egypt'));

    // Escape closes suggestions; ArrowDown re-opens; Enter picks Cairo
    await dispatchKey(cityInput, 'Escape');
    assert.equal(document.querySelector('[role="listbox"]'), null);
    await dispatchKey(cityInput, 'ArrowDown');
    assert.ok(document.querySelector('[role="listbox"]'));
    await dispatchKey(cityInput, 'Enter');

    const preview = document.querySelector('[data-prayer-preview]')?.textContent ?? '';
    assert.ok(preview.includes('Cairo, Egypt'), `Preview should show Cairo, Egypt: ${preview}`);
    assert.ok(preview.includes('Egyptian General Authority of Survey'), `Preview should show Egypt method: ${preview}`);
    assert.equal(document.querySelectorAll('[data-prayer-preview-time]').length, 5);

    await submit();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].manualLocation?.cityName, 'Cairo');
    assert.equal(saved[0].manualLocation?.countryName, 'Egypt');
    assert.equal(saved[0].manualLocation?.timezone, 'Africa/Cairo');
    assert.equal(saved[0].manualLocation?.elevation, 0);
    assert.equal(saved[0].calculationMethod, 'Egypt');
  });
});

test('KEY-939 UI: choosing a town respects methodConfiguredByUser=true', async () => {
  await withPrayerSettings(
    { lang: 'en', initialSettings: { calculationMethod: 'ISNA', methodConfiguredByUser: true } },
    async ({ document, saved, setInput, dispatchKey, submit }) => {
      const cityInput = document.querySelector('[data-prayer-city]') as HTMLInputElement;
      await setInput(cityInput, 'Cairo');
      await dispatchKey(cityInput, 'Enter');
      await submit();
      assert.equal(saved.length, 1);
      assert.equal(saved[0].manualLocation?.cityName, 'Cairo');
      assert.equal(saved[0].calculationMethod, 'ISNA', 'must keep user-configured method');
      assert.equal(saved[0].methodConfiguredByUser, true);
    }
  );
});

test('KEY-939 UI: typing without choosing resolves unique town, asks on ambiguous town, and blocks unknown town', async () => {
  // 1. Unique town typed without picking from listbox -> resolves on Save
  await withPrayerSettings({ lang: 'ar' }, async ({ document, saved, setInput, submit }) => {
    const formText = document.querySelector('[data-prayer-reminder-settings]')?.textContent ?? '';
    assert.ok(formText.includes('أذكار بعد صلاة الظهر'));
    assert.ok(!formText.includes(' ? '));

    const cityInput = document.querySelector('[data-prayer-city]') as HTMLInputElement;
    await setInput(cityInput, 'القاهرة');
    await submit();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].manualLocation?.cityName, 'Cairo');
    assert.equal(saved[0].manualLocation?.countryName, 'Egypt');
    assert.equal(saved[0].manualLocation?.timezone, 'Africa/Cairo');
    assert.equal(saved[0].calculationMethod, 'Egypt');
  });

  // 2. Ambiguous town ("Tripoli") -> does not save, shows suggestions and asks to choose one
  await withPrayerSettings({ lang: 'en' }, async ({ document, saved, setInput, submit }) => {
    const cityInput = document.querySelector('[data-prayer-city]') as HTMLInputElement;
    await setInput(cityInput, 'Tripoli');
    await submit();
    assert.equal(saved.length, 0);
    assert.ok(document.querySelector('[data-prayer-city-error]')?.textContent?.includes('Choose one'));
    const options = [...document.querySelectorAll('[role="option"]')];
    assert.equal(options.length, 2);
  });

  // 3. Unknown town -> does not save, shows not-found message by the field
  await withPrayerSettings({ lang: 'en' }, async ({ document, saved, setInput, submit }) => {
    const cityInput = document.querySelector('[data-prayer-city]') as HTMLInputElement;
    await setInput(cityInput, 'TotallyUnknownVillageXYZ');
    await submit();
    assert.equal(saved.length, 0);
    const err = document.querySelector('[data-prayer-city-error]')?.textContent ?? '';
    assert.ok(err.includes('not in the list'), `Expected not-found message, got: ${err}`);
  });
});

test('KEY-939 UI: hand-typed coordinates allow any name with elevation 0, and wrong timezone shows plain message in EN & AR', async () => {
  // Hand-typed coordinates + custom name
  await withPrayerSettings({ lang: 'en' }, async ({ document, saved, setInput, submit }) => {
    const cityInput = document.querySelector('[data-prayer-city]') as HTMLInputElement;
    const latInput = document.querySelector('[data-prayer-lat]') as HTMLInputElement;
    const lonInput = document.querySelector('[data-prayer-lon]') as HTMLInputElement;
    const tzInput = document.querySelector('[data-prayer-timezone]') as HTMLInputElement;

    // Datalist populated from Intl.supportedValuesOf('timeZone')
    const listId = tzInput.getAttribute('list');
    assert.ok(listId);
    const datalist = document.getElementById(listId!);
    assert.ok(datalist);
    const datalistOptions = datalist!.querySelectorAll('option');
    assert.ok(datalistOptions.length > 100);

    await setInput(cityInput, 'My Quiet Farm');
    await setInput(latInput, '30.5');
    await setInput(lonInput, '31.1');
    await setInput(tzInput, 'Africa/Cairo');
    await submit();

    assert.equal(saved.length, 1);
    assert.equal(saved[0].manualLocation?.cityName, 'My Quiet Farm');
    assert.equal(saved[0].manualLocation?.latitude, 30.5);
    assert.equal(saved[0].manualLocation?.longitude, 31.1);
    assert.equal(saved[0].manualLocation?.elevation, 0);
    assert.equal(saved[0].manualLocation?.timezone, 'Africa/Cairo');
  });

  // Wrong timezone in EN & AR -> plain error by the field, never studyActionFailed
  for (const lang of ['en', 'ar'] as const) {
    await withPrayerSettings({ lang }, async ({ document, saved, setInput, submit }) => {
      const tzInput = document.querySelector('[data-prayer-timezone]') as HTMLInputElement;
      await setInput(tzInput, 'Mars/Olympus');
      await submit();
      assert.equal(saved.length, 0);
      const tzErr = document.querySelector('[data-prayer-timezone-error]')?.textContent ?? '';
      assert.ok(tzErr.length > 0, `Expected timezone error message in ${lang}`);
      assert.ok(!tzErr.includes('reference is available'), 'must never show cryptic generic error');
    });
  }
});

test('KEY-939 UI: Find my place fills draft without saving before Save, uses nearest town name within 30 km, and reports failure plainly', async () => {
  // Success: near Cairo -> fills draft with Cairo, Egypt & exact found coords, does NOT save until Save
  await withPrayerSettings(
    {
      lang: 'en',
      detectResult: {
        ok: true,
        location: {
          latitude: 30.0812,
          longitude: 31.2987,
          elevation: 0,
          timezone: 'Africa/Cairo',
          cityName: 'Nasr City',
          countryName: 'Egypt',
        },
      },
    },
    async ({ document, saved, submit }) => {
      const findBtn = document.querySelector('[data-prayer-find-place]') as HTMLButtonElement;
      assert.ok(findBtn);
      await act(async () => {
        findBtn.click();
      });

      assert.equal(saved.length, 0, 'Find my place must not save before user clicks Save');
      const cityInput = document.querySelector('[data-prayer-city]') as HTMLInputElement;
      assert.equal(cityInput.value, 'Cairo');
      const latInput = document.querySelector('[data-prayer-lat]') as HTMLInputElement;
      const lonInput = document.querySelector('[data-prayer-lon]') as HTMLInputElement;
      assert.equal(latInput.value, '30.0812');
      assert.equal(lonInput.value, '31.2987');

      await submit();
      assert.equal(saved.length, 1);
      assert.equal(saved[0].manualLocation?.cityName, 'Cairo');
      assert.equal(saved[0].manualLocation?.latitude, 30.0812);
      assert.equal(saved[0].manualLocation?.longitude, 31.2987);
    }
  );

  // Failure -> plain-language error message
  await withPrayerSettings(
    { lang: 'ar', detectResult: { ok: false, error: 'offline' } },
    async ({ document, saved }) => {
      const findBtn = document.querySelector('[data-prayer-find-place]') as HTMLButtonElement;
      await act(async () => {
        findBtn.click();
      });
      assert.equal(saved.length, 0);
      const err = document.querySelector('[data-prayer-locate-error]')?.textContent ?? '';
      assert.ok(err.includes('تعذّر تحديد موقعك'));
    }
  );
});

test('KEY-939 UI: a town name never stays on coordinates that lie in another place', async () => {
  // Coordinates of Cairo while the field still says Makkah: the name follows the coordinates, and so does the time zone.
  await withPrayerSettings({ lang: 'en' }, async ({ document, saved, setInput, submit }) => {
    await setInput(document.querySelector('[data-prayer-lat]') as HTMLInputElement, '30.05');
    await setInput(document.querySelector('[data-prayer-lon]') as HTMLInputElement, '31.24');
    await submit();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].manualLocation?.cityName, 'Cairo');
    assert.equal(saved[0].manualLocation?.countryName, 'Egypt');
    assert.equal(saved[0].manualLocation?.timezone, 'Africa/Cairo');
    assert.equal(saved[0].manualLocation?.latitude, 30.05);
  });
  // A town typed after coordinates of another place: the town is taken completely.
  await withPrayerSettings({ lang: 'en' }, async ({ document, saved, setInput, submit }) => {
    await setInput(document.querySelector('[data-prayer-lat]') as HTMLInputElement, '30.05');
    await setInput(document.querySelector('[data-prayer-lon]') as HTMLInputElement, '31.24');
    await setInput(document.querySelector('[data-prayer-city]') as HTMLInputElement, 'London');
    await submit();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].manualLocation?.cityName, 'London');
    assert.equal(saved[0].manualLocation?.timezone, 'Europe/London');
    assert.ok(Math.abs(saved[0].manualLocation!.latitude - 51.5) < 0.1);
  });
});
