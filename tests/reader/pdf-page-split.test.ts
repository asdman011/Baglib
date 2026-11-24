import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitExtractedPdfPages } from '../../src/shared/utils/pdf-page-split';

test('splitExtractedPdfPages preserves 1-based page numbers with leading marker on normal text PDFs', () => {
  const fullText = [
    '\n---PAGE_SPLIT_MARKER---\nFirst page text',
    '\n---PAGE_SPLIT_MARKER---\nSecond page text',
    '\n---PAGE_SPLIT_MARKER---\nThird page text',
  ].join('\n\n');

  const pages = splitExtractedPdfPages(fullText);
  assert.equal(pages.length, 3);
  assert.equal(pages[0], 'First page text');
  assert.equal(pages[1], 'Second page text');
  assert.equal(pages[2], 'Third page text');
});

test('splitExtractedPdfPages preserves page 50 index when pages 1..49 are empty image-only scans', () => {
  const rawPages = Array.from({ length: 50 }, (_, idx) =>
    '\n---PAGE_SPLIT_MARKER---\n' + (idx === 49 ? 'وإذا كانت هذه الآراء' : ''),
  );
  const fullText = rawPages.join('\n\n');

  const pages = splitExtractedPdfPages(fullText);
  assert.equal(pages.length, 50);
  for (let i = 0; i < 49; i++) {
    assert.equal(pages[i], '', `Page ${i + 1} should be empty`);
  }
  assert.equal(pages[49], 'وإذا كانت هذه الآراء');
});

test('splitExtractedPdfPages handles form-feed separated text and empty input', () => {
  assert.deepEqual(splitExtractedPdfPages(''), []);
  assert.deepEqual(splitExtractedPdfPages('\fPage 2\fPage 3'), ['', 'Page 2', 'Page 3']);
});
