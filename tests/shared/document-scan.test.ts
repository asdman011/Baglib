import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numberInName, orderPhotos, photoTaken, timeInName, type PhotoTime } from '../../src/shared/document-scan';
import { FIND_EDGE, WHOLE, cleanPage, findPage, halves, pageFrame, pageSize, quarterTurn, refinePage, sharpness, straighten, tiltQuad, turnedFrame } from '../../src/shared/page-finder';

const order = (photos: PhotoTime[]) => orderPhotos(photos).map(item => item.index);

/** A JPEG that holds nothing but the record of when it was taken. */
function jpegTaken(time: string, part: string): Uint8Array {
  const words = (text: string) => Buffer.from(`${text}\0`, 'ascii'), entry = (tag: number, type: number, count: number, value: number | Buffer) => {
    const bytes = Buffer.alloc(12); bytes.writeUInt16LE(tag, 0); bytes.writeUInt16LE(type, 2); bytes.writeUInt32LE(count, 4);
    if (typeof value === 'number') bytes.writeUInt32LE(value, 8); else value.copy(bytes, 8);
    return bytes;
  };
  const count = (value: number) => { const bytes = Buffer.alloc(2); bytes.writeUInt16LE(value); return bytes; }, end = Buffer.alloc(4);
  const tiff = Buffer.concat([Buffer.from([0x49, 0x49, 42, 0, 8, 0, 0, 0]), count(1), entry(0x8769, 4, 1, 26), end, count(2), entry(0x9003, 2, 20, 56), entry(0x9291, 2, part.length + 1, words(part)), end, words(time)]);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]), head = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 10);
  return new Uint8Array(Buffer.concat([head, body, Buffer.from([0xff, 0xda])]));
}

test('the time a photo was taken is read from the photo, down to parts of a second', () => {
  assert.equal(photoTaken(jpegTaken('2026:12:27 09:15:30', '25')), Date.UTC(2026, 11, 27, 9, 15, 30, 250));
  assert.equal(photoTaken(jpegTaken('0000:00:00 00:00:00', '0')), undefined);
  assert.equal(photoTaken(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff])), undefined);
  assert.equal(photoTaken(new Uint8Array(0)), undefined);
});

test('names tell the time and the number', () => {
  const time = Date.UTC(2026, 11, 27, 9, 15, 30);
  for (const name of ['IMG_20261227_091530.jpg', 'Screenshot_2026-12-27-09-15-30.png', '2026-12-27 09.15.30.jpg', 'WhatsApp Image 2026-12-27 at 9.15.30 AM (1).jpeg', 'IMG_٢٠٢٦١٢٢٧_٠٩١٥٣٠.jpg']) assert.equal(timeInName(name), time, name);
  assert.equal(timeInName('PXL_20261227_091530123.jpg'), time + 123);
  assert.equal(timeInName('WhatsApp Image 2026-12-27 at 9.15.30 PM.jpeg'), time + 12 * 3_600_000);
  assert.equal(timeInName('page 12.jpg'), undefined);
  assert.equal(numberInName('IMG_0045.JPG'), 45);
  assert.equal(numberInName('صفحة ١٢.jpg'), 12);
  assert.equal(numberInName('IMG_20261227_091530.jpg'), undefined);
});

test('photos chosen together come in the order they were taken', () => {
  assert.deepEqual(order([{ name: 'c.jpg', exif: 3 }, { name: 'a.jpg', exif: 1 }, { name: 'b.jpg', exif: 2 }]), [1, 2, 0]);
  // Taken in the same second: the numbers decide.
  assert.deepEqual(orderPhotos([{ name: 'IMG_3.jpg', exif: 5 }, { name: 'IMG_2.jpg', exif: 5 }]), [{ index: 1, unsure: false }, { index: 0, unsure: false }]);
  assert.deepEqual(order([{ name: 'page 10.jpg' }, { name: 'page 9.jpg' }, { name: 'page 1.jpg' }]), [2, 1, 0]);
  // The camera's counter started again.
  assert.deepEqual(order([{ name: 'IMG_0001.jpg' }, { name: 'IMG_9998.jpg' }, { name: 'IMG_0002.jpg' }, { name: 'IMG_9999.jpg' }]), [1, 3, 0, 2]);
  assert.deepEqual(order([{ name: 'IMG_20261227_091532.jpg' }, { name: 'IMG_20261227_091530.jpg' }]), [1, 0]);
});

