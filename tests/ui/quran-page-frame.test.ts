import test from 'node:test';
import assert from 'node:assert/strict';
import { closerPage, DRAWN_PAGE_RATIO, pageRatio } from '../../src/renderer/components/quran/quran-page-frame';

const drawn = '<svg viewBox="0 0 382.68 547.09"><g id="md-page"><g id="md-page-outer"><g id="md-non-quranic-header-surah-name"><path d="M1 1"/></g><g id="md-non-quranic-page-number"/><g id="md-non-quranic-header-juz-name"/></g><g id="md-page-inner"><g id="md-line-01"><path d="M2 2"/></g></g></g></svg>';
const boxOf = (svg: string) => /viewBox="([^"]+)"/.exec(svg)![1].split(' ').map(Number);

test('KEY-970: the names and the number come closer, the text itself is not touched', () => {
  const close = closerPage(drawn, 3);
  assert.match(close, /<g transform="translate\(-17 31\)" id="md-non-quranic-header-juz-name"/);
  assert.match(close, /<g transform="translate\(18 31\)" id="md-non-quranic-header-surah-name"/);
  assert.match(close, /<g transform="translate\(0 -28\)" id="md-non-quranic-page-number"/);
  assert.ok(close.includes('<g id="md-page-inner"><g id="md-line-01"><path d="M2 2"/></g></g>'));
});

test('KEY-970: no measured line of a right-hand, left-hand or first page is cut off', () => {
  // The furthest edges of the text over the measured pages: left, top, right, bottom.
  for (const [page, edges] of [[1, [99, 104, 284, 445]], [3, [42, 68, 292, 479]], [4, [91, 71, 339, 479]]] as const) {
    const [x, y, width, height] = boxOf(closerPage(drawn, page));
    assert.ok(x < edges[0] && y < edges[1] && x + width > edges[2] && y + height > edges[3], `page ${page}`);
    assert.ok(Math.abs(height / width - DRAWN_PAGE_RATIO) < .001);
  }
});

test('KEY-970: another drawing stays as it is, and pages set in letters keep their own height', () => {
  const other = '<svg viewBox="0 0 382 547"><g id="md-page-inner"/></svg>';
  assert.equal(closerPage(other, 3), other);
  assert.equal(pageRatio(undefined), DRAWN_PAGE_RATIO);
  assert.notEqual(pageRatio({ glyphLines: [] }), DRAWN_PAGE_RATIO);
});
