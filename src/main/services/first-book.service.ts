import fs from 'node:fs';
import path from 'node:path';
import type { BookItem, BookItemInput } from '../../shared/types/work';
import { DEMO_BOOK_IDS, FIRST_BOOK_IDS, FIRST_BOOK_PAGES, type DemoBook, type FirstBookLang } from '../../shared/first-book';

interface Details { source: string; file: string; title: string; format: 'PDF' | 'EPUB'; pages?: number }
const BOOKS: Record<FirstBookLang, Record<'first' | DemoBook, Details>> = {
  en: {
    first: { source: 'en', file: 'Your first book.pdf', title: 'Your first book', format: 'PDF', pages: FIRST_BOOK_PAGES },
    fit: { source: 'en-fit', file: 'A page that fits you.epub', title: 'A page that fits you', format: 'EPUB' },
    scan: { source: 'en-scan', file: 'From paper to words.pdf', title: 'From paper to words', format: 'PDF', pages: 4 },
  },
  ar: {
    first: { source: 'ar', file: 'كتابك الأول.pdf', title: 'كتابك الأول', format: 'PDF', pages: FIRST_BOOK_PAGES },
    fit: { source: 'ar-fit', file: 'صفحة على راحتك.epub', title: 'صفحة على راحتك', format: 'EPUB' },
    scan: { source: 'ar-scan', file: 'من الورق إلى الكلمات.pdf', title: 'من الورق إلى الكلمات', format: 'PDF', pages: 4 },
  },
};
const SHARED: Record<FirstBookLang, { author: string; language: string }> = { en: { author: 'Baglib', language: 'English' }, ar: { author: 'بغلب', language: 'العربية' } };

interface Works {
  getById(id: string): BookItem | null;
  addBook(data: BookItemInput): BookItem;
  restoreBook(id: string): boolean;
}

/**
 * Puts one of the books that come with Baglib in the library and returns it (KEY-798, KEY-803). The file is copied into the
 * user's own folder, so marks can be saved into it. Asking again changes nothing, unless the book or its file is gone:
 * then it comes back.
 */
export function ensureTeachingBook(book: 'first' | DemoBook, lang: FirstBookLang, options: { works: Works; source: string; folder: string; saveCover: (image: Buffer) => string | undefined }): BookItem {
  const { works, source, folder, saveCover } = options, details = BOOKS[lang][book], { author, language } = SHARED[lang];
  const id = book === 'first' ? FIRST_BOOK_IDS[lang] : DEMO_BOOK_IDS[lang][book];
  const file = path.join(folder, details.file);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(folder, { recursive: true });
    fs.copyFileSync(path.join(source, details.source + path.extname(details.file)), file);
  }
  const existing = works.getById(id);
  if (existing) {
    if (existing.deletedAt) works.restoreBook(id);
    if (existing.filePath && fs.existsSync(existing.filePath)) return works.getById(id)!;
    return works.addBook({ ...existing, id, filePath: file });
  }
  const cover = path.join(source, `${details.source}.jpg`);
  return works.addBook({
    id, title: details.title, author, language, categories: [author],
    bookType: 'digital', workType: 'book', digitalFormat: details.format, filePath: file, pagesCount: details.pages,
    coverImage: fs.existsSync(cover) ? saveCover(fs.readFileSync(cover)) : undefined,
  } as BookItemInput);
}
