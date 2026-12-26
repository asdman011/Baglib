import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPrintLine, markerCorners, markerFromStroke, parseMarkerPrefs, rethick, strokeIsFree, wordInkOf, DEFAULT_MARKER, type GreyStrip } from '../../src/shared/line-marker';
import { thickRects, wordInk, markKind, parseShapeMark, shapeLocation } from '../../src/shared/pdf-markup';
import { collectAdditions, type MarkRow } from '../../src/shared/material-save';

/** A made page, 1000 × 1500: lines of "print" 24 high every 40 rows, falling by `tilt` per pixel. */
function page(tilt: number, { paper = 235, ink = 40, from = 0, to = 1500, print = true } = {}): GreyStrip {
  const width = 1000, data = new Uint8Array(width * (to - from)).fill(paper);
  for (let y = from; y < to; y++) for (let x = 100; x < 900; x++) {
    const inLine = (y - tilt * (x - 500)) % 40;
    if (print && inLine >= 8 && inLine < 32 && (x * 7 + Math.floor(y / 3) * 5) % 11 < 4) data[(y - from) * width + x] = ink;
  }
  return { data, width, height: to - from, top: from, pageHeight: 1500 };
}
const screen = { number: 3, width: 700, height: 1050 };
const fitted = DEFAULT_MARKER;

test('KEY-822: a stroke is fitted to the line of print it touches, also on a tilted scan and from either side', () => {
  for (const tilt of [0, .01, -.014]) {
    const strip = page(tilt, { from: 600, to: 900 });
    for (const [a, b] of [[20, 80], [80, 20]]) {
      // The hand begins 6 rows off the middle of the line that is at row 740 in the middle of the page, and wavers.
      const middle = 740 + tilt * (a / 100 * 1000 - 500);
      const mark = markerFromStroke(screen, { x: a, y: (middle + 6) / 15 }, { x: b, y: (middle + 25) / 15 }, 'rose', fitted, false, strip)!;
      assert.ok(mark.from!.x < mark.to!.x);
      for (const end of [mark.from!, mark.to!]) assert.ok(Math.abs(end.y * 15 - (740 + tilt * (end.x * 10 - 500))) < 3, `tilt ${tilt} from ${a}: ${JSON.stringify(end)}`);
      assert.ok(mark.thickness! * 10 > 22 && mark.thickness! * 10 < 38, String(mark.thickness));
    }
  }
});

test('KEY-822: where no line of print is found the stroke is a level band of the chosen thickness', () => {
  const start = { x: 20, y: 49.3 }, end = { x: 70, y: 52 };
  const solid: GreyStrip = { ...page(0), data: new Uint8Array(1000 * 1500).fill(30) };
  const drawing = page(0); for (let y = 0; y < 1500; y++) for (let x = 100; x < 900; x += 4) drawing.data[y * 1000 + x] = 20;
  for (const strip of [null, page(0, { print: false }), solid, drawing]) {
    const mark = markerFromStroke(screen, start, end, 'amber', fitted, false, strip)!;
    assert.deepEqual([mark.from!.y, mark.to!.y, mark.thickness], [49.3, 49.3, 3.71]);
  }
  // Fitting switched off, and any angle with Shift.
  assert.equal(markerFromStroke(screen, start, end, 'amber', { ...fitted, size: 14, fit: false }, false, page(0))!.thickness, 2);
  assert.deepEqual(markerFromStroke(screen, start, end, 'amber', fitted, true, page(0))!.to, end);
  assert.equal(markerFromStroke(screen, start, { x: 20.5, y: 60 }, 'amber', fitted, false, page(0)), null, 'too short to be meant');
  assert.equal(findPrintLine(page(0), 5, 5, 5000), null);
});

