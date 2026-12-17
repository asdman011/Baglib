import { describe, it } from 'node:test';
import assert from 'node:assert';
import Database from 'better-sqlite3';
import { FilenameParser } from '../../../src/main/services/metadata/filename-parser';
import { mergeMediaMetadata } from '../../../src/main/services/lectures/media-metadata';
import {
  matchOverTrimmedTitle,
  repairOverTrimmedTitles,
  OVER_TRIMMED_TITLE_REPAIR_FLAG,
} from '../../../src/main/services/metadata/title-repair';

describe('FilenameParser Unit Tests', () => {
  it('parses "Clean Code - Robert C. Martin.epub" correctly', () => {
    const res = FilenameParser.parse('Clean Code - Robert C. Martin.epub');
    assert.strictEqual(res.title, 'Clean Code');
    assert.strictEqual(res.titleConfidence >= 0.8, true);
    assert.deepStrictEqual(res.authors, ['Robert C. Martin']);
    assert.strictEqual(res.authorConfidence >= 0.7, true);
    assert.strictEqual(res.language, 'en');
  });

  it('parses "The Pragmatic Programmer (Andrew Hunt, David Thomas).pdf" with multiple authors', () => {
    const res = FilenameParser.parse('The Pragmatic Programmer (Andrew Hunt, David Thomas).pdf');
    assert.strictEqual(res.title, 'The Pragmatic Programmer');
    assert.strictEqual(res.titleConfidence >= 0.8, true);
    assert.deepStrictEqual(res.authors, ['Andrew Hunt', 'David Thomas']);
    assert.strictEqual(res.authorConfidence >= 0.8, true);
  });

  it('parses Arabic filename "اسم الكتاب - اسم المؤلف - دار النشر.epub" with publisher marker', () => {
    const res = FilenameParser.parse('اسم الكتاب - اسم المؤلف - دار النشر.epub');
    assert.strictEqual(res.title, 'اسم الكتاب');
    assert.deepStrictEqual(res.authors, ['اسم المؤلف']);
    assert.strictEqual(res.publisher, 'دار النشر');
    assert.strictEqual(res.publisherConfidence >= 0.8, true);
    assert.strictEqual(res.language, 'ar');
  });

  it('parses English filename with translator, publisher, and year', () => {
    const res = FilenameParser.parse('Book Title - Author - Translated by John Doe - O Reilly - 2022.pdf');
    assert.strictEqual(res.title, 'Book Title');
    assert.deepStrictEqual(res.authors, ['Author']);
    assert.deepStrictEqual(res.translators, ['John Doe']);
    assert.strictEqual(res.translatorConfidence >= 0.9, true);
    assert.strictEqual(res.publicationYear, 2022);
    assert.strictEqual(res.yearConfidence >= 0.8, true);
  });

  it('parses Arabic filename with translator and publisher labels', () => {
    const res = FilenameParser.parse('تاريخ العلوم - جورج سارتون - ترجمة د. أحمد فؤاد - دار المعارف.pdf');
    assert.strictEqual(res.title, 'تاريخ العلوم');
    assert.deepStrictEqual(res.authors, ['جورج سارتون']);
    assert.deepStrictEqual(res.translators, ['د. أحمد فؤاد']);
    assert.strictEqual(res.translatorConfidence >= 0.9, true);
    assert.strictEqual(res.publisher, 'دار المعارف');
    assert.strictEqual(res.language, 'ar');
  });

  it('parses edition indicators in English and Arabic', () => {
    const resEn = FilenameParser.parse('Author Name - Book Title (2nd Edition).epub');
    assert.strictEqual(resEn.edition, '2nd Edition');
    assert.strictEqual(resEn.editionConfidence >= 0.8, true);

    const resAr = FilenameParser.parse('مقدمة ابن خلدون (الطبعة الثانية) - ابن خلدون.pdf');
    assert.strictEqual(resAr.edition, 'الطبعة الثانية');
    assert.strictEqual(resAr.editionConfidence >= 0.8, true);

    const resArShort = FilenameParser.parse('صحيح البخاري - ط2.pdf');
    assert.strictEqual(resArShort.edition, 'ط2');
  });

  it('detects and validates ISBN-13 in filename and strips tracker tags', () => {
    // Valid ISBN-13: 9780132350884 (Clean Code)
    const res = FilenameParser.parse('Clean Code [ISBN 9780132350884] (z-lib.org).pdf');
    assert.strictEqual(res.title, 'Clean Code');
    assert.strictEqual(res.isbn13, '9780132350884');
    assert.strictEqual(res.isbn, '9780132350884');
    assert.strictEqual(res.isbnConfidence, 1.0);
    assert.strictEqual(res.overallConfidence >= 0.9, true);
    assert.strictEqual(res.cleanedFilename.includes('z-lib'), false);
  });

  it('detects and validates ISBN-10 in filename', () => {
    // Valid ISBN-10: 0132350882
    const res = FilenameParser.parse('Clean Code (ISBN 0132350882).pdf');
    assert.strictEqual(res.title, 'Clean Code');
    assert.strictEqual(res.isbn10, '0132350882');
    assert.strictEqual(res.isbnConfidence, 1.0);
  });

  it('rejects invalid ISBN checksums without assigning 1.0 confidence', () => {
    // Invalid checksum: 9780132350889
    const res = FilenameParser.parse('Clean Code [ISBN 9780132350889].pdf');
    assert.strictEqual(res.isbn, undefined);
    assert.strictEqual(res.isbnConfidence, 0);
  });

  it('preserves non-destructive Arabic diacritics in canonical extracted text', () => {
    const raw = 'الأَدَبُ الكَبِيرُ - ابْنُ المُقَفَّعِ.pdf';
    const res = FilenameParser.parse(raw);
    assert.strictEqual(res.title, 'الأَدَبُ الكَبِيرُ');
    assert.deepStrictEqual(res.authors, ['ابْنُ المُقَفَّعِ']);
  });

  it('handles ambiguous single-word filenames with appropriate low confidence', () => {
    const res = FilenameParser.parse('sample.pdf');
    assert.strictEqual(res.title, 'sample');
    assert.strictEqual(res.titleConfidence <= 0.6, true);
    assert.strictEqual(res.authors.length, 0);
    assert.strictEqual(res.authorConfidence, 0);
  });

  it('handles mixed-language filenames with common separators', () => {
    const res = FilenameParser.parse('تاريخ بغداد - Al-Khatib al-Baghdadi [1997].pdf');
    assert.strictEqual(res.title, 'تاريخ بغداد');
    assert.deepStrictEqual(res.authors, ['Al-Khatib al-Baghdadi']);
    assert.strictEqual(res.publicationYear, 1997);
    assert.strictEqual(res.language, 'mixed');
  });

  // Calibre Reverse-Engineered Parsing Features
  it('parses underscore-separated filenames like "Clean_Code_-_Robert_C._Martin.pdf"', () => {
    const res = FilenameParser.parse('Clean_Code_-_Robert_C._Martin.pdf');
    assert.strictEqual(res.title, 'Clean Code');
    assert.deepStrictEqual(res.authors, ['Robert C. Martin']);
    assert.strictEqual(res.authorConfidence >= 0.7, true);
  });

  it('parses filenames with leading index/track numbers like "01 - The Hobbit - J.R.R. Tolkien.pdf"', () => {
    const res = FilenameParser.parse('01 - The Hobbit - J.R.R. Tolkien.pdf');
    assert.strictEqual(res.title, 'The Hobbit');
    assert.deepStrictEqual(res.authors, ['J.R.R. Tolkien']);
    assert.strictEqual(res.authorConfidence >= 0.7, true);
  });

  it('parses filenames with leading bracketed authors like "[Robert C. Martin] Clean Code.pdf"', () => {
    const res = FilenameParser.parse('[Robert C. Martin] Clean Code.pdf');
    assert.strictEqual(res.title, 'Clean Code');
    assert.deepStrictEqual(res.authors, ['Robert C. Martin']);
    assert.strictEqual(res.authorConfidence >= 0.8, true);
  });

  it('parses Arabic filenames with leading bracketed author like "[نجيب محفوظ] الثلاثية.pdf"', () => {
    const res = FilenameParser.parse('[نجيب محفوظ] الثلاثية.pdf');
    assert.strictEqual(res.title, 'الثلاثية');
    assert.deepStrictEqual(res.authors, ['نجيب محفوظ']);
    assert.strictEqual(res.authorConfidence >= 0.8, true);
    assert.strictEqual(res.language, 'ar');
  });

  it('parses filenames with explicit "by" connector like "Clean Code by Robert C. Martin.pdf"', () => {
    const res = FilenameParser.parse('Clean Code by Robert C. Martin.pdf');
    assert.strictEqual(res.title, 'Clean Code');
    assert.deepStrictEqual(res.authors, ['Robert C. Martin']);
    assert.strictEqual(res.authorConfidence >= 0.85, true);
  });

  it('parses Arabic filenames with explicit "بقلم" connector like "عبقرية الصديق بقلم عباس محمود العقاد.pdf"', () => {
    const res = FilenameParser.parse('عبقرية الصديق بقلم عباس محمود العقاد.pdf');
    assert.strictEqual(res.title, 'عبقرية الصديق');
    assert.deepStrictEqual(res.authors, ['عباس محمود العقاد']);
    assert.strictEqual(res.authorConfidence >= 0.85, true);
  });

  it('parses inverted author filenames like "Martin, Robert C. - Clean Code.pdf"', () => {
    const res = FilenameParser.parse('Martin, Robert C. - Clean Code.pdf');
    assert.strictEqual(res.title, 'Clean Code');
    assert.deepStrictEqual(res.authors, ['Robert C. Martin']);
    assert.strictEqual(res.authorConfidence >= 0.75, true);
  });

  it('parses Arabic filenames with personal honorifics like "د. مصطفى محمود - حوار مع صديقي الملحد.pdf"', () => {
    const res = FilenameParser.parse('د. مصطفى محمود - حوار مع صديقي الملحد.pdf');
    assert.strictEqual(res.title, 'حوار مع صديقي الملحد');
    assert.deepStrictEqual(res.authors, ['د. مصطفى محمود']);
    assert.strictEqual(res.authorConfidence >= 0.75, true);
  });
  it('drops an Arabic honorific particle whole and restores only a bare "لل" article', () => {
    // The real file in tests/real-files: "للشيخ" must not leave a stray "ال" on the name.
    const real = FilenameParser.parse('الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf');
    assert.deepStrictEqual(real.authors, ['عبدالله عزام']);
    assert.strictEqual(real.title, 'الدفاع عن اراضي المسلمين اهم فروض الاعيان');
    assert.deepStrictEqual(FilenameParser.parse('رسالة في الفقه للدكتور محمد علي.pdf').authors, ['محمد علي']);
    assert.deepStrictEqual(FilenameParser.parse('إحياء علوم الدين للغزالي.pdf').authors, ['الغزالي']);
    assert.deepStrictEqual(FilenameParser.parse('المقدمة لابن خلدون.pdf').authors, ['ابن خلدون']);
  });

  // KEY-714: Over-trimming & sentence-dot preservation
  it('KEY-714: preserves Arabic lecture title with sentence dots and word starting with ط (with and without dots)', () => {
    const withDots = FilenameParser.parse(
      'تعدد طرق تربية الأطفال وما بينها. ومن بينها العقاب. مقطع ممتع للمهندس أيمن عبد الرحيم.mp4'
    );
    assert.strictEqual(
      withDots.title,
      'تعدد طرق تربية الأطفال وما بينها. ومن بينها العقاب. مقطع ممتع'
    );
    assert.deepStrictEqual(withDots.authors, ['أيمن عبد الرحيم']);

    const withoutDots = FilenameParser.parse(
      'تعدد طرق تربية الأطفال وما بينها ومن بينها العقاب مقطع ممتع للمهندس أيمن عبد الرحيم.mp4'
    );
    assert.strictEqual(
      withoutDots.title,
      'تعدد طرق تربية الأطفال وما بينها ومن بينها العقاب مقطع ممتع'
    );
    assert.strictEqual(withoutDots.publisher, undefined);
    assert.deepStrictEqual(withoutDots.authors, ['أيمن عبد الرحيم']);

    const viaMedia = mergeMediaMetadata(
      '01. تعدد طرق تربية الأطفال وما بينها. ومن بينها العقاب. مقطع ممتع للمهندس أيمن عبد الرحيم.mp4',
      {}
    );
    assert.strictEqual(
      viaMedia.title,
      'تعدد طرق تربية الأطفال وما بينها. ومن بينها العقاب. مقطع ممتع'
    );
    assert.strictEqual(viaMedia.speaker, 'أيمن عبد الرحيم');
  });

  it('KEY-714: preserves English titles with sentence dots and inline "by" phrases', () => {
    const stepByStep = FilenameParser.parse(
      '03 - Step by step guide to building a calm reading habit. Notes for beginners.mp4'
    );
    assert.strictEqual(
      stepByStep.title,
      'Step by step guide to building a calm reading habit. Notes for beginners'
    );
    assert.deepStrictEqual(stepByStep.authors, []);

    const withTrailingAuthor = FilenameParser.parse(
      'Living by the book. A practical talk on daily study - John Smith.mp4'
    );
    assert.strictEqual(
      withTrailingAuthor.title,
      'Living by the book. A practical talk on daily study'
    );
    assert.deepStrictEqual(withTrailingAuthor.authors, ['John Smith']);
  });

  it('KEY-714: never cuts prose Arabic titles containing تحقيق or للـ down to a single word', () => {
    const res1 = FilenameParser.parse('كيفية تحقيق الأهداف في الحياة اليومية والعملية.mp4');
    assert.strictEqual(res1.title, 'كيفية تحقيق الأهداف في الحياة اليومية والعملية');
    assert.strictEqual(res1.investigator, undefined);

    const res2 = FilenameParser.parse('مقدمة للعلوم الشرعية واللغوية والتاريخية المعاصرة.mp4');
    assert.strictEqual(res2.title, 'مقدمة للعلوم الشرعية واللغوية والتاريخية المعاصرة');
    assert.deepStrictEqual(res2.authors, []);
  });
});

