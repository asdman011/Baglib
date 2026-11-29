import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { strFromU8, unzipSync } from 'fflate';
import { ShamelaBooksService } from '../../src/main/services/shamela/shamela-books.service';
import { shamelaTitle } from '../../src/shared/shamela-books';
import { cardFields, shamelaEpub } from '../../src/main/services/shamela/shamela-epub';
import { PageError, readTextPages, unsnappy } from '../../src/main/services/shamela/parquet-pages';

const fixtures = path.resolve('tests/fixtures/shamela');
const file = fs.readFileSync(path.join(fixtures, 'train-category-001.parquet'));
const rows = JSON.parse(gunzipSync(fs.readFileSync(path.join(fixtures, 'rows.json.gz'))).toString('utf8')) as [string, string | null, string, string, string | null][];
const none = (value: string | null) => value === null || value === 'None' || value === '' ? null : value;
const expected = (id: string) => rows.filter(row => row[0] === id).map(([, volume, page, text, notes]) => ({ volume: none(volume), page: none(page), text: none(text) ?? '', notes: none(notes) }));

type Answer = (from: number, to: number, count: number) => Response | Promise<Response>;
const serve = (from: number, to: number) => new Response(new Uint8Array(file.subarray(from, to + 1)), { status: 206 });
function service(answer: Answer = serve, catalogue = path.join(fixtures, 'catalogue.json.gz')) {
  const asked: string[] = [];
  const bytes: number[] = [];
  const made = new ShamelaBooksService(catalogue, {
    origin: 'https://source.test', wait: async () => {},
    fetch: async (url, init) => {
      asked.push(url);
      const [from, to] = /^bytes=(\d+)-(\d+)$/u.exec(init.headers.Range)!.slice(1).map(Number);
      bytes.push(to - from + 1);
      if (init.signal.aborted) throw init.signal.reason;
      return answer(from, to, asked.length);
    },
  });
  return { made, asked, bytes };
}
const free = new AbortController().signal;

test('KEY-495: every book comes out exactly as the dataset holds it, from its own bytes only', async () => {
  const { made, asked, bytes } = service();
  for (const id of [11, 22, 33, 44]) {
    const from = bytes.length;
    let received = 0;
    const { pages } = await made.read(id, free, count => { received += count; });
    assert.deepEqual(pages, expected(String(id)), String(id));
    const total = bytes.slice(from).reduce((sum, count) => sum + count, 0);
    assert.equal(received, total);
    assert.equal(made.catalogue().books.find(book => book.id === id)!.bytes, total);
  }
  // A small book asks for less than the file; no request is unbounded and all name one fixed version.
  assert.ok(made.catalogue().books[0].bytes < file.length / 2);
  assert.ok(asked.every(url => url === 'https://source.test/datasets/test/books/resolve/r1/data/train-category-001.parquet'));
});

test('KEY-495: the table lists every book, with a link and its place for those that have text', () => {
  const { made } = service();
  const { books, sections } = made.catalogue();
  assert.deepEqual(sections, ['العقيدة']);
  assert.deepEqual(books.map(book => [book.id, book.pages, book.volumes, book.author, book.death]), [[11, 5, 1, 'مؤلف', 310], [22, 900, 2, 'مؤلف', 310], [33, 700, 1, 'مؤلف', 310], [44, 40, 1, 'مؤلف', 310], [55, 0, 0, '', 0]]);
  assert.equal(books[1].printed, 'العنوان المطبوع');
  const lines = made.csv().trimEnd().split('\r\n');
  assert.equal(lines.length, 6);
  assert.ok(lines[0].startsWith('﻿Shamela number,'));
  assert.ok(lines[2].includes('https://shamela.ws/book/22') && lines[2].includes('/resolve/r1/data/train-category-001.parquet'));
  assert.ok(lines[5].startsWith('55,كتاب بلا نص,') && !lines[5].includes('huggingface'));
});

