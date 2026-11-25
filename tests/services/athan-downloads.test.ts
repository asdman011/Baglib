import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ATHAN_DOWNLOADABLE, ATHAN_DOWNLOAD_BASE, DEFAULT_ATHAN_SETTINGS, formatPrayerTime, visibleSoundPreset } from '../../src/shared/athan-calculator';
import { AthanRecordingStore, looksLikeMp3 } from '../../src/main/services/athan/athan-recordings';

// KEY-465: no chime, on-demand athan recordings, 12-hour clock by default.

test('prayer times show in 12-hour form by default, 24-hour on request, in both languages', () => {
  assert.equal(formatPrayerTime('04:52', undefined, 'en'), '4:52 AM');
  assert.equal(formatPrayerTime('16:52', '12h', 'en'), '4:52 PM');
  assert.equal(formatPrayerTime('12:05', '12h', 'en'), '12:05 PM');
  assert.equal(formatPrayerTime('00:10', '12h', 'en'), '12:10 AM');
  assert.equal(formatPrayerTime('16:52', '12h', 'ar'), '4:52 م');
  assert.equal(formatPrayerTime('05:01', '12h', 'ar'), '5:01 ص');
  assert.equal(formatPrayerTime('4:52', '24h', 'en'), '04:52');
  assert.equal(formatPrayerTime('--:--', '12h', 'en'), '--:--');
  assert.equal(formatPrayerTime(undefined, '12h', 'en'), '');
  assert.equal(DEFAULT_ATHAN_SETTINGS.localization.timeFormat, undefined, 'missing means 12-hour');
});

test('the chime is gone: new installs and old chime settings both use the Madinah recording', () => {
  assert.equal(DEFAULT_ATHAN_SETTINGS.audio.soundPreset, 'madinah-recorded');
  for (const legacy of ['makkah-short', 'madinah-short', 'takbeer-only'] as const) assert.equal(visibleSoundPreset(legacy), 'madinah-recorded');
  assert.equal(visibleSoundPreset('downloaded'), 'downloaded');
  assert.equal(fs.existsSync('src/renderer/public/assets/audio/athan-short.wav'), false);
  assert.equal(fs.existsSync('src/main/services/athan/athan-audio-generator.ts'), false);
});

test('the 17 requested recordings are offered from praytimes.org', () => {
  assert.equal(ATHAN_DOWNLOADABLE.length, 17);
  assert.equal(ATHAN_DOWNLOAD_BASE, 'https://praytimes.org/audio/sunni/');
  assert.ok(ATHAN_DOWNLOADABLE.some(item => item.file === 'Adhan-Makkah.mp3' && item.en === 'Adhan Mecca'));
  assert.equal(new Set(ATHAN_DOWNLOADABLE.map(item => item.id)).size, 17);
  for (const item of ATHAN_DOWNLOADABLE) assert.ok(item.ar && item.en && /\.mp3$/.test(item.file));
});

test('mp3 detection accepts ID3 and frame sync, refuses HTML', () => {
  assert.equal(looksLikeMp3(new Uint8Array([0x49, 0x44, 0x33, 3])), true);
  assert.equal(looksLikeMp3(new Uint8Array([0xff, 0xfb, 0x90, 0])), true);
  assert.equal(looksLikeMp3(new TextEncoder().encode('<!doc')), false);
});

function fakeFetch(body: Uint8Array, status = 200): { fetch: typeof fetch; urls: string[] } {
  const urls: string[] = [];
  const fn = (async (url: string) => {
    urls.push(String(url));
    return new Response(status === 200 ? body : 'nope', { status, headers: { 'content-length': String(body.length) } });
  }) as unknown as typeof fetch;
  return { fetch: fn, urls };
}

test('a recording downloads into the store, lists as downloaded, and is deleted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'athan-rec-'));
  const mp3 = new Uint8Array([0x49, 0x44, 0x33, 4, ...new Array(5000).fill(7)]);
  const { fetch, urls } = fakeFetch(mp3);
  const store = new AthanRecordingStore(dir, fetch);
  assert.equal(store.list().every(item => !item.downloaded), true);
  const seen: number[] = [];
  const info = await store.download('minshawi', received => seen.push(received));
  assert.deepEqual(urls, ['https://praytimes.org/audio/sunni/Minshawi.mp3']);
  assert.equal(info.downloaded, true);
  assert.equal(info.bytes, mp3.length);
  assert.match(info.url!, /^baglib-asset:\/\/.*minshawi\.mp3$/);
  assert.ok(seen.at(-1) === mp3.length);
  assert.equal(fs.existsSync(path.join(dir, 'minshawi.mp3.part')), false);
  assert.equal(store.remove('minshawi').find(item => item.id === 'minshawi')!.downloaded, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('unknown ids, non-audio answers and HTTP errors are refused and leave nothing behind', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'athan-rec-'));
  await assert.rejects(new AthanRecordingStore(dir, fakeFetch(new Uint8Array([0x49, 0x44, 0x33])).fetch).download('../../evil'), /unknown-recording/);
  await assert.rejects(new AthanRecordingStore(dir, fakeFetch(new TextEncoder().encode('<!doctype html>')).fetch).download('saber'), /not-audio/);
  await assert.rejects(new AthanRecordingStore(dir, fakeFetch(new Uint8Array(), 404).fetch).download('saber'), /download-failed-404/);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.throws(() => new AthanRecordingStore(dir).filePath('x/../y'), /unknown-recording/);
  fs.rmSync(dir, { recursive: true, force: true });
});
