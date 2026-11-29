/**
 * BagLib — reads the stored documents of a local Lucene index (KEY-233).
 *
 * Read-only and sequential: stored fields only, no searching. Covers the "Lucene90" stored-fields layout (Lucene 9 and
 * 10), both its fast (LZ4) and compact (deflate) modes, compound segments and deleted documents. Anything else is
 * refused instead of guessed. The layout follows Apache Lucene's published source (Apache-2.0); none of it is copied.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CODEC_MAGIC = 0x3fd76c17;
const FAST_CHUNK = 80 * 1024;
const HIGH_CHUNK = 480 * 1024;

class Reader {
  constructor(readonly data: Buffer, public at = 0) {}
  byte(): number { if (this.at >= this.data.length) throw new Error('lucene-truncated'); return this.data[this.at++]; }
  bytes(length: number): Buffer {
    if (length < 0 || this.at + length > this.data.length) throw new Error('lucene-truncated');
    const part = this.data.subarray(this.at, this.at + length);
    this.at += length;
    return part;
  }
  vint(): number {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) { const b = this.byte(); value |= (b & 0x7f) << shift; if (!(b & 0x80)) return value >>> 0; }
    throw new Error('lucene-invalid');
  }
  /** Numbers here are counts and ids, far below 2^53. */
  vlong(): number {
    let value = 0;
    for (let factor = 1, i = 0; i < 9; i++, factor *= 128) { const b = this.byte(); value += (b & 0x7f) * factor; if (!(b & 0x80)) return value; }
    throw new Error('lucene-invalid');
  }
  string(): string { return this.bytes(this.vint()).toString('utf8'); }
  int32(): number { return this.bytes(4).readInt32LE(0); }
  int64(): number { return Number(this.bytes(8).readBigInt64LE(0)); }
  /** Codec header: magic, name, version (big-endian), then for index files a 16-byte id and a suffix. */
  header(index = true): string {
    if (this.bytes(4).readUInt32BE(0) !== CODEC_MAGIC) throw new Error('lucene-invalid');
    const name = this.string();
    this.bytes(4);
    if (index) { this.bytes(16); this.bytes(this.byte()); }
    return name;
  }
}

/** One LZ4 block. `output` already holds `from` bytes of dictionary. */
export function lz4(input: Buffer, output: Buffer, from: number, length: number): void {
  let at = 0, to = from;
  const end = from + length;
  while (to < end) {
    if (at >= input.length) throw new Error('lucene-truncated');
    const token = input[at++];
    let literals = token >>> 4;
    if (literals === 15) for (let b = 255; b === 255;) { b = input[at++]; literals += b; }
    if (at + literals > input.length || to + literals > end) throw new Error('lucene-invalid');
    input.copy(output, to, at, at + literals);
    at += literals; to += literals;
    if (to >= end) return;
    const offset = input[at] | (input[at + 1] << 8);
    at += 2;
    let match = token & 15;
    if (match === 15) for (let b = 255; b === 255;) { b = input[at++]; match += b; }
    match += 4;
    if (!offset || offset > to) throw new Error('lucene-invalid');
    for (let i = 0; i < match && to < end; i++, to++) output[to] = output[to - offset];
  }
}

function readInts(reader: Reader, count: number): number[] {
  const bits = reader.byte();
  if (bits === 0) return new Array<number>(count).fill(reader.vint());
  const values = new Array<number>(count);
  const size = bits / 8;
  if (![1, 2, 4].includes(size)) throw new Error('lucene-invalid');
  // Blocks of 128 values, spread over little-endian 64-bit words: the first value of a word sits in its highest bits.
  const columns = 8 / size, words = 128 / columns;
  let k = 0;
  for (; k + 128 <= count; k += 128) for (let word = 0; word < words; word++) {
    const raw = reader.bytes(8);
    for (let column = 0; column < columns; column++) values[k + column * words + word] = raw.readUIntLE((columns - 1 - column) * size, size);
  }
  for (; k < count; k++) values[k] = reader.bytes(size).readUIntLE(0, size);
  return values;
}

function inflatePiece(reader: Reader, length: number, dictionary?: Buffer): Buffer {
  const compressed = reader.bytes(reader.vint());
  const piece = zlib.inflateRawSync(compressed, { dictionary, maxOutputLength: Math.max(1, length), finishFlush: zlib.constants.Z_SYNC_FLUSH });
  if (piece.length !== length) throw new Error('lucene-invalid');
  return piece;
}

