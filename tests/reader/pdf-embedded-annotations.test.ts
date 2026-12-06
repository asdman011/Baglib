import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import {
  BAGLIB_AUTHOR,
  embeddedIdOfLocation,
  extractForeignMarkupAnnotations,
  isEmbeddedMarkLocation,
  renderWithoutOwned,
  type PdfAnnotationViewport,
} from '../../src/shared/pdf-owned-annotations';
import { collectAdditions } from '../../src/shared/material-save';
import { extractTextInRects } from '../../src/renderer/components/reader/PdfNativeViewer';
import { PdfMarkPopover } from '../../src/renderer/components/reader/PdfMarkPopover';
import { PdfMarkupLayer, PdfMarkupProvider } from '../../src/renderer/components/reader/PdfMarkupLayer';
import { PdfCommentIcons } from '../../src/renderer/components/reader/PdfCommentIcons';
import { ReaderComments, type ReaderCommentsHandle } from '../../src/renderer/components/reader/ReaderComments';
import { ReaderMarkupBar } from '../../src/renderer/components/reader/ReaderMarkupBar';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { translations, type TranslationKey } from '../../src/renderer/translations';
import type { KnowledgeItemDTO } from '../../src/shared/types/knowledge';

test('extractForeignMarkupAnnotations extracts Highlight, Underline, StrikeOut, Squiggly and skips BagLib/hidden', () => {
  const viewport: PdfAnnotationViewport = {
    width: 500,
    height: 1000,
    // Simulate PDF bottom-up origin flip
    convertToViewportRectangle: ([x1, y1, x2, y2]) => [x1, 1000 - y2, x2, 1000 - y1],
  };

  const marks = extractForeignMarkupAnnotations(
    3,
    [
      {
        id: 'acro-1',
        subtype: 'Highlight',
        // Two-line quadPoints (16 numbers)
        quadPoints: [
          50, 880, 250, 880, 50, 860, 250, 860,
          50, 850, 200, 850, 50, 830, 200, 830,
        ],
        rect: [50, 830, 250, 880],
        color: new Uint8ClampedArray([52, 211, 153]),
        titleObj: { str: 'Acrobat Reader' },
        contentsObj: { str: 'Key definition' },
        modificationDate: 'D:20261205120000Z',
      },
      {
        id: 'zot-2',
        subtype: 'Underline',
        rect: [100, 700, 300, 720],
        color: [56, 189, 248],
        titleObj: { str: 'Zotero' },
      },
      {
        id: 'fox-3',
        subtype: 'StrikeOut',
        rect: [100, 600, 250, 620],
        color: [251, 113, 133],
      },
      {
        id: 'sq-4',
        subtype: 'Squiggly',
        rect: [50, 500, 150, 515],
      },
      {
        id: 'baglib-owned',
        subtype: 'Highlight',
        rect: [50, 400, 200, 420],
        titleObj: { str: BAGLIB_AUTHOR },
      },
      {
        id: 'hidden-ann',
        subtype: 'Highlight',
        rect: [50, 300, 200, 320],
        hidden: true,
      },
      {
        id: 'popup-link',
        subtype: 'Link',
        rect: [50, 200, 200, 220],
      },
    ],
    viewport,
  );

  assert.equal(marks.length, 4);
  assert.equal(marks[0].id, 'embedded:3:acro-1');
  assert.equal(marks[0].style, 'highlight');
  assert.equal(marks[0].color, 'emerald');
  assert.equal(marks[0].colorHex, '#34d399');
  assert.equal(marks[0].author, 'Acrobat Reader');
  assert.equal(marks[0].noteContent, 'Key definition');
  assert.equal(marks[0].rects.length, 2);
  assert.deepEqual(marks[0].rects[0], { x: 10, y: 12, width: 40, height: 2 });
  assert.deepEqual(marks[0].rects[1], { x: 10, y: 15, width: 30, height: 2 });

  assert.equal(marks[1].style, 'underline');
  assert.equal(marks[1].color, 'sky');
  assert.equal(marks[1].author, 'Zotero');
  assert.deepEqual(marks[1].rects[0], { x: 20, y: 28, width: 40, height: 2 });

  assert.equal(marks[2].style, 'strike');
  assert.equal(marks[2].color, 'rose');

  assert.equal(marks[3].style, 'underline');
  assert.equal(marks[3].color, 'amber');
});

