import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { NotesOverviewView } from '../../src/renderer/components/notes/NotesOverviewView';
import type { StudyNote } from '../../src/shared/study-notes';
import { translations } from '../../src/renderer/translations';

function setupDOM() {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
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
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement,
    HTMLSelectElement: window.HTMLSelectElement,
    CustomEvent: MockCustomEvent,
  };
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  return window;
}

const mockNotes: StudyNote[] = [
  {
    id: 'note-1',
    title: 'قواعد التفسير وأصوله',
    content: 'الملاحظة الأولى حول قواعد التفسير وعلاقتها بالسنة [[quran:hafs:2:153|البقرة]]',
    aliases: ['تفسير', 'أصول'],
    tags: ['فقه', 'تفسير'],
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:00:00Z',
  },
  {
    id: 'note-2',
    title: 'مناهج المحدثين',
    content: 'ملاحظة ثانية حول علوم الحديث ومناهج الأئمة [[note:note-1|قواعد التفسير]]',
    aliases: ['حديث'],
    tags: ['حديث'],
    createdAt: '2026-11-02T10:00:00Z',
    updatedAt: '2026-11-02T10:00:00Z',
  },
];

test('Notes workspace renders top tabs (Notes, Knowledge Cards, Boards)', async () => {
  const win = setupDOM();
  const rootElement = win.document.getElementById('root')!;
  const root = createRoot(rootElement);

  Object.defineProperty(win, 'electronAPI', {
    configurable: true,
    value: {
      lectures: { series: { list: async () => [] } },
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
      studyNotes: {
        list: async () => mockNotes,
        onChanged: () => () => {},
      },
      knowledgeCards: {
        list: async () => [],
        listPreserved: async () => [],
        reviewQueue: async () => ({ cards: [], due: 0, reviewedToday: 0, nextDue: null }),
      },
      boards: {
        list: async () => [],
        onChanged: () => () => {},
      },
      knowledgeHistory: {
        commentCounts: async () => ({}),
      },
    },
  });

  await act(async () => {
    root.render(
      createElement(WorkspaceProvider, null, createElement(NotesOverviewView))
    );
  });

  const notesTab = rootElement.querySelector('[data-notes-folder=""]');
  assert.ok(rootElement.querySelector('[data-notes-tab="lists"]'), 'KEY-819: Lists stands under the folders');
  assert.equal(rootElement.querySelector('[data-note-editor-pane] [data-save], [data-notes-assistant]'), null, 'no Save button and no second assistant button');
  const cardsTab = rootElement.querySelector('[data-notes-tab="cards"]');
  const boardsTab = rootElement.querySelector('[data-notes-tab="boards"]');

  assert.ok(notesTab, 'All notes must exist');
  assert.equal(cardsTab, null, 'Knowledge cards open from the app launcher, not from the notes page (2026-12-03)');
  assert.equal(rootElement.querySelector('[data-notes-export-word], [data-notes-export-markdown], [data-notes-import-markdown]'), null, 'one Export and one Import');
  assert.ok(boardsTab, 'Boards tab must exist');

  // Verify 3-pane layout elements in Notes tab
  const listPane = rootElement.querySelector('[data-notes-list-pane]');
  const editorPane = rootElement.querySelector('[data-note-editor-pane]');
  assert.equal(rootElement.querySelector('[data-note-details-pane]'), null, 'KEY-511: details and links are hidden until asked for');
  // Details and references open from the note's ⋯ menu as a small window over the note (2026-12-03).
  assert.equal(rootElement.querySelector('[data-notes-toggle-panel]'), null, 'no side panel button');
  const menuButton = [...rootElement.querySelectorAll<HTMLElement>('[data-note-editor-pane] header button')].find(button => button.getAttribute('aria-haspopup') === 'menu' || button.getAttribute('aria-expanded') !== null);
  assert.ok(menuButton, 'the ⋯ menu');
  await act(async () => { menuButton!.click(); });
  await act(async () => { win.document.querySelector<HTMLElement>('[data-menu-action="more-actions"]')!.click(); });
  const detailsItem = [...win.document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent?.includes(translations.ar.notesPanelDetails));
  assert.ok(detailsItem, 'Details and references are in the menu');
  await act(async () => { detailsItem!.click(); });
  const detailsPane = rootElement.querySelector('[data-note-details-popover] [data-note-details-pane]');

  assert.ok(listPane, 'List pane must be rendered in Notes tab');
  assert.ok(editorPane, 'Editor pane must be rendered in Notes tab');
  assert.ok(detailsPane, 'Details pane must be rendered in Notes tab');

  // Verify list shows both notes
  const noteItem1 = rootElement.querySelector('[data-study-note="note-1"]');
  const noteItem2 = rootElement.querySelector('[data-study-note="note-2"]');
  assert.ok(noteItem1, 'Note 1 must be listed');
  assert.ok(noteItem2, 'Note 2 must be listed');
});

