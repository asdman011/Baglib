import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { CANVAS_PAGE_PADDING, canvasPage, canvasPictureIds, freeFileName } from '../../src/main/services/note-canvas-pdf';

test('KEY-736: a canvas page is the drawing plus a margin, drawn sharp, and never larger than a PDF page may be', () => {
  const small = canvasPage({ x: 0, y: -150, w: 1320, h: 770 });
  assert.deepEqual(small, { width: 1320 + 2 * CANVAS_PAGE_PADDING, height: 770 + 2 * CANVAS_PAGE_PADDING, zoom: 1, scale: 3 });
  const huge = canvasPage({ x: 0, y: 0, w: 40_000, h: 10_000 });
  assert.ok(huge.width <= 14_000 && huge.zoom < 1, 'a very wide canvas is shown smaller');
  assert.equal(huge.scale, 1, 'a very large canvas is drawn at screen resolution, not more');
  const medium = canvasPage({ x: 0, y: 0, w: 5000, h: 3000 });
  assert.ok(medium.scale > 1 && medium.scale < 3 && medium.width * medium.height * medium.scale ** 2 <= 48_000_000, 'the drawing surface stays within memory');
});

test('KEY-736: the pictures a canvas shows come from the canvas and from the note text', () => {
  const snapshot = JSON.stringify({ blocks: { children: [{ flavour: 'affine:image', props: { sourceId: 'abc_123=' } }, { props: { sourceId: '../x' } }] } });
  assert.deepEqual(canvasPictureIds(snapshot, 'text ![a](baglib-image:pic-2) and ![b](baglib-image:abc_123=)'), ['abc_123=', 'pic-2']);
});

test('KEY-736: a canvas PDF never overwrites a file', () => {
  const taken = new Set([path.join('out', 'note.pdf'), path.join('out', 'note (2).pdf')]);
  assert.equal(freeFileName(path.join('out', 'note.pdf'), file => taken.has(file)), path.join('out', 'note (3).pdf'));
  assert.equal(freeFileName(path.join('out', 'other.pdf'), file => taken.has(file)), path.join('out', 'other.pdf'));
});