test('extractForeignMarkupAnnotations handles rotated page transforms via convertToViewportRectangle', () => {
  // 90-degree rotated viewport (width = 1000, height = 500)
  const rotatedViewport: PdfAnnotationViewport = {
    width: 1000,
    height: 500,
    convertToViewportRectangle: ([x1, y1, x2, y2]) => [y1, x1, y2, x2],
  };

  const marks = extractForeignMarkupAnnotations(
    1,
    [{ id: 'rot-1', subtype: 'Highlight', rect: [100, 200, 150, 400] }],
    rotatedViewport,
  );
  assert.equal(marks.length, 1);
  assert.deepEqual(marks[0].rects[0], { x: 20, y: 20, width: 20, height: 10 });
});

test('isEmbeddedMarkLocation and embeddedIdOfLocation parse embedded & imported locations safely', () => {
  const embeddedLoc = JSON.stringify({ page: 2, rects: [], embedded: true, pdfAnnotationId: 'ext-7', author: 'Preview' });
  assert.deepEqual(isEmbeddedMarkLocation(embeddedLoc), { embedded: true, pdfAnnotationId: 'ext-7', author: 'Preview' });
  assert.equal(embeddedIdOfLocation(embeddedLoc), 'ext-7');

  const importedLoc = JSON.stringify({ page: 2, rects: [], embeddedId: 'ext-7', style: 'highlight', color: 'amber' });
  assert.equal(isEmbeddedMarkLocation(importedLoc), null);
  assert.equal(embeddedIdOfLocation(importedLoc), 'ext-7');

  assert.equal(isEmbeddedMarkLocation('4'), null);
  assert.equal(isEmbeddedMarkLocation('{broken'), null);
});

test('extractTextInRects gathers text spans intersecting target highlight rectangles', () => {
  const { window } = parseHTML('<html><body><div id="page"><div id="tl"><span id="s1">Hello</span><span id="s2">world</span><span id="s3">ignored</span><span class="endOfContent"></span></div></div></body></html>');
  const page = window.document.getElementById('page')!;
  const tl = window.document.getElementById('tl')!;
  const boxMap: Record<string, { left: number; top: number; right: number; bottom: number; width: number; height: number }> = {
    page: { left: 0, top: 0, right: 1000, bottom: 1000, width: 1000, height: 1000 },
    s1: { left: 100, top: 200, right: 180, bottom: 220, width: 80, height: 20 },
    s2: { left: 190, top: 200, right: 260, bottom: 220, width: 70, height: 20 },
    s3: { left: 100, top: 600, right: 180, bottom: 620, width: 80, height: 20 },
  };
  for (const [id, rect] of Object.entries(boxMap)) {
    const el = window.document.getElementById(id)!;
    el.getBoundingClientRect = () => ({ x: rect.left, y: rect.top, ...rect, toJSON() {} }) as DOMRect;
  }

  const text = extractTextInRects(page, tl, [{ x: 9, y: 19, width: 20, height: 4 }]);
  assert.equal(text, 'Hello world');
});

