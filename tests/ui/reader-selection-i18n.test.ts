import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { ZenSelectionMenu } from '../../src/renderer/components/reader/ZenSelectionMenu';
import { translations, type TranslationKey } from '../../src/renderer/translations';

// KEY-309: the reader's selection note/quote/question boxes used hardcoded Arabic labels and an English "p.".
test('reader selection menu has no hardcoded Arabic text', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/reader/ZenSelectionMenu.tsx'), 'utf8');
  assert.equal(/[؀-ۿ]/u.test(source), false, 'no Arabic literals in ZenSelectionMenu');
  assert.equal(source.includes('(p. '), false, 'page reference goes through translations');
});

for (const lang of ['en', 'ar'] as const) test(`RDR-09, RDR-24 (${lang}): named actions, and a source without anything invented`, async () => {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const copied: string[] = [], called: string[] = [];
  const names = ['window', 'document', 'React', 'IS_REACT_ACT_ENVIRONMENT', 'navigator', 'HTMLElement'];
  const before = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const values: Record<string, unknown> = { window, document: window.document, React, IS_REACT_ACT_ENVIRONMENT: true, HTMLElement: window.HTMLElement, navigator: { clipboard: { writeText: async (text: string) => { copied.push(text); } } } };
  for (const name of names) Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
  const t = (key: TranslationKey, params: Record<string, string | number> = {}) => Object.entries(params).reduce((text, [name, value]) => text.split(`{${name}}`).join(String(value)), translations[lang][key]);
  const root = createRoot(window.document.getElementById('root')!);
  const show = (book: { bookTitle: string; bookAuthor?: string; bookPublisher?: string }) => act(async () => root.render(createElement(ZenSelectionMenu, {
    selectedText: 'العلم نور', readingPage: 12, ...book, t, onApplyHighlight: () => {}, onApplyUnderline: () => called.push('underline'), onComment: () => called.push('note'), onSaveQuote: () => {}, onSaveQuestion: () => {},
    onOpenDictionary: () => called.push('look up'), onOpenKnowledgeCard: () => called.push('known'), onMakeCard: () => called.push('card'), onOpenAI: () => called.push('ask'), onPlayTTS: () => called.push('aloud'), onClose: () => {},
  })));
  const press = (mark: string) => act(async () => { (window.document.querySelector(mark) as HTMLElement).click(); await Promise.resolve(); });
  try {
    await show({ bookTitle: 'الورقات', bookAuthor: translations[lang].unknownAuthor });
    for (const mark of ['comment', 'make-card', 'look-up', 'ask']) { const button = window.document.querySelector(`[data-selection-${mark}]`)!; assert.ok(button.textContent!.trim().length > 1, `${mark} has its name`); await press(`[data-selection-${mark}]`); }
    assert.deepEqual(called, ['note', 'card', 'look up', 'ask']);
    await press('[data-selection-copy]');
    assert.equal(copied[0], lang === 'ar' ? '«العلم نور»\nالورقات، ص 12' : '“العلم نور”\nالورقات, p. 12');
    await show({ bookTitle: 'الورقات', bookAuthor: 'الجويني', bookPublisher: 'دار الصميعي' });
    await press('[data-selection-copy]');
    assert.ok(copied[1].includes('الجويني') && copied[1].includes('دار الصميعي'));
    assert.equal(window.document.querySelector('[data-selection-more-menu]'), null);
    await press('[data-selection-more]');
    assert.equal(window.document.querySelectorAll('[data-selection-more-menu] [role=menuitem]').length, 5);
    await press('[data-selection-knowledge]');
    assert.equal(called.at(-1), 'known');
    assert.equal(window.document.querySelector('[data-selection-more-menu]'), null, 'it closes after a choice');
  } finally {
    await act(async () => root.unmount());
    for (const [name, descriptor] of before) if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete (globalThis as Record<string, unknown>)[name];
  }
});
