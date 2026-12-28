// KEY-872 and KEY-880: a loan without a date says so in the screen's language, and no text holds a ticket number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { BookDetailModal } from '../../src/renderer/components/library/BookDetailModal';
import { ReturnBookModal } from '../../src/renderer/components/library/ReturnBookModal';
import { DashboardSnoozeModal } from '../../src/renderer/components/dashboard/DashboardSnoozeModal';
import { translations } from '../../src/renderer/translations';
import type { BookItem } from '../../src/shared/types/work';

const LANGUAGES = ['ar', 'en'] as const;
const book: BookItem = {
  id: 'lent', title: 'Lent book', author: 'Author', bookType: 'physical', categories: [], tags: [],
  lendingHistory: [{ id: 'loan', borrowerName: 'Bilal', borrowDate: '2026-12-01', expectedReturnDate: '', isReturned: false }],
};

async function shown(lang: 'ar' | 'en', view: ReactNode, check: (text: string) => void) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const names = ['window', 'document', 'React', 'IS_REACT_ACT_ENVIRONMENT'];
  const before = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const [name, value] of Object.entries({ window, document: window.document, React, IS_REACT_ACT_ENVIRONMENT: true })) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  Object.defineProperty(window, 'electronAPI', { configurable: true, value: { getAllBooks: async () => [book], getAllNotes: async () => [], getCategoryTree: async () => [] } });
  let workspace!: ReturnType<typeof useWorkspace>;
  function Harness() { workspace = useWorkspace(); return null; }
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness), view)));
    if (workspace.lang !== lang) await act(async () => workspace.toggleLanguage());
    check(window.document.body.textContent ?? '');
  } finally {
    await act(async () => root.unmount());
    for (const [name, descriptor] of before) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); }
  }
}

for (const lang of LANGUAGES) {
  test(`a loan without a return date says so in the lending tab and the return window (${lang})`, async () => {
    const words = translations[lang].loanNoReturnDate as string;
    assert.equal(words, lang === 'ar' ? 'بلا موعد' : 'No date');
    for (const view of [
      createElement(BookDetailModal, { isOpen: true, book, isNew: false, initialTab: 'lending', onClose() {}, onSave() {}, onDelete() {} }),
      createElement(ReturnBookModal, { isOpen: true, book, onClose() {}, onSuccess() {} }),
    ]) await shown(lang, view, text => { assert.ok(text.includes('Bilal')); assert.ok(text.includes(words)); });
  });

  test(`the pause window says what it does once (${lang})`, async () => {
    const words = translations[lang].dashPrayerSnoozeDesc as string;
    await shown(lang, createElement(DashboardSnoozeModal, { isOpen: true, onClose() {} }), text => assert.equal(text.split(words).length, 2));
  });

  test(`no text of the app holds a ticket number (${lang})`, () => {
    const held = Object.entries(translations[lang]).filter(([, value]) => /\bKEY-\d+/u.test(JSON.stringify(value) ?? '')).map(([key]) => key);
    assert.deepEqual(held, []);
  });
}
