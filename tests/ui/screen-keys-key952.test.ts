import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { focusScreenSearch, moveArea, pressScreenNew } from '../../src/renderer/components/actions/screen-areas';
import { SHORTCUTS, SHORTCUT_SCOPES, shortcutForEvent, shortcutHint } from '../../src/renderer/components/actions/shortcuts';

test('KEY-952: find, new, settings, places and parts have the same keys on every screen, also on an Arabic keyboard', () => {
  for (const scope of ['library', 'quran', 'sunnah', 'bayan', 'notes', 'lectures', 'feed', 'pathways', 'dashboard']) {
    assert.equal(shortcutForEvent({ key: 'ب', code: 'KeyF', ctrlKey: true }, scope)?.id, 'screen-find');
    assert.equal(shortcutForEvent({ key: '/', code: 'Slash' }, scope)?.id, 'screen-find-slash');
    assert.equal(shortcutForEvent({ key: 'F6', shiftKey: true }, scope)?.id, 'area-previous');
    assert.equal(shortcutForEvent({ key: '٣', code: 'Digit3', altKey: true }, scope)?.id, 'place-3');
    assert.equal(shortcutForEvent({ key: 'و', code: 'Comma', ctrlKey: true }, scope)?.id, 'settings');
  }
  assert.equal(shortcutForEvent({ key: 'f', code: 'KeyF', ctrlKey: true }, 'reader')?.id, 'reader-find');
  assert.equal(shortcutForEvent({ key: 'n', code: 'KeyN', ctrlKey: true }, 'planner')?.id, 'planner-new');
  assert.equal(shortcutHint('place-3'), 'Alt + 3');
  assert.equal(shortcutHint('sunnah-ArrowLeft'), '←');
  for (const shortcut of SHORTCUTS) for (const scope of shortcut.scopes) assert.ok(SHORTCUT_SCOPES[scope], scope);
});

test('KEY-952: search, new and F6 act on the screen in front only', () => {
  const { window } = parseHTML(`<html><body><header data-titlebar><button id="menu">m</button></header>
    <div data-tab-panel="a" hidden><input type="search" id="old"></div>
    <div data-tab-panel="b"><header data-screen-bar><input type="search" id="find"><button data-screen-new id="new">+</button></header>
      <aside><button id="side">s</button></aside><div data-screen-page><button id="page">p</button></div></div></body></html>`);
  Object.assign(globalThis, { window, document: window.document });
  Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true, value: () => ({ visibility: 'visible' }) });
  window.HTMLElement.prototype.getClientRects = function () { return this.closest('[hidden]') ? [] : [{}]; };
  window.HTMLElement.prototype.focus = function () { window.document.activeElement = this; };
  const at = () => window.document.activeElement?.id;
  let pressed = 0;
  window.document.getElementById('new')!.addEventListener('click', () => { pressed += 1; });
  assert.ok(focusScreenSearch()); assert.equal(at(), 'find');
  assert.ok(pressScreenNew()); assert.equal(pressed, 1);
  const seen: (string | undefined)[] = [];
  for (let i = 0; i < 4; i += 1) { moveArea(1); seen.push(at()); }
  assert.deepEqual(seen, ['side', 'page', 'menu', 'find']);
  moveArea(-1); assert.equal(at(), 'menu');
});
