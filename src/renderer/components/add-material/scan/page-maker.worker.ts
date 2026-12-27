/// <reference lib="webworker" />
import { BLURRED, FIND_EDGE, WHOLE, cleanPage, findPage, pageSize, quarterTurn, refinePage, sharpness, straighten, tiltQuad } from '../../../../shared/page-finder';
import type { MadePage, PageChange } from '../../../../shared/document-scan';

/** KEY-787: makes a page from a photo, away from the screen: outline, straight, clean, turned, and a small picture of it. */
export interface MakeRequest { job: number; photo: ArrayBuffer; change: PageChange; /** A cover keeps its colours, and is not as large as a page to read. */ cover?: boolean }
export type MakeAnswer = { job: number; made: MadePage } | { job: number; fault: string };

/** 300 dots an inch on A4, and what a phone's photo is brought down to before it is worked on. */
const LONG = 3508, COVER_LONG = 2000, PHOTO_LONG = 4800;
const area = self as unknown as DedicatedWorkerGlobalScope;

function points(bitmap: ImageBitmap, longest: number): ImageData {
  const k = Math.min(1, longest / Math.max(bitmap.width, bitmap.height)), canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * k)), Math.max(1, Math.round(bitmap.height * k)));
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}
async function jpeg(data: Uint8ClampedArray, width: number, height: number, longest: number, quality: number): Promise<ArrayBuffer> {
  const full = new OffscreenCanvas(width, height);
  full.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  const k = Math.min(1, longest / Math.max(width, height));
  let canvas = full;
  if (k < 1) {
    canvas = new OffscreenCanvas(Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k)));
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(full, 0, 0, canvas.width, canvas.height);
  }
  return (await canvas.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer();
}

async function make(photo: ArrayBuffer, change: PageChange, cover = false): Promise<MadePage> {
  const bitmap = await createImageBitmap(new Blob([photo], { type: 'image/jpeg' }), { imageOrientation: 'from-image' });
  const middle = points(bitmap, 1200);
  let quad = change.trim === 'hand' ? change.quad : null;
  if (change.trim === 'auto') {
    const small = points(bitmap, FIND_EDGE), found = findPage(small.data, small.width, small.height);
    if (found) quad = refinePage(middle.data, middle.width, middle.height, found.quad);
  }
  const image = points(bitmap, PHOTO_LONG);
  bitmap.close();
  const outline = tiltQuad(quad ?? WHOLE, change.tilt, image.width, image.height), size = pageSize(outline, image.width, image.height, cover ? COVER_LONG : LONG);
  const page = straighten(image.data, image.width, image.height, outline, size.width, size.height);
  if (change.trim !== 'whole' && !cover) cleanPage(page, size.width, size.height);
  const turned = quarterTurn(page, size.width, size.height, change.turn);
  return {
    quad, blurred: sharpness(middle.data, middle.width, middle.height) < BLURRED, width: turned.width, height: turned.height,
    page: await jpeg(turned.data, turned.width, turned.height, LONG, 0.85), thumb: await jpeg(turned.data, turned.width, turned.height, 480, 0.82),
  };
}

area.onmessage = (event: MessageEvent<MakeRequest>) => {
  const { job, photo, change, cover } = event.data;
  make(photo, change, cover).then(made => area.postMessage({ job, made } satisfies MakeAnswer, [made.page, made.thumb]), (error: unknown) => area.postMessage({ job, fault: String(error) } satisfies MakeAnswer));
};
