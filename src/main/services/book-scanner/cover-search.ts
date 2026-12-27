/**
 * KEY-865: pictures of a book's cover on the web, found by its title and author.
 *
 * Many books of a home library carry no ISBN on the cover, and catalogues know few Arabic ones, so the pictures come from
 * Goodreads and from an image search. Whatever comes back is compared with the reader's own photo of the cover: only a
 * picture that looks like it is used by itself, the others can only be picked by hand. Only the title and author are sent.
 */
import { matchKey } from '../../../shared/book-scanner';

const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0 Safari/537.36';
const MOST_PICTURES = 18, PICTURE_BYTES = 12 * 1024 * 1024;

export interface FoundPicture { /** The small copy, quick to compare. */ small: string; /** The picture itself. */ full: string; source: string }
export interface Pixels { data: Uint8Array; width: number; height: number }
/** Blue, green, red and a fourth byte for each point, as Electron gives them; null when the picture cannot be read. */
export type Decode = (bytes: Buffer, width?: number, height?: number) => Pixels | null;

/** A title without vowel marks and without the "Dr." before a name: what a search box understands. */
const plain = (text: string | undefined) => (text ?? '').normalize('NFC').replace(/[\u064B-\u065F\u0670\u0640]/gu, '').replace(/(^|\s)(?:د|أ\.?\s?د|الشيخ|الإمام|dr|prof)\s*\.\s*/giu, '$1').replace(/[«»"“”:؛;|/\\()[\]]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 140);
export function coverQueries(title: string | undefined, author?: string): string[] {
  const name = plain(title), by = plain(author);
  if (matchKey(name).length < 3) return [];
  return [...new Set([`${name} ${by}`.trim(), name])];
}

const decodeHtml = (text: string) => text.replace(/&quot;/gu, '"').replace(/&#39;/gu, "'").replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&amp;/gu, '&');
const isWeb = (url: unknown): url is string => typeof url === 'string' && /^https:\/\/[^\s]{4,2000}$/iu.test(url);

/** Goodreads' own search box answers with small covers; the size is a part of the address. */
export function goodreadsPictures(answer: unknown): FoundPicture[] {
  return (Array.isArray(answer) ? answer as { imageUrl?: unknown }[] : []).flatMap(({ imageUrl }) => isWeb(imageUrl) && !imageUrl.includes('nophoto')
    ? [{ small: imageUrl.replace(/\._[^/]*_\./u, '._SX200_.'), full: imageUrl.replace(/\._[^/]*_\./u, '.'), source: 'Goodreads' }] : []);
}
/** The image search writes what it found beside each picture. */
export function webPictures(page: string): FoundPicture[] {
  return [...page.matchAll(/\bm="(\{&quot;.*?\})"/gu)].flatMap(match => {
    try { const found = JSON.parse(decodeHtml(match[1])) as { murl?: unknown; turl?: unknown }; return isWeb(found.turl) ? [{ small: found.turl, full: isWeb(found.murl) ? found.murl : found.turl, source: 'Bing' }] : []; } catch { return []; }
  });
}

type Fetch = typeof fetch;
const get = (url: string, ask: Fetch, ms: number, language = 'ar,en;q=0.8') => ask(url, { headers: { 'User-Agent': BROWSER, 'Accept-Language': language }, redirect: 'follow', signal: AbortSignal.timeout(ms) });
export async function searchCovers(title: string | undefined, author: string | undefined, ask: Fetch = fetch): Promise<FoundPicture[]> {
  const queries = coverQueries(title, author);
  if (!queries.length) return [];
  const arabic = /[\u0600-\u06ff]/u.test(queries[0]), language = arabic ? 'ar,en;q=0.8' : 'en,ar;q=0.5';
  const quiet = (work: Promise<FoundPicture[]>) => work.catch(() => [] as FoundPicture[]);
  const books = quiet((async () => {
    for (const query of queries) {
      const answer = await get(`https://www.goodreads.com/book/auto_complete?format=json&q=${encodeURIComponent(query)}`, ask, 10_000, language);
      const found = answer.ok ? goodreadsPictures(await answer.json()) : [];
      if (found.length) return found.slice(0, 5);
    }
    return [];
  })());
  const web = quiet((async () => {
    const answer = await get(`https://www.bing.com/images/search?q=${encodeURIComponent(`${arabic ? 'غلاف كتاب' : 'book cover'} ${queries[0]}`)}&form=HDRSC2`, ask, 12_000, language);
    return answer.ok ? webPictures(await answer.text()) : [];
  })());
  const all = [...await books, ...await web], seen = new Set<string>();
  return all.filter(picture => !seen.has(picture.full) && seen.add(picture.full)).slice(0, MOST_PICTURES);
}
export async function pictureBytes(url: string, ask: Fetch = fetch): Promise<Buffer | null> {
  try {
    if (!isWeb(url)) return null;
    const answer = await get(url, ask, 12_000);
    if (!answer.ok || !/^image\//iu.test(answer.headers.get('content-type') ?? '') || Number(answer.headers.get('content-length')) > PICTURE_BYTES) return null;
    const bytes = Buffer.from(await answer.arrayBuffer());
    return bytes.length > 500 && bytes.length <= PICTURE_BYTES ? bytes : null;
  } catch { return null; }
}

// ---- Is it the same cover? ----------------------------------------------------

const W = 48, H = 72;
type Print = Float32Array;
const soften = (from: Float32Array, times = 1): Float32Array => {
  let now = from;
  for (let pass = 0; pass < times; pass++) {
    const next = new Float32Array(now.length);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      next[i] = (now[y ? i - W : i] + now[y < H - 1 ? i + W : i] + now[x ? i - 1 : i] + now[x < W - 1 ? i + 1 : i] + 2 * now[i]) / 6;
    }
    now = next;
  }
  return now;
};
/**
 * The drawing of a cover, freed of light, shadow and colour cast: at 48 by 72 points, each point against its surroundings.
 * The lettering and the shapes stay, and they are what tells two covers apart.
 */
export function coverPrint({ data }: Pixels): Print {
  const light = new Float32Array(W * H);
  for (let i = 0; i < light.length; i++) light[i] = data[i * 4] * 0.11 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.3;
  const soft = soften(light), cols = 6, rows = 9, ground = new Float32Array(cols * rows);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) ground[(y / 8 | 0) * cols + (x / 8 | 0)] += soft[y * W + x] / 64;
  const detail = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = Math.min(cols - 1, Math.max(0, (x + 0.5) / 8 - 0.5)), v = Math.min(rows - 1, Math.max(0, (y + 0.5) / 8 - 0.5)), c = Math.min(cols - 2, u | 0), r = Math.min(rows - 2, v | 0), fx = u - c, fy = v - r;
    detail[y * W + x] = soft[y * W + x] - ((ground[r * cols + c] * (1 - fx) + ground[r * cols + c + 1] * fx) * (1 - fy) + (ground[(r + 1) * cols + c] * (1 - fx) + ground[(r + 1) * cols + c + 1] * fx) * fy);
  }
  const fine = soften(detail), spread = soften(fine.map(value => value * value), 3);
  return fine.map((value, i) => value / (Math.sqrt(spread[i]) + 6));
}
/** 1 for the same drawing, near 0 for another cover. One may lie a little beside the other. */
export function likeness(a: Print, b: Print): number {
  let best = -1;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, n = 0;
    for (let y = Math.max(0, dy); y < Math.min(H, H + dy); y++) for (let x = Math.max(0, dx); x < Math.min(W, W + dx); x++) {
      const p = a[y * W + x], q = b[(y - dy) * W + x - dx];
      sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q; n++;
    }
    const value = (sab - sa * sb / n) / (Math.sqrt((saa - sa * sa / n) * (sbb - sb * sb / n)) || 1);
    if (value > best) best = value;
  }
  return best;
}
/** Measured on photographed covers and what was found for them: the right one lies at 0.47 and above, every other below 0.33. */
export const SAME_COVER = 0.42;

export interface LikedPicture extends FoundPicture { like: number; bytes: Buffer; width: number; height: number }
/** The pictures shaped like a book, those that look most like the photo first. */
export async function coversLike(photo: Buffer, pictures: readonly FoundPicture[], decode: Decode, ask: Fetch = fetch): Promise<LikedPicture[]> {
  const whole = decode(photo), mine = decode(photo, W, H);
  if (!whole || !mine) return [];
  const print = coverPrint(mine), found = await Promise.all(pictures.map(async (picture): Promise<LikedPicture | null> => {
    const bytes = await pictureBytes(picture.small, ask), size = bytes && decode(bytes), small = bytes && decode(bytes, W, H);
    if (!bytes || !size || !small) return null;
    const ratio = size.width / size.height;
    if (ratio < 0.5 || ratio > 1.02 || size.width < 90) return null;
    return { ...picture, bytes, width: size.width, height: size.height, like: likeness(print, coverPrint(small)) };
  }));
  return found.filter(picture => picture !== null).sort((a, b) => b.like - a.like);
}