test('Workspace navigation switching: tabs and custom events', async () => {
  const win = setupDOM();
  const rootElement = win.document.getElementById('root')!;
  const root = createRoot(rootElement);

  Object.defineProperty(win, 'electronAPI', {
    configurable: true,
    value: {
      lectures: { series: { list: async () => [] } },
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
      studyNotes: {
        list: async () => mockNotes,
        onChanged: () => () => {},
      },
      knowledgeCards: {
        list: async () => [],
        listPreserved: async () => [],
        reviewQueue: async () => ({ cards: [], due: 2, reviewedToday: 0, nextDue: null }),
      },
      boards: {
        list: async () => [],
        onChanged: () => () => {},
      },
      knowledgeHistory: {
        commentCounts: async () => ({}),
      },
    },
  });

  await act(async () => {
    root.render(
      createElement(WorkspaceProvider, null, createElement(NotesOverviewView))
    );
  });

  // Knowledge cards are no longer a tab of the notes log (2026-12-03): the event leaves this view as it is.
  await act(async () => {
    win.dispatchEvent(new (win as unknown as { CustomEvent: typeof CustomEvent }).CustomEvent('baglib:open-cards'));
  });
  assert.equal(rootElement.querySelector('[data-saved-cards]'), null, 'the cards are not shown inside the notes log');

  // Dispatch baglib:open-boards event
  await act(async () => {
    win.dispatchEvent(new (win as unknown as { CustomEvent: typeof CustomEvent }).CustomEvent('baglib:open-boards'));
  });

  // Verify Boards workspace is now visible as a first-class view
  const boardsWorkspace = rootElement.querySelector('[data-boards]');
  assert.ok(boardsWorkspace, 'BoardsWorkspace must be rendered when baglib:open-boards is dispatched');

  // Reviewing belongs to the knowledge cards view now.
  await act(async () => {
    win.dispatchEvent(new (win as unknown as { CustomEvent: typeof CustomEvent }).CustomEvent('baglib:start-review'));
  });
  assert.equal(rootElement.querySelector('[data-srs-review-screen]'), null);
});

test('Notes selection and stacked screen navigation (480px model)', async () => {
  const win = setupDOM();
  const rootElement = win.document.getElementById('root')!;
  const root = createRoot(rootElement);

  Object.defineProperty(win, 'electronAPI', {
    configurable: true,
    value: {
      lectures: { series: { list: async () => [] } },
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
      studyNotes: {
        list: async () => mockNotes,
        onChanged: () => () => {},
      },
      knowledgeCards: {
        list: async () => [],
        listPreserved: async () => [],
        reviewQueue: async () => ({ cards: [], due: 0, reviewedToday: 0, nextDue: null }),
      },
      boards: {
        list: async () => [],
        onChanged: () => () => {},
      },
      knowledgeHistory: {
        commentCounts: async () => ({}),
      },
    },
  });

  await act(async () => {
    root.render(
      createElement(WorkspaceProvider, null, createElement(NotesOverviewView))
    );
  });

  // Click on note-2 item
  const noteItem2 = rootElement.querySelector('[data-study-note="note-2"]') as HTMLElement;
  assert.ok(noteItem2, 'Note 2 item must exist');

  await act(async () => {
    noteItem2.click();
  });

  // Verify editor pane shows note 2 title
  const titleInput = rootElement.querySelector('[data-note-editor-pane] input[type="text"]') as HTMLInputElement;
  assert.ok(titleInput, 'Title input must exist');
  assert.equal(titleInput.value, 'مناهج المحدثين');

  // Verify back button is available when in editor screen on mobile
  const backButton = rootElement.querySelector('[data-notes-back-button]') as HTMLElement | null;
  assert.ok(backButton, 'Back button must be present in editor pane');

  // Click back button to return to list
  await act(async () => {
    backButton.click();
  });

  // List pane should remain available
  const listPane = rootElement.querySelector('[data-notes-list-pane]');
  assert.ok(listPane, 'List pane should be visible after back button click');
});

