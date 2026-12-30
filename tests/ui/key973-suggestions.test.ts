import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { FileText } from 'lucide-react';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui';
import { LAUNCHER_GROUPS } from '../../src/renderer/components/layout/AppLauncher';
import { NAV_ITEMS, navItemAvailable } from '../../src/renderer/components/layout/nav-model';
import { WorkspaceTabRow } from '../../src/renderer/components/layout/WorkspaceTabs';
import { StirlingToolWindow } from '../../src/renderer/components/pdf-workstation/StirlingToolWindow';
import { StirlingToolOptionsForm } from '../../src/renderer/components/pdf-workstation/StirlingToolOptionsForm';
import { pdfToolErrorKey, resolveInteractiveHubTool } from '../../src/renderer/components/pdf-workstation/pdf-reasons';
import { invalidToolOptions } from '../../src/renderer/components/pdf-workstation/stirling-tool-options';
import { PdfToolDirectory } from '../../src/renderer/components/reader/PdfToolDirectory';
import { PDF_TOOL_CATALOGUE } from '../../src/renderer/components/reader/pdf-tool-catalogue';
import { computeCardPopoverPosition, HighlightToCardPopover } from '../../src/renderer/components/reader/HighlightToCardPopover';
import { OPDSHubModal } from '../../src/renderer/components/opds/OPDSHubModal';
import { PathwayPage } from '../../src/renderer/components/dashboard/pathways/PathwayPage';
import { applyOutlineToExistingPathway } from '../../src/renderer/components/dashboard/pathways/PathwayPlanPicker';
import { MAX_PROPOSED_FILENAME_LENGTH, proposePdfSaveFilename, sanitizeProposedFilename } from '../../src/shared/pdf-filename';
import { resultFilename } from '../../src/main/services/pdf-editor/page-tools';
import { translations, type TranslationKey } from '../../src/renderer/translations';
import type { PathwayDetail } from '../../src/shared/pathways';
import type { PathwayFocusEntry } from '../../src/shared/pathway-focus';