test('a place that is only a guess is marked', () => {
  assert.deepEqual(orderPhotos([{ name: 'b.jpg', modified: 2 }, { name: 'a.jpg', modified: 1 }]), [{ index: 1, unsure: true }, { index: 0, unsure: true }]);
  assert.deepEqual(orderPhotos([{ name: 'a.jpg', exif: 1 }, { name: 'b.jpg', exif: 9 }, { name: 'c.jpg', exif: 9 }]).map(item => item.unsure), [false, true, true]);
  assert.deepEqual(orderPhotos([{ name: 'x.jpg' }]), [{ index: 0, unsure: false }]);
});

const noise = (seed: number) => { let value = seed; return () => (value = (value * 16807) % 2147483647) / 2147483647 - 0.5; };
/** A printed sheet, seen at an angle, on a table. */
function photo(w: number, h: number, quad: number[], paper: number[], table: number[]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4), p = quad.map((value, i) => value * (i % 2 ? h : w)), random = noise(7);
  const left = (x: number, y: number, a: number) => (p[(a * 2 + 2) % 8] - p[a * 2]) * (y - p[a * 2 + 1]) - (p[(a * 2 + 3) % 8] - p[a * 2 + 1]) * (x - p[a * 2]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const on = [0, 1, 2, 3].every(a => left(x, y, a) >= 0), i = (y * w + x) * 4, shade = 1 - 0.25 * x / w;
    const v = (y - p[1]) / (p[7] - p[1]), u = (x - p[0]) / (p[2] - p[0]), ink = on && v > 0.12 && v < 0.88 && u > 0.14 && u < 0.86 && Math.floor(v * 60) % 2 === 0 && Math.floor(u * 40) % 5 !== 0;
    for (let c = 0; c < 3; c++) data[i + c] = ((on ? paper[c] : table[c]) * (ink ? 0.25 : 1) + random() * 8) * shade;
    data[i + 3] = 255;
  }
  return data;
}
const far = (a: readonly number[], b: readonly number[]) => Math.max(...a.map((value, i) => Math.abs(value - b[i])));

test('the sheet is found on tables of any colour, and nothing is found where there is none', () => {
  const quad = [0.2, 0.16, 0.83, 0.11, 0.86, 0.87, 0.15, 0.9], w = 192, h = FIND_EDGE;
  for (const table of [[60, 40, 25], [205, 203, 198], [30, 90, 50], [120, 120, 125]]) {
    const found = findPage(photo(w, h, quad, [242, 240, 235], table), w, h);
    assert.ok(found, String(table));
    assert.ok(far(found.quad, quad) < 0.03, `${table}: ${found.quad}`);
    assert.equal(found.cut, 0);
    const large = photo(720, 960, quad, [242, 240, 235], table);
    assert.ok(far(refinePage(large, 720, 960, found.quad), quad) < 0.006, `${table} refined`);
  }
  const random = noise(3), plain = new Uint8ClampedArray(w * h * 4).map((_, i) => i % 4 === 3 ? 255 : 200 + random() * 10);
  assert.equal(findPage(plain, w, h), null);
});

test('a strip of the facing page is left out of a page, and kept with a cover', () => {
  const w = 192, h = 256, quad = [0.08, 0.14, 0.88, 0.14, 0.88, 0.88, 0.08, 0.88], page = photo(w, h, quad, [242, 240, 235], [60, 40, 25]);
  // The book opens at 0.24: a dark fold, and paper that bends into it on both sides.
  for (let y = Math.round(h * 0.15); y < h * 0.87; y++) for (let x = 0; x < w; x++) { const near = Math.abs(x / w - 0.24); if (near < 0.05) for (let c = 0; c < 3; c++) page[(y * w + x) * 4 + c] *= 0.35 + near * 13; }
  const whole = findPage(page, w, h), leaf = findPage(page, w, h, true);
  assert.ok(whole && Math.abs(whole.quad[0] - 0.08) < 0.03, String(whole?.quad));
  assert.ok(leaf && Math.abs(leaf.quad[0] - 0.24) < 0.03 && Math.abs(leaf.quad[6] - 0.24) < 0.03, String(leaf?.quad));
  assert.ok(Math.abs(leaf.quad[2] - 0.88) < 0.03);
  // A page without a fold stays whole.
  const plain = photo(w, h, [0.2, 0.16, 0.83, 0.11, 0.86, 0.87, 0.15, 0.9], [242, 240, 235], [60, 40, 25]);
  assert.ok(far(findPage(plain, w, h, true)!.quad, [0.2, 0.16, 0.83, 0.11, 0.86, 0.87, 0.15, 0.9]) < 0.03);
});

