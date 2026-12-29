import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { SettingsDirectory } from '../../src/renderer/components/layout/SettingsDirectory';
import { translations } from '../../src/renderer/translations';

test('KEY-686 / SET-09: Settings General section shows "Open logs folder" beside About in AR & EN and calls IPC', async () => {
  for (const language of ['ar', 'en'] as const) {
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    const prev = new Map(
      ['window', 'document', 'React', 'IS_REACT_ACT_ENVIRONMENT'].map(k => [
        k,
        Object.getOwnPropertyDescriptor(globalThis, k),
      ])
    );
    for (const [k, v] of Object.entries({ window, document: window.document, React, IS_REACT_ACT_ENVIRONMENT: true })) {
      Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
    }

    let openLogsCalls = 0;
    const store = new Map<string, unknown>();
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [],
        getAllNotes: async () => [],
        getCategoryTree: async () => [],
        openLogsFolder: async () => {
          openLogsCalls += 1;
          return '';
        },
        settings: {
          get: async (key: string, def?: unknown) => (store.has(key) ? store.get(key) : def),
          set: async (key: string, val: unknown) => {
            store.set(key, val);
            return true;
          },
        },
      },
    });

    let workspace!: ReturnType<typeof useWorkspace>;
    function Harness() {
      workspace = useWorkspace();
      return createElement(SettingsDirectory, { initialSection: 'general', standalone: true });
    }

    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness))));
      await act(async () => new Promise(r => setTimeout(r, 20)));
      if (language === 'en') await act(async () => workspace.toggleLanguage());

      const dirRoot = window.document.querySelector('[data-settings-directory]');
      assert.equal(dirRoot?.getAttribute('dir'), language === 'ar' ? 'rtl' : 'ltr');
      assert.equal(dirRoot?.getAttribute('data-settings-active-section'), 'general');

      const aboutRow = window.document.querySelector('[data-settings-row="about"]');
      const row = window.document.querySelector('[data-settings-row="crashLogs"]');
      assert.ok(aboutRow, `about row must render beside crashLogs in ${language}`);
      assert.ok(row, `crashLogs row must render in ${language}`);
      assert.ok(row.textContent?.includes(translations[language].settingCrashLogs));
      assert.ok(row.textContent?.includes(translations[language].settingCrashLogsDescription));

      const btn = window.document.querySelector<HTMLButtonElement>('[data-open-logs-folder]');
      assert.ok(btn, `Open logs folder button must render in ${language}`);
      assert.equal(btn.textContent?.trim(), translations[language].supportLogs);

      await act(async () => btn.click());
      await act(async () => new Promise(r => setTimeout(r, 15)));
      assert.equal(openLogsCalls, 1, `Clicking Open logs folder must invoke openLogsFolder IPC in ${language}`);
    } finally {
      await act(async () => root.unmount());
      for (const [k, d] of prev) {
        if (d) Object.defineProperty(globalThis, k, d);
        else Reflect.deleteProperty(globalThis, k);
      }
    }
  }
});
