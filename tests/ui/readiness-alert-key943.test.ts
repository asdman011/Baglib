import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { readReadiness } from '../../src/renderer/hooks/useReadiness';
import { ReadinessAlert } from '../../src/renderer/components/layout/ReadinessAlert';
import { translations } from '../../src/renderer/translations';

async function harness(
  language: 'ar' | 'en',
  api: object,
  run: (ctx: { document: Document; window: Window; remount: () => Promise<void> }) => Promise<void>
) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const globals = { React, window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(window, 'electronAPI', {
    value: { getAllBooks: async () => [], getAllNotes: async () => [], ...api },
    configurable: true,
  });

  let workspace!: ReturnType<typeof useWorkspace>;
  function Harness({ cycle }: { cycle: number }) {
    workspace = useWorkspace();
    return createElement(ReadinessAlert, { key: cycle });
  }
  let cycle = 0;
  const root = createRoot(window.document.getElementById('root')!);
  const flush = async () => {
    for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); });
  };
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness, { cycle }))));
    if (language === 'en') await act(async () => workspace.toggleLanguage());
    await flush();
    await run({
      document: window.document as unknown as Document,
      window: window as unknown as Window,
      remount: async () => {
        cycle += 1;
        await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness, { cycle }))));
        await flush();
      },
    });
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

for (const language of ['en', 'ar'] as const) {
  test(`KEY-943: left-out PDF tools (SkipPdfTools) are not reported in ${language}`, async () => {
    let engineChecked = false;
    const api = {
      getFtsStats: async () => ({ databaseReady: true, indexReady: true }),
      features: {
        list: async () => [{ id: 'pdfTools', installed: false }],
        onChanged: () => () => {},
      },
      pdfEditor: {
        engineStatus: async () => {
          engineChecked = true;
          return { ok: true, data: { configured: false } };
        },
        onEngineStatusChanged: () => () => {},
      },
    };
    const direct = await readReadiness(api as never);
    assert.deepEqual(direct, { database: true, index: true, pdf: null });
    assert.equal(engineChecked, false, 'should not probe engineStatus when pdfTools is not installed');

    await harness(language, api, async ({ document }) => {
      assert.equal(document.querySelector('[data-readiness]'), null, 'alert must not appear when PDF tools are left out');
    });
  });

  test(`KEY-943: broken installed PDF engine shows in bottom-start corner (not bottom centre) with close button in ${language}`, async () => {
    await harness(language, {
      getFtsStats: async () => ({ databaseReady: true, indexReady: true }),
      features: {
        list: async () => [{ id: 'pdfTools', installed: true }],
        onChanged: () => () => {},
      },
      pdfEditor: {
        engineStatus: async () => ({ ok: true, data: { configured: false } }),
        onEngineStatusChanged: () => () => {},
      },
    }, async ({ document }) => {
      const note = document.querySelector<HTMLElement>('[data-readiness="limited"]');
      assert.ok(note, 'alert shows for real PDF engine failure');
      assert.ok(note.textContent?.includes(translations[language].feedbackPdfUnavailable));
      assert.ok(note.className.includes('start-4'), `must sit in start corner, got: ${note.className}`);
      assert.equal(note.className.includes('mx-auto'), false, 'must not sit over the middle');
      assert.equal(note.className.includes('inset-x-0'), false, 'must not span horizontally over the middle');

      const closeBtn = note.querySelector<HTMLButtonElement>('[data-readiness-close]');
      assert.ok(closeBtn, 'must have a close button');
      assert.equal(closeBtn.getAttribute('aria-label'), translations[language].close);
    });
  });

  test(`KEY-943: closed alert stays closed until another failure happens or app restarts in ${language}`, async () => {
    let indexReady = true;
    let notifyEngine: (() => void) | undefined;
    await harness(language, {
      getFtsStats: async () => ({ databaseReady: true, indexReady }),
      features: {
        list: async () => [{ id: 'pdfTools', installed: true }],
        onChanged: () => () => {},
      },
      pdfEditor: {
        engineStatus: async () => ({ ok: true, data: { configured: false } }),
        onEngineStatusChanged: (cb: () => void) => { notifyEngine = cb; return () => {}; },
      },
    }, async ({ document, remount }) => {
      assert.ok(document.querySelector('[data-readiness="limited"]'));
      const closeBtn = document.querySelector<HTMLButtonElement>('[data-readiness-close]')!;
      await act(async () => { closeBtn.click(); });
      assert.equal(document.querySelector('[data-readiness="limited"]'), null, 'alert hides on close');

      // Re-checking with the same failure keeps it closed.
      await act(async () => { notifyEngine?.(); await Promise.resolve(); });
      await act(async () => { await Promise.resolve(); });
      assert.equal(document.querySelector('[data-readiness="limited"]'), null, 'stays closed for the same failure');

      // A new failure (index unavailable) brings the alert back.
      indexReady = false;
      await act(async () => { notifyEngine?.(); await Promise.resolve(); });
      await act(async () => { await Promise.resolve(); });
      const returned = document.querySelector('[data-readiness="limited"]');
      assert.ok(returned, 'comes back when something else fails');
      assert.ok(returned.textContent?.includes(translations[language].feedbackIndexUnavailable));

      // Closing again hides both; fresh start (remount) shows it again.
      await act(async () => { returned.querySelector<HTMLButtonElement>('[data-readiness-close]')!.click(); });
      assert.equal(document.querySelector('[data-readiness="limited"]'), null);
      await remount();
      assert.ok(document.querySelector('[data-readiness="limited"]'), 'shows again when BagLib starts again');
    });
  });
}
