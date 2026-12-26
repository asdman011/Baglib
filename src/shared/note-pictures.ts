/**
 * Pictures in a note (KEY-506). The picture itself is kept in the store manuscripts use, under an id made from its
 * bytes; the note keeps one Markdown image that names it: `![caption|640x480](baglib-image:<id>)`. The size is the one
 * it is shown at, and may be missing.
 */
export interface NotePicture { id: string; caption: string; width?: number; height?: number }

/** Two groups: the label (caption and size) and the id. */
export const NOTE_PICTURE_SOURCE = String.raw`!\[((?:\\.|[^\]\\\n])*)\]\(baglib-image:([a-zA-Z0-9_-]{1,128}={0,2})\)`;
const everyPicture = () => new RegExp(NOTE_PICTURE_SOURCE, 'gu');
/** KEY-836: a lecture's picture kept as a file of its own (before KEY-831), as the block editor names it. */
export const SHOT_PICTURE = /^lecture-shot~([0-9a-f-]{36})~(\d{1,6})~([0-9a-f-]{36})$/iu;
export const shotPicture = (lecture: string, seconds: string, shot: string) => `lecture-shot~${lecture}~${seconds}~${shot}`;
export const MAX_PICTURE_BYTES = 25 * 1024 * 1024;
/** KEY-837: a file of another kind, attached to a note that is kept whole. */
export const MAX_NOTE_FILE_BYTES = 100 * 1024 * 1024;

const unescaped = (text: string) => text.replace(/\\([\\[\]|()])/gu, '$1');

export function readPicture(label: string, id: string): NotePicture {
  const size = /^((?:\\.|[^\\])*)\|(\d{1,5})x(\d{1,5})$/u.exec(label);
  if (size && +size[2] && +size[3]) return { id, caption: unescaped(size[1]), width: +size[2], height: +size[3] };
  return { id, caption: unescaped(label) };
}

export function pictureText(picture: NotePicture): string {
  const caption = picture.caption.replace(/\s+/gu, ' ').trim().replace(/[\\[\]|]/gu, '\\$&');
  const width = Math.round(picture.width ?? 0), height = Math.round(picture.height ?? 0);
  const size = width > 0 && height > 0 && width < 100_000 && height < 100_000 ? `|${width}x${height}` : '';
  return `![${caption}${size}](baglib-image:${picture.id})`;
}

export function notePictures(content: string): NotePicture[] {
  return [...content.matchAll(everyPicture())].map(match => readPicture(match[1], match[2]));
}

/** The text with each picture replaced. */
export function replacePictures(content: string, replace: (picture: NotePicture, raw: string) => string): string {
  return content.replace(everyPicture(), (raw: string, label: string, id: string) => replace(readPicture(label, id), raw));
}

/** For one-line previews, where a picture cannot be shown. */
export const picturesAsWords = (content: string): string => replacePictures(content, picture => picture.caption || '🖼');

/** What a picture file can be, and how it is named when it leaves BagLib. */
export const PICTURE_TYPES: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'image/avif': 'avif',
};
const BY_EXTENSION: Record<string, string> = { jpeg: 'image/jpeg', ...Object.fromEntries(Object.entries(PICTURE_TYPES).map(([type, extension]) => [extension, type])) };
export const pictureTypeOf = (name: string): string | null => BY_EXTENSION[/\.([a-z]+)$/iu.exec(name)?.[1].toLowerCase() ?? ''] ?? null;

const LOCAL = /!\[\[([^\]|\n]+?)(?:\|([^\]\n]*))?\]\]|!\[((?:\\.|[^\]\\\n])*)\]\((?:<([^>\n]+)>|([^)\s]+))(?:\s+"[^"\n]*")?\)/gu;

/**
 * Picture files a Markdown text names, as Markdown images or Obsidian embeds (`![[a.png|300]]`); web addresses and
 * BagLib's own pictures are not files. `replace` gives the new text, or null to leave it as it is written.
 */
export function replaceLocalPictures(text: string, replace: (file: { target: string; caption: string; width?: number; height?: number }) => string | null): string {
  return text.replace(LOCAL, (raw: string, embed?: string, embedLabel?: string, label?: string, angled?: string, bare?: string) => {
    let target = (embed ?? angled ?? bare ?? '').trim();
    if (!embed) { try { target = decodeURIComponent(target); } catch { /* as written */ } }
    if (!target || /^[a-z][a-z0-9+.-]+:/iu.test(target) || !pictureTypeOf(target)) return raw;
    const words = embed ? embedLabel ?? '' : label ?? '';
    const size = /^(?:((?:\\.|[^\\])*)\|)?(\d{1,5})(?:x(\d{1,5}))?$/u.exec(words);
    const caption = unescaped(size ? size[1] ?? '' : words);
    return replace({ target, caption, ...(size ? { width: +size[2] } : {}), ...(size?.[3] ? { height: +size[3] } : {}) }) ?? raw;
  });
}