test('Notes workspace renders open-questions entry, and no knowledge graph button', async () => {
  const win = setupDOM();
  const rootElement = win.document.getElementById('root')!;
  const root = createRoot(rootElement as unknown as HTMLElement);

  Object.defineProperty(win, 'electronAPI', {
    configurable: true,
    value: {
      lectures: { series: { list: async () => [] } },
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      getCategoryTree: async () => [],
      studyNotes: {
        list: async () => mockNotes,
        onChanged: () => () => {},
      },
      knowledgeCards: {
        list: async () => [],
        listPreserved: async () => [],
        reviewQueue: async () => ({ cards: [], due: 0, reviewedToday: 0, nextDue: null }),
      },
      boards: {
        list: async () => [],
        onChanged: () => () => {},
      },
      knowledgeHistory: {
        commentCounts: async () => ({}),
        questions: async () => [
          { id: 'q-1', text: 'ما الفرق بين العام والخاص في التفسير؟', source: 'note:note-1', status: 'open' },
        ],
        trash: async () => [],
        captureEnabled: async () => true,
        conversionReport: async () => ({ issues: [], historyBytes: 100, historyVersions: 1 }),
      },
    },
  });

  await act(async () => {
    root.render(
      createElement(WorkspaceProvider, null, createElement(NotesOverviewView))
    );
  });

  // 1. The filters are behind one button (KEY-819); one of them is 'questions'
  await act(async () => { (rootElement.querySelector('[data-notes-filter-open]') as HTMLElement).click(); });
  const filterSelect = rootElement.querySelector('[data-notes-list-pane] select') as HTMLSelectElement;
  assert.ok(filterSelect, 'Filter select must exist');
  const questionsOption = Array.from(filterSelect.options).find((o) => o.value === 'questions');
  assert.ok(questionsOption, 'Open questions option must exist in filter select');

  // Switch filter to questions
  await act(async () => {
    filterSelect.value = 'questions';
    // linkedom select options
    const opt = Array.from(filterSelect.options).find(o => o.value === 'questions');
    if (opt) opt.selected = true;
    const changeEvent = new win.Event('change', { bubbles: true });
    Object.defineProperty(changeEvent, 'target', { value: filterSelect });
    filterSelect.dispatchEvent(changeEvent);
  });

  // Verify KnowledgeTools is rendered in notes list
  const toolsInList = rootElement.querySelector('[data-notes-list-pane] [data-knowledge-tools]');
  assert.ok(toolsInList, 'KnowledgeTools must be rendered when questions filter is active');

  // Switch filter back to all
  await act(async () => {
    filterSelect.value = 'all';
    const opt = Array.from(filterSelect.options).find(o => o.value === 'all');
    if (opt) opt.selected = true;
    const changeEvent = new win.Event('change', { bubbles: true });
    Object.defineProperty(changeEvent, 'target', { value: filterSelect });
    filterSelect.dispatchEvent(changeEvent);
  });

  // 2. Select note-2 (which links to note-1)
  const noteItem2 = rootElement.querySelector('[data-study-note="note-2"]') as HTMLElement;
  assert.ok(noteItem2, 'Note 2 item must exist');
  await act(async () => {
    noteItem2.click();
  });

  // The map of links around a note was taken out (2026-12-03), until it has a better use.
  assert.equal(rootElement.querySelector('[data-note-editor-pane] [data-graph-button]'), null, 'no knowledge graph button');

  // 3. Verify NoteDetailsPane has the Questions tab (opened from the ⋯ menu)
  const menuButton = [...rootElement.querySelectorAll<HTMLElement>('[data-note-editor-pane] header button')].find(button => button.getAttribute('aria-haspopup') === 'menu' || button.getAttribute('aria-expanded') !== null);
  await act(async () => { menuButton!.click(); });
  await act(async () => { win.document.querySelector<HTMLElement>('[data-menu-action="more-actions"]')!.click(); });
  await act(async () => { [...win.document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent?.includes(translations.ar.notesPanelDetails))!.click(); });
  const questionsTab = rootElement.querySelector('[data-note-details-pane] [data-tab-questions]') as HTMLElement;
  assert.ok(questionsTab, 'Questions tab button must exist in NoteDetailsPane');

  await act(async () => {
    questionsTab.click();
  });

  // Verify KnowledgeTools is rendered inside NoteDetailsPane
  const toolsInDetails = rootElement.querySelector('[data-note-details-pane] [data-knowledge-tools]');
  assert.ok(toolsInDetails, 'KnowledgeTools must be rendered inside NoteDetailsPane under questions tab');
});
