import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ContentFtsRepository } from '../../src/main/database/repositories/content-fts.repository';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { BookIndexer } from '../../src/main/services/search/book-indexer';
import { foldForSearch, ftsMatch, ftsSnippet, parseFtsQuery } from '../../src/shared/utils/fts-query';

const open = () => {
  const db = new Database(':memory:');
  runMigrations(db, migrations);
  const book = (id: string, file = '', format = 'PDF') => {
    db.prepare("INSERT INTO work (id, title, work_type_id) VALUES (?, ?, 'wt-book')").run(id, id);
    db.prepare('INSERT INTO edition (id, work_id) VALUES (?, ?)').run('e' + id, id);
    db.prepare("INSERT INTO source (id, edition_id, source_type) VALUES (?, ?, 'file')").run('s' + id, 'e' + id);
    db.prepare('INSERT INTO file_source_detail (source_id, file_path, file_format) VALUES (?, ?, ?)').run('s' + id, file, format);
  };
  return { db, repo: new ContentFtsRepository(db), book };
};
const pages = (repo: ContentFtsRepository, query: string) => repo.searchLibrary(query).map(row => row.pageNumber).sort((a, b) => a - b);

test('KEY-504: folding', () => {
  assert.equal(foldForSearch('ﺍﻟﺘﺄﻣﻴﻦ'), foldForSearch('التأمين'));
  assert.equal(foldForSearch('القـُرْآنِ'), 'القران');
  assert.equal(foldForSearch('ٱلصَّلَوٰة'), 'الصلوه');
  assert.equal(foldForSearch('الإسلامي'), foldForSearch('الاسلامی'));
  assert.equal(foldForSearch('ḥadīth Qurʾān ʿAlī'), 'hadith quran ali');
  assert.equal(foldForSearch('Qur’an, Ka\'ba, don’t, author’s, O’Brien'), 'quran, kaba, don’t, author’s, o’brien');
  assert.equal(foldForSearch('٢٨٦ و۱۲'), '286 و12');
  assert.equal(foldForSearch('ﷲ'), 'الله');
});

test('KEY-504: what a reader types finds what the page says', () => {
  const { repo, book } = open();
  book('b');
  repo.indexBook('b', [
    { pageNumber: 1, content: 'وَالجِهَادُ في سبيل الله' }, { pageNumber: 2, content: 'حكم جهاد الدفع' }, { pageNumber: 3, content: 'ﺍﻟﺘﺄﻣﻴﻦ ﺍﻹﺳﻼﻣﻲ وضوابطه' },
    { pageNumber: 4, content: 'The Qur’an and the ḥadīth of ʿAlī' }, { pageNumber: 5, content: 'صحيح الإمام البخاري' }, { pageNumber: 6, content: 'رواه البخاري وهو صحيح' },
    { pageNumber: 7, content: 'والله أعلم وبالله التوفيق' }, { pageNumber: 8, content: 'ولد سنة ٢٨٦ للهجرة' }, { pageNumber: 9, content: 'Περὶ χρείας μορίων' },
  ]);
  assert.deepEqual(pages(repo, 'جهاد'), [1, 2]);
  assert.deepEqual(pages(repo, 'الجهاد'), [1, 2]);
  assert.deepEqual(pages(repo, '"جهاد"'), [2], 'in quotation marks as it is');
  assert.deepEqual(pages(repo, 'التأمين الاسلامي'), [3]);
  assert.deepEqual(pages(repo, 'Quran'), [4]);
  assert.deepEqual(pages(repo, "qur'an hadith"), [4]);
  assert.deepEqual(pages(repo, 'ḥadīth'), [4]);
  assert.deepEqual(pages(repo, 'صحيح البخاري'), [5, 6]);
  assert.deepEqual(pages(repo, '«صحيح الإمام»'), [5]);
  assert.deepEqual(pages(repo, 'الله'), [1, 7]);
  assert.deepEqual(pages(repo, 'ولد'), [8], 'short words are left as they are');
  assert.deepEqual(pages(repo, '286'), [8]);
  assert.deepEqual(pages(repo, 'χρειας'), [9]);
  assert.deepEqual(pages(repo, 'تأم* OR Qur*'), [4], 'a prefix does not begin with the article');
  assert.deepEqual(pages(repo, 'البخاري NOT رواه'), [5]);
});

