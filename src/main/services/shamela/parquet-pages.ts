/** Reads the one kind of Parquet page the Shamela dataset uses: Snappy, nullable text, plain or dictionary coded, page format 1. */

export class PageError extends Error {}

/** Raw Snappy (the block format, no framing). */
export function unsnappy(input: Uint8Array, size: number): Uint8Array {
  let at = 0, length = 0, shift = 0;
  for (;;) {
    const byte = input[at++];
    if (byte === undefined) throw new PageError('snappy');
    length += (byte & 127) * 2 ** shift;
    if (byte < 128) break;
    shift += 7;
  }
  if (length !== size) throw new PageError('snappy size');
  const output = new Uint8Array(length);
  let to = 0;
  while (at < input.length) {
    const tag = input[at++];
    if ((tag & 3) === 0) {
      let count = tag >> 2;
      if (count >= 60) { const bytes = count - 59; count = 0; for (let i = 0; i < bytes; i++) count += input[at++] * 2 ** (8 * i); }
      count++;
      if (at + count > input.length || to + count > length) throw new PageError('snappy literal');
      output.set(input.subarray(at, at + count), to);
      at += count; to += count;
      continue;
    }
    let count: number, back: number;
    if ((tag & 3) === 1) { count = ((tag >> 2) & 7) + 4; back = ((tag >> 5) << 8) | input[at++]; }
    else if ((tag & 3) === 2) { count = (tag >> 2) + 1; back = input[at] | (input[at + 1] << 8); at += 2; }
    else { count = (tag >> 2) + 1; back = input[at] + input[at + 1] * 2 ** 8 + input[at + 2] * 2 ** 16 + input[at + 3] * 2 ** 24; at += 4; }
    if (!back || back > to || to + count > length) throw new PageError('snappy copy');
    // Byte by byte: a copy may overlap what it is writing.
    for (let i = 0; i < count; i++, to++) output[to] = output[to - back];
  }
  if (to !== length) throw new PageError('snappy end');
  return output;
}

type Fields = { [field: number]: number | Fields | undefined };

class Thrift {
  constructor(private readonly data: Uint8Array, public at: number) {}
  private byte(): number {
    const byte = this.data[this.at++];
    if (byte === undefined) throw new PageError('header');
    return byte;
  }
  private varint(): number {
    let value = 0, shift = 0;
    for (;;) {
      const byte = this.byte();
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
      shift += 7;
      if (shift > 49) throw new PageError('header');
    }
  }
  private zigzag(): number { const value = this.varint(); return value % 2 ? -(value + 1) / 2 : value / 2; }
  struct(): Fields {
    const fields: Fields = {};
    let field = 0;
    for (;;) {
      const head = this.byte();
      if (head === 0) return fields;
      field = head >> 4 ? field + (head >> 4) : this.zigzag();
      const kind = head & 15;
      if (kind === 1 || kind === 2) fields[field] = kind === 1 ? 1 : 0;
      else if (kind === 3) fields[field] = this.byte();
      else if (kind === 4 || kind === 5 || kind === 6) fields[field] = this.zigzag();
      else if (kind === 8) { const length = this.varint(); this.at += length; }
      else if (kind === 12) fields[field] = this.struct();
      else throw new PageError('header');
    }
  }
}

/** The run-length / bit-packed mix used for definition levels and dictionary positions. */
function hybrid(data: Uint8Array, start: number, end: number, width: number, count: number): Uint32Array {
  const values = new Uint32Array(count);
  let at = start, made = 0;
  while (made < count) {
    let head = 0, shift = 0;
    for (;;) {
      if (at >= end) throw new PageError('levels');
      const byte = data[at++];
      head += (byte & 127) * 2 ** shift;
      if (byte < 128) break;
      shift += 7;
    }
    if (head % 2) {
      const total = Math.floor(head / 2) * 8;
      let bits = 0, held = 0;
      for (let i = 0; i < total; i++) {
        while (held < width) { bits += (data[at++] ?? 0) * 2 ** held; held += 8; }
        const value = bits % 2 ** width;
        bits = Math.floor(bits / 2 ** width);
        held -= width;
        if (made < count) values[made++] = value;
      }
    } else {
      let value = 0;
      for (let i = 0; i < Math.ceil(width / 8); i++) value += data[at++] * 2 ** (8 * i);
      if (head === 0) throw new PageError('levels');
      for (let i = head / 2; i > 0 && made < count; i--) values[made++] = value;
    }
  }
  return values;
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function strings(data: Uint8Array, start: number, count: number): string[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const values: string[] = [];
  let at = start;
  for (let i = 0; i < count; i++) {
    if (at + 4 > data.length) throw new PageError('text');
    const length = view.getUint32(at, true);
    if (at + 4 + length > data.length) throw new PageError('text');
    values.push(utf8.decode(data.subarray(at + 4, at + 4 + length)));
    at += 4 + length;
  }
  return values;
}

/** The values of `data`, a run of whole pages of one column. A dictionary page inside it counts, as does one read before. */
export function readTextPages(data: Uint8Array, dictionary?: string[]): (string | null)[] {
  const values: (string | null)[] = [];
  let words = dictionary;
  let at = 0;
  while (at < data.length) {
    const reader = new Thrift(data, at);
    const header = reader.struct();
    const size = header[2] as number, packed = header[3] as number;
    if (!(packed >= 0) || reader.at + packed > data.length) throw new PageError('cut');
    const page = unsnappy(data.subarray(reader.at, reader.at + packed), size);
    at = reader.at + packed;
    if (header[1] === 2) { words = strings(page, 0, (header[7] as Fields)[1] as number); continue; }
    if (header[1] !== 0) throw new PageError('page kind');
    const info = header[5] as Fields;
    const count = info[1] as number;
    const levels = new DataView(page.buffer, page.byteOffset, page.byteLength).getUint32(0, true);
    const present = hybrid(page, 4, 4 + levels, 1, count);
    let held = 0;
    for (const value of present) held += value;
    let found: string[];
    if (info[2] === 0) found = strings(page, 4 + levels, held);
    else if (info[2] === 8) {
      if (!words) throw new PageError('dictionary');
      const list = words;
      found = [...hybrid(page, 5 + levels, page.length, page[4 + levels], held)].map(index => {
        const word = list[index];
        if (word === undefined) throw new PageError('dictionary');
        return word;
      });
    } else throw new PageError('encoding');
    let next = 0;
    for (let i = 0; i < count; i++) values.push(present[i] ? found[next++] : null);
  }
  return values;
}

/** A dictionary page on its own. */
export function readDictionary(data: Uint8Array): string[] {
  const reader = new Thrift(data, 0);
  const header = reader.struct();
  if (header[1] !== 2) throw new PageError('dictionary');
  return strings(unsnappy(data.subarray(reader.at, reader.at + (header[3] as number)), header[2] as number), 0, (header[7] as Fields)[1] as number);
}
