import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAME_COVER, coverPrint, coverQueries, coversLike, goodreadsPictures, likeness, searchCovers, webPictures, type Decode } from '../../src/main/services/book-scanner/cover-search';

/** A cover of bars and blocks; the same number always draws the same one. */
function cover(seed: number, light = 1, shift = 0) {
  const data = new Uint8Array(48 * 72 * 4);
  let state = seed;
  const next = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  const blocks = Array.from({ length: 14 }, () => [next() * 40, next() * 62, 4 + next() * 22, 2 + next() * 7, next() * 200]);
  for (let y = 0; y < 72; y++) for (let x = 0; x < 48; x++) {
    let value = 210;
    for (const [left, top, wide, high, dark] of blocks) if (x + shift >= left && x + shift < left + wide && y >= top && y < top + high) value = dark;
    // Light falls from one side.
    data.fill(Math.min(255, value * light * (0.7 + 0.6 * x / 48)), (y * 48 + x) * 4, (y * 48 + x) * 4 + 3);
  }
  return { data, width: 48, height: 72 };
}

test('the same cover is known again in other light and a little aside; another one is not', () => {
  const mine = coverPrint(cover(7));
  assert.ok(likeness(mine, coverPrint(cover(7, 0.6, 2))) > 0.7);
  for (let other = 20; other < 40; other++) assert.ok(likeness(mine, coverPrint(cover(other))) < SAME_COVER, String(other));
});

test('what is searched for is the title as people type it', () => {
  assert.deepEqual(coverQueries('مَسْلَكِيَّاتُ', 'د. إبراهيم السكران'), ['مسلكيات إبراهيم السكران', 'مسلكيات']);
  assert.deepEqual(coverQueries('TAJWEED RULES'), ['TAJWEED RULES']);
  assert.deepEqual(coverQueries(' '), []);
  assert.deepEqual(coverQueries(undefined), []);
});

test('the answers of the sites are read, and anything that is not a web picture is left out', () => {
  assert.deepEqual(goodreadsPictures([{ imageUrl: 'https://i.gr-assets.com/books/1l/2._SY75_.jpg' }, { imageUrl: 'https://s.gr-assets.com/nophoto/book.png' }, { imageUrl: 'javascript:1' }, null].filter(Boolean)),
    [{ small: 'https://i.gr-assets.com/books/1l/2._SX200_.jpg', full: 'https://i.gr-assets.com/books/1l/2.jpg', source: 'Goodreads' }]);
  assert.deepEqual(goodreadsPictures({ error: 1 }), []);
  const page = '<a class="iusc" m="{&quot;murl&quot;:&quot;https://a.example/x.jpg?a=1&amp;b=2&quot;,&quot;turl&quot;:&quot;https://t.example/th?id=1&quot;}"></a><a m="{&quot;broken"></a><a m="{&quot;turl&quot;:&quot;file:///c:/x&quot;}"></a>';
  assert.deepEqual(webPictures(page), [{ small: 'https://t.example/th?id=1', full: 'https://a.example/x.jpg?a=1&b=2', source: 'Bing' }]);
});

test('the picture most like the photo comes first; a site that does not answer is no fault', async () => {
  const pictures: Record<string, number> = { right: 7, wrong: 30 };
  const ask = (async (url: string) => {
    if (url.includes('goodreads')) return new Response('no', { status: 500 });
    if (url.includes('/images/search')) return new Response(['wrong', 'right', 'gone'].map(name => `<a m="{&quot;turl&quot;:&quot;https://t.example/${name}&quot;}">`).join(''));
    const name = url.split('/').at(-1)!;
    return name in pictures ? new Response(name.padEnd(600), { headers: { 'content-type': 'image/jpeg' } }) : new Response('', { status: 404 });
  }) as unknown as typeof fetch;
  const decode: Decode = (bytes, width) => { const seed = pictures[bytes.toString().trim()] ?? 7; return width ? cover(seed) : { data: new Uint8Array(0), width: 400, height: 600 }; };
  const found = await coversLike(Buffer.from('photo'), await searchCovers('كتاب', undefined, ask), decode, ask);
  assert.deepEqual(found.map(picture => picture.small), ['https://t.example/right', 'https://t.example/wrong']);
  assert.ok(found[0].like > SAME_COVER && found[1].like < SAME_COVER);
});
