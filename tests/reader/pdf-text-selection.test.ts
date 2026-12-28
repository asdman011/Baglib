import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caretBeside, edgeBeside, mergeNormalizedRects, selectBeside, selectionBlocks } from '../../src/renderer/libs/reader/pdf-text-selection';

// KEY-335: a multi-line PDF selection reads as one connected shape, one block per line.
test('word boxes on one line become one block, even with small gaps between spans', () => {
  const line = [{ x: 10, y: 20, width: 5, height: 2 }, { x: 16.5, y: 20.1, width: 6, height: 1.9 }, { x: 25, y: 19.9, width: 8, height: 2.1 }];
  const merged = mergeNormalizedRects(line);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].x, 10);
  assert.ok(Math.abs(merged[0].x + merged[0].width - 33) < 1e-9);
});

test('consecutive lines touch: the leading between them is closed', () => {
  const merged = mergeNormalizedRects([
    { x: 10, y: 20, width: 70, height: 2 },
    { x: 10, y: 23, width: 70, height: 2 },
    { x: 10, y: 26, width: 40, height: 2 },
  ]);
  assert.equal(merged.length, 3, 'one block per line');
  assert.equal(merged[0].y + merged[0].height, merged[1].y, 'first line reaches the second');
  assert.equal(merged[1].y + merged[1].height, merged[2].y, 'second line reaches the third');
  assert.equal(merged[2].height, 2, 'the last line keeps its own height');
});

test('overlapping lines are trimmed so they meet edge to edge, never doubling the colour', () => {
  const merged = mergeNormalizedRects([
    { x: 10, y: 20, width: 70, height: 3 },
    { x: 10, y: 22.4, width: 70, height: 3 },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].y + merged[0].height, merged[1].y);
});

test('a far gap (another column) and a paragraph break stay separate', () => {
  const columns = mergeNormalizedRects([{ x: 5, y: 10, width: 35, height: 2 }, { x: 55, y: 10, width: 35, height: 2 }]);
  assert.equal(columns.length, 2);
  const paragraphs = mergeNormalizedRects([{ x: 10, y: 10, width: 70, height: 2 }, { x: 10, y: 20, width: 70, height: 2 }]);
  assert.equal(paragraphs[0].height, 2, 'a gap bigger than a line is not bridged');
});

test('Arabic right-aligned lines with ragged starts still join per line', () => {
  // Spans of an RTL line arrive in visual order with uneven heights.
  const merged = mergeNormalizedRects([
    { x: 60, y: 30, width: 30, height: 2.2 }, { x: 40, y: 30.2, width: 19, height: 1.8 },
    { x: 50, y: 33, width: 40, height: 2 },
  ]);
  assert.equal(merged.length, 2);
  assert.deepEqual([merged[0].x, Math.round((merged[0].x + merged[0].width) * 100) / 100], [40, 90]);
});

test('client rects become page percentages and boundary leaks are dropped', () => {
  const page = { left: 100, top: 50, width: 600, height: 800 };
  const blocks = selectionBlocks([
    { left: 160, top: 210, width: 120, height: 16 },
    { left: 290, top: 211, width: 100, height: 15 },
    { left: 100, top: 300, width: 600, height: 800 }, // the whole page: a leak
    { left: 400, top: 400, width: 1, height: 16 }, // a zero-width caret
  ], page);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].x, 10);
  assert.equal(blocks[0].y, 20);
});

// KEY-804: a drag that begins beside a line must know which letter it meant.
/** A page of runs whose letters are 10 wide; `rtl` runs begin at their right edge. */
function pageOf(runs: { text: string; left: number; top: number; rtl?: boolean }[]) {
  const spans = runs.map(({ text, left, top, rtl }) => {
    const width = text.trimEnd().length * 10, rect = (x: number, w: number) => ({ left: x, right: x + w, top, bottom: top + 20, width: w, height: 20 });
    const node = { nodeType: 3, data: text, textContent: text, ownerDocument: { createRange: () => {
      let at = 0;
      return { setStart: (_: unknown, index: number) => { at = index; }, setEnd: () => {}, getBoundingClientRect: () => rect(rtl ? left + width - (at + 1) * 10 : left + at * 10, 10) };
    } } };
    return { firstChild: node, textContent: text, childElementCount: 0, getBoundingClientRect: () => rect(left, width) };
  });
  return { querySelectorAll: () => spans } as unknown as HTMLElement;
}
test('KEY-907: a drag that begins at the very edge of a line begins with its first letter', () => {
  const layer = pageOf([{ text: 'العلم', left: 200, top: 50, rtl: true }, { text: 'صيد', left: 170, top: 50, rtl: true }]);
  // Four pixels inside the line, on either side; the runs touch each other, so between them there is no edge.
  assert.deepEqual([edgeBeside(layer, 246, 60)?.x, edgeBeside(layer, 174, 60)?.x], [251, 169]);
  for (const x of [225, 201, 300]) assert.equal(edgeBeside(layer, x, 60), null);
});
const at = (layer: HTMLElement, x: number, y: number) => { const found = caretBeside(layer, x, y); return found && [found.node.data, found.offset]; };