test('KEY-822: a drawn line is kept, listed as its own kind, and (KEY-827) goes into the PDF with its corners', () => {
  const mark = markerFromStroke(screen, { x: 20, y: 30 }, { x: 60, y: 45 }, 'sky', { ...fitted, size: 20, fit: false }, true, null)!;
  const location = shapeLocation(mark);
  assert.deepEqual(parseShapeMark(location), mark);
  assert.equal(markKind({ type: 'note', location }), 'marker');
  assert.equal(parseShapeMark(location.replace(/"thickness":[\d.]+/u, '"thickness":0')), null);
  const corners = markerCorners({ from: mark.from!, to: mark.to!, thickness: mark.thickness!, ratio: mark.ratio! });
  const side = Math.hypot(corners[0].x - corners[3].x, (corners[0].y - corners[3].y) * 1.5);
  assert.ok(Math.abs(side - mark.thickness!) < .01, 'as thick at an angle as when level');
  const row: MarkRow = { id: 'a', type: 'note', location, createdAt: null, updatedAt: null, color: null, quote: null, note: 'words', question: null, label: null };
  const [item] = collectAdditions([row], []).items;
  assert.deepEqual([item.kind, item.text, item.opacity, item.corners], ['marker', 'words', 1, corners]);
  assert.equal(collectAdditions([{ ...row, location: shapeLocation({ ...mark, opacity: .3 }) }], []).items[0].opacity, .3);
  const thicker = rethick(mark, 6)!;
  assert.ok(thicker.thickness === 6 && thicker.box.height > mark.box.height && thicker.box.y < mark.box.y);
});

test('KEY-827: strength and thickness of a highlight on words', () => {
  assert.deepEqual(wordInk('12'), {});
  assert.deepEqual(wordInk('{"page":1,"rects":[],"opacity":0.7,"thickness":60}'), { opacity: .7, thickness: 60 });
  assert.deepEqual(wordInk('{"opacity":7,"thickness":"60"}'), { opacity: undefined, thickness: undefined });
  const rects = [{ x: 1, y: 10, width: 5, height: 2 }];
  assert.equal(thickRects(rects), rects);
  assert.deepEqual(thickRects(rects, 50), [{ x: 1, y: 10.5, width: 5, height: 1 }]);
});

test('KEY-822: the thickness is read back within its limits', () => {
  assert.deepEqual(parseMarkerPrefs(null), DEFAULT_MARKER);
  assert.deepEqual(parseMarkerPrefs('{"size":300,"fit":false,"opacity":7,"wordThickness":60}'), { ...DEFAULT_MARKER, size: 44, fit: false, wordThickness: 60 });
  assert.deepEqual(parseMarkerPrefs('nonsense'), DEFAULT_MARKER);
});

test('KEY-830: a stroke that clearly leaves the level becomes a free line, as tall as the print; a wavering hand does not', () => {
  const at = (degrees: number, length: number) => ({ x: 20 + Math.cos(degrees * Math.PI / 180) * length / 7, y: 40 + Math.sin(degrees * Math.PI / 180) * length / 10.5 });
  const from = { x: 20, y: 40 };
  assert.deepEqual([5, 13, 16, 45, 90, 170, 140].map(degrees => strokeIsFree(screen, from, at(degrees, 200))), [false, false, true, true, true, false, true]);
  assert.equal(strokeIsFree(screen, from, at(80, 12)), false, 'the first pixels say nothing');
  assert.deepEqual([13, 9].map(degrees => strokeIsFree(screen, from, at(degrees, 200), true)), [true, false], 'it does not flicker at the edge');
  const line = markerFromStroke(screen, from, at(30, 300), 'rose', fitted, true, page(0))!;
  assert.ok(Math.abs(line.to!.y - at(30, 300).y) < .01 && line.thickness! * 10 > 22 && line.thickness! * 10 < 38, JSON.stringify(line));
});

test('KEY-830: a new highlight keeps the chosen opacity and thickness, and nothing when they are the usual ones', () => {
  assert.deepEqual(wordInkOf(DEFAULT_MARKER), {});
  assert.deepEqual(wordInkOf({ ...DEFAULT_MARKER, wordOpacity: .7, wordThickness: 60 }), { opacity: .7, thickness: 60 });
  const drawn = (opacity: number) => markerFromStroke(screen, { x: 20, y: 30 }, { x: 60, y: 30 }, 'sky', { ...DEFAULT_MARKER, opacity }, false, null)!;
  assert.equal('opacity' in drawn(1), false);
  assert.equal(parseShapeMark(shapeLocation(drawn(.4)))!.opacity, .4);
});
