import fs from 'node:fs';
import path from 'node:path';
import type { BookItem, BookItemInput } from '../../shared/types/work';
import { FIRST_BOOK_IDS, FIRST_BOOK_PAGES, type FirstBookLang } from '../../shared/first-book';

const DETAILS: Record<FirstBookLang, { file: string; title: string; author: string; language: string; category: string }> = {
  en: { file: 'Your first book.pdf', title: 'Your first book', author: 'Baglib', language: 'English', category: 'Baglib' },
  ar: { file: 'كتابك الأول.pdf', title: 'كتابك الأول', author: 'بغلب', language: 'العربية', category: 'بغلب' },
};

interface Works {
  getById(id: string): BookItem | null;
  addBook(data: BookItemInput): BookItem;
  restoreBook(id: string): boolean;
}

/**
 * Puts the teaching book in the library and returns it (KEY-798). The file is copied into the user's own folder, so
 * marks can be saved into it. Asking again changes nothing, unless the book or its file is gone: then it comes back.
 */
export function ensureFirstBook(lang: FirstBookLang, options: { works: Works; source: string; folder: string; saveCover: (image: Buffer) => string | undefined }): BookItem {
  const { works, source, folder, saveCover } = options, details = DETAILS[lang], id = FIRST_BOOK_IDS[lang];
  const file = path.join(folder, details.file);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(folder, { recursive: true });
    fs.copyFileSync(path.join(source, `${lang}.pdf`), file);
  }
  const existing = works.getById(id);
  if (existing) {
    if (existing.deletedAt) works.restoreBook(id);
    if (existing.filePath && fs.existsSync(existing.filePath)) return works.getById(id)!;
    return works.addBook({ ...existing, id, filePath: file });
  }
  const cover = path.join(source, `${lang}.jpg`);
  return works.addBook({
    id, title: details.title, author: details.author, language: details.language, categories: [details.category],
    bookType: 'digital', workType: 'book', digitalFormat: 'PDF', filePath: file, pagesCount: FIRST_BOOK_PAGES,
    coverImage: fs.existsSync(cover) ? saveCover(fs.readFileSync(cover)) : undefined,
  } as BookItemInput);
}
