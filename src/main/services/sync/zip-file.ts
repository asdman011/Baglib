import { createReadStream, createWriteStream } from 'node:fs';
import { open, stat, type FileHandle } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform, type Writable } from 'node:stream';
import zlib from 'node:zlib';

/**
 * A small ZIP reader and writer that streams to and from disk (KEY-64).
 *
 * fflate, used for the local snapshots, keeps whole files in memory and compresses on the main
 * thread; a library of some hundred MB would freeze the window. Node's zlib works in its own
 * threads. ZIP64 is not written, so one archive stays under 4 GB.
 */
export const MAX_ZIP_BYTES = 0xffff_fff0;
const CHUNK = 1024 * 1024;

export interface ZipEntry { name: string; method: 0 | 8; crc: number; compressed: number; bytes: number; offset: number }
export interface ZipSource { name: string; file?: string; data?: Buffer; store?: boolean }
export interface ZippedFile { name: string; bytes: number; sha256: string }

const stopped = (signal?: AbortSignal) => { if (signal?.aborted) throw new Error('cancelled'); };

function localHeader(name: Buffer, entry: Pick<ZipEntry, 'method' | 'crc' | 'compressed' | 'bytes'>): Buffer {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x0800, 6); header.writeUInt16LE(entry.method, 8);
  header.writeUInt16LE(0, 10); header.writeUInt16LE(0x21, 12);
  header.writeUInt32LE(entry.crc, 14); header.writeUInt32LE(entry.compressed, 18); header.writeUInt32LE(entry.bytes, 22); header.writeUInt16LE(name.length, 26);
  return Buffer.concat([header, name]);
}

async function* readChunks(source: ZipSource): AsyncGenerator<Buffer> {
  if (source.data) { if (source.data.length) yield source.data; return; }
  for await (const chunk of createReadStream(source.file!, { highWaterMark: CHUNK })) yield chunk as Buffer;
}

