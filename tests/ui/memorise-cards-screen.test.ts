import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { SavedCardsPanel } from '../../src/renderer/components/knowledge/SavedCardsPanel';
import { SrsReviewScreen } from '../../src/renderer/components/knowledge/SrsReviewScreen';
import { NoteEditorModal } from '../../src/renderer/components/knowledge/NoteEditorModal';
import { buildAppCommands } from '../../src/renderer/components/layout/command-items';
import { runNewObjectAction } from '../../src/renderer/components/layout/NewObjectMenu';
import { translations } from '../../src/renderer/translations';
import type { CardNoteType, SaveNoteInput } from '../../src/shared/types/card-notes';

const BASIC_NOTE_TYPE: CardNoteType = {
  id: 'stock-basic',
  name: 'Basic',
  kind: 'normal',
  stockKind: 'basic',
  css: '',
  sortFieldOrd: 0,
  fields: [
    { ord: 0, name: 'Front', rtl: false, font: null, sizePx: null, sourceText: false },
    { ord: 1, name: 'Back', rtl: false, font: null, sizePx: null, sourceText: false },
  ],
  templates: [
    { ord: 0, name: 'Card 1', front: '{{Front}}', back: '{{FrontSide}}<hr id=answer>{{Back}}' },
  ],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

function setupDOM(lang: 'ar' | 'en') {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const storage = new Map<string, string>([['baglib-lang', lang]]);
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, String(v)),
      removeItem: (k: string) => storage.delete(k),
    },
  });
  class MockCustomEvent extends window.Event {
    detail?: unknown;
    constructor(type: string, options?: { detail?: unknown; bubbles?: boolean; cancelable?: boolean }) {
      super(type, options);
      this.detail = options?.detail;
    }
  }
  const globals = {
    window,
    document: window.document,
    localStorage: window.localStorage,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement,
    HTMLSelectElement: window.HTMLSelectElement,
    CustomEvent: MockCustomEvent,
    Event: window.Event,
  };
  for (const [k, v] of Object.entries(globals)) {
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  return window;
}

function baseElectronApi(overrides: Record<string, unknown> = {}) {
  return {
    getAllBooks: async () => [],
    getAllNotes: async () => [],
    getCategoryTree: async () => [],
    studyNotes: { list: async () => [], onChanged: () => () => {} },
    settings: { get: async (_k: string, d: unknown) => d, set: async () => true },
    cardNotes: {
      listTypes: async () => [BASIC_NOTE_TYPE],
      getDecks: async () => [],
      saveNote: async (input: SaveNoteInput) => ({
        note: {
          id: 'n1',
          noteTypeId: input.noteTypeId,
          fields: input.fields,
          guid: 'g1',
          copiedFromNoteId: null,
          sourceRef: null,
          sourceSnapshot: null,
          sourceHash: null,
          sourceChangedAt: null,
          orphanedAt: null,
          ankiId: null,
          ankiExtra: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        cards: [],
        emptyCards: [],
      }),
    },
    knowledgeCards: {
      deckTree: async () => [],
      studiedToday: async () => ({ cards: 0, timeSeconds: 0, secondsPerCard: 0, againCount: 0 }),
      listPreserved: async () => [],
      reviewQueue: async () => ({ cards: [], due: 0, newCount: 0, learningCount: 0, dueCount: 0, buriedCount: 0, reviewedToday: 0, nextDue: null }),
    },
    revisionRecommendations: {
      list: async () => ({ ok: true, data: [] }),
      dismiss: async () => ({ ok: true }),
    },
    ...overrides,
  };
}

for (const lang of ['ar', 'en'] as const) {
  test(`KEY-653: SavedCardsPanel shows clear bilingual empty state with Add CTA when empty (${lang})`, async () => {
    const win = setupDOM(lang);
    Object.defineProperty(win, 'electronAPI', { configurable: true, value: baseElectronApi() });
    const root = createRoot(win.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(createElement(WorkspaceProvider, null, createElement(SavedCardsPanel)));
      });
      await act(async () => new Promise(r => setTimeout(r, 30)));
      const empty = win.document.querySelector('[data-cards-empty-state]');
      assert.ok(empty, 'expected explicit empty state container');
      const addBtn = win.document.querySelector('[data-empty-add-card-btn]') as HTMLButtonElement | null;
      assert.ok(addBtn, 'expected Add card CTA in empty state');
      assert.ok((empty!.textContent || '').trim().length > 20, 'empty state explains how to make cards');
    } finally {
      await act(async () => root.unmount());
    }
  });

  test(`KEY-653: DeckManagerPanel handles deckTree IPC failure with alert and retry (${lang})`, async () => {
    const win = setupDOM(lang);
    let fail = true;
    Object.defineProperty(win, 'electronAPI', {
      configurable: true,
      value: baseElectronApi({
        knowledgeCards: {
          deckTree: async () => {
            if (fail) throw new Error('invalid-request');
            return [];
          },
          studiedToday: async () => ({ cards: 0, timeSeconds: 0, secondsPerCard: 0, againCount: 0 }),
          listPreserved: async () => [],
        },
      }),
    });
    const root = createRoot(win.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(createElement(WorkspaceProvider, null, createElement(SavedCardsPanel)));
      });
      await act(async () => new Promise(r => setTimeout(r, 30)));
      const alertEl = win.document.querySelector('[data-deck-manager] [role="alert"]');
      assert.ok(alertEl, 'expected visible error alert when deckTree IPC fails');
      const retryBtn = win.document.querySelector('[data-deck-retry-btn]') as HTMLButtonElement | null;
      assert.ok(retryBtn, 'expected retry button on deckTree error');
      fail = false;
      await act(async () => {
        retryBtn!.click();
      });
      await act(async () => new Promise(r => setTimeout(r, 30)));
      assert.equal(win.document.querySelector('[data-deck-manager] [role="alert"]'), null);
      assert.ok(win.document.querySelector('[data-cards-empty-state]'));
    } finally {
      await act(async () => root.unmount());
    }
  });

  test(`KEY-653: SrsReviewScreen shows error+retry on queue failure and clear empty state when no cards exist (${lang})`, async () => {
    const win = setupDOM(lang);
    let mode: 'fail' | 'empty' = 'fail';
    Object.defineProperty(win, 'electronAPI', {
      configurable: true,
      value: baseElectronApi({
        knowledgeCards: {
          reviewQueue: async () => {
            if (mode === 'fail') throw new Error('ipc-failed');
            return { cards: [], due: 0, newCount: 0, learningCount: 0, dueCount: 0, buriedCount: 0, reviewedToday: 0, nextDue: null };
          },
        },
      }),
    });
    const root = createRoot(win.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(createElement(WorkspaceProvider, null, createElement(SrsReviewScreen, { onClose: () => {} })));
      });
      await act(async () => new Promise(r => setTimeout(r, 30)));
      const alertEl = win.document.querySelector('[data-srs-review-screen] [role="alert"]');
      assert.ok(alertEl, 'expected error alert instead of Congratulations when reviewQueue fails');
      assert.ok(!win.document.body.textContent?.includes(translations[lang].ankiCongratsTitle), 'must not congratulate on error');
      const retryBtn = win.document.querySelector('[data-srs-retry-btn]') as HTMLButtonElement | null;
      assert.ok(retryBtn, 'expected retry button on reviewQueue error');

      mode = 'empty';
      await act(async () => {
        retryBtn!.click();
      });
      await act(async () => new Promise(r => setTimeout(r, 30)));
      assert.ok(win.document.querySelector('[data-srs-empty-state]'), 'expected clear empty state when 0 cards exist');
      assert.ok(win.document.querySelector('[data-srs-add-card-btn]'), 'expected Add card CTA on empty review screen');
    } finally {
      await act(async () => root.unmount());
    }
  });
}