function decompress(reader: Reader, length: number, high: boolean): Buffer {
  if (!length) return Buffer.alloc(0);
  const dictionaryLength = reader.vint();
  const blockLength = reader.vint();
  const dictionarySize = Math.min(dictionaryLength, length);
  if (!high) {
    const sizes: number[] = [reader.vint()];
    for (let start = dictionarySize; start < length; start += blockLength) sizes.push(reader.vint());
    const dictionary = Buffer.alloc(dictionarySize);
    lz4(reader.bytes(sizes[0]), dictionary, 0, dictionarySize);
    const parts = [dictionary];
    for (let start = dictionarySize, i = 1; start < length; start += blockLength, i++) {
      const size = Math.min(blockLength, length - start);
      const work = Buffer.alloc(dictionarySize + size);
      dictionary.copy(work);
      lz4(reader.bytes(sizes[i]), work, dictionarySize, size);
      parts.push(work.subarray(dictionarySize));
    }
    return Buffer.concat(parts);
  }
  const dictionary = inflatePiece(reader, dictionarySize);
  const parts = [dictionary];
  for (let start = dictionarySize; start < length; start += blockLength) parts.push(inflatePiece(reader, Math.min(blockLength, length - start), dictionary));
  return Buffer.concat(parts);
}

/** A segment's files, whether loose or packed in one compound file. */
function segmentFile(directory: string, segment: string): (extension: string) => Buffer | null {
  const compound = path.join(directory, `${segment}.cfs`);
  if (!fs.existsSync(compound)) return extension => { const file = path.join(directory, `${segment}.${extension}`); return fs.existsSync(file) ? fs.readFileSync(file) : null; };
  const entries = new Reader(fs.readFileSync(path.join(directory, `${segment}.cfe`)));
  entries.header();
  const data = fs.readFileSync(compound);
  const files = new Map<string, Buffer>();
  for (let left = entries.vint(); left > 0; left--) {
    const name = entries.string();
    const offset = entries.int64(), length = entries.int64();
    if (offset < 0 || length < 0 || offset + length > data.length) throw new Error('lucene-invalid');
    files.set(name, data.subarray(offset, offset + length));
  }
  return extension => files.get(`.${extension}`) ?? null;
}

function fieldNames(data: Buffer): Map<number, string> {
  const reader = new Reader(data);
  const codec = reader.header();
  if (!/^Lucene9\d+FieldInfos$/u.test(codec)) throw new Error('lucene-unsupported');
  const names = new Map<number, string>();
  for (let left = reader.vint(); left > 0; left--) {
    const name = reader.string();
    const number = reader.vint();
    names.set(number, name);
    // The rest differs a little between format versions, so the next entry is found by its plausible shape.
    reader.byte(); reader.byte();
    const resume = nextField(reader, left - 1);
    reader.at = resume;
  }
  return names;
}

/** Finds where the next field entry starts by trying the known tail lengths of one entry. */
function nextField(reader: Reader, left: number): number {
  const start = reader.at;
  const tail = (version: number): number | null => {
    const probe = new Reader(reader.data, start);
    try {
      probe.byte(); // doc values type
      if (version >= 2) probe.byte(); // doc values skip index
      probe.bytes(8); // doc values generation
      for (let pairs = probe.vint(); pairs > 0; pairs--) { probe.string(); probe.string(); }
      const dimensions = probe.vint();
      if (dimensions) { probe.vint(); probe.vint(); }
      probe.vint(); probe.byte(); probe.byte(); // vector settings
      if (left > 0) {
        const name = probe.at;
        const text = probe.string();
        if (!text || /[\u0000-\u001f�]/u.test(text) || probe.vint() > 10000) return null;
        return name;
      }
      // After the last field comes the footer.
      return probe.data.readUInt32BE(probe.at) === (~CODEC_MAGIC >>> 0) ? probe.at : null;
    } catch { return null; }
  };
  for (const version of [2, 1]) { const at = tail(version); if (at !== null) return at; }
  throw new Error('lucene-unsupported');
}

