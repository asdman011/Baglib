import type { BookItem } from '../../types/library';

/**
 * KEY-750: the reader's "Open…" adds files the way Add material does, but opens them at once. A book is saved with
 * what its file name gives; the details and the cover are read afterwards, in the background, one file at a time.
 */
const FORMAT_BY_EXTENSION: Record<string, NonNullable<BookItem['digitalFormat']>> = {
  PDF: 'PDF', EPUB: 'EPUB', MOBI: 'MOBI', PRC: 'MOBI', AZW: 'AZW3', AZW3: 'AZW3', FB2: 'FB2', CBZ: 'CBZ',
  TXT: 'TXT', HTML: 'HTML', HTM: 'HTML', XHTML: 'HTML', DOCX: 'DOCX',
};

export function fileNameOf(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

/** Windows paths differ only in case and slashes; the same file must not be added twice. */
export function samePath(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const normal = (value: string) => value.replace(/\//g, '\\').toLowerCase();
  return normal(a) === normal(b);
}

/** A book from the file alone: its name as the title, and its type from the extension. */
export function quickBookFromPath(filePath: string, unknownAuthor: string, id: string): BookItem {
  const name = fileNameOf(filePath);
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1).toUpperCase() : 'PDF';
  // Any other type the file window offers keeps its own name, as Add material stores it.
  const format = FORMAT_BY_EXTENSION[extension] ?? (extension as NonNullable<BookItem['digitalFormat']>);
  return {
    id,
    title: dot > 0 ? name.slice(0, dot) : name,
    author: unknownAuthor,
    digitalFormat: format,
    bookType: 'digital',
    readingStatus: 'reading',
    readingProgress: 0,
    filePath,
    // The same category and tag Add material gives a picked file, so both kinds of book sort alike.
    categories: ['ملفات رقمية محددة'],
    tags: [`#${format}`],
    lendingHistory: [],
  } as BookItem;
}

/** Files already in the Library open as they are; only the others are added. */
export function splitPickedFiles(paths: readonly string[], books: readonly BookItem[]): { existing: BookItem[]; fresh: string[] } {
  const existing: BookItem[] = []; const fresh: string[] = [];
  for (const filePath of paths) {
    const found = books.find(book => samePath(book.filePath, filePath));
    if (found) { if (!existing.includes(found)) existing.push(found); } else if (!fresh.some(entry => samePath(entry, filePath))) fresh.push(filePath);
  }
  return { existing, fresh };
}

export interface FoundDetails {
  title?: string; authors?: string[]; publisher?: string; publicationYear?: number | string; isbn?: string;
  coverUrl?: string; edition?: string; pagesCount?: number; description?: string; language?: string;
}

/**
 * What the background reading adds to a book. A field the reader already changed (a new title, an author, a cover)
 * is never overwritten; only what still holds the first guess, or nothing, is filled.
 */
export function detailsPatch(current: BookItem, first: BookItem, found: FoundDetails, cover: string | undefined): Partial<BookItem> {
  const patch: Partial<BookItem> = {};
  if (found.title && current.title === first.title) patch.title = found.title;
  if (found.authors?.length && current.author === first.author) patch.author = found.authors.join('، ');
  if (cover && !current.coverImage) patch.coverImage = cover;
  if (found.publisher && !current.publisher) patch.publisher = found.publisher;
  if (found.publicationYear && !current.publicationYear) patch.publicationYear = found.publicationYear;
  if (found.isbn && !current.isbn) patch.isbn = found.isbn;
  if (found.edition && !current.edition) patch.edition = found.edition;
  if (found.pagesCount && !current.pagesCount) patch.pagesCount = found.pagesCount;
  if (found.description && !current.abstract) patch.abstract = found.description;
  if (found.language && !current.language) patch.language = found.language;
  return patch;
}

export interface DetailsApi {
  extractOfflineMetadata?: (params: { filePath?: string; filename?: string; offlineOnly?: boolean }) => Promise<unknown>;
  extractPdfCover?: (filePath: string, pageIndex?: number) => Promise<unknown>;
}

/** Reads each new book's details and cover after it has opened, one file at a time, so reading stays smooth. */
export async function fillDetailsLater(books: readonly BookItem[], api: DetailsApi | undefined, current: (id: string) => BookItem | undefined, update: (book: BookItem) => void): Promise<void> {
  for (const first of books) {
    if (!first.filePath) continue;
    try {
      const found = (await api?.extractOfflineMetadata?.({ filePath: first.filePath, filename: fileNameOf(first.filePath), offlineOnly: true }).catch(() => null) ?? {}) as FoundDetails;
      let cover = found.coverUrl;
      if (first.digitalFormat === 'PDF' || first.digitalFormat === 'DOCX') {
        const page = await api?.extractPdfCover?.(first.filePath, 1).catch(() => null) as { success?: boolean; coverUrl?: string } | null | undefined;
        if (page?.success && page.coverUrl) cover = page.coverUrl;
      }
      const now = current(first.id) ?? first;
      const patch = detailsPatch(now, first, found, cover);
      if (Object.keys(patch).length) update({ ...now, ...patch });
    } catch { /* the book keeps its file name; its details can be fetched later from Edit metadata */ }
  }
}