test('KEY-504: no query breaks the search', () => {
  const { repo, book } = open();
  book('b');
  repo.indexBook('b', [{ pageNumber: 1, content: 'alpha beta c++ a-b (x) AND' }]);
  for (const query of ['AND', 'OR alpha', 'alpha AND', 'alpha AND OR beta', 'NOT', '(alpha', 'alpha)', '"alpha', '""', '*', 'alpha*beta', 'a:b', 'col:alpha', '^alpha', 'NEAR(alpha beta)', "'", '-', 'c++', '{alpha}']) assert.ok(Array.isArray(repo.searchLibrary(query)), query);
  assert.deepEqual(pages(repo, 'OR alpha'), [1]);
  assert.deepEqual(pages(repo, '"alpha'), [1]);
  assert.deepEqual(pages(repo, 'a-b'), [1]);
  assert.equal(ftsMatch(parseFtsQuery('***')), null);
});

test('KEY-504: the snippet shows what was found, as it is written', () => {
  const text = 'مقدمة طويلة '.repeat(40) + 'وَالجِهَادُ <img src=x> في سبيل الله ' + 'خاتمة '.repeat(40);
  const parts = ftsSnippet(text, parseFtsQuery('جهاد سبيل'));
  assert.deepEqual(parts.filter(part => part.hit).map(part => part.text), ['وَالجِهَادُ', 'سبيل']);
  assert.ok(parts.map(part => part.text).join('').includes('<img src=x>'), 'text stays text');
  assert.equal(ftsSnippet('short', parseFtsQuery('zzz'))[0].hit, false);
  assert.ok(!fs.readFileSync('src/renderer/components/search/SearchHubModal.tsx', 'utf8').includes('dangerouslySetInnerHTML'));
});

test('KEY-504: pages are put beside the others, and a book is read whole, once', async () => {
  const { db, repo, book } = open();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'key504-'));
  try {
    const file = path.join(folder, 'a.pdf'); fs.writeFileSync(file, 'x');
    book('a', file); book('new', file); book('scan', file); book('gone', path.join(folder, 'none.pdf')); book('epub', file, 'EPUB');
    repo.indexBook('a', [{ pageNumber: 2, content: 'recognised by hand' }, { pageNumber: 99, content: 'of another file' }]);
    db.prepare("INSERT INTO app_settings (key, value) VALUES ('ocrPage:sa:p2', '{}')").run();
    repo.putPages('a', [{ pageNumber: 3, content: 'third' }]);
    assert.equal(repo.getIndexedPagesCount('a'), 3);
    db.prepare("UPDATE book_content_fts SET normalized_content = 'old'").run();
    const read: string[] = [];
    let scan = false;
    const indexer = new BookIndexer(() => db, async name => { read.push(name); return { text: scan ? '' : '\n---PAGE_SPLIT_MARKER---\nfirst page\n---PAGE_SPLIT_MARKER---\nfrom the file\n---PAGE_SPLIT_MARKER---\n12 34\n---PAGE_SPLIT_MARKER---\nfourth page', numpages: 4, info: {}, isScannedImagePdf: scan, avgCharsPerPage: 0, totalChars: 0 }; }, () => {}, 0);
    indexer.start(); await indexer.idle();
    assert.equal(read.length, 1, 'only the book already in the index');
    assert.equal(repo.getPageContent('a', 2)?.content, 'recognised by hand');
    assert.deepEqual([1, 3, 4, 99].map(page => repo.getPageContent('a', page)?.content ?? null), ['first page', 'third', 'fourth page', null]);
    assert.deepEqual(pages(repo, 'recognised'), [2], 'folded again');
    indexer.start(); await indexer.idle();
    assert.equal(read.length, 1, 'once');
    indexer.request('new'); await indexer.idle();
    assert.equal(read.length, 2);
    scan = true;
    indexer.setAll(true); await indexer.idle();
    assert.equal(read.length, 3);
    const status = indexer.status();
    assert.deepEqual([status.books, status.searchable, status.withoutText, status.waiting], [4, 2, 1, 0]);
    scan = false;
    fs.writeFileSync(file, 'changed');
    indexer.start(); await indexer.idle();
    assert.equal(read.length, 6, 'a changed file is read again');
    await indexer.close();
    indexer.request('a'); await indexer.idle();
    assert.equal(read.length, 6);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); db.close(); }
});
