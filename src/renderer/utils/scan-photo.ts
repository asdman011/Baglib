/**
 * KEY-627: prepares a cover photo for the scanner. Phone pictures are often sideways in the file (the EXIF orientation
 * says how to hold them) and much larger than OCR needs; this turns them upright and reduces the long edge to 2000 px.
 *
 * It also makes a second, high-contrast greyscale copy for OCR only: dark covers with gold or white lettering are
 * inverted to dark text on white, and the contrast is stretched. The reader always sees the untouched photo.
 * Formats the browser cannot open (HEIC) throw, and the caller shows a clear message.
 */
import { ocrPixels } from '../../shared/scan-photo-pixels';

const LONG_EDGE = 2000;

export interface PreparedPhoto { photo: Uint8Array; ocr: Uint8Array }

const toJpeg = async (canvas: HTMLCanvasElement) => {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!blob) throw new Error('encode-failed');
  return new Uint8Array(await blob.arrayBuffer());
};

export { ocrPixels };

export async function prepareScanPhoto(file: Blob): Promise<PreparedPhoto> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('no-canvas');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    const photo = await toJpeg(canvas);
    const pixels = context.getImageData(0, 0, width, height);
    ocrPixels(pixels.data);
    context.putImageData(pixels, 0, 0);
    return { photo, ocr: await toJpeg(canvas) };
  } finally {
    bitmap.close();
  }
}
