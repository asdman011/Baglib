import { getWorkTypeInfo } from './types/metadata';
import type { BookItem } from './types/work';
import { isLectureFormat, lectureKind } from './lectures';
import { isOnlineLecture } from './online-lectures';

/** KEY-927: what a piece of material is in use, whatever kind of publication it is (material-kinds.ts). It decides which actions it has and how they are called. */
export type MaterialForm = 'book' | 'paper' | 'article' | 'document' | 'video' | 'audio';
type Material = Pick<BookItem, 'workType' | 'workTypeId' | 'bookType' | 'filePath' | 'digitalFormat' | 'onlineSource'>;

/** Files that are written rather than published. */
const DOCUMENTS = new Set(['doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'markdown', 'ppt', 'pptx', 'xls', 'xlsx', 'csv']);

export function materialForm(book: Material): MaterialForm {
  const type = getWorkTypeInfo(book.workTypeId || book.workType).key, format = String(book.digitalFormat ?? '').toLowerCase();
  if (isLectureFormat(format)) return lectureKind('.' + format);
  if (isOnlineLecture(book) || type === 'video') return 'video';
  if (book.bookType === 'physical' && !book.filePath) return 'paper';
  if (type === 'podcast' || type === 'lecture' && !format) return 'audio';
  if (type === 'article') return 'article';
  if (DOCUMENTS.has(format)) return 'document';
  return type === 'book' ? 'book' : 'document';
}
export const isMediaForm = (form: MaterialForm): boolean => form === 'video' || form === 'audio';
