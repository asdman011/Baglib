import test from 'node:test';
import assert from 'node:assert/strict';
import { isFullScreenWindow, readTabsPinned, topChromeLayout, writeTabsPinned } from '../../src/renderer/libs/layout/top-chrome';

test('the tabs bar is hidden by default and slides out over the page; kept shown, it takes its room', () => {
  assert.deepEqual(topChromeLayout({ view: 'reader', tabsPinned: false, fullScreen: false }), { titlebar: 'fixed', tabs: 'hover', reservedRem: 3 });
  assert.deepEqual(topChromeLayout({ view: 'library', tabsPinned: true, fullScreen: false }), { titlebar: 'fixed', tabs: 'fixed', reservedRem: 5.5 });
});

test('the dashboard always shows both bars; full screen hides both elsewhere', () => {
  assert.deepEqual(topChromeLayout({ view: 'dashboard', tabsPinned: false, fullScreen: true }), { titlebar: 'fixed', tabs: 'fixed', reservedRem: 5.5 });
  assert.deepEqual(topChromeLayout({ view: 'reader', tabsPinned: true, fullScreen: true }), { titlebar: 'hover', tabs: 'hover', reservedRem: 0 });
});

test('the choice to keep the tabs bar is remembered, and a broken store means hidden', () => {
  const store = new Map<string, string>();
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
  assert.equal(readTabsPinned(storage), false);
  writeTabsPinned(storage, true); assert.equal(readTabsPinned(storage), true);
  writeTabsPinned(storage, false); assert.equal(readTabsPinned(storage), false);
  assert.equal(readTabsPinned({ getItem: () => { throw new Error('denied'); } }), false);
});

test('full screen is our own or the window filling the screen', () => {
  const screen = { width: 1920, height: 1080 };
  assert.equal(isFullScreenWindow({ innerWidth: 1920, innerHeight: 1040, screen }, { fullscreenElement: null }), false);
  assert.equal(isFullScreenWindow({ innerWidth: 1920, innerHeight: 1080, screen }, { fullscreenElement: null }), true);
  assert.equal(isFullScreenWindow({ innerWidth: 800, innerHeight: 600, screen }, { fullscreenElement: {} as Element }), true);
});