for (const language of ['ar', 'en'] as const) {
  test(`PdfMarkPopover renders external PDF highlight safely and supports Save to BagLib in ${language}`, async () => {
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    Object.assign(window, { innerWidth: 1200, innerHeight: 800 });
    const globals = {
      window,
      document: window.document,
      HTMLElement: window.HTMLElement,
      Element: window.Element,
      Node: window.Node,
      CustomEvent: window.CustomEvent,
      Event: window.Event,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const previous = new Map(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
    for (const [k, v] of Object.entries(globals)) {
      Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
    }
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: { getAllBooks: async () => [], getAllNotes: async () => [], getCategoryTree: async () => [] },
    });

    const t = (key: TranslationKey, params?: Record<string, string | number>) => {
      let s = translations[language][key] || key;
      if (params) for (const [k, v] of Object.entries(params)) s = s.replace(`{${k}}`, String(v));
      return s;
    };

    const embeddedItem: KnowledgeItemDTO = {
      id: 'embedded:5:acro-9',
      workId: '',
      type: 'highlight',
      knowledgeType: 'highlight',
      color: 'amber',
      quotedText: 'العلم قبل القول والعمل',
      noteContent: 'External note from Acrobat',
      location: JSON.stringify({
        page: 5,
        rects: [{ x: 10, y: 20, width: 50, height: 4 }],
        style: 'highlight',
        color: 'amber',
        embedded: true,
        pdfAnnotationId: 'acro-9',
        author: 'Acrobat',
      }),
      createdAt: '',
      updatedAt: '',
    };

    let importedCalled = 0;
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(
          createElement(
            WorkspaceProvider,
            { key: language },
            createElement(PdfMarkPopover, {
              item: embeddedItem,
              at: { x: 100, y: 120 },
              onClose: () => {},
              onSaved: () => {},
              onDeleted: () => {},
              onThreadsChanged: () => {},
              onComment: () => {},
              onImportEmbedded: async (item) => {
                importedCalled++;
                return { ...item, id: 'saved-1', workId: 'w-1' };
              },
              t,
            }),
          ),
        );
      });

      const badge = window.document.querySelector('[data-mark-embedded-badge]');
      assert.ok(badge, 'Embedded PDF badge should render');
      assert.equal(badge.textContent, 'Acrobat');
      assert.equal(badge.getAttribute('title'), t('markFromPdfBy', { author: 'Acrobat' }));
      assert.equal(window.document.querySelector('[data-mark-delete]'), null, 'Delete must not appear for read-only PDF highlight');
      assert.equal(window.document.querySelector('[data-mark-tab="comments"]'), null, 'DB thread tab must not appear before saving');
      assert.equal(window.document.querySelector('blockquote'), null, 'Unnecessary quoted-text preview must not render');
      assert.equal(window.document.body.textContent?.includes('العلم قبل القول والعمل'), false, 'Highlighted text preview must be removed');
      assert.ok(window.document.body.textContent?.includes('External note from Acrobat'));

      const importBtn = window.document.querySelector('[data-mark-import]') as HTMLButtonElement | null;
      assert.ok(importBtn, 'Save to BagLib button should render');
      assert.equal(importBtn.textContent?.trim(), t('markSaveToBaglib'));

      await act(async () => {
        importBtn.click();
      });
      assert.equal(importedCalled, 1);
    } finally {
      await act(async () => root.unmount());
      for (const [k, desc] of previous) {
        if (desc) Object.defineProperty(globalThis, k, desc);
        else delete (globalThis as Record<string, unknown>)[k];
      }
    }
  });
}

test('extractForeignMarkupAnnotations handles Square margin highlights, FreeText boxes, Text pins, and IRT replies', () => {
  const viewport: PdfAnnotationViewport = {
    width: 500,
    height: 1000,
    convertToViewportRectangle: ([x1, y1, x2, y2]) => [x1, 1000 - y2, x2, 1000 - y1],
  };

  const marks = extractForeignMarkupAnnotations(
    8,
    [
      {
        id: 'sq-bar',
        subtype: 'Square',
        rect: [440, 280, 452, 340],
        color: [255, 255, 0],
        titleObj: { str: 'am937' },
        contentsObj: { str: 'دليل للقراءة عند ركوب السيارة\r\n' },
      },
      {
        id: 'ft-box',
        subtype: 'FreeText',
        rect: [50, 200, 420, 650],
        color: [255, 255, 255],
        titleObj: { str: "Ammar's" },
        richText: { str: '- نقطة أولى\r- نقطة ثانية' },
      },
      {
        id: 'pin-note',
        subtype: 'Text',
        rect: [445, 579, 469, 603],
        color: [150, 67, 252],
        titleObj: { str: "Ammar's" },
        contentsObj: { str: 'ملاحظة مهمة' },
      },
      {
        id: 'reply-1',
        subtype: 'Text',
        inReplyTo: 'sq-bar',
        replyType: 'R',
        rect: [440, 280, 452, 340],
        titleObj: { str: 'Reviewer' },
        contentsObj: { str: 'رد على الملاحظة' },
      },
    ],
    viewport,
  );

  assert.equal(marks.length, 3);
  assert.equal(marks[0].kind, 'markup');
  assert.equal(marks[0].subtype, 'Square');
  assert.equal(marks[0].noteContent, 'دليل للقراءة عند ركوب السيارة');
  assert.equal(marks[0].replies?.length, 1);
  assert.equal(marks[0].replies?.[0].content, 'رد على الملاحظة');

  assert.equal(marks[1].kind, 'freetext');
  assert.equal(marks[1].color, 'rose');
  assert.equal(marks[1].noteContent, '- نقطة أولى\n- نقطة ثانية');

  assert.equal(marks[2].kind, 'pin');
  assert.equal(marks[2].color, 'violet');
  assert.equal(marks[2].noteContent, 'ملاحظة مهمة');
});

