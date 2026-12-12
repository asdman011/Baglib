/**
 * KEY-627, KEY-640: the high-contrast OCR copy of a cover photo, shared by the desktop import (renderer) and the phone
 * scanner (main process). `data` is RGBA (or BGRA: the result is grey, so the red and blue weights barely matter).
 */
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
