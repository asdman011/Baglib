import { createWriteStream } from 'node:fs';
import { once } from 'node:events';

/** One picture per page. The JPEGs go in as they are, so nothing is lost and no library is needed. */
export interface PdfPicture { read(): Promise<Buffer> | Buffer; width: number; height: number }

const LONG = 841.89; // The long side of A4, in points.
const words = (text: string) => { const bytes = Buffer.from(`\ufeff${text}`, 'utf16le').swap16(); return `<${bytes.toString('hex').toUpperCase()}>`; };

export async function writePicturePdf(file: string, pages: readonly PdfPicture[], title: string, now = new Date()): Promise<void> {
  if (!pages.length) throw new Error('no-pages');
  const out = createWriteStream(file, { flags: 'wx' }), places: number[] = [];
  let failed: Error | null = null, at = 0;
  out.on('error', error => { failed = error; });
  const write = async (part: string | Buffer) => {
    if (failed) throw failed;
    const bytes = typeof part === 'string' ? Buffer.from(part, 'latin1') : part;
    at += bytes.length;
    if (!out.write(bytes)) await Promise.race([once(out, 'drain'), once(out, 'close')]);
  };
  const object = async (number: number, body: string, stream?: Buffer) => {
    places[number] = at;
    await write(`${number} 0 obj\n${body}\n`);
    if (stream) { await write('stream\n'); await write(stream); await write('\nendstream\n'); }
    await write('endobj\n');
  };
  try {
    await write('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n');
    const first = (index: number) => 4 + index * 3, count = 3 + pages.length * 3;
    await object(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>');
    await object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${first(index)} 0 R`).join(' ')}] >>`);
    await object(3, `<< /Title ${words(title)} /Producer (BagLib) /CreationDate (D:${now.toISOString().replace(/[-:T]/gu, '').slice(0, 14)}Z) >>`);
    for (const [index, page] of pages.entries()) {
      const number = first(index), scale = LONG / Math.max(page.width, page.height), width = (page.width * scale).toFixed(2), height = (page.height * scale).toFixed(2);
      const draw = Buffer.from(`q ${width} 0 0 ${height} 0 0 cm /P Do Q`), jpeg = await page.read();
      await object(number, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /P ${number + 2} 0 R >> >> /Contents ${number + 1} 0 R >>`);
      await object(number + 1, `<< /Length ${draw.length} >>`, draw);
      await object(number + 2, `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
    }
    const table = at;
    await write(`xref\n0 ${count + 1}\n0000000000 65535 f \n${Array.from({ length: count }, (_, index) => `${String(places[index + 1]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${count + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  } finally { out.end(); await once(out, 'close').catch(() => undefined); }
  if (failed) throw failed;
}
