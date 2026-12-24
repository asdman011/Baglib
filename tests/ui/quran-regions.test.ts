import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineNotes, pageLines, regionBoxes, regionPath, ribbonRow, stackTitles, type WordBox } from '../../src/renderer/components/quran/quran-regions';

// Four lines of five words, right to left, with words of uneven height as in the Mushaf.
const words: WordBox[] = Array.from({ length: 20 }, (_, index) => {
  const row = Math.floor(index / 5), column = index % 5, lift = [0, -9, 6, -4, 11][column];
  return { surah: 1, ayah: 1, word: index + 1, right: 500 - column * 100, left: 405 - column * 100, top: row * 60 + 5 + lift, bottom: row * 60 + 55 + lift };
});

test('KEY-814: the lines of a page are found from the words, and meet without a gap or an overlap', () => {
  const lines = pageLines(words);
  assert.deepEqual(lines.map(line => line.words.length), [5, 5, 5, 5]);
  for (let index = 1; index < lines.length; index++) assert.equal(lines[index].top, lines[index - 1].bottom);
  assert.deepEqual(pageLines(words.map((word, index) => ({ ...word, line: Math.floor(index / 5) }))).map(line => line.words.length), [5, 5, 5, 5]);
  assert.deepEqual(pageLines([]), []);
});

test('KEY-814: a selection over several lines is one block, from edge to edge where it goes on', () => {
  const lines = pageLines(words);
  const boxes = regionBoxes(lines, word => word.word >= 3 && word.word <= 17);
  assert.equal(boxes.length, 4);
  assert.deepEqual([boxes[0].right, boxes[0].left], [300, 5]);
  assert.deepEqual([boxes[1].right, boxes[1].left], [500, 5]);
  assert.deepEqual([boxes[3].right, boxes[3].left], [500, 305]);
  assert.equal(regionPath(boxes).match(/M/gu)?.length, 1);
  // The end of one line and the start of the next do not touch: two pieces, still no darker patch.
  assert.equal(regionPath(regionBoxes(lines, word => word.word === 5 || word.word === 11)).match(/M/gu)?.length, 2);
  assert.equal(regionPath([]), '');
});

test('KEY-815: titles of themes that begin on the same line, or close together, never cover each other', () => {
  const apart = (tops: number[], heights: number[]) => tops.every((top, index) => !index || top >= tops[index - 1] + heights[index - 1]);
  // The user's page: two themes on neighbouring lines and a third one below.
  assert.deepEqual(stackTitles([{ top: 10, height: 40 }, { top: 10, height: 20 }, { top: 90, height: 40 }], 600), [10, 56, 90]);
  assert.deepEqual(stackTitles([{ top: 10, height: 20 }, { top: 200, height: 20 }], 600), [10, 200]);
  const late = [{ top: 560, height: 60 }, { top: 570, height: 60 }, { top: 590, height: 60 }];
  const tops = stackTitles(late, 600);
  assert.ok(apart(tops, late.map(item => item.height)) && tops.at(-1)! + 60 <= 600, tops.join());
  const many = Array.from({ length: 20 }, () => ({ top: 300, height: 60 }));
  assert.ok(apart(stackTitles(many, 600), many.map(item => item.height)));
});

test('KEY-817: a pause sign high over a word stays on its own line, so a saved or marked ayah does not begin in the line above', () => {
  // Page 56: the end of 3:46 on the first line, 3:47 on the second, and the small sign over its tenth word.
  const line = (ayah: number, from: number, top: number, count: number): WordBox[] => Array.from({ length: count }, (_, index) => ({ surah: 3, ayah, word: from + index, right: 440 - index * 50, left: 392 - index * 50, top, bottom: top + 34 }));
  const page = [...line(46, 1, 94, 6), ...line(47, 5, 128, 6), { surah: 3, ayah: 47, word: 11, right: 201, left: 185, top: 121, bottom: 141 }, ...line(47, 12, 160, 6)];
  for (const known of [false, true]) {
    const lines = pageLines(known ? page.map(word => ({ ...word, line: word.ayah === 46 ? 1 : word.word < 12 ? 2 : 3 })) : page);
    assert.deepEqual(lines.map(item => item.words.length), [6, 7, 6]);
    assert.deepEqual(regionBoxes(lines, word => word.ayah === 47).map(box => box.line), [1, 2]);
  }
});

test('KEY-817: what is marked takes in the whole of its letters, and tints that meet keep to their lines', () => {
  const lines = pageLines(words), ink = (from: number, to: number) => words.slice(from - 1, to);
  for (const [from, to] of [[1, 5], [6, 8], [7, 14]]) {
    const boxes = regionBoxes(lines, word => word.word >= from && word.word <= to), hit = ink(from, to);
    const first = hit.filter(word => Math.floor((word.word - 1) / 5) === boxes[0].line), last = hit.filter(word => Math.floor((word.word - 1) / 5) === boxes.at(-1)!.line);
    assert.ok(boxes[0].top <= Math.min(...first.map(word => word.top)) && boxes.at(-1)!.bottom >= Math.max(...last.map(word => word.bottom)), `${from}-${to}`);
  }
  const quiet = regionBoxes(lines, word => word.word <= 5, false);
  assert.deepEqual([quiet[0].top, quiet[0].bottom], [lines[0].top, lines[0].bottom]);
});

test('KEY-817: notes that begin on one line share a mark, and ribbons keep clear of the name and the text', () => {
  const lines = pageLines(words.map((word, index) => ({ ...word, ayah: index < 7 ? 1 : 2, word: index < 7 ? index + 1 : index - 6 })));
  const rows = lineNotes(lines, [{ surah: 1, from: 1 }, { surah: 1, from: 1, word: 3 }, { surah: 1, from: 2 }, { surah: 1, from: 9 }, { surah: 2, from: 1 }]);
  assert.deepEqual(rows.map(row => [row.line, row.notes.length]), [[0, 2], [1, 1]]);
  const frame = { width: 493, nameRight: 459, nameTop: 18, firstTop: 90 };
  for (const count of [1, 2, 5]) {
    const row = ribbonRow(count, frame)!, left = frame.width - row.right - row.shown * row.width - (row.shown - 1) * row.gap;
    assert.ok(left >= frame.nameRight && row.top + row.length < frame.firstTop, JSON.stringify(row));
    assert.equal(row.gathered, count > row.shown);
  }
  const narrow = ribbonRow(3, { width: 180, nameRight: 170, nameTop: 7, firstTop: 33 })!;
  assert.deepEqual([narrow.shown, narrow.gathered], [1, true]);
  assert.ok(narrow.top + narrow.length <= 7);
  assert.equal(ribbonRow(0, frame), null);
});
