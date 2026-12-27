/**
 * KEY-787: a paper document photographed with the phone, or brought as photos, becomes one PDF.
 *
 * The photos and the pages made from them live in files under the user-data folder until the document is saved. This module
 * holds the shapes both sides share and the pure rule for the order of the pages.
 */
import type { LanAddress } from './book-scanner';

/** How the outline of a page was set: found, pulled by hand, or the photo as it is. */
export type PageTrim = 'auto' | 'hand' | 'whole';
export interface ScanPage {
  id: string;
  /** The photo it is made from; two facing pages share one. */ photo: string;
  /** Changes whenever the page is made again, so that its picture is read again. */ version: number;
  /** Made from its photo. Until then it is still being worked on. */ ready: boolean;
  trim: PageTrim;
  /** Corners as shares of the photo: top left, top right, bottom right, bottom left. */ quad: number[] | null;
  /** Degrees the outline is turned by hand, -45 to 45; the picture is seen turned the other way. */ tilt: number;
  /** Quarter turns clockwise. */ turn: number;
  /** One side of an open book. */ half?: 'left' | 'right';
  blurred?: boolean;
  /** Its place among the others is a guess. */ unsure?: boolean;
  /** The photo could not be opened. */ failed?: boolean;
  width?: number;
  height?: number;
}
export interface DocumentScan {
  id: string;
  name: string;
  startedAt: string;
  pages: ScanPage[];
  /** The page that the next photo takes the place of. */ again: string | null;
  /** The paper book in the library that it belongs to. */ forWork?: { id: string; title: string } | null;
}
export interface ScanSummary { id: string; name: string; pages: number; startedAt: string }

export type PhoneFault = 'no-network' | 'start-failed';
export type PhoneCameraStart =
  | { ok: true; url: string; address: string; addresses: LanAddress[]; qr: { path: string; size: number } }
  | { ok: false; reason: PhoneFault; addresses: LanAddress[] };

/** What the page maker made of a photo. */
export interface MadePage { quad: number[] | null; blurred: boolean; width: number; height: number; page: ArrayBuffer; thumb: ArrayBuffer }
export interface PageChange { trim: PageTrim; quad: number[] | null; tilt: number; turn: number }
export interface ScanSaved { workId: string; title: string; pages: number; attached: boolean }

export interface DocumentScanAPI {
  /** Unfinished documents, newest first. */ list(): Promise<ScanSummary[]>;
  /** Opens one that was left unfinished, or begins a new one. */ open(id: string | null, name: string, forWork?: { id: string; title: string } | null): Promise<DocumentScan>;
  rename(id: string, name: string): Promise<void>;
  /** Puts it away; its photos stay 30 days, so `restore` can bring it back. */ discard(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  phoneStart(id: string, address: string | undefined, lang: 'ar' | 'en'): Promise<PhoneCameraStart>;
  phoneStop(): Promise<void>;
  addPhotos(id: string, photos: { name: string; modified: number; bytes: ArrayBuffer }[]): Promise<void>;
  /** The files behind a page: the photo as it came, the page as it is now, or its small picture. */ picture(id: string, pageId: string, which: 'photo' | 'page' | 'thumb'): Promise<ArrayBuffer>;
  made(id: string, pageId: string, version: number, made: MadePage | null): Promise<void>;
  change(id: string, pageId: string, change: PageChange): Promise<void>;
  order(id: string, pageIds: string[]): Promise<void>;
  /** Two facing pages in one photo become two, the right one first for Arabic. */ split(id: string, pageId: string, rightFirst: boolean): Promise<void>;
  remove(id: string, pageId: string): Promise<void>;
  putBack(id: string, page: ScanPage, at: number): Promise<void>;
  /** The next photo takes the place of this page; null takes that back. */ again(id: string, pageId: string | null): Promise<void>;
  save(id: string, name: string): Promise<ScanSaved>;
  /** Takes the saved document out of the library again and brings its pages back. */ undo(id: string): Promise<void>;
  onChange(listener: (scan: DocumentScan) => void): () => void;
  onPhone(listener: (state: { id: string; connected: boolean; stopped?: boolean }) => void): () => void;
}

/** When a photo was taken, from what it carries. Milliseconds; only compared with one another. */
export interface PhotoTime { exif?: number; name: string; modified?: number }

const digits = (value: string) => value.replace(/[٠-٩]/gu, char => String(char.charCodeAt(0) - 0x660));

/** The date and time in names such as IMG_20261227_091530123.jpg, "WhatsApp Image 2026-12-27 at 9.15.30 PM" and Screenshot_2026-12-27-09-15-30. */
export function timeInName(name: string): number | undefined {
  const match = /(20\d{2})[-_.]?([01]\d)[-_.]?([0-3]\d)(?:[-_. T]|\sat\s)+([0-2]?\d)[-_.:h]?([0-5]\d)[-_.:m]?([0-5]\d)(\d{3})?(?:\s?([AP])M)?/iu.exec(digits(name));
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second, part, half] = match;
  let hours = Number(hour);
  if (half) hours = hours % 12 + (half.toUpperCase() === 'P' ? 12 : 0);
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31 || hours > 23) return undefined;
  return Date.UTC(Number(year), Number(month) - 1, Number(day), hours, Number(minute), Number(second), Number(part ?? 0));
}

