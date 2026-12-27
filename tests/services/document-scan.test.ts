import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ScanStore } from '../../src/main/services/document-scan/scan-store';
import { writePicturePdf } from '../../src/main/services/document-scan/pdf';
import type { DocumentScan, MadePage } from '../../src/shared/document-scan';

const photo = (mark: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xda]), Buffer.alloc(200, mark)]);
const made = (extra: Partial<MadePage> = {}): MadePage => ({ quad: [0, 0, 1, 0, 1, 1, 0, 1], blurred: false, width: 100, height: 140, page: new Uint8Array([1, 2]).buffer, thumb: new Uint8Array([3]).buffer, ...extra });
function shelf(work: (store: ScanStore, root: string, clock: { now: Date }) => void) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-')), clock = { now: new Date('2026-12-27T09:00:00Z') };
  try { work(new ScanStore(root, () => clock.now), root, clock); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const marks = (store: ScanStore, scan: DocumentScan) => scan.pages.map(page => fs.readFileSync(store.file(scan.id, page.id, 'photo'))[10]);

test('pages come in the order they were photographed, and a page taken again keeps its place', () => shelf(store => {
  const { id } = store.begin('Handout');
  const [first, second, third] = [1, 2, 3].map(mark => store.addPhoto(id, photo(mark)));
  store.made(id, second.id, 1, made({ blurred: true }));
  assert.equal(store.get(id).pages[1].blurred, true);
  store.again(id, second.id);
  assert.equal(store.addPhoto(id, photo(9)).id, second.id);
  const scan = store.get(id);
  assert.deepEqual(scan.pages.map(page => page.id), [first.id, second.id, third.id]);
  assert.deepEqual(marks(store, scan), [1, 9, 3]);
  assert.deepEqual([scan.pages[1].version, scan.pages[1].ready, scan.pages[1].blurred, scan.again], [2, false, undefined, null]);
  // The answer about the photo that was replaced comes too late.
  store.made(id, second.id, 1, made());
  assert.equal(store.get(id).pages[1].ready, false);
  store.addPhoto(id, photo(4));
  assert.deepEqual(marks(store, store.get(id)), [1, 9, 3, 4]);
}));

test('photos chosen together are put in the order they were taken, between what is already there', () => shelf(store => {
  const { id } = store.begin('Handout');
  store.addPhoto(id, photo(1));
  store.addPhoto(id, photo(12), { batch: 'b1', index: 0, name: 'IMG_0012.jpg' });
  store.addPhoto(id, photo(10), { batch: 'b1', index: 1, name: 'IMG_0010.jpg' });
  store.addPhoto(id, photo(50));
  store.addPhoto(id, photo(11), { batch: 'b1', index: 2, name: 'IMG_0011.jpg' });
  assert.deepEqual(marks(store, store.get(id)), [1, 10, 11, 50, 12]);
  assert.ok(store.get(id).pages.every(page => !page.unsure));
  store.addPhoto(id, photo(21), { batch: 'b2', index: 0, name: 'a.jpg', modified: 5 });
  store.addPhoto(id, photo(20), { batch: 'b2', index: 1, name: 'b.jpg', modified: 4 });
  const scan = store.get(id);
  assert.deepEqual(marks(store, scan).slice(-2), [20, 21]);
  assert.deepEqual(scan.pages.map(page => !!page.unsure), [false, false, false, false, false, true, true]);
  assert.ok(store.order(id, scan.pages.map(page => page.id).reverse()).pages.every(page => !page.unsure));
  assert.throws(() => store.order(id, scan.pages.slice(1).map(page => page.id)));
}));

test('two facing pages become two, the right one first for Arabic, also after a turn', () => shelf(store => {
  const { id } = store.begin('Book'), page = store.addPhoto(id, photo(1));
  const [right, left] = store.split(id, page.id, true).pages;
  assert.deepEqual([right.half, left.half, right.photo], ['right', 'left', left.photo]);
  assert.deepEqual(right.quad, [0.5, 0, 1, 0, 1, 1, 0.5, 1]);
  const turned = store.addPhoto(id, photo(2));
  store.alter(id, turned.id, { trim: 'whole', quad: null, tilt: 0, turn: 1 });
  // Turned clockwise, the lower half of the photo is on the left.
  assert.deepEqual(store.split(id, turned.id, false).pages[2].quad, [0, 0.5, 1, 0.5, 1, 1, 0, 1]);
}));

test('a page that was removed can be put back where it was', () => shelf(store => {
  const { id } = store.begin('Handout'), pages = [1, 2, 3].map(mark => store.addPhoto(id, photo(mark)));
  assert.deepEqual(marks(store, store.remove(id, pages[1].id)), [1, 3]);
  assert.deepEqual(marks(store, store.putBack(id, pages[1], 1)), [1, 2, 3]);
  assert.throws(() => store.putBack(id, { ...pages[1], id: '../../../x' }, 0));
  assert.throws(() => store.file(id, '../scan', 'photo'));
  assert.throws(() => store.get('../x'));
}));

test('an unfinished document waits; a saved or discarded one is kept a month, and comes back whole', () => shelf((store, root, clock) => {
  const { id } = store.begin('Handout');
  store.addPhoto(id, photo(1));
  store.begin('Empty');
  assert.deepEqual(new ScanStore(root, () => clock.now).list().map(item => [item.name, item.pages]), [['Handout', 1]]);
  store.close(id, 'saved', { workId: 'w', file: 'f.pdf', pages: 1, attached: false });
  assert.deepEqual(store.list(), []);
  assert.throws(() => store.addPhoto(id, photo(2)));
  assert.deepEqual(store.unread().map(item => item.id), [id]);
  store.noteRead(id, true);
  assert.deepEqual(store.unread(), []);
  assert.equal(store.reopen(id)?.workId, 'w');
  assert.equal(store.list().length, 1);
  store.close(id, 'gone');
  clock.now = new Date('2027-01-20T09:00:00Z');
  store.list();
  assert.deepEqual(fs.readdirSync(root), [id]);
  clock.now = new Date('2027-01-28T09:00:00Z');
  store.list();
  assert.deepEqual(fs.readdirSync(root), []);
}));

test('the PDF holds each picture as it is, one a page, with its name in Arabic', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-')), file = path.join(folder, 'a.pdf');
  try {
    // The smallest true JPEG: one grey point.
    const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
    await writePicturePdf(file, [{ read: () => jpeg, width: 2480, height: 3508 }, { read: async () => jpeg, width: 3508, height: 2480 }], 'ملزمة (1)');
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const document = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
    assert.equal(document.numPages, 2);
    assert.deepEqual((await document.getPage(1)).view.map(Math.round), [0, 0, 595, 842]);
    assert.deepEqual((await document.getPage(2)).view.map(Math.round), [0, 0, 842, 595]);
    assert.equal(((await document.getMetadata()).info as { Title: string }).Title, 'ملزمة (1)');
    await document.destroy();
    await assert.rejects(writePicturePdf(file, [{ read: () => jpeg, width: 1, height: 1 }], 'x'), /EEXIST/u);
    await assert.rejects(writePicturePdf(path.join(folder, 'b.pdf'), [], 'x'));
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});
