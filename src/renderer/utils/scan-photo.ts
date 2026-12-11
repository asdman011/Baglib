/**
 * KEY-627: prepares a cover photo for the scanner. Phone pictures are often sideways in the file (the EXIF orientation
 * says how to hold them) and much larger than OCR needs; this turns them upright and reduces the long edge to 2000 px.
 *
 * It also makes a second, high-contrast greyscale copy for OCR only: dark covers with gold or white lettering are
 * inverted to dark text on white, and the contrast is stretched. The reader always sees the untouched photo.
 * Formats the browser cannot open (HEIC) throw, and the caller shows a clear message.
 */
const LONG_EDGE = 2000;

export interface PreparedPhoto { photo: Uint8Array; ocr: Uint8Array }

const toJpeg = async (canvas: HTMLCanvasElement) => {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!blob) throw new Error('encode-failed');
  return new Uint8Array(await blob.arrayBuffer());
};

/** Greyscale, inverted when the cover is mostly dark, and stretched between the 2nd and 98th brightness percentiles. */
export function ocrPixels(data: Uint8ClampedArray): void {
  const histogram = new Uint32Array(256);
  let total = 0;
  for (let at = 0; at < data.length; at += 4) {
    const grey = Math.round(0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2]);
    data[at] = grey;
    histogram[grey]++;
    total++;
  }
  let mean = 0;
  for (let value = 0; value < 256; value++) mean += value * histogram[value];
  mean /= Math.max(1, total);
  const invert = mean < 110;
  const percentile = (share: number) => {
    let seen = 0;
    for (let value = 0; value < 256; value++) { seen += histogram[value]; if (seen >= total * share) return value; }
    return 255;
  };
  const low = percentile(0.02);
  const high = Math.max(low + 1, percentile(0.98));
  for (let at = 0; at < data.length; at += 4) {
    let value = Math.min(255, Math.max(0, ((data[at] - low) * 255) / (high - low)));
    if (invert) value = 255 - value;
    data[at] = data[at + 1] = data[at + 2] = value;
  }
}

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
