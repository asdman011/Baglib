import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { placeholderBounds } from '../../src/renderer/components/courses/CourseraView';
import { getVisibleBounds } from '../../src/renderer/components/feed/FeedReaderPane';
import { ScreenSettingsMenu } from '../../src/renderer/components/layout/ScreenSettingsMenu';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';

function stubRect(el: HTMLElement, rect: { left: number; top: number; width: number; height: number }) {
  const domRect = {
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    width: rect.width,
    height: rect.height,
    toJSON() { return this; },
  } as DOMRect;
  Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => domRect });
  Object.defineProperty(el, 'getClientRects', { configurable: true, value: () => [domRect] });
}

test('KEY-690: placeholderBounds ignores closed <details> menus and hides when <details> is open', () => {
  const { document } = parseHTML(`
    <html><body>
      <header>
        <details id="screen-menu">
          <summary>More</summary>
          <div id="menu-panel" role="menu"></div>
        </details>
      </header>
      <div id="placeholder"></div>
    </body></html>
  `);
  const placeholder = document.getElementById('placeholder') as unknown as HTMLElement;
  const details = document.getElementById('screen-menu') as unknown as HTMLElement;
  const menuPanel = document.getElementById('menu-panel') as unknown as HTMLElement;

  stubRect(placeholder, { left: 20, top: 80, width: 900, height: 600 });
  // Simulate Chromium reporting non-empty client rects for a panel inside a closed <details>.
  stubRect(menuPanel, { left: 700, top: 48, width: 224, height: 64 });

  assert.deepEqual(placeholderBounds(placeholder, document as unknown as Document), {
    x: 20,
    y: 80,
    width: 900,
    height: 600,
  });

  details.setAttribute('open', '');
  assert.equal(placeholderBounds(placeholder, document as unknown as Document), null);

  details.removeAttribute('open');
  assert.deepEqual(placeholderBounds(placeholder, document as unknown as Document), {
    x: 20,
    y: 80,
    width: 900,
    height: 600,
  });
});

test('KEY-690: FeedReaderPane getVisibleBounds ignores closed <details> menus and hides when <details> is open', () => {
  const { document } = parseHTML(`
    <html><body>
      <header>
        <details id="screen-menu">
          <summary>More</summary>
          <div id="menu-panel" role="menu"></div>
        </details>
      </header>
      <div id="feed-host"></div>
    </body></html>
  `);
  const host = document.getElementById('feed-host') as unknown as HTMLElement;
  const details = document.getElementById('screen-menu') as unknown as HTMLElement;
  const menuPanel = document.getElementById('menu-panel') as unknown as HTMLElement;

  stubRect(host, { left: 320, top: 72, width: 780, height: 640 });
  stubRect(menuPanel, { left: 880, top: 48, width: 224, height: 64 });

  assert.deepEqual(getVisibleBounds(host, document as unknown as Document), {
    x: 320,
    y: 72,
    width: 780,
    height: 640,
  });

  details.setAttribute('open', '');
  assert.equal(getVisibleBounds(host, document as unknown as Document), null);

  details.removeAttribute('open');
  assert.deepEqual(getVisibleBounds(host, document as unknown as Document), {
    x: 320,
    y: 72,
    width: 780,
    height: 640,
  });
});

test('KEY-690: ScreenSettingsMenu renders role="menu" only while its <details> is open', async () => {
  const dom = parseHTML('<html><body><div id="root"></div></body></html>');
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const prevAct = (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;

  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom.window });
  Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: dom.document });
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

  const container = dom.document.getElementById('root') as unknown as HTMLElement;
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(
        createElement(
          WorkspaceProvider,
          null,
          createElement(ScreenSettingsMenu, { screen: 'courses' }),
        ),
      );
    });

    const details = container.querySelector('details[data-screen-more-menu="courses"]') as unknown as HTMLDetailsElement | null;
    assert.ok(details, 'ScreenSettingsMenu renders <details data-screen-more-menu="courses">');
    assert.equal(container.querySelector('[role="menu"]'), null, 'menu panel is not mounted while closed');

    await act(async () => {
      details.setAttribute('open', '');
      Object.defineProperty(details, 'open', { configurable: true, writable: true, value: true });
      details.dispatchEvent(new dom.window.Event('toggle'));
    });

    const menu = container.querySelector('[role="menu"]');
    assert.ok(menu, 'menu panel renders when <details> is open');
    assert.ok(
      container.querySelector('[data-screen-settings-entry="courses"]'),
      'settings entry keeps its data attribute',
    );

    await act(async () => {
      details.removeAttribute('open');
      Object.defineProperty(details, 'open', { configurable: true, writable: true, value: false });
      details.dispatchEvent(new dom.window.Event('toggle'));
    });

    assert.equal(container.querySelector('[role="menu"]'), null, 'menu panel unmounts when closed');
  } finally {
    await act(async () => {
      root.unmount();
    });
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else Reflect.deleteProperty(globalThis, 'window');
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else Reflect.deleteProperty(globalThis, 'document');
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = prevAct;
  }
});