/** Deleted documents of a segment, from its latest .liv file (generation in base 36). */
function liveDocuments(directory: string, segment: string): Buffer | null {
  const found = fs.readdirSync(directory).map(name => ({ name, match: name.match(new RegExp(`^${segment}_([0-9a-z]+)\\.liv$`, 'u')) })).filter(item => item.match)
    .sort((first, second) => parseInt(second.match![1], 36) - parseInt(first.match![1], 36))[0];
  if (!found) return null;
  const reader = new Reader(fs.readFileSync(path.join(directory, found.name)));
  reader.header();
  return reader.data.subarray(reader.at);
}

/** Segment names of the latest commit. */
function segments(directory: string): string[] {
  const commit = fs.readdirSync(directory).filter(name => /^segments_[0-9a-z]+$/u.test(name)).sort((first, second) => parseInt(second.slice(9), 36) - parseInt(first.slice(9), 36))[0];
  if (!commit) throw new Error('lucene-missing');
  const bytes = fs.readFileSync(path.join(directory, commit)).toString('latin1');
  // Segment names are written as length-prefixed strings; each must have its .si file.
  return fs.readdirSync(directory).filter(name => /^_[0-9a-z]+\.si$/u.test(name)).map(name => name.slice(0, -3))
    .filter(name => bytes.includes(`${String.fromCharCode(name.length)}${name}`))
    .sort((first, second) => parseInt(first.slice(1), 36) - parseInt(second.slice(1), 36));
}

export type LuceneDocument = Record<string, string | number>;

/** Every live document's stored text and whole-number fields. `keep` limits which fields are decoded. */
export function* luceneDocuments(directory: string, keep?: ReadonlySet<string>): Generator<LuceneDocument> {
  for (const segment of segments(directory)) {
    const file = segmentFile(directory, segment);
    const infos = file('fnm'), data = file('fdt');
    if (!infos || !data) throw new Error('lucene-unsupported');
    const names = fieldNames(infos);
    const live = liveDocuments(directory, segment);
    const reader = new Reader(data);
    const codec = reader.header();
    const high = codec === 'Lucene90StoredFieldsHighData' || codec === 'Lucene90StoredFieldsHighCompressionData';
    if (!high && codec !== 'Lucene90StoredFieldsFastData') throw new Error('lucene-unsupported');
    const chunkSize = high ? HIGH_CHUNK : FAST_CHUNK;
    // The footer is 16 bytes: magic, algorithm, checksum.
    while (reader.at < data.length - 16) {
      const base = reader.vint();
      const token = reader.vint();
      const count = token >>> 2, sliced = (token & 1) !== 0;
      const fields = count === 1 ? [reader.vint()] : readInts(reader, count);
      const lengths = count === 1 ? [reader.vint()] : readInts(reader, count);
      const total = lengths.reduce((sum, value) => sum + value, 0);
      const parts: Buffer[] = [];
      for (let done = 0; done < total || (!total && !done);) {
        const piece = sliced ? Math.min(total - done, chunkSize) : total;
        parts.push(decompress(reader, piece, high));
        done += piece;
        if (!total) break;
      }
      const text = new Reader(Buffer.concat(parts));
      let start = 0;
      for (let i = 0; i < count; i++) {
        text.at = start;
        start += lengths[i];
        const id = base + i;
        if (live && !((live[id >> 3] >> (id & 7)) & 1)) continue;
        const document: LuceneDocument = {};
        for (let left = fields[i]; left > 0; left--) {
          const info = text.vlong();
          const type = info & 7, name = names.get(Math.floor(info / 8));
          if (type === 0) { const value = text.bytes(text.vint()); if (name && (!keep || keep.has(name))) document[name] = value.toString('utf8'); }
          else if (type === 1) text.bytes(text.vint());
          else if (type === 2) { const value = text.vint(); if (name && (!keep || keep.has(name))) document[name] = (value >>> 1) ^ -(value & 1); }
          else if (type === 3) { const b = text.byte(); if (b === 0xff) text.bytes(4); else if (!(b & 0x80)) text.bytes(3); }
          else if (type === 4) { const head = text.byte(); if (head & 0x20) text.vlong(); }
          else if (type === 5) { const b = text.byte(); if (b === 0xff) text.bytes(8); else if (b === 0xfe) text.bytes(4); else if (!(b & 0x80)) text.bytes(7); }
          else throw new Error('lucene-unsupported');
        }
        yield document;
      }
    }
  }
}
