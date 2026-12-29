import { LECTURE_EXTENSIONS } from '../../../shared/lectures';

/** Digital book formats accepted by BagLib's Library importer. */
export const LIBRARY_BOOK_EXTENSIONS = new Set([
  '.pdf',
  '.epub',
  '.mobi',
  '.prc',
  '.azw3',
  '.azw',
  '.docx',
  '.txt',
  '.html',
  '.htm',
  '.xhtml',
  '.fb2',
  '.cbz',
]);

export interface LectureDropGroups {
  media: string[];
  books: string[];
  /** Paths without an extension: may be folders dropped onto Lectures. */
  folders: string[];
  other: string[];
}

/** The name as the user knows it: a file dropped from another program is first copied, with the time in front of its name. */
export function droppedFileName(filePath: string): string {
  const parts = filePath.split(/[\\/]/u).filter(Boolean);
  return (parts.at(-1) ?? filePath).replace(/^\d{13}-(?=.)/u, '');
}

export function classifyLectureDrop(paths: readonly string[]): LectureDropGroups {
  const groups: LectureDropGroups = { media: [], books: [], folders: [], other: [] };
  for (const file of paths) {
    if (!file) continue;
    const ext = /\.[^.\\/]+$/u.exec(file)?.[0].toLowerCase() ?? '';
    if ((LECTURE_EXTENSIONS as readonly string[]).includes(ext)) groups.media.push(file);
    else if (LIBRARY_BOOK_EXTENSIONS.has(ext)) groups.books.push(file);
    else if (!ext) groups.folders.push(file);
    else groups.other.push(file);
  }
  return groups;
}
