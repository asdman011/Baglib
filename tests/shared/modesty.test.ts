import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  CLASS_FEMALE, CLASS_MALE, decodeDetections, letterbox, normalizeModestySettings, nsfwVerdict, objectScoreThreshold,
  padBox, rgbaToInput, toPicture, wantedClass,
} from '../../src/shared/modesty';
import { resolveEngineFile } from '../../src/main/services/modesty/engine-host';

test('KEY-624: strictness gives HaramBlur 0.6.14 score thresholds', () => {
  assert.equal(objectScoreThreshold(0.1), 0.48);
  assert.equal(objectScoreThreshold(0.4), 0.45);
  assert.equal(objectScoreThreshold(1), 0.4);
  assert.equal(objectScoreThreshold(Number.NaN), 0.45);
});

test('KEY-624: women only blurs class 0, men only class 1, both blurs both', () => {
  assert.equal(wantedClass(CLASS_FEMALE, true, false), true);
  assert.equal(wantedClass(CLASS_MALE, true, false), false);
  assert.equal(wantedClass(CLASS_MALE, false, true), true);
  assert.equal(wantedClass(2, true, true), false);
  assert.equal(wantedClass(CLASS_FEMALE, false, false), false);
});

test('KEY-624: detector output is decoded, thresholded and de-duplicated', () => {
  // 3 anchors × (4 box + 3 classes), channel-major.
  const n = 3, out = new Float32Array(7 * n);
  const set = (anchor: number, [cx, cy, w, h]: number[], scores: number[]) => {
    [cx, cy, w, h, ...scores].forEach((v, c) => { out[c * n + anchor] = v; });
  };
  set(0, [100, 100, 40, 40], [0.9, 0.1, 0]);
  set(1, [102, 101, 40, 40], [0.8, 0.2, 0]); // overlaps anchor 0 → dropped
  set(2, [300, 300, 50, 60], [0.1, 0.7, 0]);
  const found = decodeDetections(out, 0.45);
  assert.equal(found.length, 2);
  assert.deepEqual(found.map(d => d.cls), [CLASS_FEMALE, CLASS_MALE]);
  assert.deepEqual([found[0].x, found[0].y, found[0].w, found[0].h], [80, 80, 40, 40]);
  assert.throws(() => decodeDetections(new Float32Array(8), 0.4));
});

test('KEY-624: letterbox maps model boxes back to the picture', () => {
  const box = letterbox(1000, 500, 640);
  assert.deepEqual([box.width, box.height, box.padX, box.padY], [640, 320, 0, 160]);
  const [d] = toPicture([{ x: 64, y: 192, w: 64, h: 32, score: 0.9, cls: 0 }], box, 1000, 500);
  assert.deepEqual([d.x, d.y, d.w, d.h], [100, 50, 100, 50]);
  const padded = padBox({ x: 0, y: 10, w: 100, h: 100, score: 1, cls: 0 }, 110, 200);
  assert.deepEqual([padded.x, padded.y, padded.w, padded.h], [0, 0, 110, 130]);
  const input = rgbaToInput(new Uint8ClampedArray(4 * 4 * 4).fill(255), 4, letterbox(4, 2, 4));
  assert.equal(input[0].toFixed(3), (114 / 255).toFixed(3));
  assert.equal(input[3 * 4 * 1], 1);
});

test('KEY-624: nudity rule follows HaramBlur', () => {
  assert.equal(nsfwVerdict([0.02, 0.01, 0.95, 0.01, 0.01], 0.4), false);
  assert.equal(nsfwVerdict([0.01, 0.02, 0.07, 0.85, 0.05], 0.4), true);
  assert.equal(nsfwVerdict([0.05, 0.05, 0.6, 0.05, 0.25], 0.4), false);
});

test('KEY-624: settings are cleaned and engine addresses cannot leave their folders', () => {
  const s = normalizeModestySettings({ strictness: 5, blurMale: 'yes', model: 'huge' });
  assert.equal(s.strictness, 1); assert.equal(s.blurMale, false); assert.equal(s.model, 'large'); assert.equal(s.blurFemale, true);
  const engine = path.resolve('/e'), models = path.resolve('/m');
  assert.equal(resolveEngineFile('/engine.html', engine, models), path.join(engine, 'engine.html'));
  assert.equal(resolveEngineFile('/models/nsfw-224.tflite', engine, models), path.join(models, 'nsfw-224.tflite'));
  assert.equal(resolveEngineFile('/../secret', engine, models), null);
  assert.equal(resolveEngineFile('/models/%2e%2e/x', engine, models), null);
});

