// KEY-888: in the two-page view the first page stands on the side the reading begins at.
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReflowableSpread } from '../../src/renderer/components/reader/ReflowableSpread';

/** What a grid of two columns shows, from left to right: its first child is on the right when the text runs from the right. */
function leftToRight(dir: 'rtl' | 'ltr') {
  const html = renderToStaticMarkup(createElement('div', { dir }, createElement(ReflowableSpread, { first: { pageNumber: 2, html: 'صفحة ٢' }, second: { pageNumber: 3, html: 'صفحة ٣' }, lineHeight: 1.8 })));
  const pages = [...html.matchAll(/<div data-study-epub-page="(\d+)" class="([^"]*)"[^>]*>([^<]*)</g)].map(([, number, name, text]) => ({ number, text, line: name.includes('md:border-s') }));
  return dir === 'rtl' ? pages.reverse() : pages;
}

it('the first page is on the right in Arabic and on the left in English', () => {
  assert.deepEqual(leftToRight('rtl').map(page => page.number), ['3', '2']);
  assert.deepEqual(leftToRight('ltr').map(page => page.number), ['2', '3']);
});

it('each page keeps its own text and number, and the line stands between the two', () => {
  for (const dir of ['rtl', 'ltr'] as const) {
    const pages = leftToRight(dir);
    assert.deepEqual(new Set(pages.map(page => `${page.number} ${page.text}`)), new Set(['2 صفحة ٢', '3 صفحة ٣']));
    // The line is on the side where the second page begins, which is the inner one in both directions.
    assert.deepEqual(pages.filter(page => page.line).map(page => page.number), ['3']);
  }
});

it('the reader gives the two pages in reading order, inside text that has the direction of the book', () => {
  const reader = readFileSync(path.resolve('src/renderer/components/reader/FullPageBookReader.tsx'), 'utf8');
  assert.match(reader, /<ReflowableSpread first=\{activeFormattedPage\} second=\{secondFormattedPage\}/);
  assert.match(reader, /data-reader-text\s+dir=\{readerDirection\}/);
});
