import fs from 'node:fs';
import path from 'node:path';

/** Made-up pages in the form of the Shamela dataset (Snappy, dictionary pages followed by plain ones), so no data file is kept. */
export type Row = [book: string, volume: string | null, page: string, text: string, notes: string | null];

const varint = (value: number): number[] => { const out: number[] = []; while (value >= 128) { out.push((value % 128) | 128); value = Math.floor(value / 128); } out.push(value); return out; };
const int = (value: number): number[] => varint(value * 2);
const bytes = (value: number): Buffer => { const out = Buffer.alloc(4); out.writeUInt32LE(value); return out; };

/** Snappy with literals, and one copy where the data starts by repeating itself. */
function snappy(data: Buffer): Buffer {
  const parts: Buffer[] = [Buffer.from(varint(data.length))];
  for (let at = 0; at < data.length;) {
    const back = at >= 8 && at + 8 <= data.length && data.subarray(at - 8, at).equals(data.subarray(at, at + 8));
    if (back) { parts.push(Buffer.from([(7 << 2) | 2, 8, 0])); at += 8; continue; }
    const size = Math.min(8, data.length - at);
    parts.push(Buffer.from([(size - 1) << 2]), data.subarray(at, at + size));
    at += size;
  }
  return Buffer.concat(parts);
}

const page = (kind: 'dictionary' | 'plain' | 'coded', count: number, data: Buffer): Buffer => {
  const packed = snappy(data);
  const head = [0x15, ...int(kind === 'dictionary' ? 2 : 0), 0x15, ...int(data.length), 0x15, ...int(packed.length)];
  const info = kind === 'dictionary' ? [0x4c, 0x15, ...int(count), 0x15, ...int(0), 0x12, 0x00]
    // The statistics hold a long value that must be skipped.
    : [0x2c, 0x15, ...int(count), 0x15, ...int(kind === 'plain' ? 0 : 8), 0x15, ...int(3), 0x15, ...int(3), 0x1c, 0x58, ...varint(200), ...Array<number>(200).fill(0x15), 0x00, 0x00];
  return Buffer.concat([Buffer.from([...head, ...info, 0x00]), packed]);
};
const plain = (values: string[]): Buffer => Buffer.concat(values.flatMap(value => { const text = Buffer.from(value, 'utf8'); return [bytes(text.length), text]; }));
const levels = (values: (string | null)[]): Buffer => {
  const out: number[] = [];
  for (let at = 0; at < values.length;) { let end = at; while (end < values.length && (values[end] === null) === (values[at] === null)) end++; out.push(...varint((end - at) * 2), values[at] === null ? 0 : 1); at = end; }
  return Buffer.concat([bytes(out.length), Buffer.from(out)]);
};
function coded(values: number[], width: number): Buffer {
  const groups = Math.ceil(values.length / 8);
  const bits = Buffer.alloc(groups * width);
  values.forEach((value, index) => { for (let bit = 0; bit < width; bit++) if ((value >> bit) & 1) { const place = index * width + bit; bits[place >> 3] |= 1 << (place & 7); } });
  return Buffer.concat([Buffer.from([width, ...varint(groups * 2 + 1)]), bits]);
}

/** One column: the first `dictionaryRows` rows through a dictionary, the rest plain. */
function column(values: (string | null)[], rowsPerPage: number, dictionaryRows: number): { data: Buffer; dictionary: number; pages: [number, number, number][] } {
  const words = [...new Set(values.slice(0, dictionaryRows).filter((value): value is string => value !== null))];
  const width = Math.max(1, Math.ceil(Math.log2(Math.max(2, words.length))));
  const parts = [page('dictionary', words.length, plain(words))];
  const pages: [number, number, number][] = [];
  for (let at = 0; at < values.length; at += rowsPerPage) {
    const some = values.slice(at, at + rowsPerPage), held = some.filter((value): value is string => value !== null);
    const inWords = at + some.length <= dictionaryRows;
    const made = page(inWords ? 'coded' : 'plain', some.length, Buffer.concat([levels(some), inWords ? coded(held.map(value => words.indexOf(value)), width) : plain(held)]));
    pages.push([made.length, some.length, inWords ? 1 : 0]);
    parts.push(made);
  }
  return { data: Buffer.concat(parts), dictionary: parts[0].length, pages };
}

export interface Fixture { file: Buffer; catalogue: string; rows: Row[]; raw: { books: [number, string, string, number, number, number, number, number][] } }

/** Four books over two row groups, one of them across both, and one book without text. */
export function shamelaFixture(directory: string): Fixture {
  const letters = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي';
  let seed = 495;
  const random = (limit: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % limit; };
  const sentence = (count: number) => Array.from({ length: count }, () => Array.from({ length: 2 + random(5) }, () => letters[random(letters.length)]).join('')).join(' ');
  const card = ['القسم: العقيدة', 'الكتاب : كتاب للاختبار', 'المؤلف : مؤلف', 'الناشر : دار الاختبار ، بيروت'];
  const sizes: [string, number][] = [['11', 5], ['22', 300], ['33', 160], ['44', 40]];
  const rows: Row[] = sizes.flatMap(([book, count]) => Array.from({ length: count }, (_, i): Row => {
    if (i % 150 === 0) return [book, book === '22' ? String(1 + i / 150) : '1', 'None', card.map((__, k) => card.slice(k).join(' ')).join('\n'), 'None'];
    let text = i % 9 ? sentence(5 + random(30)) : 'ااااااااااااااااااااااااااااااااا';
    if (i % 7 === 1) text = `‌ ‌باب ${text}`;
    if (i % 50 === 3) text = `صدر 12 (1) (2) ${text} ‌ ‌فصل <وسط> & آخر`;
    const notes = i % 50 === 3 ? '1. (1) أول\n2. ثان 34' : i % 3 ? `1. ${sentence(3)}` : 'None';
    return [book, i === 4 ? null : book === '22' ? String(1 + Math.floor(i / 150)) : '1', String(i % 150), text, i === 2 ? null : notes];
  }));
  const groups: unknown[] = [];
  const parts: Buffer[] = [Buffer.from('PAR1')];
  let offset = 4;
  for (let base = 0; base < rows.length; base += 260) {
    const some = rows.slice(base, base + 260);
    const add = (data: Buffer) => { const at = offset; parts.push(data); offset += data.length; return at; };
    const large = (index: 3 | 4) => { const made = column(some.map(row => row[index]), 40, 80); return [add(made.data), made.dictionary, made.pages]; };
    const small = (index: 0 | 1 | 2) => { const made = column(some.map(row => row[index]), 500, 500); return [add(made.data), made.data.length]; };
    groups.push([1, base, some.length, large(3), large(4), small(2), small(1), small(0)]);
  }
  const file = Buffer.concat(parts);
  let at = 0;
  const books = sizes.map(([book, count]): [number, string, string, number, number, number, number, number] => { const start = at; at += count; return [Number(book), `كتاب ${book}`, book === '22' ? 'العنوان المطبوع' : '', 0, 0, start, count, book === '22' ? 2 : 1]; });
  books.push([55, 'كتاب بلا نص', '', 0, -1, -1, 0, 0]);
  const raw = { dataset: 'test/books', revision: 'r1', sections: ['العقيدة'], authors: [['مؤلف', 310]], groups, books };
  const catalogue = path.join(directory, 'catalogue.json');
  fs.writeFileSync(catalogue, JSON.stringify(raw));
  return { file, catalogue, rows, raw };
}
