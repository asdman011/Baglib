// KEY-887: the easy reading view of an Arabic PDF shows the words of the page, in their order.
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, act, type Context } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { PdfReflowModal } from '../../src/renderer/components/reader/PdfReflowModal';
import { reflowPageText } from '../../src/shared/pdf-accessibility-utils';
import { pageContentText } from '../../src/shared/utils/pdf-page-text';

const at = (str: string, x: number, y: number, width: number) => ({ str, transform: [15, 0, 0, 15, x, y], width, height: 15 });
/** An Arabic page as the reader gets it: letters by their shape, drawn from left to right. */
const page = { items: [at('س', 10, 100, 12), at('ﺎ', 22, 100, 4), at('ﻴ', 26, 100, 5), at('ﻘ', 31, 100, 7), at('ﻟ', 38, 100, 4), at('ا', 42, 100, 3), at(' ', 45, 100, 4), at('ب', 49, 100, 9), at('ﺎ', 58, 100, 4), at('ﺑ', 62, 100, 5)] };

async function shown(props: Partial<React.ComponentProps<typeof PdfReflowModal>>): Promise<{ text: string; dir: string | null; notice: boolean }> {
  const { window } = parseHTML('<html><body><div id="root"></div><div class="textLayer"><span>س</span><span>ﺎ</span></div></body></html>');
  const saved = ['window', 'document', 'HTMLElement', 'Element', 'Node'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const [name] of saved) Object.defineProperty(globalThis, name, { value: name === 'window' ? window : (window as unknown as Record<string, unknown>)[name], configurable: true, writable: true });
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(window.document.getElementById('root')!);
  const language = (globals.__baglib_workspace_contexts__ as { ThemeLanguageContext: Context<unknown> }).ThemeLanguageContext;
  try {
    await act(async () => { root.render(createElement(language.Provider, { value: { t: (key: string) => key, lang: 'ar', dir: 'rtl' } }, createElement(PdfReflowModal, { isOpen: true, onClose() {}, currentPage: 1, totalPages: 2, onPageChange() {}, pageText: '', ...props }))); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    const body = window.document.querySelector('[data-reflow-content]')!;
    return { text: body.textContent!.trim(), dir: body.querySelector('p')?.getAttribute('dir') ?? null, notice: !!window.document.querySelector('[data-reflow-unmapped-notice]') };
  } finally {
    await act(async () => { root.unmount(); });
    for (const [name, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globals[name]; }
    delete globals.IS_REACT_ACT_ENVIRONMENT;
  }
}

it('the words the reader has are shown, right to left and without a message', async () => {
  assert.deepEqual(await shown(reflowPageText('باب القياس\nقال المصنف')), { text: 'باب القياس قال المصنف', dir: 'rtl', notice: false });
});

it('before the reader has them they are read from the page itself, never joined from the pieces on the screen', async () => {
  const read: number[] = [];
  const view = await shown({ loadPageText: async number => { read.push(number); return pageContentText(page); } });
  assert.deepEqual([view.text, view.dir, view.notice, read], ['باب القياس', 'rtl', false, [1]]);
  assert.ok(!(await shown({ loadPageText: async () => '' })).text.includes('س'));
});

it('the message that a part cannot be read goes with the text that is shown', async () => {
  assert.equal((await shown(reflowPageText('إخوا\uf2d3م المسلمين'))).notice, true, 'a sign without a letter');
  assert.deepEqual(reflowPageText('باب القياس', { text: 'س ا ي ق', unmapped: true }), { pageText: 'باب القياس', hasUnmappedGlyphs: false });
  assert.deepEqual(reflowPageText(' ', { text: 'checked', unmapped: true }), { pageText: 'checked', hasUnmappedGlyphs: true });
});
