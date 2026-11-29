import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { strFromU8, unzipSync } from 'fflate';
import { ShamelaBooksService } from '../../src/main/services/shamela/shamela-books.service';
import { shamelaTitle } from '../../src/shared/shamela-books';
import { cardFields, flatBook, printedPage, shamelaEpub } from '../../src/main/services/shamela/shamela-epub';
import { contentsTree, ShamelaLocal } from '../../src/main/services/shamela/shamela-local';
import { renderFlatPage, renderPage, spellSigns } from '../../src/main/services/shamela/shamela-markup';
import { PageError, readTextPages, unsnappy } from '../../src/main/services/shamela/parquet-pages';
import { paginateBookSections, printedSections } from '../../src/renderer/libs/reader/epub-paginator';
import { shamelaFixture } from '../helpers/shamela-parquet';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shamela-'));
after(() => fs.rmSync(home, { recursive: true, force: true }));
const { file, rows, raw, catalogue: table } = shamelaFixture(home);
const none = (value: string | null) => value === null || value === 'None' || value === '' ? null : value;
const expected = (id: string) => rows.filter(row => row[0] === id).map(([, volume, page, text, notes]) => ({ volume: none(volume), page: none(page), text: none(text) ?? '', notes: none(notes) }));
const nowhere = new ShamelaLocal(() => null);

type Answer = (from: number, to: number, count: number) => Response | Promise<Response>;
const serve = (from: number, to: number) => new Response(new Uint8Array(file.subarray(from, to + 1)), { status: 206 });
function service(answer: Answer = serve, catalogue = table, local = nowhere) {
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
  }, local);
  return { made, asked, bytes };
}
const free = new AbortController().signal;
const folder = () => fs.mkdtempSync(path.join(home, 'd-'));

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
  assert.ok(made.catalogue().books[0].bytes < file.length / 2);
  assert.ok(asked.every(url => url === 'https://source.test/datasets/test/books/resolve/r1/data/train-category-001.parquet'));
});

test('KEY-495: the table lists every book, with a link and its place for those that have text', () => {
  const { made } = service();
  const { books, sections } = made.catalogue();
  assert.deepEqual(sections, ['العقيدة']);
  assert.deepEqual(books.map(book => [book.id, book.pages, book.volumes, book.author, book.death]), [[11, 5, 1, 'مؤلف', 310], [22, 300, 2, 'مؤلف', 310], [33, 160, 1, 'مؤلف', 310], [44, 40, 1, 'مؤلف', 310], [55, 0, 0, '', 0]]);
  assert.equal(books[1].printed, 'العنوان المطبوع');
  const lines = made.csv().trimEnd().split('\r\n');
  assert.equal(lines.length, 6);
  assert.ok(lines[0].startsWith('﻿Shamela number,'));
  assert.ok(lines[2].includes('https://shamela.ws/book/22') && lines[2].includes('/resolve/r1/data/train-category-001.parquet'));
  assert.ok(lines[5].startsWith('55,كتاب بلا نص,') && !lines[5].includes('huggingface'));
});

test('KEY-495: a source that no longer matches, fails or is cancelled never becomes a book', async () => {
  const at = folder();
  const error = async (answer: Answer) => (await service(answer).made.download(22, at)).error;
  assert.equal(await error(() => new Response('', { status: 404 })), 'changed');
  assert.equal(await error(() => new Response('whole file', { status: 200 })), 'changed');
  assert.equal(await error(() => new Response('', { status: 429 })), 'rate-limited');
  assert.equal(await error(() => { throw new TypeError('fetch failed'); }), 'offline');
  assert.equal(await error((from, to) => new Response(new Uint8Array(to - from + 1), { status: 206 })), 'unreadable');
  assert.equal(await error((from, to) => new Response(new Uint8Array(to - from), { status: 206 })), 'offline');
  assert.equal((await service().made.download(55, at)).error, 'not-found');
  assert.equal((await service().made.download(99, at)).error, 'not-found');
  // Another book's rows at this place: the file changed under the table.
  const moved = path.join(home, 'moved.json');
  fs.writeFileSync(moved, JSON.stringify({ ...raw, books: raw.books.map(book => book[0] === 22 ? [23, ...book.slice(1)] : book) }));
  assert.equal((await service(serve, moved).made.download(23, at)).error, 'changed');
  const { made } = service(async (from, to) => { made.cancel(22); await Promise.resolve(); return serve(from, to); });
  assert.equal((await made.download(22, at)).error, 'cancelled');
  assert.deepEqual(fs.readdirSync(at), []);
  // A short break is tried again, and the progress never passes the total.
  const again = service((from, to, count) => count <= 2 ? new Response('', { status: 503 }) : serve(from, to));
  let last = 0;
  const result = await again.made.download(22, at, status => { last = status.received / status.total; });
  assert.deepEqual([result.success, result.source, last, result.pages, result.publisher], [true, 'dataset', 1, 298, 'دار الاختبار ، بيروت']);
  const second = await service().made.download(22, at);
  assert.notEqual(second.filePath, result.filePath);
  assert.ok(!fs.readdirSync(at).some(name => name.endsWith('.part')));
});

