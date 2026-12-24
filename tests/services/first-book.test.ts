import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { createTestDatabase } from '../helpers/test-db';
import { SqliteWorkRepository } from '../../src/main/database/repositories/work.repository';
import { SeedService } from '../../src/main/database/seed.service';
import { StorageManagerService } from '../../src/main/services/storage/storage-manager.service';
import { ensureTeachingBook } from '../../src/main/services/first-book.service';
import { DEMO_BOOK_IDS, DEMO_BOOKS, FIRST_BOOK_IDS, isTeachingBook } from '../../src/shared/first-book';
import { strFromU8, unzipSync } from 'fflate';

// The books are not in Git while the guard of KEY-722 does not name them. build.cjs and demo.cjs in scripts/first-book make them.
const missing = ['en', 'ar'].some(lang => ['.pdf', '-fit.epub', '-scan.pdf'].some(end => !fs.existsSync(path.resolve(`assets/first-book/${lang}${end}`))));
const needsBook = { skip: missing && 'the books in assets/first-book are not built' };

describe('Your first book (KEY-798)', needsBook, () => {
  let db: Database.Database, works: SqliteWorkRepository, folder: string;
  const source = path.resolve('assets/first-book');
  const ensure = (lang: 'en' | 'ar') => ensureTeachingBook('first', lang, { works, source, folder, saveCover: () => 'cover.jpg' });
  beforeEach(() => { db = createTestDatabase(); works = new SqliteWorkRepository(db); folder = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-first-book-')); });
  afterEach(() => { db.close(); fs.rmSync(folder, { recursive: true, force: true }); });

  it('is added once in each language, as a copy the user may mark', () => {
    const english = ensure('en'), arabic = ensure('ar');
    assert.equal(english.id, FIRST_BOOK_IDS.en);
    assert.equal(arabic.title, 'كتابك الأول');
    for (const book of [english, arabic]) {
      assert.equal(path.dirname(book.filePath!), folder);
      assert.equal(book.digitalFormat, 'PDF');
      assert.equal(fs.readFileSync(book.filePath!).subarray(0, 5).toString(), '%PDF-');
    }
    fs.appendFileSync(english.filePath!, '%my mark');
    assert.equal(ensure('en').filePath, english.filePath);
    assert.match(fs.readFileSync(english.filePath!, 'latin1'), /%my mark$/u, 'the marked copy is not written over');
    assert.equal(works.getAllWorks().length, 2);
  });

  it('comes back when it was deleted, or when its file is gone', () => {
    const book = ensure('en');
    works.softDeleteBook(book.id);
    assert.equal(ensure('en').deletedAt ?? null, null);
    assert.equal(works.getAllWorks().length, 1);
    fs.rmSync(book.filePath!);
    assert.ok(fs.existsSync(ensure('en').filePath!));
  });
});

describe('The demo books (KEY-803)', needsBook, () => {
  const text = createRequire(path.resolve('package.json'))('./scripts/first-book/demo-text.cjs') as Record<'en' | 'ar', Record<'fit' | 'scan', { title: string }>>;

  it('are added in the language of the app, and are not counted as the user\'s own', () => {
    const db = createTestDatabase(), works = new SqliteWorkRepository(db), folder = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-demo-'));
    try {
      for (const lang of ['en', 'ar'] as const) for (const book of DEMO_BOOKS) {
        const add = () => ensureTeachingBook(book, lang, { works, source: path.resolve('assets/first-book'), folder, saveCover: () => 'cover.jpg' });
        const added = add();
        assert.equal(added.id, DEMO_BOOK_IDS[lang][book]);
        assert.equal(added.title, text[lang][book].title, 'the title in the app is the title in the book');
        assert.equal(added.digitalFormat, book === 'fit' ? 'EPUB' : 'PDF');
        assert.ok(isTeachingBook(added.id) && fs.existsSync(added.filePath!));
        assert.equal(add().id, added.id);
      }
      assert.equal(works.getAllWorks().length, 4);
      assert.equal(isTeachingBook('a book of mine'), false);
    } finally { db.close(); fs.rmSync(folder, { recursive: true, force: true }); }
  });

  it('is a scan without a single letter, and an EPUB other readers can open', () => {
    for (const lang of ['en', 'ar'] as const) {
      const scan = fs.readFileSync(path.resolve(`assets/first-book/${lang}-scan.pdf`), 'latin1');
      assert.ok(!/\/Font\b/u.test(scan), `${lang}: the scan has a font, so it has text`);
      const bytes = new Uint8Array(fs.readFileSync(path.resolve(`assets/first-book/${lang}-fit.epub`)));
      assert.equal(strFromU8(bytes.subarray(30, 58)), 'mimetypeapplication/epub+zip', 'the kind of file comes first, not compressed');
      const files = unzipSync(bytes), opf = strFromU8(files['OEBPS/book.opf']);
      for (const [, href] of opf.matchAll(/href="([^"]+)"/gu)) assert.ok(files[`OEBPS/${href}`], `${lang}: ${href} is missing`);
    }
  });
});

describe('The installer', () => {
  it('packs no book of the user', () => {
    const packed = fs.readFileSync(path.resolve('electron-builder.yml'), 'utf8').split(/\r?\n/u).filter(line => /^\s*-?\s*from:/u.test(line));
    assert.ok(packed.some(line => line.includes('assets/first-book')));
    assert.deepEqual(packed.filter(line => /real-files|samples\/books/u.test(line)), []);
  });
});

describe('A new library (KEY-797)', () => {
  it('starts empty, with the subject tree', async () => {
    const db = createTestDatabase();
    db.prepare('DELETE FROM category').run();
    await new SeedService(db).seedIfEmpty();
    assert.equal(new SqliteWorkRepository(db).getAllWorks().length, 0);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM author').get() as { n: number }).n, 0);
    assert.ok((db.prepare('SELECT COUNT(*) AS n FROM category').get() as { n: number }).n > 5);
    db.close();
  });

  it('gives a paper book a file, and keeps where it stands on the shelf', needsBook, async () => {
    const db = createTestDatabase(), works = new SqliteWorkRepository(db);
    works.addBook({ id: 'paper', title: 'A paper book', author: 'x', bookType: 'physical', shelf: 'B2' });
    const file = path.resolve('assets/first-book/en.pdf');
    const result = await StorageManagerService.getInstance(db, works).relinkFile('paper', file);
    assert.equal(result.success, true);
    const book = works.getById('paper');
    assert.equal(book?.filePath, file);
    assert.equal(book?.shelf, 'B2');
    assert.equal(book?.bookType, 'hybrid');
    assert.equal((await StorageManagerService.getInstance(db, works).relinkFile('no such book', file)).success, false);
    db.close();
  });
});
