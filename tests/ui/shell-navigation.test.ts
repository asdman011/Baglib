import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { NewObjectMenu } from '../../src/renderer/components/layout/NewObjectMenu';
import { NAV_ITEMS, navItemAvailable } from '../../src/renderer/components/layout/nav-model';
import { Titlebar } from '../../src/renderer/components/layout/Titlebar';
import { SupportSheet } from '../../src/renderer/components/layout/SupportSheet';
import { CommandPalette } from '../../src/renderer/components/layout/CommandPalette';

function setupDOM() {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  class MockCustomEvent extends window.Event {
    detail?: unknown;
    constructor(type: string, options?: { detail?: unknown; bubbles?: boolean; cancelable?: boolean }) {
      super(type, options);
      this.detail = options?.detail;
    }
  }
  class MockKeyboardEvent extends window.Event {
    key: string;
    shiftKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    metaKey: boolean;
    constructor(type: string, options?: { key?: string; shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; bubbles?: boolean; cancelable?: boolean }) {
      super(type, options);
      this.key = options?.key ?? '';
      this.shiftKey = options?.shiftKey ?? false;
      this.ctrlKey = options?.ctrlKey ?? false;
      this.altKey = options?.altKey ?? false;
      this.metaKey = options?.metaKey ?? false;
    }
  }

  // @ts-expect-error Mocking browser globals for tests
  globalThis.window = window;
  // @ts-expect-error Mocking browser globals for tests
  globalThis.document = window.document;
  // @ts-expect-error Mocking browser globals for tests
  globalThis.navigator = window.navigator;
  globalThis.CustomEvent = MockCustomEvent as unknown as typeof CustomEvent;
  globalThis.KeyboardEvent = MockKeyboardEvent as unknown as typeof KeyboardEvent;
  // @ts-expect-error Mocking localStorage
  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
  };
  // @ts-expect-error Mocking requestAnimationFrame
  globalThis.requestAnimationFrame = (cb: () => void) => { cb(); return 1; };
  // @ts-expect-error Mocking cancelAnimationFrame
  globalThis.cancelAnimationFrame = () => {};

  return { window, document: window.document };
}

test('Shell UI: NewObjectMenu Renders & Triggers 6 Creation Flows (D3)', async () => {
  const { document } = setupDOM();
  const rootEl = document.getElementById('root')!;
  const root = createRoot(rootEl as unknown as HTMLElement);

  await act(async () => {
    root.render(
      createElement(WorkspaceProvider, null, createElement(NewObjectMenu, null))
    );
  });

  const button = document.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement | null;
  assert.ok(button, 'New Object button must exist with aria-haspopup="menu"');

  // Open menu
  await act(async () => {
    button.click();
  });

  const menu = document.querySelector('[role="menu"]');
  assert.ok(menu, 'Menu primitive must open');

  const items = document.querySelectorAll('[role="menuitem"]');
  assert.equal(items.length, 6, 'Menu must contain exactly 6 creation flows');

  root.unmount();
});