/** The running number a camera or a person gave: the last group of digits, such as 12 in "page 12.jpg" or 0045 in IMG_0045. */
export function numberInName(name: string): number | undefined {
  const groups = digits(name).replace(/\.[^.]+$/u, '').replace(/(20\d{2})[-_.]?([01]\d)[-_.]?([0-3]\d)([-_. T]+[0-2]\d[-_.:]?[0-5]\d[-_.:]?[0-5]\d(\d{3})?)?/gu, ' ').match(/\d{1,9}/gu);
  return groups ? Number(groups.at(-1)) : undefined;
}

/**
 * The order of photos chosen together: by the time they were taken, then the time in their names, then their numbers, then
 * the time of the file and the order they were chosen in. `unsure` marks those whose place rests on the last two only.
 */
export function orderPhotos(photos: readonly PhotoTime[]): { index: number; unsure: boolean }[] {
  const facts = photos.map((photo, index) => ({ index, exif: photo.exif, named: timeInName(photo.name), number: numberInName(photo.name), modified: photo.modified ?? 0 }));
  if (facts.length < 2) return facts.map(({ index }) => ({ index, unsure: false }));
  const all = (key: 'exif' | 'named' | 'number') => facts.every(fact => fact[key] !== undefined);
  const numbers = facts.flatMap(fact => fact.number ?? []);
  // A camera counts to 9999 and starts again: then the small numbers are the later ones.
  const wraps = numbers.length > 1 && Math.max(...numbers) > 9900 && Math.max(...numbers) <= 9999 && Math.min(...numbers) < 100;
  const count = (value: number) => wraps && value < 5000 ? value + 10000 : value;
  const byTime: 'exif' | 'named' | null = all('exif') ? 'exif' : all('named') ? 'named' : null;
  const byNumber = all('number') && new Set(numbers).size === numbers.length;
  const sorted = [...facts].sort((a, b) => {
    if (byTime && a[byTime] !== b[byTime]) return a[byTime]! - b[byTime]!;
    if (byNumber) return count(a.number!) - count(b.number!);
    return a.modified - b.modified || a.index - b.index;
  });
  return sorted.map((fact, at) => {
    const same = [sorted[at - 1], sorted[at + 1]].some(other => other && (!byTime || other[byTime] === fact[byTime]));
    return { index: fact.index, unsure: same && !byNumber };
  });
}

/** When the shutter was pressed, from the photo's own record (EXIF), with fractions of a second when they are there. */
export function photoTaken(bytes: Uint8Array): number | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (view.getUint16(0) !== 0xffd8) return undefined;
    for (let at = 2; at + 4 < view.byteLength;) {
      const marker = view.getUint16(at), size = view.getUint16(at + 2);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return undefined;
      if (marker !== 0xffe1 || view.getUint32(at + 4) !== 0x45786966) { at += 2 + size; continue; }
      const base = at + 10, little = view.getUint16(base) === 0x4949;
      const read = (offset: number) => {
        const found = new Map<number, { type: number; count: number; at: number }>();
        for (let i = 0, total = view.getUint16(base + offset, little); i < total; i++) {
          const entry = base + offset + 2 + i * 12;
          found.set(view.getUint16(entry, little), { type: view.getUint16(entry + 2, little), count: view.getUint32(entry + 4, little), at: entry + 8 });
        }
        return found;
      };
      const words = (entry?: { count: number; at: number }) => {
        if (!entry || entry.count > 64) return '';
        const start = entry.count > 4 ? base + view.getUint32(entry.at, little) : entry.at;
        return String.fromCharCode(...bytes.subarray(start, start + entry.count)).replace(/\0.*$/u, '').trim();
      };
      const first = read(view.getUint32(base + 4, little)), pointer = first.get(0x8769);
      const exif = pointer ? read(view.getUint32(pointer.at, little)) : new Map<number, { type: number; count: number; at: number }>();
      const taken = words(exif.get(0x9003)) || words(exif.get(0x9004)) || words(first.get(0x0132));
      const match = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/u.exec(taken);
      if (!match || match[1] === '0000') return undefined;
      const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
      return Date.UTC(year, month - 1, day, hour, minute, second) + Math.floor(Number(`0.${words(exif.get(0x9291)).replace(/\D/gu, '') || 0}`) * 1000);
    }
  } catch { /* cut short or damaged: there is no time in it */ }
  return undefined;
}