function setupDom(lang: 'en' | 'ar' = 'en', electronOverrides: Record<string, unknown> = {}) {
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
  const storageMap = new Map<string, string>([['baglib-lang', lang]]);
  const storage = {
    getItem: (k: string) => storageMap.get(k) ?? null,
    setItem: (k: string, v: string) => { storageMap.set(k, v); },
    removeItem: (k: string) => { storageMap.delete(k); },
    clear: () => { storageMap.clear(); },
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'requestAnimationFrame', { configurable: true, writable: true, value: (cb: () => void) => { cb(); return 1; } });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', { configurable: true, writable: true, value: () => {} });
  Object.defineProperty(globalThis, 'CSS', { configurable: true, writable: true, value: { escape: (s: string) => s } });
  Object.defineProperty(globalThis, 'React', { configurable: true, writable: true, value: React });

  const baseElectron = {
    getAllBooks: async () => [],
    getAllNotes: async () => [],
    categories: { getTree: async () => [] },
    tags: { getAll: async () => [] },
    settings: { get: async (_k: string, d: unknown) => d, set: async () => {} },
    personalLists: { list: async () => [], create: async () => ({ id: 'l1', name: 'L' }), add: async () => {} },
    ...electronOverrides,
  };
  Object.defineProperty(window, 'electronAPI', { configurable: true, value: baseElectron });

  return {
    window,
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
  el.dispatchEvent(new el.ownerDocument.defaultView!.Event('input', { bubbles: true }));
}

describe('KEY-973 suggestions', () => {
  it('TOP-06: all places fit in four groups of up to four items with distinct group names', () => {
    assert.equal(LAUNCHER_GROUPS.length, 4);
    for (const group of LAUNCHER_GROUPS) {
      assert.ok(group.itemIds.length <= 4, `${group.id} should fit on one row of four`);
    }
    const listed = LAUNCHER_GROUPS.flatMap(g => [...g.itemIds]);
    assert.equal(new Set(listed).size, listed.length, 'no duplicate places');
    for (const id of Object.keys(NAV_ITEMS).filter(k => k !== 'reader' && k !== 'coursera' && k !== 'settings' && k !== 'support' && navItemAvailable(k, false))) {
      assert.ok(listed.includes(id), `${id} must stay in launcher`);
    }
    assert.ok(listed.includes('dictionary'));

    for (const lang of ['en', 'ar'] as const) {
      const placeNames = new Set(
        listed.map(id => (NAV_ITEMS[id] ? translations[lang][NAV_ITEMS[id].labelKey] : translations[lang].dictionaryOpen)),
      );
      for (const group of LAUNCHER_GROUPS) {
        const groupLabel = translations[lang][group.labelKey];
        assert.ok(!placeNames.has(groupLabel), `${lang} group "${groupLabel}" must not duplicate a place name`);
      }
    }
    assert.equal(translations.en.navBayan, 'Al-Bayan');
  });

  it('TOP-07: every line of the tab right-click menu has an icon and is arranged into three groups', async () => {
    const { window, cleanup } = setupDom('en');
    try {
      const root = createRoot(window.document.getElementById('root')!);
      await act(async () => {
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(ToastProvider, null, createElement(WorkspaceTabRow, null)),
          ),
        );
      });
      // Open a second tab so Close others / Open beside also appear.
      const newTabBtn = window.document.querySelector('[data-tab-new]') as HTMLButtonElement;
      assert.ok(newTabBtn);
      await act(async () => { newTabBtn.click(); });

      const firstTab = window.document.querySelector('[role="tab"]') as HTMLElement;
      assert.ok(firstTab);
      await act(async () => {
        const ctx = Object.assign(new window.Event('contextmenu', { bubbles: true, cancelable: true }), { clientX: 50, clientY: 50 });
        firstTab.dispatchEvent(ctx);
      });

      const menu = window.document.querySelector('[role="menu"]');
      assert.ok(menu, 'tab context menu must open');
      const items = [...menu.querySelectorAll('[role="menuitem"]')];
      assert.ok(items.length >= 6, 'tab menu should contain its actions');
      for (const item of items) {
        assert.ok(item.querySelector('svg'), `menu item "${item.textContent?.trim()}" must have an icon`);
      }
      const separators = menu.querySelectorAll('[role="separator"]');
      assert.equal(separators.length, 2, 'three groups should have two separators');

      await act(async () => { root.unmount(); });
    } finally {
      cleanup();
    }
  });

  it('PDF-12: interactive Hub tools map to reader tools and the button opens the tool beside the book', async () => {
    assert.deepEqual(resolveInteractiveHubTool('multi-tool'), { kind: 'tool', tool: 'organize', mode: 'organize' });
    assert.deepEqual(resolveInteractiveHubTool('manual-redact'), { kind: 'tool', tool: 'redact', mode: 'security' });
    assert.deepEqual(resolveInteractiveHubTool('sign'), { kind: 'tool', tool: 'edit-content', mode: 'edit', editSubtool: 'ink' });
    assert.deepEqual(resolveInteractiveHubTool('compare-pdfs'), { kind: 'compare' });

    const { window, cleanup } = setupDom('en', {
      getAllBooks: async () => [
        { id: 'b1', title: 'Linear Algebra', filePath: 'D:/books/linear.pdf', author: 'A', categories: [] },
      ],
    });
    try {
      const opened: Array<{ toolId: string; filePath?: string }> = [];
      let closedOnly = false;
      const root = createRoot(window.document.getElementById('root')!);
      await act(async () => {
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(StirlingToolWindow, {
              tool: { id: 'multi-tool', endpoint: '/api/v1/general/multi-tool', icon: FileText },
              name: 'Arrange pages by sight',
              englishName: 'Arrange pages by sight',
              description: 'See small pictures of the pages.',
              initialBookId: 'b1',
              onClose: () => { closedOnly = true; },
              onOpenInThisReader: (toolId, filePath) => { opened.push({ toolId, filePath }); },
            }),
          ),
        );
      });
      // Wait for book list effect and re-render with initialBookId matched if needed
      const openBtn = window.document.querySelector('[data-tool-open-beside]') as HTMLButtonElement | null;
      assert.ok(openBtn, 'interactive tool inside reader must offer "Open it beside the book" button');
      // Pick the library book if not auto-chosen yet
      const pickBtn = window.document.querySelector('[data-tool-book="b1"]') as HTMLButtonElement | null;
      if (pickBtn) {
        await act(async () => { pickBtn.click(); });
      }
      const readyBtn = window.document.querySelector('[data-tool-open-beside]') as HTMLButtonElement;
      assert.equal(readyBtn.disabled, false);
      await act(async () => { readyBtn.click(); });

      assert.deepEqual(opened, [{ toolId: 'multi-tool', filePath: 'D:/books/linear.pdf' }]);
      assert.equal(closedOnly, false);

      await act(async () => { root.unmount(); });
    } finally {
      cleanup();
    }
  });

  it('PDF-16: proposed save filenames strip Windows-forbidden chars, keep Arabic, and stay under 120 chars', () => {
    const basic = proposePdfSaveFilename({
      bookTitle: 'Introduction to Linear Algebra',
      actionLabel: 'numbered',
      format: 'pdf',
    });
    assert.equal(basic, 'Introduction to Linear Algebra - numbered.pdf');

    const arabic = proposePdfSaveFilename({
      bookTitle: 'الورقات في أصول الفقه: شرح? "محقق" <١>',
      actionLabel: 'مرقّم',
      format: 'pdf',
    });
    assert.equal(arabic, 'الورقات في أصول الفقه شرح محقق ١ - مرقّم.pdf');
    assert.ok(!/[\\/:*?"<>|]/u.test(arabic));

    const docx = proposePdfSaveFilename({
      bookTitle: 'Introduction to Linear Algebra',
      sourceFilename: 'document.docx',
      format: 'docx',
    });
    assert.equal(docx, 'Introduction to Linear Algebra.docx');

    const veryLong = proposePdfSaveFilename({
      bookTitle: 'كتاب '.repeat(40),
      actionLabel: 'استبدال كلمات طويلة جدًا في الكتاب',
      format: 'pdf',
    });
    assert.ok(veryLong.length <= MAX_PROPOSED_FILENAME_LENGTH && veryLong.length < 120, `length was ${veryLong.length}`);
    assert.ok(veryLong.endsWith('.pdf'));

    const reserved = sanitizeProposedFilename('CON', 'pdf');
    assert.notEqual(reserved.toLowerCase(), 'con.pdf');

    const hubLong = resultFilename(`D:/books/${'a'.repeat(160)}.pdf`, 'Make the file smaller', 'pdf', null);
    assert.ok(hubLong.length < 120, `resultFilename length was ${hubLong.length}`);
  });

  it('PDF-18: URL errors stand at the field, unknown errors stay calm, and busy directory omits red spam', async () => {
    assert.deepEqual(invalidToolOptions('url-to-pdf', { urlInput: 'not a link' }), { urlInput: 'stirlingOptUrlInvalid' });
    assert.deepEqual(invalidToolOptions('url-to-pdf', { urlInput: 'https://example.com/article' }), {});
    assert.equal(pdfToolErrorKey('invalid-request', 'url-to-pdf'), 'stirlingOptUrlInvalid');
    assert.equal(pdfToolErrorKey('engine-failed', 'url-to-pdf'), 'pdfUrlFetchFailed');
    assert.equal(pdfToolErrorKey('weird-unknown-stack-trace', 'compress-pdf'), 'pdfSuiteOperationFailed');

    for (const lang of ['en', 'ar'] as const) {
      assert.ok(!translations[lang].pdfSuiteOperationFailed.includes('Repair a file'));
      assert.ok(!translations[lang].pdfSuiteFailure.includes('Repair a file'));
      assert.ok(!translations[lang].pdfEngineComponentMissing.includes('LibreOffice'));
    }

    const { window, cleanup } = setupDom('en');
    try {
      const root = createRoot(window.document.getElementById('root')!);
      await act(async () => {
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(StirlingToolOptionsForm, {
              toolId: 'url-to-pdf',
              values: { urlInput: 'not a link' },
              onChange: () => {},
            }),
          ),
        );
      });
      const fieldErr = window.document.querySelector('[data-option-error="urlInput"]');
      assert.ok(fieldErr, 'error must stand directly under the URL field');
      assert.ok(fieldErr.textContent?.includes('https://'));
      const input = window.document.querySelector('[data-option-input="urlInput"]');
      assert.equal(input?.getAttribute('aria-invalid'), 'true');

      // Busy directory must not spam every card with red busy text
      await act(async () => {
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(PdfToolDirectory, {
              capabilities: PDF_TOOL_CATALOGUE
                .filter(item => item.id !== 'saved-actions')
                .map(item => ({ feature: item.id as never, available: true })),
              labels: {} as never,
              disabled: true,
              onSelect: () => {},
            }),
          ),
        );
      });
      assert.equal(window.document.querySelectorAll('.text-danger').length, 0, 'busy tool cards must not show red error labels');

      await act(async () => { root.unmount(); });
    } finally {
      cleanup();
    }
  });

  it('RDR-19: card window stands beside the page in LTR/RTL and preserves source when bar is gone', async () => {
    const pageRect = { left: 420, right: 980, top: 80, bottom: 820 };
    const ltr = computeCardPopoverPosition({
      anchor: { x: 640, y: 260 },
      pageRect,
      width: 360,
      viewport: { width: 1440, height: 900 },
      dir: 'ltr',
    });
    assert.equal(ltr.placement, 'beside-end');
    assert.ok(ltr.left >= pageRect.right, 'LTR card window must stand to the right of the page');

    const rtl = computeCardPopoverPosition({
      anchor: { x: 640, y: 260 },
      pageRect,
      width: 360,
      viewport: { width: 1440, height: 900 },
      dir: 'rtl',
    });
    assert.equal(rtl.placement, 'beside-end');
    assert.ok(rtl.left + rtl.width <= pageRect.left, 'RTL card window must stand to the left of the page');

    // Verify HighlightToCardPopover preserves sourceRef when saving without selection bar
    const saved: Array<Record<string, unknown>> = [];
    const { window, cleanup } = setupDom('en', {
      knowledgeCards: {
        deckTree: async () => [{ id: 'memorization', name: 'Memorization', kind: 'normal', children: [] }],
        save: async (input: Record<string, unknown>) => {
          saved.push(input);
          return { id: 'c1', ...input, memorizing: false, createdAt: '' };
        },
        setMemorizing: async () => true,
      },
    });
    try {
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
                  highlightId: '',
                  text: 'A reader can select a sentence here.',
                  bookId: 'work-42',
                  bookTitle: 'Linear Algebra',
                  sourceRef: 'book:work-42#p=5',
                  page: 5,
                  anchor: { x: 640, y: 260 },
                  pageRect,
                },
                lang: 'en',
                dir: 'ltr',
                onClose: () => {},
                t: (k: TranslationKey) => translations.en[k],
              }),
            ),
          ),
        );
      });
      const front = window.document.querySelector('[data-htc-front]') as HTMLTextAreaElement;
      await act(async () => { setReactValue(front, 'What can a reader do?'); });
      const saveBtn = window.document.querySelector('[data-htc-save]') as HTMLButtonElement;
      await act(async () => { saveBtn.click(); });
      assert.equal(saved.length, 1);
      assert.equal(saved[0].sourceRef, 'book:work-42#p=5');
      assert.equal(saved[0].workId, 'work-42');
      assert.equal(saved[0].sourceLabel, 'Linear Algebra');

      await act(async () => { root.unmount(); });
    } finally {
      cleanup();
    }
  });

  it('FND-09: offline catalogues window shows calm error with Try again, no raw IPC text, and no "No matching results"', async () => {
    let attempts = 0;
    const { window, cleanup } = setupDom('en', {
      opds: {
        getPresets: async () => [{ id: 'gutenberg', title: 'Project Gutenberg', url: 'https://gutenberg.org/opds' }],
        getServerStatus: async () => ({ running: false, port: 8085, requireAuth: false, lanUrls: [], bookCount: 4 }),
        browseCatalog: async () => {
          attempts += 1;
          if (attempts === 1) {
            throw new Error("Error invoking remote method 'opds:browse-catalog': TypeError: fetch failed");
          }
          return { title: 'Project Gutenberg', entries: [{ id: 'e1', title: 'Book One', authors: ['Author'], downloadLinks: [], navigationLinks: [] }] };
        },
      },
    });
    try {
      const root = createRoot(window.document.getElementById('root')!);
      await act(async () => {
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(OPDSHubModal, { isOpen: true, onClose: () => {} }),
          ),
        );
      });
      await act(async () => { await new Promise(r => setTimeout(r, 10)); });

      const errState = window.document.querySelector('[data-opds-error-state]');
      assert.ok(errState, 'offline catalogue must render calm centered error state');
      const fullText = window.document.body.textContent ?? '';
      assert.ok(!fullText.includes('Error invoking remote method'), 'raw IPC error must never appear');
      assert.ok(!fullText.includes('OPDS'), 'window title and tabs must not use OPDS jargon');
      assert.ok(!fullText.includes('No matching results'), '"No matching results" must not appear under an error');
      assert.ok(errState.textContent?.includes('Project Gutenberg did not answer'));
      assert.ok(errState.textContent?.includes('Your own books are not affected'));

      const retryBtn = window.document.querySelector('[data-opds-retry]') as HTMLButtonElement;
      assert.ok(retryBtn);
      await act(async () => { retryBtn.click(); });
      await act(async () => { await new Promise(r => setTimeout(r, 10)); });

      assert.equal(attempts, 2);
      assert.equal(window.document.querySelector('[data-opds-error-state]'), null, 'error clears after successful retry');
      assert.ok((window.document.body.textContent ?? '').includes('Book One'));

      await act(async () => { root.unmount(); });
    } finally {
      cleanup();
    }
  });

  it('PTH-10: empty pathway page offers three ways to begin and adds a plan without altering name, sources, or exam date', async () => {
    const addedSteps: Array<{ id: string; section: string; title: string }> = [];
    const savedPrereqs: Array<{ id: string; map: Record<string, string[]> }> = [];
    let pathwaySaveCalls = 0;
    let examSaveCalls = 0;

    const { window, cleanup } = setupDom('en', {
      pathways: {
        addStep: async (id: string, section: string, title: string) => {
          addedSteps.push({ id, section, title });
          return { id: `st-${addedSteps.length}`, pathwayId: id, section, kind: 'step', reference: null, title, url: null, pinned: false, sortOrder: addedSteps.length, createdAt: '', done: false };
        },
        save: async () => { pathwaySaveCalls += 1; },
        removeTemplate: async () => {},
      },
      pathwayPrerequisites: {
        save: async (id: string, map: Record<string, string[]>) => {
          savedPrereqs.push({ id, map });
          return { success: true };
        },
      },
      pathwayExam: {
        saveConfig: async () => { examSaveCalls += 1; },
      },
    });
    try {
      const emptyPathway: PathwayDetail = {
        id: 'pw-1',
        name: 'Hadith terms',
        description: 'Existing note',
        kind: 'curriculum',
        steps: 0,
        done: 0,
        resources: 1,
        lastActivity: null,
        items: [
          { id: 'res-1', pathwayId: 'pw-1', section: '', kind: 'resource', reference: 'book:b1', title: 'Al-Baiquniyyah', url: null, pinned: false, sortOrder: 0, createdAt: '', done: false },
        ],
      };
      const emptyEntry: PathwayFocusEntry = {
        id: 'pw-1',
        name: 'Hadith terms',
        kind: 'curriculum',
        done: 0,
        total: 0,
        complete: false,
        finishedByUser: false,
        finalReview: false,
        stages: [],
        stage: null,
        next: null,
        deadline: null,
      };
      let refreshes = 0;
      const root = createRoot(window.document.getElementById('root')!);
      await act(async () => {
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(PathwayPage, {
                pathway: emptyPathway,
                entry: emptyEntry,
                config: { pathwayId: 'pw-1', examDate: '2027-03-01', milestones: [], availableMinutesPerDay: {}, finished: false } as never,
                prereqs: {},
                templates: [],
                actions: { refresh: () => { refreshes += 1; }, fail: () => {}, open: () => {} },
                sources: {
                  model: { views: [], present: null, bySection: new Map() } as never,
                  margin: 0,
                  open: () => {},
                  choices: [],
                  setStep: () => {},
                },
                onBack: () => {},
                onRemoved: () => {},
                onTemplateSaved: () => {},
              }),
            ),
          ),
        );
      });

      assert.ok(window.document.querySelector('[data-pathway-begin="step"]'), 'first step card must exist');
      assert.ok(window.document.querySelector('[data-pathway-begin="template"]'), 'ready plan card must exist');
      assert.ok(window.document.querySelector('[data-pathway-begin="outline"]'), 'outline card must exist');

      // Choose outline and apply a two-stage outline
      const outlineCard = window.document.querySelector('[data-pathway-begin="outline"]') as HTMLButtonElement;
      await act(async () => { outlineCard.click(); });
      const textarea = window.document.querySelector('[data-pathway-outline]') as HTMLTextAreaElement;
      assert.ok(textarea);
      await act(async () => {
        setReactValue(textarea, '# Stage 1\n- Read matn\n- Memorize\n# Stage 2\n- Review');
      });
      const applyBtn = window.document.querySelector('[data-pathway-begin-apply]') as HTMLButtonElement;
      assert.equal(applyBtn.disabled, false);
      await act(async () => { applyBtn.click(); });

      assert.equal(addedSteps.length, 3);
      assert.deepEqual(addedSteps.map(s => [s.section, s.title]), [
        ['Stage 1', 'Read matn'],
        ['Stage 1', 'Memorize'],
        ['Stage 2', 'Review'],
      ]);
      assert.equal(savedPrereqs.length, 1);
      assert.deepEqual(savedPrereqs[0].map, { 'Stage 2': ['Stage 1'] });
      assert.equal(pathwaySaveCalls, 0, 'existing pathway name/description must not be overwritten');
      assert.equal(examSaveCalls, 0, 'existing exam config must not be overwritten');
      assert.equal(refreshes, 1);

      // Direct helper check for a ready plan outline as well
      const added = await applyOutlineToExistingPathway({
        pathwayId: 'pw-1',
        kind: 'research',
        outline: '# Questions\n- Collect sources',
        inOrder: true,
      });
      assert.equal(added, 1);

      await act(async () => { root.unmount(); });
    } finally {
      cleanup();
    }
  });
});
