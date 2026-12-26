import { MAX_NOTE_FILE_BYTES, MAX_PICTURE_BYTES, PICTURE_TYPES, pictureText } from '../../shared/note-pictures';

/** Pictures a note can keep, out of some files: the kinds that can be shown, and not too large (KEY-506). */
export function keptPictures(files: Iterable<File>, any = false): { pictures: File[]; refused: 'kind' | 'size' | null } {
  const pictures: File[] = [];
  let refused: 'kind' | 'size' | null = null;
  for (const file of files) {
    if (any && !PICTURE_TYPES[file.type] && file.size <= MAX_NOTE_FILE_BYTES) pictures.push(file);
    else if (!PICTURE_TYPES[file.type]) refused ??= any ? 'size' : 'kind';
    else if (file.size > MAX_PICTURE_BYTES) refused = 'size';
    else pictures.push(file);
  }
  return { pictures, refused };
}

/** The id the editor gives the same picture, so that it is kept once. */
async function pictureId(bytes: ArrayBuffer): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return btoa(String.fromCharCode(...hash)).replace(/\+/gu, '-').replace(/\//gu, '_');
}

/** Keeps a picture file; gives the Markdown that names it. */
export async function keepPicture(file: File, caption = ''): Promise<string> {
  const bytes = await file.arrayBuffer();
  const image = new Image();
  const url = URL.createObjectURL(file);
  let width = 0, height = 0;
  try {
    image.src = url;
    await image.decode();
    width = image.naturalWidth; height = image.naturalHeight;
  } finally { URL.revokeObjectURL(url); }
  const id = await window.electronAPI.researchEditor.blobs.set(await pictureId(bytes), { bytes: new Uint8Array(bytes), type: file.type });
  return pictureText({ id, caption, width, height });
}

// Pictures never change under their id, so each is read once while it is shown.
const shown = new Map<string, { url: Promise<string | null>; uses: number }>();

export function showPicture(id: string): Promise<string | null> {
  let entry = shown.get(id);
  if (!entry) {
    entry = { uses: 0, url: window.electronAPI.researchEditor.blobs.get(id).then(value => value ? URL.createObjectURL(new Blob([new Uint8Array(value.bytes)], { type: value.type })) : null, () => null) };
    shown.set(id, entry);
  }
  entry.uses++;
  return entry.url;
}

export function hidePicture(id: string): void {
  const entry = shown.get(id);
  if (!entry || --entry.uses > 0) return;
  shown.delete(id);
  void entry.url.then(url => { if (url) URL.revokeObjectURL(url); });
}