test('a point beside an English line is its first or last letter', () => {
  const layer = pageOf([{ text: 'Try ', left: 100, top: 50 }, { text: 'this', left: 140, top: 50 }, { text: 'below', left: 100, top: 90 }]);
  assert.deepEqual(at(layer, 20, 60), ['Try ', 0]);
  assert.deepEqual(at(layer, 400, 60), ['this', 4]);
  assert.deepEqual(at(layer, 121, 60), ['Try ', 2]);
  assert.deepEqual(at(layer, 20, 98), ['below', 0]);
});

test('a point beside an Arabic line is the letter on that side', () => {
  const layer = pageOf([{ text: 'العلم', left: 200, top: 50, rtl: true }, { text: 'صيد', left: 160, top: 50, rtl: true }]);
  assert.deepEqual(at(layer, 400, 60), ['العلم', 0]);
  assert.deepEqual(at(layer, 20, 60), ['صيد', 3]);
});

test('KEY-907: a run of one Arabic letter begins at its right edge, one Latin letter at its left', () => {
  const layer = pageOf([{ text: 'ﺍ', left: 200, top: 50, rtl: true }, { text: 'I', left: 200, top: 90 }]);
  assert.deepEqual([at(layer, 400, 60), at(layer, 20, 60)], [['ﺍ', 0], ['ﺍ', 1]]);
  assert.deepEqual([at(layer, 400, 100), at(layer, 20, 100)], [['I', 1], ['I', 0]]);
});

test('a point far from every line belongs to none', () => {
  assert.equal(at(pageOf([{ text: 'Try', left: 100, top: 50 }]), 100, 300), null);
  assert.equal(at(pageOf([]), 100, 60), null);
});

// KEY-907: a drag that ends beside a line ends at the letter on that side.
function choice(anchorNode: unknown, anchorOffset: number, focusNode: unknown, focusOffset: number) {
  const selection = { anchorNode, anchorOffset, focusNode, focusOffset, calls: 0, setBaseAndExtent(a: unknown, b: number, c: unknown, d: number) { Object.assign(selection, { anchorNode: a, anchorOffset: b, focusNode: c, focusOffset: d }); selection.calls++; } };
  return selection;
}
const nodeOf = (layer: HTMLElement, at: number) => layer.querySelectorAll('span')[at].firstChild;
const ends = (selection: ReturnType<typeof choice>) => [(selection.anchorNode as Text).data, selection.anchorOffset, (selection.focusNode as Text).data, selection.focusOffset];

test('a drag from an Arabic word past either end of its line, or of the next one, ends there', () => {
  const layer = pageOf([{ text: 'العلم', left: 200, top: 50, rtl: true }, { text: 'صيد', left: 160, top: 50, rtl: true }, { text: 'والكتابة', left: 170, top: 90, rtl: true }]);
  // Wherever the browser had put the end: at the last word touched, or at the start of the page.
  const selection = choice(nodeOf(layer, 0), 2, nodeOf(layer, 0), 0), select = (x: number, y: number) => { selectBeside(selection as unknown as Selection, null, { layer, x, y }); return ends(selection); };
  assert.deepEqual(select(20, 60), ['العلم', 2, 'صيد', 3]);
  assert.deepEqual(select(400, 60), ['العلم', 2, 'العلم', 0]);
  assert.deepEqual(select(20, 100), ['العلم', 2, 'والكتابة', 8]);
  selection.calls = 0;
  select(20, 100);
  assert.equal(selection.calls, 0, 'the same ends are not set again');
  select(20, 400);
  assert.equal(selection.calls, 0, 'far from every line the browser decides');
});

test('a drag that began beside a line begins at its nearest letter; one on the words is left alone', () => {
  const layer = pageOf([{ text: 'Try ', left: 100, top: 50 }, { text: 'this', left: 140, top: 50 }]);
  const selection = choice(nodeOf(layer, 1), 4, nodeOf(layer, 1), 2);
  selectBeside(selection as unknown as Selection, null, null);
  assert.equal(selection.calls, 0);
  selectBeside(selection as unknown as Selection, { layer, x: 20, y: 60 }, null);
  assert.deepEqual(ends(selection), ['Try ', 0, 'this', 2]);
});