test('renderWithoutOwned hides BagLib-owned and explicitly replaced foreign annotations', async () => {
  const stored = new Map<string, unknown>([['ext-keep', { noView: true }]]);
  const removed: string[] = [];
  const fakeDoc = {
    annotationStorage: {
      has: (id: string) => stored.has(id),
      remove: (id: string) => {
        removed.push(id);
        stored.delete(id);
      },
      setValue: (id: string, val: unknown) => stored.set(id, val),
    },
  } as unknown as Parameters<typeof renderWithoutOwned>[0];
  const fakePage = {
    getAnnotations: async () => [
      { id: 'bag-1', subtype: 'Highlight', titleObj: { str: BAGLIB_AUTHOR } },
      { id: 'ext-replaced', subtype: 'FreeText', titleObj: { str: "Ammar's" } },
      { id: 'ext-keep', subtype: 'Highlight', titleObj: { str: "Ammar's" } },
    ],
  } as unknown as Parameters<typeof renderWithoutOwned>[1];

  const mode = await renderWithoutOwned(fakeDoc, fakePage, new Set(['ext-replaced']));
  assert.deepEqual(stored.get('bag-1'), { noView: true });
  assert.deepEqual(stored.get('ext-replaced'), { noView: true });
  assert.deepEqual(removed, ['ext-keep']);
  assert.ok(mode.annotationMode > 0);
});

test('collectAdditions preserves replacesPdfAnnotationId for adopted Acrobat FreeText notes', () => {
  const payload = collectAdditions(
    [
      {
        id: 'n1',
        type: 'note',
        location: JSON.stringify({
          page: 1,
          shape: 'text',
          color: 'rose',
          box: { x: 10, y: 10, width: 40, height: 30 },
          replacesPdfAnnotationId: '670R',
        }),
        createdAt: '2026-12-06T00:00:00Z',
        updatedAt: '2026-12-06T00:00:00Z',
        color: 'rose',
        quote: null,
        note: 'نص معدل',
        question: null,
        label: null,
      },
    ],
    [],
  );
  assert.equal(payload.items.length, 1);
  assert.equal(payload.items[0].replacesPdfAnnotationId, '670R');
  assert.equal(payload.items[0].kind, 'text');
});

