import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { GroupedSearchView } from '../../src/renderer/components/search/GroupedSearchView';
import type { GlobalSearchMainAction, GlobalSearchProviders } from '../../src/shared/global-search';

for (const lang of ['ar', 'en'] as const) {
  test(`GroupedSearchView renders only non-empty groups, supports keyboard nav/copy/actions, and exposes KEY-582 footer slot (${lang})`, async () => {
    const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
    const globals = {
      window,
      document: window.document,
      CustomEvent: window.CustomEvent,
      Event: window.Event,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const previous = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
    for (const [k, v] of Object.entries(globals)) {
      Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
    }

    const copied: string[] = [];
    const actions: GlobalSearchMainAction[] = [];
    let closed = false;

    const prevApi = Object.getOwnPropertyDescriptor(window, 'electronAPI');
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [],
        getAllNotes: async () => [],
        getCategoryTree: async () => [],
        studyNotes: { list: async () => [], onChanged: () => () => {} },
        knowledge: { getAll: async () => [] },
        searchWindow: {
          copyText: async (text: string) => {
            copied.push(text);
            return true;
          },
        },
      },
    });

    const providers: GlobalSearchProviders = {
      quran: async () => [],
      sunnah: async () => [],
      poetry: async () => [
        {
          id: 'poetry:1',
          source: 'poetry',
          title: 'Sonnet 18',
          snippet: 'Shall I compare thee to a summer day',
          meta: 'Shakespeare',
          target: 'poetry:ashaar:1:0:0',
          copyText: 'Shall I compare thee to a summer day',
          citation: { kind: 'poetry', poet: 'Shakespeare', title: 'Sonnet 18' },
          insertText: '> Shall I compare thee\n> [[poetry:ashaar:1:0:0|Shakespeare — Sonnet 18]]',
          score: 200,
        },
      ],
      settings: async () => [
        {
          id: 'settings:theme',
          source: 'settings',
          title: lang === 'ar' ? 'المظهر' : 'Theme',
          snippet: lang === 'ar' ? 'الوضع الفاتح والداكن' : 'Light and dark mode',
          target: 'setting:theme',
          copyText: 'Theme',
          citation: { kind: 'setting', label: 'Theme' },
          score: 300,
          wholeQueryMatch: true,
          actionPayload: { action: 'theme' },
        },
      ],
    };

    let ws!: ReturnType<typeof useWorkspace>;
    function Harness() {
      ws = useWorkspace();
      const [q, setQ] = useState('theme');
      return createElement(GroupedSearchView, {
        query: q,
        onQueryChange: setQ,
        mode: 'modal',
        hasOpenNote: true,
        providersOverride: providers,
        onExecuteAction: (action: GlobalSearchMainAction) => actions.push(action),
        onClose: () => {
          closed = true;
        },
      });
    }

    const root = createRoot(window.document.getElementById('root')!);
    const reactProps = (el: Element) =>
      (el as unknown as Record<string, Record<string, (e: unknown) => void>>)[
        Object.keys(el).find(k => k.startsWith('__reactProps$'))!
      ];

    try {
      await act(async () => {
        root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
      });
      if (lang === 'en') {
        await act(async () => {
          ws.toggleLanguage();
        });
      }

      // Wait for debounce (120ms) + async providers
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 220));
      });

      const view = window.document.querySelector('[data-global-search-view]')!;
      assert.equal(view.getAttribute('dir'), lang === 'ar' ? 'rtl' : 'ltr');

      // Empty groups (quran, sunnah) MUST NOT render at all
      assert.equal(window.document.querySelector('[data-global-search-group="quran"]'), null);
      assert.equal(window.document.querySelector('[data-global-search-group="sunnah"]'), null);

      // Non-empty groups render, with whole-query matching Settings promoted first
      const renderedGroups = [...window.document.querySelectorAll('[data-global-search-group]')].map(el =>
        el.getAttribute('data-global-search-group')
      );
      assert.deepEqual(renderedGroups, ['settings', 'poetry']);

      // Matched word is highlighted inside the title when present (EN "Theme")
      if (lang === 'en') {
        const titleMark = window.document.querySelector('[data-global-search-source="settings"] [data-global-search-title] mark');
        assert.equal(titleMark?.textContent, 'Theme');
      }

      // KEY-582 footer slot is present
      assert.ok(window.document.querySelector('[data-global-search-footer-slot]'));

      // ArrowDown moves selection from Settings (0) to Poetry (1), then Ctrl+C copies Poetry text
      await act(async () => {
        reactProps(view).onKeyDown({
          key: 'ArrowDown',
          preventDefault: () => {},
          stopPropagation: () => {},
        });
      });

      await act(async () => {
        reactProps(view).onKeyDown({
          key: 'c',
          code: 'KeyC',
          ctrlKey: true,
          target: view,
          preventDefault: () => {},
          stopPropagation: () => {},
        });
      });
      assert.equal(copied.at(-1), 'Shall I compare thee to a summer day');

      // Insert into open note button is rendered for poetry result when hasOpenNote=true
      const insertBtn = window.document.querySelector<HTMLButtonElement>(
        '[data-global-search-source="poetry"] [data-result-action="insert-note"]'
      );
      assert.ok(insertBtn, 'Insert into open note button must be present when a note is open');
      await act(async () => {
        insertBtn.click();
      });
      assert.equal(actions.at(-1)?.type, 'insert-note');

      // Enter activates Go to source on currently selected poetry result
      await act(async () => {
        reactProps(view).onKeyDown({
          key: 'Enter',
          preventDefault: () => {},
          stopPropagation: () => {},
        });
      });
      assert.equal(actions.at(-1)?.type, 'open-target');
      assert.equal(closed, true);
    } finally {
      await act(async () => root.unmount());
      if (prevApi) Object.defineProperty(window, 'electronAPI', prevApi);
      else Reflect.deleteProperty(window, 'electronAPI');
      for (const [k, d] of previous) {
        if (d) Object.defineProperty(globalThis, k, d);
        else Reflect.deleteProperty(globalThis, k);
      }
    }
  });
}
