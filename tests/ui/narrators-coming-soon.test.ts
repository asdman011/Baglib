import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { NarratorHover } from '../../src/renderer/components/sunnah/NarratorHover';
import { readNarrator, readNarratorIdsForHadiths, searchSunnahNarrators } from '../../src/main/ipc/sunnah';
import { FEATURE_FLAGS, setFeatureOverridesForTests } from '../../src/shared/feature-flags';
import { translations } from '../../src/renderer/translations';

// 2026-12-27: the narrators' data is not shipped; a name says that the information is coming soon.
afterEach(() => setFeatureOverridesForTests({}));

async function hover(language: 'ar' | 'en') {
  const { window } = parseHTML('<html><body><p data-hadith-research="7"><span data-narrator-name="1">سُفْيَانُ</span></p><div id="root"></div></body></html>');
  const asked: string[] = [];
  Object.defineProperty(window, 'getSelection', { configurable: true, value: () => ({ isCollapsed: true }) });
  Object.defineProperty(window, 'electronAPI', { configurable: true, value: { sunnah: {
    research: async () => { asked.push('research'); return { ok: true, data: { nodes: [] } }; },
    narrator: async () => { asked.push('narrator'); return { ok: true, data: null }; },
  } } });
  Object.defineProperty(window.HTMLElement.prototype, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 10, top: 10, bottom: 30, right: 60, width: 50, height: 20 }) });
  const globals = { window, document: window.document, React, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const root = createRoot(window.document.getElementById('root')!);
  try {
    const t = ((key: keyof typeof translations.en) => translations[language][key]) as never;
    await act(async () => root.render(createElement(NarratorHover, { t })));
    const over = new window.Event('pointerover', { bubbles: true });
    Object.defineProperty(over, 'pointerType', { value: 'mouse' });
    await act(async () => { window.document.querySelector('[data-narrator-name]')!.dispatchEvent(over); await new Promise(resolve => setTimeout(resolve, 600)); });
    const card = window.document.querySelector('[data-narrator-hover-card]');
    return { asked, text: card?.textContent ?? '', soon: card?.querySelector('[data-narrators-soon]')?.textContent, more: Boolean(card?.querySelector('[data-narrator-view-more]')) };
  } finally {
    await act(async () => root.unmount());
    for (const [key, value] of previous) { if (value) Object.defineProperty(globalThis, key, value); else Reflect.deleteProperty(globalThis, key); }
  }
}

for (const language of ['ar', 'en'] as const) {
  test(`resting on a narrator's name says the information is coming soon / ${language}`, async () => {
    assert.equal(FEATURE_FLAGS.narratorInfo, false);
    const card = await hover(language);
    assert.ok(card.text.includes('سُفْيَانُ'));
    assert.equal(card.soon, translations[language].sunnahNarratorsSoon);
    assert.equal(card.more, false);
    assert.deepEqual(card.asked, [], 'nothing about the narrator is looked up');
  });
}

test('with the narrators on, the card looks the name up again', async () => {
  setFeatureOverridesForTests({ narratorInfo: true });
  const card = await hover('en');
  assert.equal(card.soon, undefined);
  assert.equal(card.more, true);
  assert.deepEqual(card.asked, ['research']);
});

test('the main process gives no narrators while they are off', async () => {
  assert.deepEqual(await readNarratorIdsForHadiths([1]), []);
  assert.equal(await readNarrator('42'), null);
  assert.deepEqual(await searchSunnahNarrators('سفيان'), []);
});