/** A whole made-up Shamela: master.db, one book, and its text in place of the Lucene store. */
function shamela(text: Record<string, { body?: string; foot?: string }>, titles: Record<string, string>, book: { pages: [number, string | null, number | null][]; titles: [number, number, number][]; alias?: [number, number, number][] }, meta = '{}') {
  const database = path.join(folder(), 'database');
  fs.mkdirSync(path.join(database, 'book', '022'), { recursive: true });
  const master = new Database(path.join(database, 'master.db'));
  master.exec('CREATE TABLE book (book_id INTEGER, major_ondisk INTEGER, meta_data TEXT)');
  master.prepare('INSERT INTO book VALUES (22, 1, ?), (33, 1, NULL), (44, 0, NULL)').run(meta);
  master.close();
  const db = new Database(path.join(database, 'book', '022', '22.db'));
  db.exec('CREATE TABLE page (id INTEGER, part TEXT, page INTEGER); CREATE TABLE title (id INTEGER, page INTEGER, parent INTEGER)');
  for (const row of book.pages) db.prepare('INSERT INTO page VALUES (?,?,?)').run(...row);
  for (const row of book.titles) db.prepare('INSERT INTO title VALUES (?,?,?)').run(...row);
  if (book.alias) { db.exec('CREATE TABLE alias (this_id INTEGER, book_id INTEGER, page_id INTEGER)'); for (const row of book.alias) db.prepare('INSERT INTO alias VALUES (?,?,?)').run(...row); }
  db.close();
  const before = fs.readFileSync(path.join(database, 'master.db'));
  const documents = (directory: string) => {
    const store = path.basename(directory);
    if (store === 'page') return Object.entries(text).map(([id, value]) => ({ id, ...value }));
    if (store === 'title') return Object.entries(titles).map(([id, body]) => ({ id, body }));
    return [{ id: '22', body_store: 'الكتاب: كتاب\rالناشر: دار من الشاملة\r_________\rتنبيه' }];
  };
  return { local: new ShamelaLocal(() => database, documents as never), database, untouched: () => fs.readFileSync(path.join(database, 'master.db')).equals(before) && fs.readdirSync(database).sort().join() === 'book,master.db' };
}
const sample = () => shamela({
  '22-1': { body: '<span data-type="title" id=toc-1>كتاب الطهارة</span>\r<span data-type="title" id=toc-2>١ - باب</span>\rنص أول', foot: '(¬١) حاشية' },
  '22-2': { body: 'ثان' }, '22-3': { body: 'ثالث' }, '7-9': { body: '<span data-type="title" id=toc-1>من كتاب آخر</span>' }, '99-1': { body: 'لا يُقرأ' },
}, { '22-1': 'كتاب الطهارة', '22-2': '١ - باب ﷺ', '22-3': 'باب بلا موضع', '99-1': 'لا' },
{ pages: [[1, 'المقدمة', 5], [2, '1', 1], [3, '1', null], [4, '2', 1]], titles: [[1, 1, 0], [2, 1, 1], [3, 2, 1]], alias: [[4, 7, 9]] });