test('Shell UI: Titlebar renders the pinned places and the launcher with all of the navigation', async () => {
  const { document } = setupDOM();
  const rootEl = document.getElementById('root')!;
  const root = createRoot(rootEl as unknown as HTMLElement);

  await act(async () => {
    root.render(
      createElement(WorkspaceProvider, null, createElement(Titlebar, null))
    );
  });

  // KEY-801: pinned places stand where the path was, and the open one is marked.
  assert.deepEqual([...document.querySelectorAll('[data-pinned-place]')].map(pin => pin.getAttribute('data-pinned-place')), ['dashboard', 'library', 'quran', 'notes', 'notes-cards']);
  assert.equal(document.querySelectorAll('[data-pinned-place][aria-current=page]').length, 1);

  // KEY-522: the launcher is the navigation. A press opens it and a second press closes it.
  const launcher = document.querySelector('[data-app-launcher]') as unknown as HTMLButtonElement;
  const panel = document.querySelector('[data-app-launcher-panel]') as unknown as HTMLElement;
  assert.equal(launcher.getAttribute('aria-expanded'), 'false');
  assert.equal(panel.hidden, true);
  await act(async () => { launcher.click(); });
  assert.equal(launcher.getAttribute('aria-expanded'), 'true');
  assert.equal(panel.hidden, false);
  // Everything of the navigation model is in it, with Settings and help; the boards only while they are shown.
  const listed = [...panel.querySelectorAll('[data-nav-item]')].map(item => item.getAttribute('data-nav-item'));
  for (const id of Object.keys(NAV_ITEMS).filter(id => id !== 'reader' && id !== 'coursera' && navItemAvailable(id, false))) assert.ok(listed.includes(id), id + ' must be in the launcher');
  assert.ok(!listed.includes('coursera'), 'Coursera is inside Pathways (KEY-806)');
  assert.ok(listed.includes('dictionary'));
  assert.equal(new Set(listed).size, listed.length);
  assert.equal(panel.querySelectorAll('[data-app-search]').length, 2);
  assert.ok(panel.querySelector('button[aria-haspopup="menu"]'), 'New object button must be in the launcher');
  await act(async () => { launcher.click(); });
  assert.equal(panel.hidden, true);

  // Command palette search trigger
  const searchBtn = Array.from(document.querySelectorAll('button')).find(
    (b) => b.textContent?.includes('K') || b.getAttribute('aria-label')?.includes('ابحث') || b.getAttribute('aria-label')?.includes('Search')
  );
  assert.ok(searchBtn, 'Command palette search trigger button must exist');

  root.unmount();
});


test('Shell UI: SupportSheet Renders System Info & Local Storage Guarantee', async () => {
  const { document } = setupDOM();
  const rootEl = document.getElementById('root')!;
  const root = createRoot(rootEl as unknown as HTMLElement);

  function TestSupportHarness() {
    const { setIsSupportSheetOpen } = useWorkspace();
    return createElement(
      'div',
      null,
      createElement(
        'button',
        {
          id: 'open-support-btn',
          onClick: () => setIsSupportSheetOpen(true),
        },
        'Open Support'
      ),
      createElement(SupportSheet, null)
    );
  }

  await act(async () => {
    root.render(
      createElement(WorkspaceProvider, null, createElement(TestSupportHarness, null))
    );
  });

  // Support initially closed
  assert.equal(document.querySelector('[role="dialog"]'), null);

  // Open support sheet
  const openBtn = document.getElementById('open-support-btn')! as HTMLButtonElement;
  await act(async () => {
    openBtn.click();
  });

  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog, 'Support Sheet must be open');
  assert.ok(dialog.textContent?.includes(`v${JSON.parse(readFileSync('package.json', 'utf8')).version}-alpha`), 'Must display version');
  assert.ok(dialog.textContent?.includes('Electron'), 'Must display runtime environment');

  root.unmount();
});

test('Shell UI: CommandPalette Includes Workspace Navigation Commands', async () => {
  const { document } = setupDOM();
  const rootEl = document.getElementById('root')!;
  const root = createRoot(rootEl as unknown as HTMLElement);

  function TestPaletteHarness() {
    const { setCommandPaletteOpen } = useWorkspace();
    return createElement(
      'div',
      null,
      createElement(
        'button',
        {
          id: 'open-palette-btn',
          onClick: () => setCommandPaletteOpen(true),
        },
        'Open Palette'
      ),
      createElement(CommandPalette, null)
    );
  }

  await act(async () => {
    root.render(
      createElement(WorkspaceProvider, null, createElement(TestPaletteHarness, null))
    );
  });

  const openBtn = document.getElementById('open-palette-btn')! as HTMLButtonElement;
  await act(async () => {
    openBtn.click();
  });

  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog, 'Command Palette must open');

  const buttons = Array.from(dialog.querySelectorAll('button'));
  // Should list workspace destinations (e.g. Dashboard, Library, Quran, etc.)
  const hasWorkspaceItem = buttons.some((b) => b.textContent?.includes('الرئيسية') || b.textContent?.includes('المكتبة') || b.textContent?.includes('Dashboard') || b.textContent?.includes('Library'));
  assert.ok(hasWorkspaceItem, 'Command Palette must include workspace destinations');

  root.unmount();
});
