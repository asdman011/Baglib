/**
 * KEY-724: a picture the user chose for an offline lecture course or an own pathway, shown on Today's courses card.
 * Optional and never asked for. The picture is copied into the profile's covers folder; the setting keeps its path
 * by the Today row id (`series:<id>`, `pathway:<id>`).
 */
export const COURSE_PICTURES_KEY = 'today.coursePictures.v1';

export type CoursePictureKind = 'series' | 'pathway';
export type CoursePictures = Readonly<Record<string, string>>;

const ROW_ID = /^(series|pathway):[0-9a-f-]{36}$/u;
const PICTURE = /\.(png|jpe?g|webp|gif)$/iu;

export const coursePictureId = (kind: CoursePictureKind, id: string): string => `${kind}:${id}`;

/** Only well-formed entries survive: a row id and the path of an image file. */
export function readCoursePictures(value: unknown): CoursePictures {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [id, path] of Object.entries(value as Record<string, unknown>)) {
    if (ROW_ID.test(id) && typeof path === 'string' && path.length <= 1024 && PICTURE.test(path)) out[id] = path;
  }
  return out;
}

/** A copy with this row's picture set, or removed when `path` is null. */
export function withCoursePicture(pictures: CoursePictures, id: string, path: string | null): CoursePictures {
  const next = { ...pictures };
  if (path) next[id] = path; else delete next[id];
  return readCoursePictures(next);
}

/** The picture kind of a file, told by its first bytes, or null when it is not a picture BagLib shows. */
export function pictureType(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | null {
  const at = (offset: number, ...values: number[]) => values.every((value, index) => bytes[offset + index] === value);
  if (bytes.length < 12) return null;
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  return null;
}

export const MAX_COURSE_PICTURE_BYTES = 10 * 1024 * 1024;