test('PdfCommentIcons renders icons for commented external marks & PdfMarkPopover edits external FreeText + closes on scroll', async () => {
  const { window } = parseHTML('<html><body><div id="root"></div><div id="scroller"></div></body></html>');
  Object.assign(window, { innerWidth: 1200, innerHeight: 800 });
  const globals = {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    Element: window.Element,
    Node: window.Node,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(globals)) {
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
      knowledgeHistory: { comments: async () => [] },
    },
  });

  const t = (key: TranslationKey) => translations.en[key] || key;
  const root = createRoot(window.document.getElementById('root')!);
  let closed = 0;
  let savedText = '';
  const commentsRef = React.createRef<ReaderCommentsHandle>();
  try {
    await act(async () => {
      root.render(
        createElement(
          WorkspaceProvider,
          null,
          createElement(ReaderMarkupBar, {
            color: 'amber',
            onColor: () => {},
            locked: false,
            onToggleLock: () => {},
            onShowShortcuts: () => {},
            onTool: () => {},
            t,
          }),
          createElement(PdfCommentIcons, {
            items: [],
            embeddedMarks: [
              {
                id: 'embedded:16:1531R',
                pdfAnnotationId: '1531R',
                page: 16,
                kind: 'markup',
                subtype: 'Highlight',
                style: 'highlight',
                rects: [{ x: 12, y: 40, width: 70, height: 5 }],
                color: 'amber',
                noteContent: 'تعليق أكروبات',
              },
            ],
          }),
          createElement(PdfMarkPopover, {
            item: {
              id: 'embedded:1:670R',
              workId: '',
              type: 'note',
              knowledgeType: 'note',
              color: 'rose',
              noteContent: 'نص صندوق أكروبات',
              location: JSON.stringify({
                page: 1,
                kind: 'freetext',
                rects: [{ x: 10, y: 10, width: 60, height: 40 }],
                box: { x: 10, y: 10, width: 60, height: 40 },
                embedded: true,
                pdfAnnotationId: '670R',
              }),
              createdAt: '',
              updatedAt: '',
            },
            at: { x: 80, y: 80 },
            onClose: () => {
              closed++;
            },
            onSaved: () => {},
            onDeleted: () => {},
            onThreadsChanged: () => {},
            onImportEmbedded: async (edited) => {
              savedText = edited.noteContent || '';
              return edited;
            },
            t,
          }),
          createElement(ReaderComments, {
            ref: commentsRef,
            items: [],
            draft: null,
            draftAt: null,
            onDraft: () => {},
            onSaved: () => {},
            onDelete: async () => true,
            onThreadsChanged: () => {},
            onOpenPanel: () => {},
          }),
        ),
      );
    });

    assert.ok(window.document.querySelector('[data-markup-tool-button="text"]'), 'Text box tool button must be visible on toolbar');
    assert.ok(window.document.querySelector('[data-embedded-comment-icon]'), 'Comment icon must appear on commented external highlight');
    const textarea = window.document.querySelector('textarea[data-mark-text]') as HTMLTextAreaElement | null;
    assert.ok(textarea, 'Editable textarea must appear for external FreeText box');
    assert.equal(textarea.value, 'نص صندوق أكروبات');

    await act(async () => {
      const form = textarea.closest('form')!;
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    });
    assert.equal(savedText, 'نص صندوق أكروبات');

    // Open a comment window and verify viewport scroll dismisses both ReaderComments and PdfMarkPopover, while inner scroll does not
    const commentItem: KnowledgeItemDTO = {
      id: 'c1',
      workId: 'w1',
      type: 'note',
      knowledgeType: 'note',
      location: JSON.stringify({ page: 1, rects: [{ x: 10, y: 10, width: 10, height: 2 }], comment: true, color: 'violet' }),
      noteContent: 'تعليق',
      createdAt: '2026-12-06T00:00:00Z',
      updatedAt: '2026-12-06T00:00:00Z',
    };
    await act(async () => {
      commentsRef.current?.open(commentItem, { x: 100, y: 100 });
    });
    assert.equal(commentsRef.current?.isOpen(), true);

    const popoverEl = window.document.querySelector('[data-pdf-mark-popover]')!;
    await act(async () => {
      popoverEl.dispatchEvent(new window.Event('scroll', { bubbles: true }));
    });
    assert.equal(closed, 0, 'Scrolling inside popover must not close it');

    const scroller = window.document.getElementById('scroller')!;
    await act(async () => {
      scroller.dispatchEvent(new window.Event('scroll', { bubbles: true }));
    });
    assert.equal(closed, 1, 'Scrolling reader viewport must close mark popover');
    assert.equal(commentsRef.current?.isOpen(), false, 'Scrolling reader viewport must close open comment popup');

    // Re-open comment popup and verify clicking outside any popover/comment dismisses it too
    await act(async () => {
      commentsRef.current?.open(commentItem, { x: 100, y: 100 });
    });
    assert.equal(commentsRef.current?.isOpen(), true);
    await act(async () => {
      scroller.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
    });
    assert.equal(commentsRef.current?.isOpen(), false, 'Clicking outside comment popup must close it');
  } finally {
    await act(async () => root.unmount());
    for (const [k, desc] of previous) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete (globalThis as Record<string, unknown>)[k];
    }
  }
});

