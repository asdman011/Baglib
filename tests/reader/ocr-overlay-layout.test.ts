import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { OcrPageResult } from '../../src/shared/types/ocr';
import {
  layoutOcrOverlayWords,
  loadPersistedOcrPages,
  ocrPageScopeKey,
  savePersistedOcrPage,
} from '../../src/shared/utils/ocr-overlay-layout';
import { selectionBlocks } from '../../src/renderer/libs/reader/pdf-text-selection';

describe('KEY-456 OCR Overlay Layout & Persistence', () => {
  it('orders Arabic RTL words right-to-left within lines and lines top-to-bottom while preserving originalIndex', () => {
    const page: OcrPageResult = {
      pageNumber: 50,
      text: 'الحمد لله رب\nالعالمين',
      width: 1000,
      height: 1400,
      engine: 'ocrmypdf',
      durationMs: 120,
      lines: [
        {
          text: 'العالمين',
          bbox: { x: 400, y: 300, width: 180, height: 40 },
          words: [{ text: 'العالمين', bbox: { x: 400, y: 300, width: 180, height: 40 } }],
        },
        {
          text: 'الحمد لله رب',
          bbox: { x: 200, y: 150, width: 600, height: 42 },
          words: [
            // Intentionally scrambled x order
            { text: 'رب', bbox: { x: 200, y: 150, width: 100, height: 42 } },
            { text: 'الحمد', bbox: { x: 650, y: 150, width: 150, height: 42 } },
            { text: 'لله', bbox: { x: 420, y: 150, width: 110, height: 42 } },
          ],
        },
      ],
      words: [
        { text: 'العالمين', bbox: { x: 400, y: 300, width: 180, height: 40 } },
        { text: 'رب', bbox: { x: 200, y: 150, width: 100, height: 42 } },
        { text: 'الحمد', bbox: { x: 650, y: 150, width: 150, height: 42 } },
        { text: 'لله', bbox: { x: 420, y: 150, width: 110, height: 42 } },
      ],
    };

    const laidOut = layoutOcrOverlayWords(page, { displayWidth: 500, displayHeight: 700, defaultDirection: 'rtl' });
    assert.deepEqual(
      laidOut.map(w => w.word.text),
      ['الحمد', 'لله', 'رب', 'العالمين'],
    );
    assert.deepEqual(
      laidOut.map(w => w.originalIndex),
      [2, 3, 1, 0],
    );
    assert.equal(laidOut[0].isRtl, true);
    assert.equal(laidOut[0].lineIndex, 0);
    assert.equal(laidOut[3].lineIndex, 1);
  });

  it('orders English LTR words left-to-right and handles mixed Arabic/English lines', () => {
    const page: OcrPageResult = {
      pageNumber: 1,
      text: 'Chapter One\nالفصل الأول',
      width: 1000,
      height: 1000,
      engine: 'ocrmypdf',
      durationMs: 80,
      lines: [],
      words: [
        { text: 'One', bbox: { x: 300, y: 100, width: 100, height: 30 } },
        { text: 'Chapter', bbox: { x: 100, y: 100, width: 150, height: 30 } },
        { text: 'الأول', bbox: { x: 200, y: 200, width: 120, height: 32 } },
        { text: 'الفصل', bbox: { x: 400, y: 200, width: 140, height: 32 } },
      ],
    };

    const laidOut = layoutOcrOverlayWords(page, { defaultDirection: 'ltr' });
    assert.deepEqual(
      laidOut.map(w => w.word.text),
      ['Chapter', 'One', 'الفصل', 'الأول'],
    );
    assert.equal(laidOut[0].isRtl, false);
    assert.equal(laidOut[1].isRtl, false);
    assert.equal(laidOut[2].isRtl, true);
    assert.equal(laidOut[3].isRtl, true);
  });

  it('computes scaleX to match word box width and scales px metrics across zoom levels', () => {
    const page: OcrPageResult = {
      pageNumber: 2,
      text: 'Philosophy',
      width: 1000,
      height: 1000,
      engine: 'ocrmypdf',
      durationMs: 50,
      lines: [
        {
          text: 'Philosophy',
          bbox: { x: 200, y: 100, width: 300, height: 40 },
          words: [{ text: 'Philosophy', bbox: { x: 200, y: 100, width: 300, height: 40 } }],
        },
      ],
      words: [{ text: 'Philosophy', bbox: { x: 200, y: 100, width: 300, height: 40 } }],
    };

    const zoom1 = layoutOcrOverlayWords(page, {
      displayWidth: 500,
      displayHeight: 500,
      measureTextWidth: (_text, fontSize) => fontSize * 5, // simulated natural width
    })[0];

    const zoom2 = layoutOcrOverlayWords(page, {
      displayWidth: 1000,
      displayHeight: 1000,
      measureTextWidth: (_text, fontSize) => fontSize * 5,
    })[0];

    assert.equal(zoom1.leftPct, 20);
    assert.equal(zoom1.topPct, 10);
    assert.equal(zoom1.widthPct, 30);
    assert.equal(zoom1.heightPct, 4);

    assert.equal(zoom2.leftPct, zoom1.leftPct);
    assert.equal(zoom2.widthPct, zoom1.widthPct);
    assert.equal(zoom2.fontSizePx, zoom1.fontSizePx * 2);
    assert.equal(zoom2.boxWidthPx, zoom1.boxWidthPx * 2);
    // scaleX = boxWidthPx (150) / measured (17 * 5 = 85) = 1.7647...
    assert.ok(Math.abs(zoom1.scaleX - 150 / (17 * 5)) < 0.001);
    assert.ok(Math.abs(zoom2.scaleX - zoom1.scaleX) < 0.001);
  });

  it('anchors selectionBlocks cleanly onto OCR word boxes at page percentage coordinates', () => {
    const pageBox = { left: 100, top: 50, width: 500, height: 700 };
    const wordClientRects = [
      { left: 350, top: 150, width: 70, height: 22 },
      { left: 260, top: 150, width: 80, height: 22 },
    ];
    const merged = selectionBlocks(wordClientRects, pageBox);
    assert.equal(merged.length, 1);
    // Combined x spans from 260 to 420 -> (260-100)/500 = 32%, width = 160/500 = 32%
    assert.ok(Math.abs(merged[0].x - 32) < 0.01);
    assert.ok(Math.abs(merged[0].width - 32) < 0.01);
  });

  it('persists and reloads OCR page results per source scope without overwriting prior pages', async () => {
    const store = new Map<string, unknown>();
    const getSetting = async (key: string, def: unknown) => (store.has(key) ? store.get(key) : def);
    const setSetting = async (key: string, val: unknown) => {
      store.set(key, JSON.parse(JSON.stringify(val)));
    };

    const scope = ocrPageScopeKey('src-123', 'book-1');
    assert.equal(scope, 'src-123');
    assert.equal(ocrPageScopeKey(null, 'book-1'), 'book:book-1');

    const p5: OcrPageResult = {
      pageNumber: 5,
      text: 'صفحة خمسة',
      lines: [],
      words: [{ text: 'صفحة', bbox: { x: 100, y: 100, width: 60, height: 20 } }],
      width: 800,
      height: 1100,
      engine: 'ocrmypdf',
      durationMs: 100,
    };
    const p10: OcrPageResult = {
      pageNumber: 10,
      text: 'صفحة عشرة',
      lines: [],
      words: [{ text: 'صفحة', bbox: { x: 100, y: 100, width: 60, height: 20 } }],
      width: 800,
      height: 1100,
      engine: 'ocrmypdf',
      durationMs: 110,
    };

    await savePersistedOcrPage(scope!, p5, getSetting, setSetting);
    await savePersistedOcrPage(scope!, p10, getSetting, setSetting);

    const reloaded = await loadPersistedOcrPages(scope!, getSetting);
    assert.equal(reloaded.size, 2);
    assert.equal(reloaded.get(5)?.text, 'صفحة خمسة');
    assert.equal(reloaded.get(10)?.text, 'صفحة عشرة');

    const otherScope = await loadPersistedOcrPages('src-other', getSetting);
    assert.equal(otherScope.size, 0);
  });
});
