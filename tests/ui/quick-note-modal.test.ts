import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { QuickNoteModal } from '../../src/renderer/components/notes/QuickNoteModal';
import { openQuickNoteModal, STUDY_NOTE_OPEN } from '../../src/renderer/utils/study-navigation';
import type { StudyNoteInput } from '../../src/shared/study-notes';

function reactProps(el: Element): Record<string, (event?: unknown) => void> {
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
  assert.ok(key, 'element should have __reactProps$');
  return (el as unknown as Record<string, Record<string, (event?: unknown) => void>>)[key];
}

function changeValue(el: Element, value: string) {
  reactProps(el).onChange({ target: { value } });
}

for (const language of ['ar', 'en'] as const) {
  test(`Ctrl+Shift+N opens an empty Quick Note modal without navigating away (${language})`, async () => {
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    window.HTMLElement.prototype.focus = function () {
      Object.defineProperty(window.document, 'activeElement', { configurable: true, value: this });
    };
    window.HTMLElement.prototype.getClientRects = () => [{ left: 0, top: 0, right: 100, bottom: 20, width: 100, height: 20 }] as unknown as DOMRectList;
    window.HTMLElement.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, right: 100, top: 0, bottom: 20, width: 100, height: 20, toJSON() {} });
    Object.assign(window, { innerWidth: 1200, innerHeight: 800 });

    const globals = {
      window,
      document: window.document,
      HTMLElement: window.HTMLElement,
      HTMLInputElement: window.HTMLInputElement,
      HTMLTextAreaElement: window.HTMLTextAreaElement,
      HTMLSelectElement: window.HTMLSelectElement,
      Element: window.Element,
      Node: window.Node,
      CustomEvent: window.CustomEvent,
      Event: window.Event,
      React,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const previous = new Map(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
    for (const [k, v] of Object.entries(globals)) {
      Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
    }

    const savedNotes: StudyNoteInput[] = [];
    let notesChangedCount = 0;
    let studyNoteOpenCount = 0;

    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [
          {
            id: 'book-1',
            title: 'مقدمة ابن خلدون',
            author: 'ابن خلدون',
            filePath: '/tmp/book-1.pdf',
            digitalFormat: 'PDF',
            hasDigital: true,
            categories: [],
            tags: [],
            addedDate: '2026-01-01',
          },
        ],
        getAllNotes: async () => [],
        getCategoryTree: async () => [],
        studyNotes: {
          list: async () => [],
          save: async (note: StudyNoteInput) => {
            savedNotes.push(note);
            return {
              ...note,
              id: note.id || 'generated-id',
              createdAt: '2026-12-05T12:00:00Z',
              updatedAt: '2026-12-05T12:00:00Z',
            };
          },
          onChanged: () => () => {},
        },
        knowledge: { getAll: async () => [] },
        knowledgeHistory: { comments: async () => [], commentCounts: async () => ({}) },
      },
    });

    const onNotesChanged = () => { notesChangedCount += 1; };
    const onStudyNoteOpen = () => { studyNoteOpenCount += 1; };
    window.addEventListener('baglib:notes-changed', onNotesChanged);
    window.addEventListener(STUDY_NOTE_OPEN, onStudyNoteOpen);

    let workspace!: ReturnType<typeof useWorkspace>;
    function Harness() {
      workspace = useWorkspace();
      return createElement(QuickNoteModal);
    }

    const root = createRoot(window.document.getElementById('root')!);
    const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
      window.document.querySelector<T>(selector);
    const event = (type: string, fields: Record<string, unknown> = {}) =>
      Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), fields);

    try {
      await act(async () => {
        root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
      });
      await act(async () => new Promise((r) => setTimeout(r, 20)));

      if (language === 'en') {
        await act(async () => workspace.toggleLanguage());
      }
      await act(async () => workspace.setViewMode('library'));
      assert.equal(workspace.viewMode, 'library');

      // 1. Trigger Ctrl+Shift+N globally
      await act(async () => {
        window.dispatchEvent(
          event('keydown', { key: 'N', code: 'KeyN', ctrlKey: true, shiftKey: true })
        );
      });

      assert.equal(workspace.viewMode, 'library', 'must stay on current view instead of redirecting to notes');
      assert.equal(studyNoteOpenCount, 0, 'must not trigger legacy Notes log open event');

      const form = $('[data-quick-note-form]');
      assert.ok(form, 'Quick Note modal form should be rendered');
      assert.equal(form!.getAttribute('dir'), language === 'ar' ? 'rtl' : 'ltr');

      const titleInput = $<HTMLInputElement>('[data-quick-note-title]')!;
      const bodyInput = $<HTMLTextAreaElement>('[data-quick-note-body]')!;
      assert.equal(titleInput.value, '');
      assert.equal(bodyInput.value, '');
      assert.equal(window.document.activeElement, bodyInput, 'focus should start in the note body');

      // 2. Fill body, optional title, tag, and expanded fields, then save via Ctrl+Enter
      await act(async () => {
        changeValue(titleInput, 'فكرة سريعة');
        changeValue(bodyInput, 'تفاصيل الملاحظة الجديدة في النافذة المنبثقة');
      });

      const tagInput = $<HTMLInputElement>('[data-quick-note-tag-input]')!;
      await act(async () => {
        changeValue(tagInput, 'فوائد');
      });
      await act(async () => {
        reactProps(tagInput).onKeyDown({
          key: 'Enter',
          ctrlKey: false,
          metaKey: false,
          preventDefault() {},
        });
      });

      await act(async () => {
        $('[data-quick-note-more-toggle]')!.click();
      });
      const aliasesInput = $<HTMLInputElement>('[data-quick-note-aliases]')!;
      const bookSelect = $<HTMLSelectElement>('[data-quick-note-book]')!;
      assert.equal(aliasesInput.value, '');
      assert.equal(bookSelect.value, '');

      await act(async () => {
        changeValue(aliasesInput, 'خاطرة, تنبيه');
        changeValue(bookSelect, 'book-1');
      });

      await act(async () => {
        reactProps(form!).onKeyDown({
          key: 'Enter',
          ctrlKey: true,
          metaKey: false,
          preventDefault() {},
        });
      });
      await act(async () => new Promise((r) => setTimeout(r, 20)));

      assert.equal(savedNotes.length, 1);
      assert.equal(savedNotes[0].title, 'فكرة سريعة');
      assert.equal(savedNotes[0].content, 'تفاصيل الملاحظة الجديدة في النافذة المنبثقة');
      assert.deepEqual(savedNotes[0].tags, ['فوائد']);
      assert.deepEqual(savedNotes[0].aliases, ['خاطرة', 'تنبيه']);
      assert.equal(savedNotes[0].workId, 'book-1');
      assert.equal(notesChangedCount, 1);
      assert.equal($('[data-quick-note-form]'), null, 'modal should close after saving');
      assert.equal(workspace.viewMode, 'library', 'view should remain library after saving');

      // 3. Opening again must start as a completely empty draft
      await act(async () => {
        openQuickNoteModal();
      });
      assert.equal($<HTMLInputElement>('[data-quick-note-title]')!.value, '');
      assert.equal($<HTMLTextAreaElement>('[data-quick-note-body]')!.value, '');
      assert.equal($('[data-quick-note-more-fields]'), null);

      // 4. Global right-click must NOT open any global menu
      const cm = event('contextmenu', { clientX: 50, clientY: 50 });
      await act(async () => {
        window.dispatchEvent(cm);
      });
      assert.equal(cm.defaultPrevented, false);
      assert.equal(window.document.querySelector('[role="menu"]'), null);
    } finally {
      window.removeEventListener('baglib:notes-changed', onNotesChanged);
      window.removeEventListener(STUDY_NOTE_OPEN, onStudyNoteOpen);
      await act(async () => root.unmount());
      for (const [k, d] of previous) {
        if (d) Object.defineProperty(globalThis, k, d);
        else Reflect.deleteProperty(globalThis, k);
      }
    }
  });
}

test('AppLayout removes GlobalContextMenu and mounts QuickNoteModal', () => {
  const layout = fs.readFileSync(
    path.resolve('src/renderer/components/layout/AppLayout.tsx'),
    'utf8'
  );
  const overlays = fs.readFileSync(
    path.resolve('src/renderer/components/layout/DeferredOverlays.tsx'),
    'utf8'
  );
  assert.equal(layout.includes('GlobalContextMenu'), false);
  assert.equal(layout.includes('<DeferredQuickNoteModal />'), true);
  assert.equal(overlays.includes("import('../notes/QuickNoteModal')"), true);
  assert.equal(
    fs.existsSync(path.resolve('src/renderer/components/actions/GlobalContextMenu.tsx')),
    false
  );
});
