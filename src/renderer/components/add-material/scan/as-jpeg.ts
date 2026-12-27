/** The photo as it is when it is a JPEG, so that what it says about when it was taken stays with it. */
export async function asJpeg(file: File): Promise<ArrayBuffer> {
  if (file.type === 'image/jpeg' && file.size < 38e6) return file.arrayBuffer();
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 4800 / Math.max(bitmap.width, bitmap.height)), canvas = new OffscreenCanvas(Math.round(bitmap.width * k), Math.round(bitmap.height * k)), context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer();
}