test('KEY-495: a book in the user\'s Shamela is taken from it, page for page, and nothing there changes', async () => {
  const at = folder();
  const { local, untouched } = sample();
  const { made, asked } = service(serve, table, local);
  assert.deepEqual(made.onDisk(), { books: [22], program: false });
  const result = await made.download(22, at);
  assert.deepEqual([result.success, result.source, result.pages, result.publisher, asked.length], [true, 'shamela', 4, 'دار من الشاملة', 0]);
  assert.ok(untouched());
  const zip = unzipSync(new Uint8Array(fs.readFileSync(result.filePath!)));
  const read = (name: string) => strFromU8(zip[`OEBPS/${name}`]);
  const pages = printedSections(read('text-0002.xhtml').replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/gu, ''))!;
  assert.deepEqual(pages.map(page => page.label), ['المقدمة ص ٥', 'ج ١ ص ١', '١', 'ج ٢ ص ١']);
  assert.deepEqual(pages.map(page => page.heading), ['١ - باب صلى الله عليه وسلم', 'باب بلا موضع', 'باب بلا موضع', 'باب بلا موضع']);
  assert.match(pages[0].html, /<h3><b id="toc-1">كتاب الطهارة<\/b><\/h3>\n<h3><b id="toc-2">١ - باب<\/b><\/h3>\n<p>نص أول<\/p>\n<hr\/>\n<div class="notes">\n<p><small>\(١\) حاشية<\/small><\/p>/u);
  // A page of another book keeps its text but not its heading numbers.
  assert.ok(pages[3].html.includes('من كتاب آخر') && !pages[3].html.includes('toc-1'));
  const nav = read('nav.xhtml');
  assert.match(nav, /كتاب الطهارة<\/a><ol>\n<li><a href="text-0002\.xhtml#toc-2">١ - باب صلى الله عليه وسلم<\/a><\/li>\n<li><a href="text-0002\.xhtml#pg-2">باب بلا موضع/u);
  assert.ok(!/لا يُقرأ/u.test(read('text-0002.xhtml')));
});

test('KEY-495: a half-downloaded Shamela book is refused, and a cancelled one leaves nothing', async () => {
  const at = folder();
  const half = shamela({ '22-1': { body: 'نص' } }, {}, { pages: [[1, null, 1], [2, null, 2]], titles: [] });
  assert.equal((await service(serve, table, half.local).made.download(22, at)).error, 'incomplete');
  assert.equal((await service(serve, table, half.local).made.download(33, at)).source, 'dataset');
  const none = new ShamelaLocal(() => { throw new Error('drive gone'); });
  assert.deepEqual(none.books(), []);
  assert.equal(fs.readdirSync(at).length, 1);
});

