/**
 * KEY-628: files scans into the library as physical books (Work → Edition → Source). The photo and the other pictures stay
 * in the inbox for a month, so that adding can be taken back.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ScanItem, ScanSession } from '../../../shared/book-scanner';
import { coverNow, rowPlaces, type BookPlace } from '../../../shared/paper-books';
import type { BookItem, BookItemInput } from '../../../shared/types/work';
import type { Contributor } from '../../../shared/types/metadata';

export interface FilingRepo {
  addBook(data: BookItemInput): BookItem;
  getById(id: string): BookItem | null | undefined | Promise<BookItem | null | undefined>;
  updateBook(data: BookItemInput): unknown;
}

/** The library entry a scan becomes. Only fields the scan holds are set; nothing is made up. */
export function scanToBook(item: ScanItem, place: BookPlace, coverPath: string): BookItemInput {
  const fields = item.fields;
  const contributors: Contributor[] = [];
  for (const name of fields.authors?.slice(1) ?? []) contributors.push({ name, role: 'co_author' });
  if (fields.muhaqqiq) contributors.push({ name: fields.muhaqqiq, role: 'editor' });
  for (const name of fields.translators ?? []) contributors.push({ name, role: 'translator' });
  contributors.push(...(fields.others ?? []));
  const edition = [fields.edition, fields.yearLabel && !fields.edition?.includes(fields.yearLabel) ? fields.yearLabel : undefined].filter(Boolean).join(' - ') || undefined;
  // A volume groups with its set by the set's title (ADR-004); a lone volume number uses the book's own title.
  const seriesTitle = fields.seriesTitle || (fields.volumeNumber || fields.totalVolumes ? fields.title : undefined);
  return {
    title: [fields.title, fields.subtitle].filter(Boolean).join(': ') || fields.title || '',
    author: fields.authors?.[0],
    contributors: contributors.length ? contributors : undefined,
    publisher: fields.publisher,
    publicationYear: fields.publicationYear,
    edition,
    isbn: fields.isbn,
    language: fields.language,
    description: fields.description,
    pagesCount: fields.pagesCount,
    seriesTitle,
    volumeNumber: fields.volumeNumber,
    totalVolumes: fields.totalVolumes,
    workTypeId: fields.workTypeId || 'wt-book',
    primaryCategoryId: fields.categoryId || undefined,
    categories: fields.categoryId ? [fields.categoryId] : [],
    tags: fields.tags ?? [],
    authorBio: fields.authorBio,
    condition: fields.condition,
    purchaseDate: fields.purchaseDate,
    price: fields.price,
    coverImage: coverPath,
    bookType: 'physical',
    readingStatus: 'unread',
    room: place.room,
    shelf: place.shelf,
    shelfNumber: place.shelfNumber,
    onlineSource: item.matchProvider,
  };
}

/**
 * Covers live in the library's own covers folder, so a filed book keeps its picture even when the scan session is
 * deleted.
 */
export function libraryCoverCopy(item: ScanItem, session: Pick<ScanSession, 'defaultCover'>, coversFolder: string): string {
  const { cover } = coverNow(item, session.defaultCover);
  fs.mkdirSync(coversFolder, { recursive: true });
  const target = path.join(coversFolder, `scan-${item.id}-${path.basename(cover.path).toLowerCase()}`);
  if (!fs.existsSync(target)) fs.copyFileSync(cover.path, target);
  return target;
}

export type FileOutcome = { itemId: string; workId?: string; error?: string; added: boolean; hadCover?: string };

/**
 * Files one scan. A scan that duplicates a digital-only book adds the physical copy to that book (it becomes physical
 * and digital) instead of making a second one. A duplicate physical copy is filed only when the reader asked for it.
 */
export async function fileScan(repo: FilingRepo, item: ScanItem, session: ScanSession, coversFolder: string): Promise<FileOutcome> {
  if (!item.fields.title) return { itemId: item.id, error: 'no-title', added: false };
  const cover = libraryCoverCopy(item, session, coversFolder);
  const book = scanToBook(item, rowPlaces(session).get(item.id) ?? {}, cover);
  const duplicate = item.duplicate;
  if (duplicate?.workId && !item.keepDuplicate) {
    if (duplicate.physical) return { itemId: item.id, error: 'duplicate', added: false };
    const existing = await repo.getById(duplicate.workId);
    if (!existing) return { itemId: item.id, error: 'duplicate', added: false };
    await repo.updateBook({
      ...existing,
      bookType: 'hybrid',
      room: book.room ?? existing.room,
      shelf: book.shelf ?? existing.shelf,
      shelfNumber: book.shelf ? book.shelfNumber : existing.shelfNumber,
      condition: book.condition ?? existing.condition,
      purchaseDate: book.purchaseDate ?? existing.purchaseDate,
      price: book.price ?? existing.price,
      coverImage: existing.coverImage || cover,
    } as BookItemInput);
    return { itemId: item.id, workId: existing.id, added: false, hadCover: existing.coverImage || undefined };
  }
  const added = repo.addBook(book);
  return { itemId: item.id, workId: added.id, added: true };
}
