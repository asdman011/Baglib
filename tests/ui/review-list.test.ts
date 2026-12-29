import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { SavedCardsPanel } from '../../src/renderer/components/knowledge/SavedCardsPanel';
import { DeckOptionsModal } from '../../src/renderer/components/knowledge/DeckOptionsModal';
import { DEFAULT_ANKI_PRESET_EXTRA, DEFAULT_COLLECTION_OPTIONS } from '../../src/shared/srs-options';
import { translations } from '../../src/renderer/translations';

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const row = (id: string, more: object) => ({ id, front: `front ${id}`, back: 'back', sourceKind: 'book', sourceRef: null, sourceLabel: null, science: null, tags: [], deckIds: ['memorization'], deckNames: ['Memorization'], lists: [], state: 'review', dueAt: inDays(0), lapses: 0, reps: 1, createdAt: inDays(-5), retrievability: 0.9, ...more });
const deck = { id: 'memorization', name: 'Memorization', fullName: 'Memorization', parentId: null, kind: 'normal', presetId: null, effectivePresetId: 'default', children: [], newCount: 13, learningCount: 1, dueCount: 2, cardsCount: 16, totalCardsCount: 16, buriedCount: 0 };
const props = (element: Element) => (element as unknown as Record<string, Record<string, (event?: unknown) => void>>)[Object.keys(element).find(key => key.startsWith('__reactProps$'))!];
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 15)); });

async function show(lang: 'ar' | 'en', element: React.ReactElement, cards: object, run: (find: (selector: string) => HTMLElement, all: (selector: string) => HTMLElement[]) => Promise<void>) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const kept = new Map([['baglib-lang', lang as string]]);
  Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value), removeItem: (key: string) => kept.delete(key) } });
  const globals = { window, document: window.document, localStorage: window.localStorage, React, IS_REACT_ACT_ENVIRONMENT: true, HTMLElement: window.HTMLElement, CustomEvent: window.CustomEvent, Event: window.Event };
  const before = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  Object.defineProperty(window, 'electronAPI', { configurable: true, value: {
    getAllBooks: async () => [], getAllNotes: async () => [], settings: { get: async (_key: string, fallback: unknown) => fallback, set: async () => true },
    revisionRecommendations: { list: async () => ({ ok: true, data: [] }) },
    knowledgeCards: { deckTree: async () => [deck], listPreserved: async () => [], studiedToday: async () => ({ cards: 0, timeSeconds: 0, secondsPerCard: 0, againCount: 0 }), ...cards },
  } });
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, element)));
    await settle();
    await run(selector => { const hit = window.document.querySelector(selector); assert.ok(hit, selector); return hit as unknown as HTMLElement; }, selector => [...window.document.querySelectorAll(selector)] as unknown as HTMLElement[]);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of before) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); }
  }
}

for (const lang of ['ar', 'en'] as const) {
  const words = translations[lang];
  test(`KEY-955 REV-03: the list says the day in words and opens a card beside it (${lang})`, async () => {
    const rows = [row('a', {}), row('b', { dueAt: inDays(1) }), row('c', { state: 'new', dueAt: null }), row('d', { state: 'suspended' })];
    const opened: string[] = [];
    await show(lang, createElement(SavedCardsPanel, { onOpenSource: target => opened.push(target) }), {
      browse: async () => ({ items: rows, total: 4, facets: { sciences: [], lists: [] } }),
      getCard: async (id: string) => ({ ...rows.find(item => item.id === id)!, noteId: null, ord: null, payload: null, questionKind: 'qa' }),
    }, async (find, all) => {
      await act(async () => find('[data-anki-nav="browse"]').click());
      await settle();
      assert.deepEqual(all('[data-revision-row]').map(item => item.querySelector('button > span:last-child')!.textContent), [words.cardWhenToday, words.cardWhenTomorrow, words.cardWhenNew, words.cardWhenPaused]);
      assert.ok(!find('[data-revision-browser]').textContent!.includes('Memorization'), 'the default deck is named in the language of the app');
      await act(async () => find('[data-revision-open="b"]').click());
      await settle();
      const beside = find('[data-card-beside="b"]').textContent!;
      assert.ok(beside.includes('front b') && beside.includes(words.cardWhenTomorrow) && beside.includes(words.cardCorrect));
      assert.equal(all('[data-card-source]').length, 0, 'a card without a place has no button for it');
    });
  });

  test(`KEY-955 REV-21: cards that cannot be read are not shown as none (${lang})`, async () => {
    let broken = true;
    await show(lang, createElement(SavedCardsPanel, {}), {
      browse: async () => { if (broken) throw new Error('no'); return { items: [row('a', {})], total: 1, facets: { sciences: [], lists: [] } }; },
    }, async (find, all) => {
      await act(async () => find('[data-anki-nav="browse"]').click());
      await settle();
      assert.ok(find('[data-revision-error]').textContent!.includes(words.cardsUnreadableTitle));
      assert.equal(all('[data-revision-total]').length, 0);
      broken = false;
      await act(async () => find('[data-revision-retry]').click());
      await settle();
      assert.equal(all('[data-revision-row]').length, 1);
      assert.equal(all('[data-revision-error]').length, 0);
    });
  });

  test(`KEY-955 REV-09: what today asks stands over the decks and starts all of it (${lang})`, async () => {
    const started: unknown[] = [];
    await show(lang, createElement(SavedCardsPanel, { onStartReview: id => started.push(id) }), {}, async find => {
      assert.ok(/16|١٦/u.test(find('[data-review-today] h2').textContent!));
      await act(async () => find('[data-review-start-all]').click());
      assert.deepEqual(started, [null]);
    });
  });

  test(`KEY-955 REV-05: a change to the options is not lost, and can be for one deck only (${lang})`, async () => {
    let closed = 0;
    const saved: Record<string, unknown>[] = [];
    const preset = { id: 'default', name: 'Default', newPerDay: 20, reviewsPerDay: 200, learnSteps: [1, 10], relearnSteps: [10], desiredRetention: 0.9, maximumInterval: 36500, buryNew: false, buryReviews: false, buryInterday: false, leechThreshold: 8, leechAction: 'tag', newOrder: 'position', fsrsParams: null, extra: DEFAULT_ANKI_PRESET_EXTRA, deckCount: 4 };
    await show(lang, createElement(DeckOptionsModal, { open: true, deck: deck as never, onClose: () => { closed++; }, onSaved: () => {} }), {
      listPresets: async () => [preset], getCollectionOptions: async () => DEFAULT_COLLECTION_OPTIONS, getRolloverHour: async () => 4,
      savePreset: async (input: Record<string, unknown>) => { saved.push(input); return { ...preset, ...input, id: 'new' }; }, assignPreset: async () => deck,
    }, async (find, all) => {
      assert.equal(all('[data-options-section]').length, 0, 'the long list is folded');
      await act(async () => props(find('[data-review-opt="new"]')).onChange({ target: { value: '7' } }));
      await act(async () => find('[aria-label="' + words.close + '"]').click());
      assert.equal(closed, 0);
      find('[data-review-opt-leaving]');
      await act(async () => find('[data-review-opt-only]').click());
      await act(async () => find('[data-preset-save-btn]').click());
      await settle();
      assert.equal(closed, 1);
      assert.equal(saved[0].id, undefined, 'the options the other decks use stay as they are');
      assert.equal(saved[0].newPerDay, 7);
    });
  });
}
