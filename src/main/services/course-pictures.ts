import { readFile, stat } from 'node:fs/promises';
import { EpubCoverExtractor } from './metadata/epub-cover-extractor.service';
import { MAX_COURSE_PICTURE_BYTES, pictureType } from '../../shared/course-pictures';

/**
 * KEY-724: copy a picture the user chose for a course into the profile's covers folder and return the copy's path.
 * The user's own file is only read; a file that is too large or is not a PNG, JPEG, WebP or GIF is refused.
 */
export async function copyCoursePicture(
  filePath: string,
  persist: (bytes: Buffer, type: string) => string | undefined = EpubCoverExtractor.persistCoverBuffer,
): Promise<string> {
  const info = await stat(filePath);
  if (!info.isFile() || info.size > MAX_COURSE_PICTURE_BYTES) throw new Error('invalid-picture');
  const bytes = await readFile(filePath);
  const type = pictureType(bytes);
  if (!type) throw new Error('invalid-picture');
  const copy = persist(bytes, type);
  if (!copy) throw new Error('invalid-picture');
  return copy;
}
