import { NOTE_PICTURE_SOURCE, pictureText, replacePictures, type NotePicture } from '../../../src/shared/note-pictures';
import { VOICE_NOTE_FLAVOUR } from '../../../src/shared/voice-notes';
import { NOTE_EMBED_FLAVOUR } from '../../../src/shared/manuscript-notes';
import { SHOT_PICTURE, shotPicture } from '../../../src/shared/note-pictures';

/**
 * KEY-757: a voice recording in a note is kept as `![[voice:<id>|<title>]]`. On a line of its own it is the voice
 * block (player and transcript) in the editor, and goes back to the same text when the note is saved; before this the
 * editor showed the bare text, which could not be played.
 */
const VOICE = /!\[\[voice:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\|([^\]\n]*))?\]\]/giu;
/** KEY-836: a lecture's picture as it was kept before KEY-831 (`![[media:<lecture>:<seconds>:<picture>|…]]`) is a picture here too. */
const SHOT = /!\[\[media:([0-9a-f-]{36}):(\d{1,6}):([0-9a-f-]{36})(?:\|([^\]\n]*))?\]\]/giu;
/** Another note put in whole, alone on its line, is that note itself: it is read where it is, and shown as it is now. */
const NOTE = /^!\[\[(note:([^\s[\]|:#]{1,180})(?:#\^[A-Za-z0-9-]{1,64})?)(?:\|([^\]\n]*))?\]\][ \t]*$/gmu;
const ATTACHED = '\u{1F4CE}';
const voiceText = (id: string, title: string) => `![[voice:${id}|${title.replace(/[\]\n|]/gu, ' ').trim()}]]`;

/**
 * Pictures of a note in the block editor (KEY-506). The Markdown adapter would read an image's file while loading and
 * leave the picture out when it is not there; a plain word stands for each picture while Markdown is read or written,
 * so that a note never loses the name of its picture.
 */
interface Block { type: 'block'; id: string; flavour: string; version?: number; props: Record<string, unknown>; children: Block[] }
type Delta = { insert?: unknown }[];

const mark = () => 'baglibpicture' + Math.random().toString(36).slice(2).replace(/[^a-z0-9]/gu, '');
const deltaOf = (block: Block): Delta | null => {
  const delta = (block.props.text as { delta?: Delta } | undefined)?.delta;
  return Array.isArray(delta) ? delta : null;
};

/** Markdown for the adapter, and what puts the pictures, the recordings and the live notes into the snapshot it makes. */
export function picturesIn(markdown: string, options: { notes?: boolean } = {}): { markdown: string; place: (root: unknown) => void } {
  const nonce = mark(), found: { raw: string; flavour: string; props: Record<string, unknown> }[] = [];
  const keep = (raw: string, flavour: string, props: Record<string, unknown>) => `${nonce}x${found.push({ raw, flavour, props }) - 1}x`;
  const image = (picture: NotePicture) => ({ sourceId: picture.id, caption: picture.caption, width: picture.width ?? 0, height: picture.height ?? 0, index: 'a0', xywh: '[0,0,0,0]', lockedBySelf: false, rotate: 0, size: -1 });
  let text = replacePictures(markdown, (picture, raw) => keep(raw, 'affine:image', image(picture)))
    .replace(VOICE, (raw: string, id: string, title?: string) => keep(raw, VOICE_NOTE_FLAVOUR, { voiceId: id.toLowerCase(), title: title ?? '', transcriptText: '' }))
    .replace(SHOT, (raw: string, lecture: string, seconds: string, shot: string, title?: string) => keep(raw, 'affine:image', image({ id: shotPicture(lecture, seconds, shot), caption: title ?? '' })));
  if (options.notes) text = text.replace(NOTE, (raw: string, url: string, noteId: string, title?: string) => keep(raw, NOTE_EMBED_FLAVOUR, { url, noteId, title: title ?? '' }));
  const token = new RegExp(`${nonce}x(\\d+)x`, 'gu');
  const whole = new RegExp(`^${nonce}x(\\d+)x$`, 'u');
  const visit = (block: Block) => {
    block.children = block.children.flatMap(child => {
      visit(child);
      const delta = deltaOf(child);
      if (!delta) return [child];
      const alone = whole.exec(delta.map(part => String(part.insert ?? '')).join('').trim());
      if (alone && child.flavour === 'affine:paragraph' && child.props.type === 'text') {
        const { flavour, props } = found[+alone[1]];
        return [{ type: 'block' as const, id: child.id, flavour, version: 1, props, children: [] }, ...child.children];
      }
      // Inside a table's cell or code a picture cannot be shown: it stays as it is written.
      for (const part of delta) if (typeof part.insert === 'string') part.insert = part.insert.replace(token, (_: string, at: string) => found[+at].raw);
      return [child];
    });
    // The cells of a table are not lines of their own.
    if (block.props.cells) block.props.cells = JSON.parse(JSON.stringify(block.props.cells).replace(token, (_: string, at: string) => JSON.stringify(found[+at].raw).slice(1, -1))) as unknown;
  };
  return { markdown: text, place: root => { if (found.length) visit(root as Block); } };
}

/** Takes the pictures out of a snapshot for the adapter; gives back what puts them into the Markdown it makes. */
export function picturesOut(root: unknown, options: { voice?: boolean } = {}): (markdown: string) => string {
  const nonce = mark(), found: string[] = [];
  const keep = (raw: string) => `${nonce}x${found.push(raw) - 1}x`;
  const line = (id: string, raw: string): Block => ({ type: 'block', id, flavour: 'affine:paragraph', version: 1, props: { type: 'text', text: { '$blocksuite:internal:text$': true, delta: [{ insert: keep(raw) }] } }, children: [] });
  const visit = (block: Block) => {
    const delta = deltaOf(block);
    if (delta) for (const part of delta) if (typeof part.insert === 'string') part.insert = part.insert.replace(new RegExp(NOTE_PICTURE_SOURCE, 'gu'), raw => keep(raw));
    block.children = block.children.map(child => {
      visit(child);
      const { props } = child;
      const title = String(props.title ?? '').replace(/[\]\n|[]/gu, ' ').trim();
      if (options.voice && child.flavour === VOICE_NOTE_FLAVOUR && typeof props.voiceId === 'string' && props.voiceId) return line(child.id, voiceText(props.voiceId, title));
      if (options.voice && child.flavour === NOTE_EMBED_FLAVOUR && typeof props.noteId === 'string' && props.noteId) return line(child.id, `![[${String(props.url || `note:${props.noteId}`)}${title ? `|${title}` : ''}]]`);
      // A picture turned into a card is a picture still.
      const picture = child.flavour === 'affine:image' || child.flavour === 'affine:attachment' && String(props.type ?? '').startsWith('image/');
      // KEY-837: the file itself is in the whole note, which is kept beside the text; the text says what is attached.
      if (options.voice && !picture && child.flavour === 'affine:attachment' && props.name) return line(child.id, `${ATTACHED} ${String(props.name).replace(/\s+/gu, ' ').trim()}`);
      if (!picture || typeof props.sourceId !== 'string' || !props.sourceId) return child;
      const shot = SHOT_PICTURE.exec(props.sourceId), caption = String(props.caption ?? '');
      if (shot) return line(child.id, `![[media:${shot[1]}:${shot[2]}:${shot[3]}${caption ? `|${caption.replace(/[\]\n|[]/gu, ' ').trim()}` : ''}]]`);
      return line(child.id, pictureText({ id: props.sourceId, caption, width: Number(props.width) || 0, height: Number(props.height) || 0 }));
    });
  };
  visit(root as Block);
  return markdown => markdown.replace(new RegExp(`${nonce}x(\\d+)x`, 'gu'), (_: string, at: string) => found[+at]);
}
