/** Pictures of a page that can be selected (KEY-508). */
export interface PagePicture {
  /** Its place in the page's drawing, for asking for its pixels. */
  index: number;
  /** Share of the page as it is shown, in percent, from its top left corner. */
  x: number; y: number; width: number; height: number;
  /** Pixels of the picture itself. */
  pixelWidth: number; pixelHeight: number;
}

type Matrix = [number, number, number, number, number, number];
const multiply = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const identity: Matrix = [1, 0, 0, 1, 0, 0];

export interface PictureOps { save: number; restore: number; transform: number; paintFormXObjectBegin: number; paintFormXObjectEnd: number; paintImageXObject: number; paintInlineImageXObject: number; paintImageXObjectRepeat: number; paintImageMaskXObject: number }
export type PictureSource = { kind: 'object'; id: string } | { kind: 'inline'; data: unknown } | { kind: 'mask' };

/** The pictures a page draws, in order, with where each one is. Strokes and patterns are not pictures; small masks are text. */
export function pagePictures(fnArray: ArrayLike<number>, argsArray: ArrayLike<unknown>, ops: PictureOps, viewport: { width: number; height: number; transform: number[] }): { pictures: PagePicture[]; sources: PictureSource[] } {
  const pictures: PagePicture[] = [], sources: PictureSource[] = [];
  let ctm = viewport.transform as unknown as Matrix;
  const stack: Matrix[] = [];
  const add = (matrix: Matrix, source: PictureSource, pixelWidth: number, pixelHeight: number, least: number) => {
    const points = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]]);
    const left = Math.max(0, Math.min(...points.map(p => p[0]))), right = Math.min(viewport.width, Math.max(...points.map(p => p[0])));
    const top = Math.max(0, Math.min(...points.map(p => p[1]))), bottom = Math.min(viewport.height, Math.max(...points.map(p => p[1])));
    if (right - left < 6 || bottom - top < 6 || (right - left) * (bottom - top) < least * viewport.width * viewport.height) return;
    pictures.push({ index: sources.length, x: left / viewport.width * 100, y: top / viewport.height * 100, width: (right - left) / viewport.width * 100, height: (bottom - top) / viewport.height * 100, pixelWidth, pixelHeight });
    sources.push(source);
  };
  for (let at = 0; at < fnArray.length; at++) {
    const op = fnArray[at], args = argsArray[at] as unknown[];
    if (op === ops.save) stack.push(ctm);
    else if (op === ops.restore) ctm = stack.pop() ?? ctm;
    else if (op === ops.transform) ctm = multiply(ctm, args as unknown as Matrix);
    else if (op === ops.paintFormXObjectBegin) { stack.push(ctm); if (Array.isArray(args?.[0]) || ArrayBuffer.isView(args?.[0])) ctm = multiply(ctm, Array.from(args[0] as ArrayLike<number>) as Matrix); }
    else if (op === ops.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (op === ops.paintImageXObject) add(ctm, { kind: 'object', id: String(args[0]) }, Number(args[1]) || 0, Number(args[2]) || 0, 0.0004);
    else if (op === ops.paintInlineImageXObject) { const data = args[0] as { width?: number; height?: number }; add(ctm, { kind: 'inline', data }, data?.width ?? 0, data?.height ?? 0, 0.0004); }
    else if (op === ops.paintImageXObjectRepeat) {
      const positions = Array.from((args[3] as ArrayLike<number>) ?? []);
      for (let i = 0; i + 1 < positions.length; i += 2) add(multiply(ctm, [Number(args[1]), 0, 0, Number(args[2]), positions[i], positions[i + 1]]), { kind: 'object', id: String(args[0]) }, 0, 0, 0.0004);
    } else if (op === ops.paintImageMaskXObject) { const data = args[0] as { width?: number; height?: number }; add(ctm, { kind: 'mask' }, data?.width ?? 0, data?.height ?? 0, 0.03); }
    void identity;
  }
  return { pictures, sources };
}

/** The picture at a point of the page (percent): the smallest of those there, so one lying on another can be reached. */
export function pictureAt(pictures: readonly PagePicture[], x: number, y: number): PagePicture | null {
  let best: PagePicture | null = null;
  for (const picture of pictures) {
    if (x < picture.x || x > picture.x + picture.width || y < picture.y || y > picture.y + picture.height) continue;
    if (!best || picture.width * picture.height <= best.width * best.height) best = picture;
  }
  return best;
}

/** What is done with a selected picture. */
export interface SelectedPicture {
  page: number;
  /** Of a PDF page: where it is. An EPUB picture has none. */
  picture: PagePicture | null;
  alt: string;
  /** The picture itself, at its own size. */
  read(): Promise<Blob>;
}

export const PICTURE_EDITS = ['replace', 'rotate-right', 'rotate-left', 'flip-horizontal', 'flip-vertical', 'delete'] as const;
export type PictureEdit = typeof PICTURE_EDITS[number];
