// KEY-906: two pages of a comic stand as the book is read, whatever the language of BagLib.
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ComicSpread } from '../../src/renderer/components/reader/ComicSpread';

for (const app of ['rtl', 'ltr'] as const) it(`the first page is on the side the reading begins at (BagLib ${app})`, () => {
  const shown = (direction: 'rtl' | 'ltr') => {
    const html = renderToStaticMarkup(createElement('div', { dir: app }, createElement(ComicSpread, { first: { url: 'p2.png', label: '2' }, second: { url: 'p3.png', label: '3' }, direction })));
    // The nearest direction decides how a row is laid out.
    const row = /<div dir="(rtl|ltr)" data-comic-spread/.exec(html)?.[1], pages = [...html.matchAll(/<img src="([^"]+)" alt="(\d)"/g)].map(([, url, label]) => url + label);
    return row === 'rtl' ? pages.reverse() : pages;
  };
  assert.deepEqual(shown('rtl'), ['p3.png3', 'p2.png2']);
  assert.deepEqual(shown('ltr'), ['p2.png2', 'p3.png3']);
});

it('the reader gives the pages in reading order, with the direction of the book', () => {
  const reader = readFileSync('src/renderer/components/reader/FullPageBookReader.tsx', 'utf8').replace(/\s+/g, ' ');
  assert.match(reader, /<ComicSpread first=\{\{ url: comicPageUrl,[^>]*second=\{\{ url: secondComicPageUrl,[^>]*direction=\{readerDirection\}/);
});
