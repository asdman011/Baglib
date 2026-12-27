import { LECTURE_EXTENSIONS } from '../../shared/lectures';

export function splitLectureDrop(paths: string[]): { media: string[]; books: string[]; unsupported: string[] } {
  const groups = { media: [] as string[], books: [] as string[], unsupported: [] as string[] };
  for (const file of paths) {
    const extension = /\.[^.\\/]+$/u.exec(file)?.[0].toLowerCase() ?? '';
    const key = (LECTURE_EXTENSIONS as readonly string[]).includes(extension) ? 'media' : ['.wma', '.wmv', '.avi', '.flac', '.aac'].includes(extension) ? 'unsupported' : 'books';
    groups[key].push(file);
  }
  return groups;
}