describe('KEY-714 Over-Trimmed Title Repair', () => {
  it('matches 1- or 2-word stored titles that are word-boundary prefixes of the cleaned filename', () => {
    assert.strictEqual(
      matchOverTrimmedTitle(
        'تعدد',
        'D:/Lectures/تعدد طرق تربية الأطفال وما بينها. ومن بينها العقاب. مقطع ممتع للمهندس أيمن عبد الرحيم.mp4'
      ),
      'تعدد طرق تربية الأطفال وما بينها. ومن بينها العقاب. مقطع ممتع'
    );
    assert.strictEqual(
      matchOverTrimmedTitle(
        'Step',
        '/media/03 - Step by step guide to building a calm reading habit.mp4'
      ),
      'Step by step guide to building a calm reading habit'
    );
  });

  it('rejects non-prefixes, mid-word prefixes, 3+ word titles, and legitimately short titles', () => {
    // 3-word stored title: leave untouched
    assert.strictEqual(
      matchOverTrimmedTitle('تعدد طرق تربية', 'D:/Lectures/تعدد طرق تربية الأطفال وما بينها.mp4'),
      null
    );
    // Mid-word prefix ("تعد" is not a word boundary in "تعدد")
    assert.strictEqual(
      matchOverTrimmedTitle('تعد', 'D:/Lectures/تعدد طرق تربية الأطفال وما بينها.mp4'),
      null
    );
    // User-renamed unrelated title
    assert.strictEqual(
      matchOverTrimmedTitle('محاضرة مهمة', 'D:/Lectures/تعدد طرق تربية الأطفال وما بينها.mp4'),
      null
    );
    // A short title the user chose: the old rules never cut before "for" (review of KEY-714)
    assert.strictEqual(
      matchOverTrimmedTitle('Physics', 'D:/Books/Physics for Scientists and Engineers.pdf'),
      null
    );
    assert.strictEqual(
      matchOverTrimmedTitle('مقاطع', 'D:/Lectures/مقاطع عن التربية الحديثة للأبناء.mp4'),
      null
    );
    // Legitimately short cleaned title (2 words)
    assert.strictEqual(
      matchOverTrimmedTitle('Clean', 'D:/Books/Clean Code - Robert C. Martin.epub'),
      null
    );
  });

  it('runs once at startup, updates only work.title, and respects the settings guard flag', () => {
    const db = new Database(':memory:');
    db.exec(`
      CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT);
      CREATE TABLE work (id TEXT PRIMARY KEY, title TEXT, language TEXT, deleted_at TEXT);
      CREATE TABLE edition (id TEXT PRIMARY KEY, work_id TEXT);
      CREATE TABLE source (id TEXT PRIMARY KEY, edition_id TEXT);
      CREATE TABLE file_source_detail (source_id TEXT PRIMARY KEY, file_path TEXT);
    `);

    db.prepare(`INSERT INTO work (id, title, language, deleted_at) VALUES (?, ?, ?, NULL)`).run(
      'w1',
      'تعدد',
      'ar'
    );
    db.prepare(`INSERT INTO edition (id, work_id) VALUES ('e1', 'w1')`).run();
    db.prepare(`INSERT INTO source (id, edition_id) VALUES ('s1', 'e1')`).run();
    db.prepare(`INSERT INTO file_source_detail (source_id, file_path) VALUES ('s1', ?)`).run(
      'D:/Lectures/تعدد طرق تربية الأطفال وما بينها. ومن بينها العقاب. مقطع ممتع للمهندس أيمن عبد الرحيم.mp4'
    );

    db.prepare(`INSERT INTO work (id, title, language, deleted_at) VALUES (?, ?, ?, NULL)`).run(
      'w2',
      'عنوان مخصص',
      'ar'
    );
    db.prepare(`INSERT INTO edition (id, work_id) VALUES ('e2', 'w2')`).run();
    db.prepare(`INSERT INTO source (id, edition_id) VALUES ('s2', 'e2')`).run();
    db.prepare(`INSERT INTO file_source_detail (source_id, file_path) VALUES ('s2', ?)`).run(
      'D:/Lectures/تعدد طرق تربية الأطفال وما بينها.mp4'
    );

    const firstRun = repairOverTrimmedTitles(db);
    assert.deepStrictEqual(firstRun, { skipped: false, repaired: 1 });

    const row1 = db.prepare('SELECT title, language FROM work WHERE id = ?').get('w1') as { title: string; language: string };
    assert.strictEqual(row1.title, 'تعدد طرق تربية الأطفال وما بينها. ومن بينها العقاب. مقطع ممتع');
    assert.strictEqual(row1.language, 'ar');

    const row2 = db.prepare('SELECT title FROM work WHERE id = ?').get('w2') as { title: string };
    assert.strictEqual(row2.title, 'عنوان مخصص');

    // Verify settings flag was written
    const flag = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(OVER_TRIMMED_TITLE_REPAIR_FLAG) as { value: string };
    assert.strictEqual(JSON.parse(flag.value), true);

    // Second run must be skipped even if another broken row is inserted later
    db.prepare(`INSERT INTO work (id, title, language, deleted_at) VALUES ('w3', 'Step', 'en', NULL)`).run();
    db.prepare(`INSERT INTO edition (id, work_id) VALUES ('e3', 'w3')`).run();
    db.prepare(`INSERT INTO source (id, edition_id) VALUES ('s3', 'e3')`).run();
    db.prepare(`INSERT INTO file_source_detail (source_id, file_path) VALUES ('s3', ?)`).run(
      '/media/Step by step guide to calm reading.mp4'
    );
    const secondRun = repairOverTrimmedTitles(db);
    assert.deepStrictEqual(secondRun, { skipped: true, repaired: 0 });
    const row3 = db.prepare('SELECT title FROM work WHERE id = ?').get('w3') as { title: string };
    assert.strictEqual(row3.title, 'Step');

    db.close();
  });
});

