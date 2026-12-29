import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagesToRead, readPages } from '../../src/renderer/components/reader/OcrBookRun';
import type { OcrPageResult } from '../../src/shared/types/ocr';

const page = (pageNumber: number, engine = 'waraqa', text = 'نص'): OcrPageResult => ({ pageNumber, text, lines: [], words: [], width: 1, height: 1, engine: engine as OcrPageResult['engine'], durationMs: 1 });

test('a whole book means every page, and a second run goes on where the first stopped', () => {
  assert.equal(pagesToRead(600, new Map(), 'waraqa').length, 600);
  const read = new Map([[1, page(1)], [2, page(2)], [3, page(3, 'tesseract')]]);
  assert.deepEqual(pagesToRead(4, read, 'waraqa'), [3, 4]);
  assert.deepEqual(pagesToRead(2, read, 'waraqa'), [1, 2]);
});

test('stopping keeps every page read before it, and the time left follows the pages read', async () => {
  const kept: number[] = [], left: Array<number | null> = [];
  let clock = 0, stop = false;
  const result = await readPages([1, 2, 3, 4, 5, 6], async number => { clock += 1000; if (number === 4) stop = true; return page(number); },
    async row => { kept.push(row.pageNumber); }, { stopped: () => stop, progress: (_index, _words, ms) => left.push(ms), now: () => clock });
  assert.deepEqual(kept, [1, 2, 3, 4]);
  assert.deepEqual([result.read, result.failed], [4, false]);
  assert.deepEqual(left, [null, null, 4000, 3000]);
});

test('a page that fails is passed over; three failures at the start end the run', async () => {
  const run = (bad: (page: number) => boolean) => readPages([1, 2, 3, 4, 5], async number => { if (bad(number)) throw new Error('x'); return page(number); }, async () => undefined, { stopped: () => false, progress: () => undefined });
  assert.deepEqual(await run(number => number === 2), { read: 4, words: 0, failed: false });
  assert.deepEqual(await run(() => true), { read: 0, words: 0, failed: true });
  // With no engine there, an empty answer comes back; that is not a page that was read.
  const none = await readPages([1, 2, 3, 4], async number => ({ ...page(number), engine: 'fallback_ocr' as never }), async () => undefined, { stopped: () => false, progress: () => undefined });
  assert.deepEqual(none, { read: 0, words: 0, failed: true });
});