test('KEY-495: marks become what Shamela shows', () => {
  const page = (body: string, foot = '', shorts = {}) => renderPage(body, foot, shorts).html;
  // Narrator links and hadith marks go, their words stay; paragraphs are kept.
  assert.equal(page('١ - <a href="inr://man-3654">الحميدي </a>،  قال: <hadeeth-1>«نص».\r <hadeeth>ثان'), '<p>١ - الحميدي ،  قال: «نص».</p>\n<p>ثان</p>');
  // A note's number is raised in the text and level at the start of its note.
  assert.equal(page('عائشة (¬1) زوج', '(¬1) حاشية\rتتمة'), '<p>عائشة<sup>(1)</sup> زوج</p>\n<hr/>\n<div class="notes">\n<p><small>(1) حاشية</small></p>\n<p><small>تتمة</small></p>\n</div>');
  assert.equal(page('ذكر (١) هنا', '(١) انظر'), '<p>ذكر (١) هنا</p>\n<hr/>\n<div class="notes">\n<p><small>(١) انظر</small></p>\n</div>');
  assert.equal(page('في ⦗٤١⦘ البيت'), '<p>في ⦗ص: ٤١⦘ البيت</p>');
  assert.equal(page('متن\r\rــ\rشرح\r_________\rذيل'), '<p>متن</p>\n<hr/>\n<p>شرح</p>\n<hr/>\n<p>ذيل</p>');
  // Headings: alone on the line, inside a line, over two lines, and with a note's number beside them.
  assert.equal(page('٦ -<span data-type="title" id=toc-3> قال الفند</span>'), '<p>٦ -<b id="toc-3"> قال الفند</b></p>');
  assert.equal(page("<span data-type='title' id=toc-8>باب </span>(¬١)"), '<h3><b id="toc-8">باب </b><sup>(١)</sup></h3>');
  assert.equal(page('<span data-type="title" id=toc-1>[كتاب] [</span><span data-type="title" id=toc-2>ما جاء]</span>'), '<h3><b id="toc-1">[كتاب] [</b><b id="toc-2">ما جاء]</b></h3>');
  assert.equal(page('<span data-type="title" id=toc-1>أول\rثان</span>\rنص'), '<h3><b id="toc-1">أول</b></h3>\n<h3><b>ثان</b></h3>\n<p>نص</p>');
  // Note groups have the book's own names.
  assert.equal(page('نص', '(¬1) أ\r\r<s1>\rمعنى', { 1: '[معاني الكلمات]' }), '<p>نص</p>\n<hr/>\n<div class="notes">\n<p><small>(1) أ</small></p>\n<h3><b>[معاني الكلمات]</b></h3>\n<p><small>معنى</small></p>\n</div>');
  // Notes are the page when there is no body; leftovers of marks are hidden, Arabic in angle brackets is kept.
  assert.equal(page('', 'مقدمة'), '<p>مقدمة</p>');
  assert.equal(page('&lt;/  ToRem&gt;  بسم الله'), '<p>بسم الله</p>');
  assert.equal(page('١ - &lt;أ، خ، م&gt; &amp; آخر'), '<p>١ - &lt;أ، خ، م&gt; &amp; آخر</p>');
  assert.equal(page('أ, ب ... ج .. د'), '<p>أ، ب … ج .. د</p>');
  // Signs BagLib's font lacks are written out; the ones it has stay.
  assert.equal(page('عمر </a>\uFD41 على، وعلي\uFD42. ثم \uFDFA'), '<p>عمر  رضي الله عنه على، وعلي رضي الله عنها. ثم \uFDFA</p>');
  assert.equal(page(''), '');
  assert.equal(spellSigns('رسول الله ﷺ ﵁'), 'رسول الله صلى الله عليه وسلم رضي الله عنه');
  assert.deepEqual([printedPage('2', '113'), printedPage(null, '5'), printedPage('المقدمة', '3'), printedPage(null, null)], ['ج ٢ ص ١١٣', 'ص ٥', 'المقدمة ص ٣', '']);
});

test('KEY-495: the contents keep their nesting, and a circle cannot trap them', () => {
  const names = new Map([[1, 'أ'], [2, 'ب'], [3, 'ج'], [4, 'د'], [5, 'ه']]);
  const tree = contentsTree([{ id: 2, page: 1, parent: 1 }, { id: 1, page: 1, parent: 0 }, { id: 3, page: 2, parent: 2 }, { id: 4, page: 3, parent: 5 }, { id: 5, page: 3, parent: 4 }, { id: 6, page: 3, parent: 0 }], names, new Map([[3, '2']]));
  const shape = (entries: typeof tree): unknown[] => entries.map(entry => entry.inner.length ? [entry.text, shape(entry.inner)] : entry.text);
  assert.deepEqual(shape(tree), [['أ', [['ب', ['ج']]]], 'د', 'ه']);
  assert.equal(tree[0].inner[0].inner[0].anchor, 'toc-3');
});

test('KEY-495: the simplified text gets back its digits and the notes\' numbers, and only where the page shows them', () => {
  const none = () => null;
  assert.equal(renderFlatPage('سنة 1300 (1) ثم (2)', '1. (1) أول\n2. ثان 34', none), '<p>سنة ١٣٠٠ (١) ثم (٢)</p>\n<hr/>\n<div class="notes">\n<p><small>(١) أول</small></p>\n<p><small>(٢) ثان ٣٤</small></p>\n</div>');
  assert.equal(renderFlatPage('لا أرقام', '1. أول', none), '<p>لا أرقام</p>\n<hr/>\n<div class="notes">\n<p><small>أول</small></p>\n</div>');
  assert.equal(renderFlatPage('', '1. [2] . نص', none), '<p>[٢]  نص</p>');
  assert.equal(renderFlatPage('‌ ‌باب كذا', null, () => 'h-1'), '<p id="h-1">باب كذا</p>');
});

