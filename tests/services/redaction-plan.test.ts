import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countFoundPlaces, displayRectToPageRect, engineRedactionBoxes, planRedaction, redactedPhrases, type RedactionRect } from '../../src/shared/redaction-plan';

const rect = (values: RedactionRect) => values.map(value => Math.round(value * 1000) / 1000);

test('boxes group by page and remap to the temporary document in page order', () => {
  const plan = planRedaction([{ page: 9, rect: [1, 1, 2, 2] }, { page: 3, rect: [1, 1, 2, 2] }, { page: 9, rect: [3, 3, 4, 4] }]);
  assert.deepEqual(plan.pages, [3, 9]);
  assert.deepEqual(plan.boxes.map(box => [box.sourcePage, box.temporaryPage]), [[9, 2], [3, 1], [9, 2]]);
});

test('first page, last page and every page keep their own positions', () => {
  assert.deepEqual(planRedaction([{ page: 1, rect: [1, 1, 2, 2] }]).boxes[0].temporaryPage, 1);
  assert.deepEqual(planRedaction([{ page: 155, rect: [1, 1, 2, 2] }]).boxes[0].temporaryPage, 1);
  const all = planRedaction([1, 2, 3].map(page => ({ page, rect: [1, 1, 2, 2] })));
  assert.deepEqual(all.boxes.map(box => box.temporaryPage), [1, 2, 3]);
});

test('malformed boxes are refused rather than widened', () => {
  for (const region of [{ page: 0, rect: [1, 1, 2, 2] }, { page: 1.5, rect: [1, 1, 2, 2] }, { page: 1, rect: [2, 2, 1, 1] }, { page: 1, rect: [1, 1, 2] }, { page: 1, rect: [1, 1, Number.NaN, 2] }]) {
    assert.throws(() => planRedaction([region]), /invalid-request/u);
  }
});

// A 100 by 200 stored page. Corners of the box follow the page as it turns clockwise.
const page = { page: 1, width: 100, height: 200 };

test('upright boxes are unchanged', () => {
  assert.deepEqual(rect(displayRectToPageRect([10, 20, 30, 50], { ...page, rotation: 0 })), [10, 20, 30, 50]);
});

test('a box near the displayed top-left of a page turned 90 degrees lands at the stored bottom-left', () => {
  // Displayed 200 wide and 100 tall. The stored left edge is now on top, and the stored bottom on the left.
  assert.deepEqual(rect(displayRectToPageRect([10, 20, 30, 50], { ...page, rotation: 90 })), [20, 170, 50, 190]);
});

test('a page turned 180 degrees mirrors both axes', () => {
  assert.deepEqual(rect(displayRectToPageRect([10, 20, 30, 50], { ...page, rotation: 180 })), [70, 150, 90, 180]);
});

test('a box near the displayed top-left of a page turned 270 degrees lands at the stored top-right', () => {
  assert.deepEqual(rect(displayRectToPageRect([10, 20, 30, 50], { ...page, rotation: 270 })), [50, 10, 80, 30]);
});

test('negative and over-full rotations normalize, and an odd rotation is refused', () => {
  assert.deepEqual(displayRectToPageRect([10, 20, 30, 50], { ...page, rotation: -90 }), displayRectToPageRect([10, 20, 30, 50], { ...page, rotation: 270 }));
  assert.deepEqual(displayRectToPageRect([10, 20, 30, 50], { ...page, rotation: 450 }), displayRectToPageRect([10, 20, 30, 50], { ...page, rotation: 90 }));
  assert.throws(() => displayRectToPageRect([10, 20, 30, 50], { ...page, rotation: 45 }), /invalid-request/u);
});

test('UserUnit pages convert displayed size back to stored points', () => {
  assert.deepEqual(rect(displayRectToPageRect([20, 40, 60, 100], { ...page, rotation: 0, userUnit: 2 })), [10, 20, 30, 50]);
});

test('engine boxes use remapped pages and stay on the page', () => {
  const plan = planRedaction([{ page: 7, rect: [-20, 10, 40, 500] }]);
  assert.deepEqual(engineRedactionBoxes(plan, [{ page: 7, width: 100, height: 200, rotation: 0 }]), [{ x: 0, y: 10, width: 40, height: 190, page: 1, color: '#000000' }]);
});

test('a box wholly off the page is refused', () => {
  assert.throws(() => engineRedactionBoxes(planRedaction([{ page: 1, rect: [150, 10, 170, 20] }]), [{ page: 1, width: 100, height: 200, rotation: 0 }]), /invalid-request/u);
});

test('the words under a box are read per piece, per line and together', () => {
  const block = (text: string, x: number, y: number, direction: 'ltr' | 'rtl' = 'ltr') => ({ text, x, y, width: text.length * 5, height: 10, direction });
  const blocks = [block('Lyric and Sonnet', 60, 100), block('24', 300, 100), block('Death', 60, 130), block('outside', 60, 300)];
  assert.deepEqual(redactedPhrases(blocks, [{ x: 50, y: 95, width: 300, height: 50 }]), ['Lyric and Sonnet', 'Death', 'Lyric and Sonnet 24', 'Lyric and Sonnet 24 Death']);
  // Half a line: only the words whose middle is covered.
  assert.deepEqual(redactedPhrases(blocks, [{ x: 50, y: 95, width: 55, height: 20 }]), ['Lyric and']);
  assert.deepEqual(redactedPhrases([block('\u0645\u0634\u0631\u0648\u0639 \u0627\u0644\u0635\u0642\u0631', 0, 0, 'rtl')], [{ x: 30, y: 0, width: 60, height: 10 }]), ['\u0645\u0634\u0631\u0648\u0639']);
  assert.deepEqual(redactedPhrases(blocks, [{ x: 0, y: 500, width: 10, height: 10 }]), []);
});

test('the workstation redaction tool never starts a redaction without confirmed boxes in the list', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../src/renderer/components/reader/PdfWorkstationTools.tsx', import.meta.url), 'utf8');
  const redactions = [...source.matchAll(/apply\('redact',\s*\{([\s\S]*?)\}\)/gu)];
  assert.equal(redactions.length, 1, 'only the confirmed list can start a redaction');
  assert.match(redactions[0][1], /regions:\s*pendingRedactionMarks\.map/u);
  assert.ok(!source.includes('pdfRedactDirect'));
  assert.match(source, /'stirlingApplyAllRedactions'[\s\S]*?!confirmed\s*\|\|\s*pendingRedactionMarks\.length\s*===\s*0/u);
});

test('validatePdfJob accepts find-text payloads including optional undefined fields', async () => {
  const { validatePdfJob } = await import('../../src/shared/types/pdf-editor');
  const validated = validatePdfJob({
    sessionId: 'session-1',
    operation: 'find-text',
    language: 'ar',
    payload: {
      pattern: undefined,
      patternIsRegex: true,
      words: ['عزام'],
      useRegex: true,
      wholeWordSearch: true,
      customPadding: 2,
    },
  });
  assert.equal(validated.operation, 'find-text');
});

test('found places are counted by page: their numbers start again on every page', () => {
  const page = (page: number) => [{ page, match: 0 }, { page, match: 0 }, { page, match: 1 }];
  assert.equal(countFoundPlaces([...page(1), ...page(2), ...page(3)]), 6);
  assert.equal(countFoundPlaces([{ page: 1 }, { page: 1 }]), 2);
  assert.equal(countFoundPlaces([]), 0);
});
