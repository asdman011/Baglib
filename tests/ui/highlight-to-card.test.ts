import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import {
  addPhraseRange,
  buildBidiPreviewSegments,
  buildClozeText,
  deriveCardMarkIds,
  pickDefaultDeckId,
  toggleWordInRanges,
  tokenizeForCloze,
} from '../../src/shared/highlight-to-card';
import { HighlightToCardPopover } from '../../src/renderer/components/reader/HighlightToCardPopover';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui';
import { translations, type TranslationKey } from '../../src/renderer/translations';
import type { KnowledgeCard, SaveCardInput } from '../../src/shared/types/knowledge-cards';

const NEW_TRANSLATION_KEYS: readonly TranslationKey[] = [
  'highlightMakeCard',
  'highlightHasCard',
  'highlightCardDialogTitle',
  'highlightCardModeBasic',
  'highlightCardModeCloze',
  'highlightCardFrontLabel',
  'highlightCardQuestionPlaceholder',
  'highlightCardBackLabel',
  'highlightCardLongAnswerHint',
  'highlightCardClozeHint',
  'highlightCardContextCueLabel',
  'highlightCardContextCuePlaceholder',
  'highlightCardTooManyBlanksHint',
  'highlightCardDeckLabel',
  'highlightCardDefaultDeck',
  'highlightCardPreview',
  'highlightCardEdit',
  'highlightCardPreviewFront',
  'highlightCardPreviewBack',
  'highlightCardCreatedToast',
  'highlightCardSaveShortcut',
];

function setupDom() {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const keys = [
    'window', 'document', 'HTMLElement', 'Element', 'Node',
    'Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'PointerEvent',
  ] as const;
  const saved = new Map<string, unknown>();
  for (const key of keys) {
    saved.set(key, (globalThis as Record<string, unknown>)[key]);
    const val = (window as unknown as Record<string, unknown>)[key]
      ?? (key === 'window' ? window : key === 'PointerEvent' ? window.MouseEvent : undefined);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: val });
  }
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: true });
  const storage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });

  const saveCalls: SaveCardInput[] = [];
  const memorizingCalls: Array<{ id: string; memorizing: boolean }> = [];
  let seq = 0;

  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      categories: { getTree: async () => [] },
      tags: { getAll: async () => [] },
      settings: { get: async (_k: string, d: unknown) => d, set: async () => {} },
      knowledgeCards: {
        deckTree: async () => [
          { id: 'memorization', name: 'Memorization', kind: 'normal', children: [] },
          { id: 'deck-book-1', name: 'مقدمة ابن خلدون', kind: 'normal', children: [] },
        ],
        save: async (input: SaveCardInput): Promise<KnowledgeCard> => {
          saveCalls.push(input);
          seq += 1;
          return {
            id: `card-${seq}`,
            front: input.front,
            back: input.back,
            sourceKind: input.sourceKind,
            sourceRef: input.sourceRef ?? null,
            sourceLabel: input.sourceLabel ?? null,
            language: input.language ?? null,
            workId: input.workId ?? null,
            memorizing: false,
            createdAt: new Date().toISOString(),
          };
        },
        setMemorizing: async (id: string, memorizing: boolean) => {
          memorizingCalls.push({ id, memorizing });
          return true;
        },
      },
    },
  });

  return {
    window,
    saveCalls,
    memorizingCalls,
    cleanup: () => {
      for (const [key, val] of saved) {
        Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: val });
      }
    },
  };
}

function setReactValue(el: HTMLTextAreaElement | HTMLInputElement, value: string) {
  const propsKey = Object.keys(el).find(k => k.startsWith('__reactProps$'));
  if (propsKey) {
    const props = (el as unknown as Record<string, { onChange?: (e: { target: { value: string } }) => void }>)[propsKey];
    props?.onChange?.({ target: { value } });
    return;
  }
  el.value = value;
  const win = el.ownerDocument.defaultView!;
  el.dispatchEvent(new win.Event('input', { bubbles: true }));
}

function makeEvent(win: Window, type: string, props: Record<string, unknown> = {}) {
  const ev = new win.Event(type, { bubbles: true, cancelable: true });
  return Object.assign(ev, props);
}