test('KEY-653: NoteEditorModal assigns a target deckId when adding a new card without preselected deck', async () => {
  const win = setupDOM('en');
  let capturedInput: SaveNoteInput | null = null;
  Object.defineProperty(win, 'electronAPI', {
    configurable: true,
    value: baseElectronApi({
      cardNotes: {
        listTypes: async () => [BASIC_NOTE_TYPE],
        getDecks: async () => [],
        saveNote: async (input: SaveNoteInput) => {
          capturedInput = input;
          return {
            note: {
              id: 'n1',
              noteTypeId: input.noteTypeId,
              fields: input.fields,
              guid: 'g1',
              copiedFromNoteId: null,
              sourceRef: null,
              sourceSnapshot: null,
              sourceHash: null,
              sourceChangedAt: null,
              orphanedAt: null,
              ankiId: null,
              ankiExtra: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            cards: [],
            emptyCards: [],
          };
        },
      },
    }),
  });
  const root = createRoot(win.document.getElementById('root')!);
  try {
    await act(async () => {
      root.render(
        createElement(
          WorkspaceProvider,
          null,
          createElement(NoteEditorModal, { isOpen: true, onClose: () => {} }),
        ),
      );
    });
    await act(async () => new Promise(r => setTimeout(r, 40)));
    const deckSelect = win.document.querySelector('[data-note-deck-select]') as HTMLSelectElement | null;
    assert.ok(deckSelect, 'expected deck selector in NoteEditorModal for new cards');
    const textareas = win.document.querySelectorAll('textarea');
    assert.ok(textareas.length >= 2, 'expected Front and Back inputs');
    const setReactVal = (el: Element, value: string) => {
      const propsKey = Object.keys(el).find(k => k.startsWith('__reactProps'));
      if (propsKey) {
        (el as unknown as Record<string, { onChange?: (e: unknown) => void }>)[propsKey].onChange?.({
          target: { value },
        });
      }
    };
    await act(async () => {
      setReactVal(textareas[0], 'Question?');
      setReactVal(textareas[1], 'Answer!');
    });
    const saveBtn = win.document.querySelector('[data-save-note-btn]') as HTMLButtonElement | null;
    assert.ok(saveBtn, 'expected save button');
    await act(async () => {
      saveBtn!.click();
    });
    await act(async () => new Promise(r => setTimeout(r, 40)));
    assert.ok(capturedInput, 'expected saveNote to be called');
    assert.equal((capturedInput as SaveNoteInput).deckId, 'memorization', 'new card must be linked to default memorization deck when none existed');
  } finally {
    await act(async () => root.unmount());
  }
});

test('KEY-653: Command palette includes Knowledge cards and NewObjectMenu queues Add modal', async () => {
  const commands = buildAppCommands(true);
  assert.ok(commands.some(c => c.id === 'ws:cards' && c.viewMode === 'cards'), 'expected ws:cards command');

  const win = setupDOM('en');
  Object.defineProperty(win, 'electronAPI', { configurable: true, value: baseElectronApi() });
  let navigatedView: string | null = null;
  runNewObjectAction('new-card', {
    setViewMode: (v) => { navigatedView = v; },
    setIsImportWizardOpen: () => {},
  });
  assert.equal(navigatedView, 'cards');

  const root = createRoot(win.document.getElementById('root')!);
  try {
    await act(async () => {
      root.render(createElement(WorkspaceProvider, null, createElement(SavedCardsPanel)));
    });
    await act(async () => new Promise(r => setTimeout(r, 40)));
    assert.ok(win.document.querySelector('[data-note-type-select]'), 'NoteEditorModal should open automatically from new-card intent');
  } finally {
    await act(async () => root.unmount());
  }
});