test('KEY-495: both kinds of EPUB keep every word, one printed page to a page, and every link leads somewhere', async () => {
  const { made } = service();
  const { book, section, pages } = await made.read(22, free);
  const flat = flatBook(book, section, pages);
  assert.equal(flat.pages.length, 298);
  for (const epub of [flat, await sample().local.read(book, section, free)]) {
    const zip = unzipSync(shamelaEpub(epub, new Date('2026-11-29T00:00:00Z')).data);
    const names = Object.keys(zip);
    assert.equal(names[0], 'mimetype');
    const read = (name: string) => strFromU8(zip[name]);
    const texts = names.filter(name => /text-\d+/u.test(name));
    const bodies = texts.map(name => read(name).replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/gu, ''));
    const all = bodies.flatMap(body => printedSections(body)!);
    assert.equal(all.length, epub.pages.length + 1);
    epub.pages.forEach((page, index) => assert.ok(all[index + 1].html.includes(page.html)));
    assert.match(read('OEBPS/content.opf'), /page-progression-direction="rtl"/u);
    const ids = new Map(texts.map((name, index) => [name.slice(6), new Set([...bodies[index].matchAll(/ id="([^"]+)"/gu)].map(match => match[1]))]));
    const links = [...(read('OEBPS/nav.xhtml') + read('OEBPS/toc.ncx')).matchAll(/(?:href|src)="(text-[^"]+)"/gu)].map(match => match[1]);
    assert.ok(links.length > epub.pages.length);
    for (const link of links) { const [name, id] = link.split('#'); assert.ok(ids.get(name)?.has(id), link); }
    for (const name of names.filter(item => /\.(?:xhtml|opf|ncx)$/u.test(item))) assert.ok(!/&(?!amp;|lt;|gt;|quot;)/u.test(read(name)), name);
  }
  assert.ok(flat.pages[2].html.includes('فصل &lt;وسط&gt; &amp; آخر'));
  assert.deepEqual(flat.contents.map(entry => entry.text), ['الجزء ١', 'الجزء ٢']);
  assert.deepEqual(cardFields('أ : 1 ب : 2\nب : 2'), ['أ : 1', 'ب : 2']);
  assert.equal(shamelaTitle({ title: 'صحيح البخاري - ط السلطانية', printed: 'صحيح البخاري' }), 'صحيح البخاري - ط السلطانية');
  assert.equal(shamelaTitle({ title: 'المدونة', printed: 'المدونة الكبرى' }), 'المدونة الكبرى');
});

test('KEY-495: the reader shows one printed page as one page, however long, and other books as before', async () => {
  const long = `<p>${'كلمة '.repeat(1200)}</p>`;
  const section = (id: string, html: string) => ({ id, size: 1, loadText: async () => html });
  const { pages, tocMap } = await paginateBookSections([
    section('a.xhtml', `<section id="pg-1" data-printed-page="ج ١ ص ١" data-label="باب &amp; آخر"><h3><span id="toc-1">باب</span></h3><p>أ</p><p>ب</p></section>\n<section id="pg-2" data-printed-page="ج ١ ص ٢">${long}</section>\n<section id="pg-3" data-printed-page=""><p>بلا رقم</p></section>`),
    section('b.xhtml', `<section><p>عادي</p></section>${long}${long}`),
  ], [{ id: 1, label: 'باب', href: 'a.xhtml#toc-1' }, { id: 2, label: 'ثان', href: 'a.xhtml#pg-2' }] as never);
  assert.deepEqual(pages.slice(0, 3).map(page => page.printedPage), ['ج ١ ص ١', 'ج ١ ص ٢', undefined]);
  assert.equal(pages[0].chapterLabel, 'باب & آخر');
  assert.equal(pages[0].text, 'باب\n\nأ\n\nب');
  assert.ok(pages[1].text.length > 5000 && pages.length > 4);
  assert.ok(pages.slice(3).every(page => page.printedPage === undefined));
  assert.deepEqual([tocMap.get(1), tocMap.get(2)], [1, 2]);
});

test('KEY-495: a damaged page is refused', () => {
  assert.equal(Buffer.from(unsnappy(Uint8Array.from([8, 4, 97, 98, 22, 2, 0]), 8)).toString('latin1'), 'abababab');
  for (const bad of [[8, 4, 97, 98], [8, 22, 9, 0], [5]]) assert.throws(() => unsnappy(Uint8Array.from(bad), 8), PageError);
  assert.throws(() => readTextPages(Uint8Array.from(file.subarray(4, 60))), PageError);
});