describe('Highlight to card helpers (KEY-651)', () => {
  it('Arabic tokenizer keeps tashkeel attached to its word and splits mixed Arabic/English text cleanly', () => {
    const passage = 'العِلْمُ نُورٌ يُذْهِبُ الجَهْلَ في API و JavaScript.';
    const tokens = tokenizeForCloze(passage, 'ar');
    const words = tokens.filter(t => t.isWord);

    assert.deepEqual(
      words.map(w => w.text),
      ['العِلْمُ', 'نُورٌ', 'يُذْهِبُ', 'الجَهْلَ', 'في', 'API', 'و', 'JavaScript'],
    );
    assert.equal(words.find(w => w.text === 'API')?.isLatin, true);
    assert.equal(words.find(w => w.text === 'JavaScript')?.isLatin, true);
    assert.equal(words.find(w => w.text === 'العِلْمُ')?.isLatin, false);
    // Exact round-trip with tashkeel preserved
    assert.equal(tokens.map(t => t.text).join(''), passage);
  });

  it('Cloze builder turns clicked words and dragged phrases into {{c1::...}} syntax preserving tashkeel', () => {
    const passage = 'العِلْمُ نُورٌ يُذْهِبُ الجَهْلَ';
    const tokens = tokenizeForCloze(passage, 'ar');
    // Word indices: 0='العِلْمُ', 2='نُورٌ', 4='يُذْهِبُ', 6='الجَهْلَ'
    let ranges = toggleWordInRanges([], 0);
    assert.equal(buildClozeText(tokens, ranges), '{{c1::العِلْمُ}} نُورٌ يُذْهِبُ الجَهْلَ');

    // Drag across neighbouring words 'يُذْهِبُ الجَهْلَ' (indices 4..6) into ONE single blank
    ranges = addPhraseRange(ranges, 4, 6, tokens);
    assert.equal(ranges.length, 2);
    assert.equal(buildClozeText(tokens, ranges), '{{c1::العِلْمُ}} نُورٌ {{c1::يُذْهِبُ الجَهْلَ}}');

    // Clicking a word inside an existing blank removes that blank
    ranges = toggleWordInRanges(ranges, 4);
    assert.equal(ranges.length, 1);
    assert.equal(buildClozeText(tokens, ranges), '{{c1::العِلْمُ}} نُورٌ يُذْهِبُ الجَهْلَ');
  });

  it('Preview segments isolate blanks and Latin words for <bdi> rendering', () => {
    const frontSegs = buildBidiPreviewSegments('في {{c1::العِلْمُ}} و API.', 'cloze-front');
    assert.ok(frontSegs.some(s => s.kind === 'blank' && s.text === '[...]'));
    assert.ok(frontSegs.some(s => s.kind === 'latin' && s.text === 'API'));

    const backSegs = buildBidiPreviewSegments('في {{c1::العِلْمُ}} و API.', 'cloze-back');
    assert.ok(backSegs.some(s => s.kind === 'revealed' && s.text === 'العِلْمُ'));
    assert.ok(backSegs.some(s => s.kind === 'latin' && s.text === 'API'));
  });

  it('pickDefaultDeckId prefers the book deck when present, else default memorization deck', () => {
    const decks = [
      { id: 'memorization', name: 'Memorization', label: 'Default deck', depth: 0 },
      { id: 'd-book', name: 'Why lyrics last', label: 'Why lyrics last', depth: 0 },
    ];
    assert.equal(pickDefaultDeckId(decks, 'Why lyrics last'), 'd-book');
    assert.equal(pickDefaultDeckId(decks, 'Other Book'), 'memorization');
  });

  it('deriveCardMarkIds matches highlights to saved book cards without schema changes', () => {
    const cards: KnowledgeCard[] = [
      {
        id: 'c1',
        front: 'What is light?',
        back: 'العِلْمُ نُورٌ',
        sourceKind: 'book',
        sourceRef: 'book:w1#p=5',
        sourceLabel: 'Book A',
        language: 'ar',
        workId: 'w1',
        memorizing: true,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'c2',
        front: 'The {{c1::quick brown}} fox jumps',
        back: 'Book A',
        sourceKind: 'book',
        sourceRef: 'book:w1#p=7',
        sourceLabel: 'Book A',
        language: 'en',
        workId: 'w1',
        memorizing: true,
        createdAt: new Date().toISOString(),
      },
    ];
    const marks = deriveCardMarkIds(
      [
        { id: 'h1', page: 5, text: 'العِلْمُ نُورٌ' },
        { id: 'h2', page: 7, text: 'The quick brown fox jumps' },
        { id: 'h3', page: 9, text: 'Unlinked highlight' },
      ],
      cards,
      'w1',
    );
    assert.equal(marks.has('h1'), true);
    assert.equal(marks.has('h2'), true);
    assert.equal(marks.has('h3'), false);
  });

  it('every new translation key exists in both Arabic and English', () => {
    for (const key of NEW_TRANSLATION_KEYS) {
      assert.equal(typeof translations.ar[key], 'string', `Missing ar.${key}`);
      assert.ok(translations.ar[key].trim().length > 0, `Empty ar.${key}`);
      assert.equal(typeof translations.en[key], 'string', `Missing en.${key}`);
      assert.ok(translations.en[key].trim().length > 0, `Empty en.${key}`);
    }
  });
});

