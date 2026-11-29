import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

const known = new Map<string, { key: string; signed: boolean }>();

/**
 * Whether a PDF carries a certificate signature. A signature names the bytes it covers in a /ByteRange that is
 * never compressed, so it can be found without parsing. Rewriting such a file makes the signature invalid.
 */
export async function isSignedPdf(filename: string): Promise<boolean> {
  const info = await stat(filename).catch(() => null);
  if (!info) return false;
  const key = `${info.size}:${info.mtimeMs}`;
  const cached = known.get(filename);
  if (cached?.key === key) return cached.signed;
  let tail = '', signed = false;
  for await (const chunk of createReadStream(filename, { highWaterMark: 1024 * 1024 })) {
    const text = tail + (chunk as Buffer).toString('latin1');
    if (/\/ByteRange\s*\[\s*\d/u.test(text)) { signed = true; break; }
    tail = text.slice(-64);
  }
  known.set(filename, { key, signed });
  return signed;
}