test('PdfMarkupLayer edits text boxes inline on the page without opening PdfMarkPopover', async () => {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const globals = {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    Element: window.Element,
    Node: window.Node,
    Event: window.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(globals)) {
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: { getAllBooks: async () => [], getAllNotes: async () => [], getCategoryTree: async () => [] },
  });

  const textItem: KnowledgeItemDTO = {
    id: 'tb-1',
    workId: 'w-1',
    type: 'note',
    knowledgeType: 'note',
    color: 'amber',
    noteContent: 'Initial note',
    location: JSON.stringify({ page: 1, shape: 'text', color: 'amber', box: { x: 10, y: 10, width: 30, height: 12 } }),
    createdAt: '',
    updatedAt: '',
  };

  let editingId: string | null = null;
  let popoverOpens = 0;
  let savedInline = '';
  const root = createRoot(window.document.getElementById('root')!);

  const renderTree = async () => {
    await act(async () => {
      root.render(
        createElement(
          WorkspaceProvider,
          { key: 'inline-tb' },
          createElement(
            PdfMarkupProvider,
            {
              value: {
                tool: 'none',
                color: 'amber',
                editingTextId: editingId,
                onStartEditText: (id) => {
                  editingId = id;
                },
                onSaveTextInline: (_item, next) => {
                  savedInline = next;
                  editingId = null;
                },
                onCreate: () => {},
                onOpen: () => {
                  popoverOpens += 1;
                },
                threadCounts: {},
                labels: { pin: 'Comment', textBox: 'Text box', drawHint: 'Draw' },
              },
            },
            createElement(PdfMarkupLayer, { pageNumber: 1, items: [textItem] }),
          ),
        ),
      );
    });
  };

  try {
    await renderTree();
    const boxBtn = window.document.querySelector('[data-pdf-mark="text"]') as HTMLButtonElement | null;
    assert.ok(boxBtn, 'Text box button should render on page');
    await act(async () => {
      boxBtn.click();
    });
    assert.equal(popoverOpens, 0, 'Clicking a text box must NOT open PdfMarkPopover');
    assert.equal(editingId, 'tb-1', 'Clicking a text box starts inline editing directly on page');

    await renderTree();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const editor = window.document.querySelector('[data-inline-text-editor="tb-1"]') as HTMLTextAreaElement | null;
    assert.ok(editor, 'Inline textarea should render inside the page box');
    await act(async () => {
      const propsKey = Object.keys(editor).find((k) => k.startsWith('__reactProps$'))!;
      const props = (editor as unknown as Record<string, Record<string, (...args: unknown[]) => void>>)[propsKey];
      props.onChange({ target: { value: 'Edited directly on page' } });
    });
    await act(async () => {
      const propsKey = Object.keys(editor).find((k) => k.startsWith('__reactProps$'))!;
      const props = (editor as unknown as Record<string, Record<string, (...args: unknown[]) => void>>)[propsKey];
      props.onBlur({});
    });
    assert.equal(savedInline, 'Edited directly on page');
  } finally {
    await act(async () => root.unmount());
    for (const [k, desc] of previous) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete (globalThis as Record<string, unknown>)[k];
    }
  }
});

test('App startup main/index.ts does not arm feed idle sync or eager extension loading', () => {
  const indexSource = fs.readFileSync(path.join(process.cwd(), 'src/main/index.ts'), 'utf8');
  assert.equal(/startFeedIdleSync\s*\(/.test(indexSource), false, 'Main startup must not call startFeedIdleSync()');
  const httpFetchSource = fs.readFileSync(path.join(process.cwd(), 'src/main/services/feed/http-fetch.ts'), 'utf8');
  assert.equal(/ensureFeedExtensionsReady\s*\(/.test(httpFetchSource), false, 'http-fetch must not trigger extension loading');
});
