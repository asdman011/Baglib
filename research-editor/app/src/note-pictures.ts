import { NOTE_PICTURE_SOURCE, pictureText, replacePictures, type NotePicture } from '../../../src/shared/note-pictures';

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

/** Markdown for the adapter, and what puts the pictures into the snapshot it makes. */
export function picturesIn(markdown: string): { markdown: string; place: (root: unknown) => void } {
  const nonce = mark(), found: { picture: NotePicture; raw: string }[] = [];
  const text = replacePictures(markdown, (picture, raw) => `${nonce}x${found.push({ picture, raw }) - 1}x`);
  const token = new RegExp(`${nonce}x(\\d+)x`, 'gu');
  const whole = new RegExp(`^${nonce}x(\\d+)x$`, 'u');
  const visit = (block: Block) => {
    block.children = block.children.flatMap(child => {
      visit(child);
      const delta = deltaOf(child);
      if (!delta) return [child];
      const alone = whole.exec(delta.map(part => String(part.insert ?? '')).join('').trim());
      if (alone && child.flavour === 'affine:paragraph' && child.props.type === 'text') {
        const { picture } = found[+alone[1]];
        const props = { sourceId: picture.id, caption: picture.caption, width: picture.width ?? 0, height: picture.height ?? 0, index: 'a0', xywh: '[0,0,0,0]', lockedBySelf: false, rotate: 0, size: -1 };
        return [{ type: 'block' as const, id: child.id, flavour: 'affine:image', version: 1, props, children: [] }, ...child.children];
      }
      // Inside a line, a list or code a picture cannot be shown: it stays as it is written.
      for (const part of delta) if (typeof part.insert === 'string') part.insert = part.insert.replace(token, (_: string, at: string) => found[+at].raw);
      return [child];
    });
  };
  return { markdown: text, place: root => { if (found.length) visit(root as Block); } };
}

/** Takes the pictures out of a snapshot for the adapter; gives back what puts them into the Markdown it makes. */
export function picturesOut(root: unknown): (markdown: string) => string {
  const nonce = mark(), found: string[] = [];
  const keep = (raw: string) => `${nonce}x${found.push(raw) - 1}x`;
  const visit = (block: Block) => {
    const delta = deltaOf(block);
    if (delta) for (const part of delta) if (typeof part.insert === 'string') part.insert = part.insert.replace(new RegExp(NOTE_PICTURE_SOURCE, 'gu'), raw => keep(raw));
    block.children = block.children.map(child => {
      visit(child);
      const { props } = child;
      // A picture turned into a card is a picture still.
      const picture = child.flavour === 'affine:image' || child.flavour === 'affine:attachment' && String(props.type ?? '').startsWith('image/');
      if (!picture || typeof props.sourceId !== 'string' || !props.sourceId) return child;
      const text = keep(pictureText({ id: props.sourceId, caption: String(props.caption ?? ''), width: Number(props.width) || 0, height: Number(props.height) || 0 }));
      return { type: 'block' as const, id: child.id, flavour: 'affine:paragraph', version: 1, props: { type: 'text', text: { '$blocksuite:internal:text$': true, delta: [{ insert: text }] } }, children: child.children };
    });
  };
  visit(root as Block);
  return markdown => markdown.replace(new RegExp(`${nonce}x(\\d+)x`, 'gu'), (_: string, at: string) => found[+at]);
}