test('KEY-495: a source that no longer matches, fails or is cancelled never becomes a book', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'shamela-'));
  try {
    const error = async (answer: Answer) => (await service(answer).made.download(22, folder)).error;
    assert.equal(await error(() => new Response('', { status: 404 })), 'changed');
    assert.equal(await error(() => new Response('whole file', { status: 200 })), 'changed');
    assert.equal(await error(() => new Response('', { status: 429 })), 'rate-limited');
    assert.equal(await error(() => { throw new TypeError('fetch failed'); }), 'offline');
    assert.equal(await error((from, to) => new Response(new Uint8Array(to - from + 1), { status: 206 })), 'unreadable');
    assert.equal(await error((from, to) => new Response(new Uint8Array(to - from), { status: 206 })), 'offline');
    assert.equal((await service().made.download(55, folder)).error, 'not-found');
    assert.equal((await service().made.download(99, folder)).error, 'not-found');
    // Another book's rows at this place: the file changed under the table.
    const raw = JSON.parse(gunzipSync(fs.readFileSync(path.join(fixtures, 'catalogue.json.gz'))).toString('utf8'));
    raw.books[1][0] = 23;
    const moved = path.join(folder, 'moved.json.gz');
    fs.writeFileSync(moved, gzipSync(JSON.stringify(raw)));
    assert.equal((await service(serve, moved).made.download(23, folder)).error, 'changed');
    const { made } = service(async (from, to) => { made.cancel(22); await Promise.resolve(); return serve(from, to); });
    assert.equal((await made.download(22, folder)).error, 'cancelled');
    assert.deepEqual(fs.readdirSync(folder), ['moved.json.gz']);
    // A short break is tried again, and the progress never passes the total.
    const again = service((from, to, count) => count <= 2 ? new Response('', { status: 503 }) : serve(from, to));
    let last = 0;
    const result = await again.made.download(22, folder, status => { last = status.received / status.total; });
    assert.equal(result.success, true);
    assert.equal(last, 1);
    assert.equal(result.pages, 900);
    assert.equal(result.publisher, 'دار الاختبار ، بيروت');
    // A second copy never replaces the first.
    const second = await service().made.download(22, folder);
    assert.notEqual(second.filePath, result.filePath);
    assert.ok(!fs.readdirSync(folder).some(name => name.endsWith('.part')));
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

test('KEY-495: the EPUB keeps every word, the printed pages, notes and headings', async () => {
  const { made } = service();
  const { book, section, pages } = await made.read(22, free);
  const { data } = shamelaEpub(book, section, pages, new Date('2026-11-29T00:00:00Z'));
  const zip = unzipSync(data);
  const names = Object.keys(zip);
  assert.equal(names[0], 'mimetype');
  const read = (name: string) => strFromU8(zip[name]);
  const texts = names.filter(name => /text-\d+/u.test(name));
  const all = texts.map(read).join('\n');
  const plain = all.replace(/<[^>]+>/gu, ' ').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&amp;/gu, '&').replace(/\s+/gu, ' ');
  for (const page of pages.filter(item => item.page)) for (const part of page.text.split(/[‌‍]+(?: [‌‍]+)+/u)) assert.ok(plain.includes(part.replace(/\s+/gu, ' ').trim()), part);
  assert.ok(plain.includes('فصل <وسط> & آخر'));
  const opf = read('OEBPS/content.opf'), nav = read('OEBPS/nav.xhtml'), ncx = read('OEBPS/toc.ncx');
  assert.match(opf, /page-progression-direction="rtl"/u);
  assert.match(opf, /<dc:title>العنوان المطبوع<\/dc:title>.*<dc:creator>مؤلف<\/dc:creator><dc:publisher>دار الاختبار ، بيروت/su);
  assert.equal((opf.match(/<itemref /gu) ?? []).length, texts.length);
  // Every link of the contents and the page list reaches something.
  const ids = new Map(texts.map(name => [name.slice(6), new Set([...read(name).matchAll(/ id="([^"]+)"/gu)].map(match => match[1]))]));
  const links = [...(nav + ncx).matchAll(/(?:href|src)="(text-[^"]+)"/gu)].map(match => match[1]);
  assert.ok(links.length > 800);
  for (const link of links) { const [name, id] = link.split('#'); assert.ok(ids.has(name) && (!id || ids.get(name)!.has(id)), link); }
  assert.ok(nav.includes('الجزء 1') && nav.includes('الجزء 2') && nav.includes('>2/7<') && all.includes('[ج 2 ص 7]'));
  assert.equal(shamelaTitle({ title: 'صحيح البخاري - ط السلطانية', printed: 'صحيح البخاري' }), 'صحيح البخاري - ط السلطانية');
  assert.equal(shamelaTitle({ title: 'المدونة', printed: 'المدونة الكبرى' }), 'المدونة الكبرى');
  // The card is shown once, field by field, and the notes keep the printed number only.
  assert.equal(all.split('الناشر : دار الاختبار').length, 2);
  assert.ok(/<aside class="notes"[^>]*>\n<p>\(1\) /u.test(all) && !/<p>1\. \(1\)/u.test(all));
  for (const name of names.filter(item => /\.(?:xhtml|opf|ncx)$/u.test(item))) assert.ok(!/&(?!amp;|lt;|gt;|quot;)/u.test(read(name)), name);
  assert.deepEqual(cardFields('أ : 1 ب : 2\nب : 2'), ['أ : 1', 'ب : 2']);
});

test('KEY-495: a damaged page is refused', () => {
  assert.equal(Buffer.from(unsnappy(Uint8Array.from([8, 4, 97, 98, 22, 2, 0]), 8)).toString('latin1'), 'abababab');
  for (const bad of [[8, 4, 97, 98], [8, 22, 9, 0], [5]]) assert.throws(() => unsnappy(Uint8Array.from(bad), 8), PageError);
  assert.throws(() => readTextPages(Uint8Array.from(file.subarray(4, 60))), PageError);
});
