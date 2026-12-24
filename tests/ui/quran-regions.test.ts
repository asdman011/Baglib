import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageLines, regionBoxes, regionPath, type WordBox } from '../../src/renderer/components/quran/quran-regions';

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