test('KEY-635: pages may only ask about public web pictures', async () => {
  const { pagePictureAddress } = await import('../../src/main/ipc/modesty');
  assert.equal(pagePictureAddress('https://upload.wikimedia.org/a.jpg'), 'https://upload.wikimedia.org/a.jpg');
  assert.equal(pagePictureAddress('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
  for (const bad of ['http://127.0.0.1/x.jpg', 'http://localhost:3000/a.png', 'http://192.168.1.1/cam.jpg', 'file:///C:/a.jpg', 'https://user:pw@example.com/a.jpg', 'data:text/html,hi', 42])
    assert.equal(pagePictureAddress(bad), null, String(bad));
});

test('KEY-635: web pages reach only the channels opened to them, and only from accepted senders', async () => {
  const { allowPageChannels, guardIpc } = await import('../../src/main/ipc-guard');
  const handlers = new Map<string, (event: unknown, ...a: unknown[]) => unknown>();
  const ipc = { handle: (c: string, l: (event: unknown, ...a: unknown[]) => unknown) => handlers.set(c, l), on() {}, removeListener() {} };
  guardIpc(ipc as never, []);
  allowPageChannels('test-page:', event => (event as { ok?: boolean }).ok === true);
  ipc.handle('test-page:check', () => 'ok');
  ipc.handle('books:delete', () => 'deleted');
  const page = { ok: true, sender: { isDestroyed: () => false, getURL: () => 'https://example.com/' }, senderFrame: { url: 'https://example.com/', parent: null } };
  assert.equal(handlers.get('test-page:check')!(page), 'ok');
  assert.throws(() => handlers.get('test-page:check')!({ ...page, ok: false }));
  assert.throws(() => handlers.get('books:delete')!(page));
  assert.throws(() => allowPageChannels('no-colon', () => true));
});

test('KEY-638: PDF pages are remembered per document and settings, and bad records are refused', async () => {
  const { documentKey, rememberPage, recallDocument } = await import('../../src/main/services/modesty/pdf-memory');
  const a = documentKey('local-pdf:///D:/books/a.pdf', 's1');
  assert.ok(a && a === documentKey('local-pdf:///D:/books/a.pdf', 's1'));
  assert.notEqual(a, documentKey('local-pdf:///D:/books/a.pdf', 's2'));
  assert.equal(documentKey('', 's1'), null);
  const record = { pictures: [{ index: 0, x: 1, y: 2, width: 30, height: 40, pixelWidth: 200, pixelHeight: 300 }], results: [{ verdict: 'face', width: 200, height: 300, boxes: [{ x: 1, y: 2, w: 3, h: 4, score: 0.9, cls: 0 }] }] };
  assert.equal(rememberPage('local-pdf:///D:/books/a.pdf', 's1', 3, record), true);
  assert.equal(recallDocument('local-pdf:///D:/books/a.pdf', 's1')['3'].results[0].verdict, 'face');
  assert.deepEqual(recallDocument('local-pdf:///D:/books/a.pdf', 's2'), {});
  assert.equal(rememberPage('local-pdf:///D:/books/a.pdf', 's1', 0, record), false);
  assert.equal(rememberPage('local-pdf:///D:/books/a.pdf', 's1', 4, { pictures: record.pictures, results: [] }), false);
  assert.equal(rememberPage('local-pdf:///D:/books/a.pdf', 's1', 4, { ...record, results: [{ verdict: 'error', width: 0, height: 0, boxes: [] }] }), false);
});

test('KEY-638: only embedded web frames are filtered by BagLib, never its own pages', async () => {
  const { shouldFilterFrame, frameFilterCode } = await import('../../src/main/services/modesty/frame-filter');
  const own = ['http://localhost:3000'];
  assert.equal(shouldFilterFrame('https://www.youtube-nocookie.com/embed/x', true, true, own), true);
  assert.equal(shouldFilterFrame('http://localhost:3000/reader', true, true, own), false);
  assert.equal(shouldFilterFrame('app://-/index.html', true, true, own), false);
  assert.equal(shouldFilterFrame('https://example.com/', false, true, own), false);
  assert.equal(shouldFilterFrame('https://example.com/', false, false, own), false);
  assert.equal(shouldFilterFrame('about:blank', true, false, own), false);
  const code = frameFilterCode('/* bundle */', { active: true, settings: { facesOnly: true, blurAmount: 30 } as never });
  assert.match(code, /BAGLIB_MODESTY = \{"key":"__baglibModesty_[0-9a-f]{12}","status":\{"active":true,"facesOnly":true,"blurPx":30\}\}/);
});

test('KEY-639: covers for a shared copy keep whole pages, real numbers and boxes inside the page', async () => {
  const { validCovers, validateExportOptions, filterForExport } = await import('../../src/shared/material-save');
  assert.equal(validCovers(undefined), null);
  assert.equal(validCovers([]), null);
  assert.deepEqual(validCovers([
    { page: 3, boxes: [{ x: 90, y: -5, width: 30, height: 20 }, { x: 'a', y: 0, width: 1, height: 1 }, { x: 1, y: 1, width: 0, height: 5 }] },
    { page: 0, boxes: [{ x: 1, y: 1, width: 1, height: 1 }] },
    { page: 2.5, boxes: [{ x: 1, y: 1, width: 1, height: 1 }] },
    { page: 4, boxes: [] },
  ]), [{ page: 3, boxes: [{ x: 90, y: 0, width: 10, height: 20 }] }]);
  const options = validateExportOptions({ categories: [], pages: { from: 2, to: 3 }, covers: [{ page: 1, boxes: [{ x: 0, y: 0, width: 5, height: 5 }] }, { page: 3, boxes: [{ x: 0, y: 0, width: 5, height: 5 }] }] });
  assert.deepEqual(filterForExport({ items: [], bookmarks: [] }, options).covers, [{ page: 3, boxes: [{ x: 0, y: 0, width: 5, height: 5 }] }]);
  assert.equal(filterForExport({ items: [], bookmarks: [] }, validateExportOptions({ categories: [] })).covers, undefined);
});

// KEY-654 & KEY-685: PDFs are off by default regardless of language or periodical type;
// non-PDFs (e.g. EPUB) keep the language/magazine default; a saved per-book choice always wins.
test('PDFs default to modesty off regardless of language, saved choices are kept, and non-PDFs keep KEY-654 defaults', async () => {
  const { isArabicBook, isPdfBook, modestyDefaultForBook, bookModestyOn } = await import('../../src/shared/modesty');
  assert.equal(isArabicBook({ language: 'ar' }), true);
  assert.equal(isArabicBook({ language: 'ar-EG' }), true);
  assert.equal(isArabicBook({ language: 'Arabic' }), true);
  assert.equal(isArabicBook({ language: 'العربية' }), true);
  assert.equal(isArabicBook({ language: 'en' }), false);
  assert.equal(isArabicBook({ language: 'arm' }), false, 'Armenian is not Arabic');
  // No recorded language: the script of the title decides.
  assert.equal(isArabicBook({ title: 'تفسير المعوذتين' }), true);
  assert.equal(isArabicBook({ title: 'New Scientist – 19 November 2016' }), false);
  assert.equal(isArabicBook({ title: 'Ibn Taymiyya: تفسير' }), false, 'mostly Latin');
  assert.equal(isArabicBook({}), false);

  // PDF detection
  assert.equal(isPdfBook({ digitalFormat: 'PDF' }), true);
  assert.equal(isPdfBook({ digitalFormat: 'pdf' }), true);
  assert.equal(isPdfBook({ filePath: 'C:/books/sample.PDF' }), true);
  assert.equal(isPdfBook({ digitalFormat: 'EPUB', filePath: 'C:/books/sample.epub' }), false);
  assert.equal(isPdfBook({ digitalFormat: 'EPUB', filePath: 'C:/books/weird.pdf' }), false, 'explicit non-PDF format wins');

  // KEY-685: PDFs are always OFF by default (Arabic, English, mis-tagged, or magazine)
  assert.equal(modestyDefaultForBook({ language: 'ar', digitalFormat: 'PDF' }, false), false);
  assert.equal(modestyDefaultForBook({ language: 'en', digitalFormat: 'PDF' }, false), false);
  assert.equal(modestyDefaultForBook({ language: 'en', digitalFormat: 'PDF' }, true), false, 'PDF magazines default off too');
  assert.equal(modestyDefaultForBook({ title: 'Why lyrics last', filePath: '/tmp/why.pdf' }, false), false);

  // Saved per-book choice is kept for PDFs
  assert.equal(bookModestyOn({ p1: true }, { id: 'p1', language: 'ar', digitalFormat: 'PDF' }, false), true, 'saved on kept for Arabic PDF');
  assert.equal(bookModestyOn({ p2: true }, { id: 'p2', language: 'en', digitalFormat: 'PDF' }, false), true, 'saved on kept for English PDF');
  assert.equal(bookModestyOn({ p3: false }, { id: 'p3', language: 'en', digitalFormat: 'PDF' }, false), false);
  assert.equal(bookModestyOn(null, { id: 'p4', language: 'en', digitalFormat: 'PDF' }, false), false);

  // Non-PDFs (EPUB, etc.) keep KEY-654 defaults unchanged
  assert.equal(modestyDefaultForBook({ language: 'ar', digitalFormat: 'EPUB' }, false), false);
  assert.equal(modestyDefaultForBook({ language: 'ar', digitalFormat: 'EPUB' }, true), true, 'non-PDF magazines keep it on');
  assert.equal(modestyDefaultForBook({ language: 'en', digitalFormat: 'EPUB' }, false), true);
  assert.equal(modestyDefaultForBook({ language: 'ar' }, false), false);
  assert.equal(modestyDefaultForBook({ language: 'ar' }, true), true, 'magazines without format keep it on');
  assert.equal(modestyDefaultForBook({ language: 'en' }, false), true);
  assert.equal(bookModestyOn({ b1: true }, { id: 'b1', language: 'ar' }, false), true, 'turned on in the menu');
  assert.equal(bookModestyOn({ b2: false }, { id: 'b2', language: 'en' }, false), false, 'turned off in the menu');
  assert.equal(bookModestyOn({ other: true }, { id: 'b3', language: 'ar' }, false), false);
  assert.equal(bookModestyOn(null, { id: 'b4', language: 'en' }, false), true);
});
