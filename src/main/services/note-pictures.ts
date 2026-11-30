import { createHash } from 'node:crypto';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ResearchEditorAssets } from '../../shared/research-editor';
import { MAX_PICTURE_BYTES, PICTURE_TYPES, notePictures, pictureText, pictureTypeOf, replaceLocalPictures } from '../../shared/note-pictures';

/** The pictures of notes when the notes leave BagLib or come in (KEY-506). */
export interface PictureFile { id: string; name: string; type: string; bytes: Buffer; width: number; height: number }

/** The editor's own id for the same bytes, so a picture is kept once and comes back under its name. */
export const pictureIdOf = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('base64').replace(/\+/gu, '-').replace(/\//gu, '_');

/** Width and height of a PNG, JPEG or GIF; zero when unknown. */
export function pictureSize(bytes: Buffer): { width: number; height: number } {
  if (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (bytes.length > 10 && bytes.toString('latin1', 0, 4) === 'GIF8') return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  if (bytes.length > 4 && bytes.readUInt16BE(0) === 0xffd8) {
    for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
      const marker = bytes[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
      at += 2 + bytes.readUInt16BE(at + 2);
    }
  }
  return { width: 0, height: 0 };
}

/** Every picture the notes name that is here, by its id. */
export async function picturesOfNotes(notes: { content: string }[], assets: ResearchEditorAssets): Promise<Map<string, PictureFile>> {
  const found = new Map<string, PictureFile>();
  for (const id of new Set(notes.flatMap(note => notePictures(note.content).map(picture => picture.id)))) {
    const value = await assets.get(id);
    const extension = value && PICTURE_TYPES[value.type];
    if (!value || !extension) continue;
    const bytes = Buffer.from(value.bytes);
    found.set(id, { id, name: `${id.replace(/=+$/u, '')}.${extension}`, type: value.type, bytes, ...pictureSize(bytes) });
  }
  return found;
}

/**
 * Reads the picture files some Markdown files name, from inside `root` only. `pathOf` is used as Obsidian does: beside
 * the note, from the root, or by name anywhere in the root when `anywhere` is set.
 */
export class LocalPictures {
  private byName: Promise<Map<string, string>> | null = null;
  private read = new Map<string, PictureFile | null>();
  private bytes = 0;
  constructor(private root: string, private anywhere: boolean) {}

  private async names(): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    const walk = async (directory: string, depth: number) => {
      if (depth > 8 || found.size > 20_000) return;
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) await walk(full, depth + 1);
        else if (entry.isFile() && pictureTypeOf(entry.name) && !found.has(entry.name.toLowerCase())) found.set(entry.name.toLowerCase(), full);
      }
    };
    await walk(this.root, 0);
    return found;
  }

  private async load(file: string): Promise<PictureFile | null> {
    const known = this.read.get(file);
    if (known !== undefined) return known;
    let picture: PictureFile | null = null;
    try {
      const [real, root] = await Promise.all([realpath(file), realpath(this.root)]);
      const inside = path.relative(root, real);
      const info = await stat(real);
      const type = pictureTypeOf(real);
      if (type && info.isFile() && inside && !inside.startsWith('..') && !path.isAbsolute(inside) && info.size > 0 && info.size <= MAX_PICTURE_BYTES && this.bytes + info.size <= 500 * 1024 * 1024) {
        const bytes = await readFile(real);
        this.bytes += bytes.length;
        picture = { id: pictureIdOf(bytes), name: path.basename(real), type, bytes, ...pictureSize(bytes) };
      }
    } catch { /* not there */ }
    this.read.set(file, picture);
    return picture;
  }

  private async find(target: string, directory: string): Promise<PictureFile | null> {
    if (path.isAbsolute(target)) return null;
    const beside = await this.load(path.resolve(directory, target)) ?? await this.load(path.resolve(this.root, target));
    if (beside || !this.anywhere) return beside;
    const named = (await (this.byName ??= this.names())).get(path.basename(target).toLowerCase());
    return named ? this.load(named) : null;
  }

  /** The text with the pictures found named as BagLib names them; the rest stays as it is written. */
  async rename(text: string, directory: string): Promise<string> {
    const targets = new Set<string>();
    replaceLocalPictures(text, file => { targets.add(file.target); return null; });
    const found = new Map<string, PictureFile>();
    for (const target of targets) { const picture = await this.find(target, directory); if (picture) found.set(target, picture); }
    return replaceLocalPictures(text, ({ target, caption, width, height }) => {
      const picture = found.get(target);
      if (!picture) return null;
      const natural = picture.width && picture.height;
      const size = width ? { width, height: height ?? (natural ? width * picture.height / picture.width : 0) } : { width: picture.width, height: picture.height };
      return pictureText({ id: picture.id, caption, ...size });
    });
  }

  /** The pictures named so far. */
  files(): PictureFile[] { return [...new Map([...this.read.values()].flatMap(picture => picture ? [[picture.id, picture] as const] : [])).values()]; }
}

export async function keepPictures(pictures: Iterable<PictureFile>, assets: ResearchEditorAssets): Promise<void> {
  for (const picture of pictures) {
    if (await assets.get(picture.id)) continue;
    await assets.set(picture.id, { bytes: new Uint8Array(picture.bytes), type: picture.type });
  }
}