export async function writeZip(target: string, sources: readonly ZipSource[], signal?: AbortSignal, progress?: (bytes: number) => void): Promise<ZippedFile[]> {
  const handle = await open(target, 'wx');
  const result: ZippedFile[] = [], entries: (ZipEntry & { raw: Buffer })[] = [];
  let position = 0, total = 0;
  const write = async (bytes: Buffer, at: number) => { let done = 0; while (done < bytes.length) done += (await handle.write(bytes, done, bytes.length - done, at + done)).bytesWritten; };
  try {
    for (const source of sources) {
      stopped(signal);
      const raw = Buffer.from(source.name, 'utf8');
      const entry = { name: source.name, raw, method: (source.store ? 0 : 8) as 0 | 8, crc: 0, compressed: 0, bytes: 0, offset: position };
      const start = position;
      position += 30 + raw.length;
      const hash = createHash('sha256');
      const input = async function* () {
        for await (const chunk of readChunks(source)) {
          stopped(signal);
          hash.update(chunk); entry.crc = zlib.crc32(chunk, entry.crc) >>> 0; entry.bytes += chunk.length; total += chunk.length;
          progress?.(total);
          yield chunk;
        }
      };
      const sink = async (chunks: AsyncIterable<Buffer>) => {
        for await (const chunk of chunks) {
          if (position + chunk.length > MAX_ZIP_BYTES) throw new Error('too-large');
          await write(chunk, position); position += chunk.length; entry.compressed += chunk.length;
        }
      };
      if (entry.method) await pipeline(input, zlib.createDeflateRaw({ level: 6, chunkSize: 256 * 1024 }), sink);
      else await sink(input());
      if (entry.bytes > MAX_ZIP_BYTES) throw new Error('too-large');
      await write(localHeader(raw, entry), start);
      entries.push(entry);
      result.push({ name: source.name, bytes: entry.bytes, sha256: hash.digest('hex') });
    }
    const directory = Buffer.concat(entries.map(entry => {
      const header = Buffer.alloc(46);
      header.writeUInt32LE(0x02014b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(20, 6); header.writeUInt16LE(0x0800, 8); header.writeUInt16LE(entry.method, 10);
      header.writeUInt16LE(0x21, 14); header.writeUInt32LE(entry.crc, 16); header.writeUInt32LE(entry.compressed, 20); header.writeUInt32LE(entry.bytes, 24);
      header.writeUInt16LE(entry.raw.length, 28); header.writeUInt32LE(entry.offset, 42);
      return Buffer.concat([header, entry.raw]);
    }));
    const end = Buffer.alloc(22);
    if (entries.length > 0xfffe || position + directory.length > MAX_ZIP_BYTES) throw new Error('too-large');
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(position, 16);
    await write(Buffer.concat([directory, end]), position);
    await handle.sync();
    return result;
  } finally { await handle.close(); }
}

async function readExactly(handle: FileHandle, offset: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let done = 0;
  while (done < length) { const { bytesRead } = await handle.read(buffer, done, length - done, offset + done); if (!bytesRead) throw new Error('damaged'); done += bytesRead; }
  return buffer;
}

/** Reads the list of files from the archive's own directory. Anything unusual is refused. */
export async function readZipEntries(file: string): Promise<ZipEntry[]> {
  const size = (await stat(file)).size;
  if (size < 22 || size > 0xffff_ffff) throw new Error('damaged');
  const handle = await open(file, 'r');
  try {
    const tail = await readExactly(handle, Math.max(0, size - 65557), Math.min(size, 65557));
    let at = tail.length - 22;
    while (at >= 0 && tail.readUInt32LE(at) !== 0x06054b50) at--;
    if (at < 0) throw new Error('damaged');
    const count = tail.readUInt16LE(at + 10), length = tail.readUInt32LE(at + 12), start = tail.readUInt32LE(at + 16);
    if (count === 0xffff || start + length > size || length > 64 * 1024 * 1024) throw new Error('damaged');
    const directory = await readExactly(handle, start, length);
    const entries: ZipEntry[] = [];
    const names = new Set<string>();
    let offset = 0;
    for (let i = 0; i < count; i++) {
      if (offset + 46 > length || directory.readUInt32LE(offset) !== 0x02014b50) throw new Error('damaged');
      const method = directory.readUInt16LE(offset + 10), nameLength = directory.readUInt16LE(offset + 28);
      const name = directory.toString('utf8', offset + 46, offset + 46 + nameLength);
      if (method !== 0 && method !== 8 || directory.readUInt16LE(offset + 8) & 1 || names.has(name)) throw new Error('damaged');
      names.add(name);
      entries.push({ name, method, crc: directory.readUInt32LE(offset + 16), compressed: directory.readUInt32LE(offset + 20), bytes: directory.readUInt32LE(offset + 24), offset: directory.readUInt32LE(offset + 42) });
      offset += 46 + nameLength + directory.readUInt16LE(offset + 30) + directory.readUInt16LE(offset + 32);
    }
    return entries;
  } finally { await handle.close(); }
}

/** Unpacks one file, checking its size and checksum; never writes more than the directory announced. */
export async function extractZipEntry(file: string, entry: ZipEntry, target: string, signal?: AbortSignal, progress?: (bytes: number) => void): Promise<string> {
  const handle = await open(file, 'r');
  let start: number;
  try {
    const header = await readExactly(handle, entry.offset, 30);
    if (header.readUInt32LE(0) !== 0x04034b50) throw new Error('damaged');
    start = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  } finally { await handle.close(); }
  const hash = createHash('sha256');
  let bytes = 0, crc = 0;
  const check = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      if (bytes > entry.bytes) { done(new Error('damaged')); return; }
      crc = zlib.crc32(chunk, crc) >>> 0; hash.update(chunk); progress?.(chunk.length);
      done(null, chunk);
    },
  });
  const input = entry.compressed ? createReadStream(file, { start, end: start + entry.compressed - 1, highWaterMark: CHUNK }) : Readable.from([]);
  const output = createWriteStream(target, { flags: 'wx' });
  // A refused file is deleted right after, so both must really be closed, not only told to.
  const closed = [input, output].map(stream => new Promise<void>(resolve => { if (stream.closed) resolve(); else (stream as Readable | Writable as Writable).once('close', () => resolve()); }));
  try {
    if (entry.method && entry.compressed) await pipeline(input, zlib.createInflateRaw(), check, output, { signal });
    else await pipeline(input, check, output, { signal });
  } catch (error) {
    if (signal?.aborted) throw new Error('cancelled');
    const code = (error as NodeJS.ErrnoException).code || '';
    throw code.startsWith('Z_') || code === 'ERR_INVALID_ARG_VALUE' ? new Error('damaged') : error;
  } finally { await Promise.all(closed); }
  if (bytes !== entry.bytes || crc !== entry.crc) throw new Error('damaged');
  return hash.digest('hex');
}
