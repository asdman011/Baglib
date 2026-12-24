import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { createTestDatabase } from '../helpers/test-db';
import { SqliteWorkRepository } from '../../src/main/database/repositories/work.repository';
import { SeedService } from '../../src/main/database/seed.service';
import { StorageManagerService } from '../../src/main/services/storage/storage-manager.service';
import { ensureFirstBook } from '../../src/main/services/first-book.service';
import { FIRST_BOOK_IDS } from '../../src/shared/first-book';

// The PDFs are not in Git while the guard of KEY-722 does not name them. scripts/first-book/build.cjs makes them.
const missing = ['en', 'ar'].some(lang => !fs.existsSync(path.resolve(`assets/first-book/${lang}.pdf`)));
const needsBook = { skip: missing && 'assets/first-book/*.pdf are not built' };

describe('Your first book (KEY-798)', needsBook, () => {
  let db: Database.Database, works: SqliteWorkRepository, folder: string;
  const source = path.resolve('assets/first-book');
  const ensure = (lang: 'en' | 'ar') => ensureFirstBook(lang, { works, source, folder, saveCover: () => 'cover.jpg' });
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
