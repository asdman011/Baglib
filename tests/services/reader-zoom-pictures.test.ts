import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PAGE_PIXELS, MAX_ZOOM, detailRegion, fitScale, pageRasterScale, regionCovers, zoomNotch, zoomStep } from '../../src/renderer/libs/reader/pdf-zoom';
import { pageRasterScale as raster } from '../../src/renderer/libs/reader/pdf-zoom';
import { pagePictures, pictureAt, type PictureOps } from '../../src/shared/reader-picture';
import { pictureEditRequest } from '../../src/main/services/pdf-editor/stirling';

const ops: PictureOps = { save: 1, restore: 2, transform: 3, paintFormXObjectBegin: 4, paintFormXObjectEnd: 5, paintImageXObject: 6, paintInlineImageXObject: 7, paintImageXObjectRepeat: 8, paintImageMaskXObject: 9 };
const viewport = { width: 400, height: 600, transform: [1, 0, 0, -1, 0, 600] };

test('KEY-508: pictures are found where they are drawn, inside forms too', () => {
  const fn = [1, 3, 6, 2, 1, 3, 4, 3, 7, 5, 2, 1, 3, 9, 2, 1, 3, 8, 2];
  const args = [null, [100, 0, 0, 50, 20, 500], ['img_1', 800, 400], null, null, [1, 0, 0, 1, 100, 200], [[2, 0, 0, 2, 0, 0], null], [50, 0, 0, 30, 10, 10], [{ width: 5, height: 3 }], null, null, null, [5, 0, 0, 5, 0, 0], [{ width: 9, height: 9 }], null, null, [1, 0, 0, 1, 0, 0], ['img_2', 40, 40, [10, 10, 200, 10]], null];
  const { pictures, sources } = pagePictures(fn, args, ops, viewport);
  const round = pictures.map(p => [p.x * 4, p.y * 6, p.width * 4, p.height * 6].map(Math.round));
  assert.deepEqual(round, [[20, 50, 100, 50], [120, 320, 100, 60], [10, 550, 40, 40], [200, 550, 40, 40]]);
  assert.deepEqual([pictures[0].pixelWidth, pictures[0].pixelHeight], [800, 400]);
  assert.deepEqual(sources.map(source => source.kind), ['object', 'inline', 'object', 'object'], 'a small mask is text');
  assert.equal(pictureAt(pictures, 10, 10)?.index, 0);
  assert.equal(pictureAt(pictures, 99, 1), null);
  assert.equal(pictureAt([{ ...pictures[0], index: 0, x: 0, y: 0, width: 100, height: 100 }, { ...pictures[0], index: 1 }], 10, 10)?.index, 1, 'the one lying on another');
});

test('KEY-508: zoom goes from a tenth of the page to a word, evenly, and back', () => {
  assert.equal(zoomStep(100, 1), 110); assert.equal(zoomStep(100, -1), 90); assert.equal(zoomStep(137, 1), 150); assert.equal(zoomStep(6400, 1), MAX_ZOOM); assert.equal(zoomStep(10, -1), 10);
  let zoom = 100, notches = 0;
  while (zoom < MAX_ZOOM) { const next = zoomNotch(zoom, 1); assert.ok(next > zoom); zoom = next; notches++; }
  assert.ok(notches < 35, String(notches));
  while (zoom > 10) { const next = zoomNotch(zoom, -1); assert.ok(next < zoom); zoom = next; }
  assert.equal(zoomNotch(11, -1, 10), 10);
});

test('KEY-508: a page is fitted to its own size, and never drawn larger than memory allows', () => {
  const view = { width: 1032, height: 832 };
  assert.equal(fitScale({ viewMode: 'single', fit: 'page', zoom: 1, page: { width: 500, height: 800 }, view }), 1);
  assert.equal(fitScale({ viewMode: 'single', fit: 'width', zoom: 1, page: { width: 500, height: 800 }, view }), 2);
  assert.equal(fitScale({ viewMode: 'single', fit: 'page', zoom: 2, page: { width: 1000, height: 400 }, view }), 2, 'a wide page');
  const deep = pageRasterScale(595, 842, 60, 2);
  assert.ok(595 * 842 * (deep * 2) ** 2 <= MAX_PAGE_PIXELS * 1.001);
  assert.equal(raster(595, 842, 1, 1), 1);
  const page = { width: 36_000, height: 50_000 };
  const seen = { x: 10_000, y: 20_000, width: 1400, height: 700 };
  const region = detailRegion(seen, page, 1)!;
  assert.ok(regionCovers(region, seen, page) && region.width * region.height <= 24_000_000);
  assert.equal(regionCovers(region, { ...seen, x: 13_000 }, page), false);
  assert.equal(detailRegion({ x: -5000, y: 0, width: 1400, height: 700 }, page, 1), null, 'not in view');
  assert.ok(detailRegion({ x: -100, y: -100, width: 8000, height: 8000 }, page, 2)!.width * 2 <= 4900);
});

test('KEY-508: what is asked of the picture helper is checked', () => {
  const rect = [1, 2, 30, 40];
  assert.deepEqual(pictureEditRequest({ page: 2, rect, action: 'delete' }, {}), { page: 2, rect, action: 'delete' });
  assert.deepEqual(pictureEditRequest({ page: 2, rect, action: 'replace', image: 'a' }, { a: 'C:/x.png' }), { page: 2, rect, action: 'replace', image: 'C:/x.png' });
  assert.deepEqual(pictureEditRequest({ page: 2, rect, action: 'link', target: 3 }, {}), { page: 2, rect, action: 'link', target: 3 });
  for (const bad of [{ page: 0, rect, action: 'delete' }, { page: 1, rect: [1, 2, 1, 4], action: 'delete' }, { page: 1, rect, action: 'burn' }, { page: 1, rect, action: 'replace', image: 'C:/x.png' }, { page: 1, rect, action: 'link', url: 'javascript:alert(1)' }]) assert.throws(() => pictureEditRequest(bad, {}), /invalid-request/u);
});