describe('HighlightToCardPopover DOM behaviour (KEY-651)', () => {
  it('Basic save calls knowledgeCards.save with book source fields, sets memorizing, dispatches event, and shows long-answer hint without blocking', async () => {
    const { window, saveCalls, memorizingCalls, cleanup } = setupDom();
    try {
      let savedEventCount = 0;
      window.addEventListener('baglib:knowledge-card-saved', () => { savedEventCount += 1; });
      const longPassage = 'A'.repeat(230);
      const t = (k: TranslationKey) => translations.en[k];
      let closed = false;

      const root = createRoot(window.document.getElementById('root')!);
      await act(async () => {
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(HighlightToCardPopover, {
              target: {
                highlightId: 'h-long',
                text: longPassage,
                bookId: 'work-1',
                bookTitle: 'Why lyrics last',
                sourceRef: 'book:work-1#p=12',
                page: 12,
                anchor: { x: 200, y: 180 },
              },
              lang: 'en',
              dir: 'ltr',
              onClose: () => { closed = true; },
              t,
            }),
          ),
        ),
        );
      });

      // Quiet length hint is visible past 200 chars
      const hint = window.document.querySelector('[data-htc-length-hint]');
      assert.ok(hint, 'long-answer hint should appear past 200 chars');
      assert.ok(hint.textContent?.includes('Shorter answers stick better'));

      // Type question on Front
      const frontInput = window.document.querySelector('[data-htc-front]') as HTMLTextAreaElement;
      assert.equal(frontInput.getAttribute('dir'), 'auto');
      await act(async () => {
        setReactValue(frontInput, 'Why do lyrics last?');
      });

      // Save is NOT blocked by the 200+ char hint
      const saveBtn = window.document.querySelector('[data-htc-save]') as HTMLButtonElement;
      assert.equal(saveBtn.disabled, false, 'long answer hint must never block saving');

      await act(async () => {
        saveBtn.click();
      });

      assert.equal(saveCalls.length, 1);
      assert.equal(saveCalls[0].sourceKind, 'book');
      assert.equal(saveCalls[0].sourceRef, 'book:work-1#p=12');
      assert.equal(saveCalls[0].sourceLabel, 'Why lyrics last');
      assert.equal(saveCalls[0].workId, 'work-1');
      assert.equal(saveCalls[0].noteTypeId, 'stock-basic');
      assert.equal(saveCalls[0].front, 'Why do lyrics last?');
      assert.equal(saveCalls[0].back, longPassage);
      assert.deepEqual(memorizingCalls, [{ id: 'card-1', memorizing: true }]);
      assert.equal(savedEventCount, 1);
      assert.equal(closed, true);

      await act(async () => { root.unmount(); });
    } finally {
      cleanup();
    }
  });

  it('Cloze mode shows blank-count hint past 3 blanks without blocking and saves as stock-cloze with exact Arabic tashkeel', async () => {
    const { window, saveCalls, memorizingCalls, cleanup } = setupDom();
    try {
      const passage = 'العِلْمُ نُورٌ يُذْهِبُ الجَهْلَ في الحياة';
      const t = (k: TranslationKey) => translations.ar[k];

      const root = createRoot(window.document.getElementById('root')!);
      await act(async () => {
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(HighlightToCardPopover, {
              target: {
                highlightId: 'h-ar',
                text: passage,
                bookId: 'work-ar',
                bookTitle: 'مقدمة ابن خلدون',
                sourceRef: 'book:work-ar#p=3',
                page: 3,
                anchor: null,
              },
              lang: 'ar',
              dir: 'rtl',
              onClose: () => {},
              t,
            }),
          ),
        ),
        );
      });

      // Switch to Cloze mode
      const clozeToggle = window.document.querySelector('[data-htc-mode="cloze"]') as HTMLButtonElement;
      await act(async () => { clozeToggle.click(); });

      // Click 4 separate words via pointerdown + window pointerup to trigger >3 blanks hint
      const tokenButtons = Array.from(window.document.querySelectorAll('[data-htc-token-index]')) as HTMLButtonElement[];
      assert.ok(tokenButtons.length >= 4);
      for (let i = 0; i < 4; i++) {
        await act(async () => {
          tokenButtons[i].dispatchEvent(makeEvent(window as unknown as Window, 'pointerdown', { button: 0 }));
          window.dispatchEvent(makeEvent(window as unknown as Window, 'pointerup'));
        });
      }

      const blanksHint = window.document.querySelector('[data-htc-blanks-hint]');
      assert.ok(blanksHint, 'blank-count hint should appear past 3 blanks');

      // Open preview and verify <bdi> around blanks
      const previewBtn = window.document.querySelector('[data-htc-preview-toggle]') as HTMLButtonElement;
      await act(async () => { previewBtn.click(); });
      assert.ok(window.document.querySelector('[data-htc-bdi="blank"]'), 'preview should wrap blanks in <bdi>');

      // Save is NOT blocked past 3 blanks
      const saveBtn = window.document.querySelector('[data-htc-save]') as HTMLButtonElement;
      assert.equal(saveBtn.disabled, false, 'blank-count hint must never block saving');
      await act(async () => { saveBtn.click(); });

      assert.equal(saveCalls.length, 1);
      assert.equal(saveCalls[0].noteTypeId, 'stock-cloze');
      assert.equal(saveCalls[0].sourceKind, 'book');
      assert.equal(saveCalls[0].sourceRef, 'book:work-ar#p=3');
      assert.equal(saveCalls[0].workId, 'work-ar');
      assert.ok(saveCalls[0].front.includes('{{c1::العِلْمُ}}'), 'tashkeel kept exactly in cloze syntax');
      assert.equal(saveCalls[0].back, 'مقدمة ابن خلدون', 'context cue prefilled with book title');
      assert.deepEqual(memorizingCalls, [{ id: 'card-1', memorizing: true }]);

      await act(async () => { root.unmount(); });
    } finally {
      cleanup();
    }
  });

  it('no card is created without clicking Save (Cancel / Esc creates nothing)', async () => {
    const { window, saveCalls, memorizingCalls, cleanup } = setupDom();
    try {
      let closed = false;
      const t = (k: TranslationKey) => translations.en[k];
      const root = createRoot(window.document.getElementById('root')!);
      await act(async () => {
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(HighlightToCardPopover, {
              target: {
                highlightId: 'h-cancel',
                text: 'Some highlighted passage',
                bookId: 'work-1',
                bookTitle: 'Book',
                sourceRef: 'book:work-1#p=2',
                page: 2,
                anchor: { x: 100, y: 100 },
              },
              lang: 'en',
              dir: 'ltr',
              onClose: () => { closed = true; },
              t,
            }),
          ),
        ),
        );
      });

      const frontInput = window.document.querySelector('[data-htc-front]') as HTMLTextAreaElement;
      await act(async () => { setReactValue(frontInput, 'Draft question'); });

      // Press Escape -> closes without saving
      await act(async () => {
        window.dispatchEvent(makeEvent(window as unknown as Window, 'keydown', { key: 'Escape' }));
      });

      assert.equal(closed, true);
      assert.equal(saveCalls.length, 0);
      assert.equal(memorizingCalls.length, 0);

      await act(async () => { root.unmount(); });
    } finally {
      cleanup();
    }
  });
});
