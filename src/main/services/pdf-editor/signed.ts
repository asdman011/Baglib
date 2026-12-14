import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

const known = new Map<string, { key: string; signed: boolean }>();
const inFlight = new Map<string, Promise<boolean>>();
const BYTE_RANGE_MARKER = Buffer.from('/ByteRange', 'latin1');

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
  const inflightKey = `${filename}\0${key}`;
  const running = inFlight.get(inflightKey);
  if (running) return running;
  const task = (async () => {
    let tail = Buffer.alloc(0);
    let signed = false;
    for await (const rawChunk of createReadStream(filename, { highWaterMark: 1024 * 1024 })) {
      const chunk = rawChunk as Buffer;
      // Fast C++ Buffer scan: avoids converting multi-MB chunks into JS strings on unsigned PDFs (KEY-684).
      const buf = tail.length ? Buffer.concat([tail, chunk]) : chunk;
      let offset = 0;
      while (offset < buf.length) {
        const hit = buf.indexOf(BYTE_RANGE_MARKER, offset);
        if (hit === -1) break;
        const snippet = buf.subarray(hit, Math.min(buf.length, hit + 64)).toString('latin1');
        if (/\/ByteRange\s*\[\s*\d/u.test(snippet)) {
          signed = true;
          break;
        }
        offset = hit + BYTE_RANGE_MARKER.length;
      }
      if (signed) break;
      tail = buf.length > 64 ? Buffer.from(buf.subarray(buf.length - 64)) : Buffer.from(buf);
    }
    known.set(filename, { key, signed });
    return signed;
  })().finally(() => {
    if (inFlight.get(inflightKey) === task) inFlight.delete(inflightKey);
  });
  inFlight.set(inflightKey, task);
  return task;
}