test('a whole photo that is turned keeps every corner', () => {
  const w = 300, h = 400;
  assert.deepEqual(turnedFrame(0, w, h), [...WHOLE]);
  for (const degrees of [-45, -20, 7, 30, 45]) {
    const frame = pageFrame(null, degrees, w, h), p = frame.map((value, i) => value * (i % 2 ? h : w));
    const size = pageSize(frame, w, h, 5000), angle = Math.abs(degrees) * Math.PI / 180;
    assert.ok(Math.abs(size.width / size.height - (w * Math.cos(angle) + h * Math.sin(angle)) / (w * Math.sin(angle) + h * Math.cos(angle))) < 0.01);
    for (const [x, y] of [[0, 0], [w, 0], [w, h], [0, h]]) for (let a = 0; a < 4; a++) { const b = (a + 1) % 4; assert.ok((p[b * 2] - p[a * 2]) * (y - p[a * 2 + 1]) - (p[b * 2 + 1] - p[a * 2 + 1]) * (x - p[a * 2]) > -1e-6, `${degrees}: ${x} ${y}`); }
    assert.ok(frame.every(value => value >= -1 && value <= 2));
  }
  const quad = [0.3, 0.3, 0.7, 0.3, 0.7, 0.7, 0.3, 0.7];
  assert.deepEqual(pageFrame(quad, 10, w, h), tiltQuad(quad, 10, w, h));
});

test('a sheet that runs off the photo is known to be cut', () => {
  const found = findPage(photo(192, 256, [0.2, 0.15, 0.85, 0.15, 0.85, 1.3, 0.2, 1.3], [242, 240, 235], [60, 40, 25]), 192, 256);
  assert.equal(found?.cut, 1);
});

test('a made page is straight, white where the paper is, and keeps its ink', () => {
  const quad = [0.2, 0.16, 0.83, 0.11, 0.86, 0.87, 0.15, 0.9], w = 600, h = 800, size = pageSize(quad, w, h);
  assert.ok(Math.abs(size.width / size.height - 0.71) < 0.05);
  assert.deepEqual(pageSize([...WHOLE], 6000, 8000, 3600), { width: 2700, height: 3600 });
  const page = straighten(photo(w, h, quad, [225, 215, 190], [60, 40, 25]), w, h, quad, size.width, size.height);
  cleanPage(page, size.width, size.height);
  const mean = (x0: number, x1: number, y0: number, y1: number) => { let sum = 0, count = 0; for (let y = Math.round(y0 * size.height); y < y1 * size.height; y++) for (let x = Math.round(x0 * size.width); x < x1 * size.width; x++) { sum += page[(y * size.width + x) * 4]; count++; } return sum / count; };
  assert.ok(mean(0.03, 0.1, 0.3, 0.7) > 240);
  assert.ok(mean(0.9, 0.97, 0.3, 0.7) > 240, 'the darker side is as white');
  let dark = 0;
  for (let i = 0; i < page.length; i += 4) if (page[i] < 90) dark++;
  assert.ok(dark > size.width * size.height * 0.1);
});

test('sharp writing is told from blurred, and an empty page is not blurred', () => {
  const w = 400, h = 300, sharp = new Uint8ClampedArray(w * h * 4).fill(255), soft = new Uint8ClampedArray(w * h * 4).fill(255);
  const ink = (x: number) => x % 24 < 10 ? 20 : 240;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { sharp[(y * w + x) * 4 + c] = ink(x); let sum = 0; for (let d = -3; d <= 3; d++) sum += ink(x + d + 24); soft[(y * w + x) * 4 + c] = sum / 7; }
  assert.ok(sharpness(sharp, w, h) > 0.8);
  assert.ok(sharpness(soft, w, h) < 0.3);
  assert.equal(sharpness(new Uint8ClampedArray(w * h * 4).fill(255), w, h), 1);
});

test('turning, tilting and halving move the page as expected', () => {
  const data = new Uint8ClampedArray([1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255, 5, 0, 0, 255, 6, 0, 0, 255]), reds = (turn: number) => { const out = quarterTurn(data, 3, 2, turn); return [out.width, out.height, ...Array.from(out.data).filter((_, i) => i % 4 === 0)]; };
  assert.deepEqual(reds(1), [2, 3, 4, 1, 5, 2, 6, 3]);
  assert.deepEqual(reds(2), [3, 2, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(reds(-1), [2, 3, 3, 6, 2, 5, 1, 4]);
  assert.deepEqual(reds(4), [3, 2, 1, 2, 3, 4, 5, 6]);
  const quad = [0.3, 0.3, 0.7, 0.3, 0.7, 0.7, 0.3, 0.7];
  assert.ok(far(tiltQuad(tiltQuad(quad, 10, 300, 400), -10, 300, 400), quad) < 1e-9);
  assert.deepEqual(halves([...WHOLE]), [[0, 0, 0.5, 0, 0.5, 1, 0, 1], [0.5, 0, 1, 0, 1, 1, 0.5, 1]]);
});
