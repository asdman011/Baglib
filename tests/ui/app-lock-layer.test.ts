import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { Layer } from '../../src/renderer/components/ui/Layer';

/** Renders a Layer inside a full-page cover like the app lock's (fixed, with a z-index), and says where its content went. */
async function placed(inPlace: boolean): Promise<'inside the cover' | 'elsewhere'> {
  const dom = parseHTML('<html><body><div id="cover" data-app-lock></div></body></html>');
  const cover = dom.document.getElementById('cover') as unknown as HTMLElement;
  // linkedom has no layout: give the cover the computed style that makes Layer move a popup to the top of the page.
  (dom.window as unknown as { getComputedStyle: (element: Element) => Partial<CSSStyleDeclaration> }).getComputedStyle = element =>
    element === (cover as unknown as Element) ? { position: 'fixed', zIndex: '2147483000' } : { position: 'static', zIndex: 'auto' };
  const saved = { window: Object.getOwnPropertyDescriptor(globalThis, 'window'), document: Object.getOwnPropertyDescriptor(globalThis, 'document'), act: (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT };
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom.window });
  Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: dom.document });
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(cover);
  try {
    await act(async () => { root.render(createElement(Layer, { inPlace }, createElement('input', { 'data-pin': '' }))); });
    await act(async () => {});
    const input = dom.document.querySelector('[data-pin]');
    assert.ok(input, 'the content is drawn');
    return cover.contains(input as unknown as Node) ? 'inside the cover' : 'elsewhere';
  } finally {
    await act(async () => { root.unmount(); });
    for (const key of ['window', 'document'] as const) { const value = saved[key]; if (value) Object.defineProperty(globalThis, key, value); else Reflect.deleteProperty(globalThis, key); }
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = saved.act;
  }
}

test('KEY-500: the PIN window stays inside the app lock cover, not drawn under it', async () => {
  assert.equal(await placed(false), 'elsewhere', 'an ordinary popup in a confining layer still goes to the top of the page (KEY-509)');
  assert.equal(await placed(true), 'inside the cover');
});

test('KEY-500: the lock screen asks its Layer to stay in place', () => {
  const text = fs.readFileSync(path.resolve('src/renderer/components/security/AppLockModal.tsx'), 'utf8');
  assert.match(text, /<Layer inPlace=\{isLockScreen\}>/u);
});
